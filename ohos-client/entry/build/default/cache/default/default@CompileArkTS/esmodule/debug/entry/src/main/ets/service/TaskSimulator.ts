import type common from "@ohos:app.ability.common";
import { RESCUE_HANDOFF_TYPE } from "@bundle:com.ache.aeromesh/entry/ets/common/Protocol";
import type { Point2D, TaskResultMessage, CommandMessage, ResetMessage, FleetSummaryMessage, RescueHandoffCard, PeerInfo } from "@bundle:com.ache.aeromesh/entry/ets/common/Protocol";
import { cloneNodeConfig, createDefaultConfig, findNodePreset } from "@bundle:com.ache.aeromesh/entry/ets/common/NodeConfig";
import type { NodeConfig, NodePreset, TransportMode } from "@bundle:com.ache.aeromesh/entry/ets/common/NodeConfig";
import { configStore } from "@bundle:com.ache.aeromesh/entry/ets/common/ConfigStore";
import { RescueSocket } from "@bundle:com.ache.aeromesh/entry/ets/service/RescueSocket";
import { DistributedRelay } from "@bundle:com.ache.aeromesh/entry/ets/service/DistributedRelay";
import { roleAdvisor } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/RoleAdvisor";
import type { RoleAdvisor } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/RoleAdvisor";
import { cloneAdvisorDisplayState, createInitialAdvisorState } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/AiTypes";
import type { AdvisorDisplayState, AdvisorRequestInput, AdvisorTrigger, NodeRole } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/AiTypes";
import { applyLocalAdvisorForRole, prewarmLocalAdvisor } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/LocalAdvisorBootstrap";
import { OhosModelHttpTransport } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/platform/OhosModelHttpTransport";
import { VisionClient } from "@bundle:com.ache.aeromesh/entry/ets/model/vision/VisionClient";
import { cloneVisionObservation, createInitialVisionObservation, isVisionApplicableRole } from "@bundle:com.ache.aeromesh/entry/ets/model/vision/VisionTypes";
import type { VisionObservation, VisionSource } from "@bundle:com.ache.aeromesh/entry/ets/model/vision/VisionTypes";
import { describeFlight } from "@bundle:com.ache.aeromesh/entry/ets/model/airframe/FixedWingMotion";
import type { FlightMotionView, PointLike } from "@bundle:com.ache.aeromesh/entry/ets/model/airframe/FixedWingMotion";
import { BASE_X, BASE_Y, MAX_LOG_COUNT, PERSON_X, PERSON_Y, clonePoint, copyFleetSummary, copyRescueCard, createInitialState, cloneState, appendLog, formatLogLine, safePoint, roleCompletionMessage, nextProgress, nextBattery, interpolatePosition, getLocalTaskPlan, evaluateRoleEvent, buildStatusMessage, buildTaskResultMessage, normalizeServerHostInput, validateServerHostInput } from "@bundle:com.ache.aeromesh/entry/ets/model/DroneState";
import type { DroneRuntimeState, LocalTaskPlan, RoleEventResult } from "@bundle:com.ache.aeromesh/entry/ets/model/DroneState";
export type SimStateListener = (state: DroneRuntimeState) => void;
export type SimPeerListener = (peers: Array<PeerInfo>) => void;
type TaskSource = 'none' | 'pc' | 'local' | 'want';
function transportLabel(mode: TransportMode): string {
    return mode === 'http' ? 'HTTP 降级' : 'WebSocket';
}
function errorText(err: Error): string {
    if (err !== undefined && err !== null && err.message !== undefined && err.message.length > 0) {
        return err.message;
    }
    return '未知错误';
}
function copyPeer(peer: PeerInfo): PeerInfo {
    return {
        deviceId: peer.deviceId,
        networkId: peer.networkId,
        deviceName: peer.deviceName,
        bound: peer.bound
    };
}
function copyPeerList(peers: Array<PeerInfo>): Array<PeerInfo> {
    const copied: Array<PeerInfo> = [];
    for (let i = 0; i < peers.length; i++) {
        copied.push(copyPeer(peers[i]));
    }
    return copied;
}
export class TaskSimulator {
    private socket: RescueSocket;
    private relay: DistributedRelay;
    private advisor: RoleAdvisor;
    /** v0.3 只读视觉观测客户端（01 search→YOLO，02 scout→DINO；其他角色不发请求）。 */
    private visionClient: VisionClient;
    /** 是否由本模拟器装配了真实本地 Qwen 顾问（仅默认 roleAdvisor 单例；测试注入 advisor 不覆盖）。 */
    private localModelsInstalled: boolean = false;
    /** 视觉请求代际：换角色/替换状态/新帧/销毁后，旧异步结果一律丢弃。 */
    private visionSeq: number = 0;
    private state: DroneRuntimeState;
    /** 本机是 AI 展示的唯一写入方；以下字段只做终端侧防串台，不参与核心调度。 */
    private aiExpectedRequestId: string = '';
    private aiAwaitingDispatch: boolean = false;
    private aiResetting: boolean = false;
    private aiMilestoneRequested: boolean = false;
    private aiResultRequested: boolean = false;
    private listeners: Array<SimStateListener> = [];
    private peerListeners: Array<SimPeerListener> = [];
    private peers: Array<PeerInfo> = [];
    private context: common.UIAbilityContext | undefined = undefined;
    private attached: boolean = false;
    private disposed: boolean = false;
    /** 切角色/重连/销毁期间屏蔽旧连接的回调 */
    private suspending: boolean = false;
    /** 异步加载初始配置期间，用户已经手动改过配置就不再覆盖 */
    private userTouchedConfig: boolean = false;
    private stepTimer: number = -1;
    private heartbeatTimer: number = -1;
    /** 定时器代际号：每次启停自增，旧回调即使晚到也无效 */
    private runSeq: number = 0;
    private source: TaskSource = 'none';
    private eventSent: boolean = false;
    private startPosition: Point2D = { x: BASE_X, y: BASE_Y };
    private saveTail: Promise<void> = Promise.resolve();
    constructor(socket: RescueSocket, relay: DistributedRelay, advisor: RoleAdvisor = roleAdvisor, visionClient?: VisionClient) {
        this.socket = socket;
        this.relay = relay;
        this.advisor = advisor;
        if (visionClient !== undefined && visionClient !== null) {
            this.visionClient = visionClient;
        }
        else {
            this.visionClient = new VisionClient(new OhosModelHttpTransport());
        }
        this.state = createInitialState(createDefaultConfig());
        // v0.3：仅生产默认单例、仅当前角色为 03 transport 才注入 Qwen；01/02 视觉角色和 04/05 保持
        // v0.2 Reserved backend（规则兜底、绝不向 19092 发请求）。显式注入 advisor 的测试不被覆盖。
        if (advisor === roleAdvisor) {
            try {
                this.localModelsInstalled = applyLocalAdvisorForRole(this.advisor, this.state.config.role as NodeRole, { transport: new OhosModelHttpTransport() });
            }
            catch (err) {
                this.localModelsInstalled = false;
            }
        }
        this.registerSocketCallbacks();
        this.registerRelayCallbacks();
        // 门面是单监听者；只在这里订阅一次，不随页面重建或每次任务重复注册。
        this.advisor.onUpdate((view: AdvisorDisplayState): void => {
            this.handleAdvisorUpdate(view);
        });
    }
    // ------------------------------------------------------------------
    // 对外订阅与只读访问
    // ------------------------------------------------------------------
    subscribe(listener: SimStateListener): void {
        this.listeners.push(listener);
        listener(cloneState(this.state));
    }
    unsubscribe(listener: SimStateListener): void {
        const index: number = this.listeners.indexOf(listener);
        if (index >= 0) {
            this.listeners.splice(index, 1);
        }
    }
    subscribePeers(listener: SimPeerListener): void {
        this.peerListeners.push(listener);
        listener(copyPeerList(this.peers));
    }
    unsubscribePeers(listener: SimPeerListener): void {
        const index: number = this.peerListeners.indexOf(listener);
        if (index >= 0) {
            this.peerListeners.splice(index, 1);
        }
    }
    getState(): DroneRuntimeState {
        return cloneState(this.state);
    }
    /** v0.3 只读视觉观测快照（与 getState().visionObservation 相同；不参与任务状态机）。 */
    getVisionObservation(): VisionObservation {
        return cloneVisionObservation(this.state.visionObservation);
    }
    /**
     * M4 UI 提交一帧 base64（JPEG/PNG，可带 data URL 前缀）以更新 state.visionObservation。
     * - 01 search → YOLO（只接受 person）；02 scout → DINO（prompt 固定，只接受 person/fire/smoke）；
     *   03 transport / 04 relay / 05 coordinate → 直接返回 not_applicable，零 HTTP、零模型调用；
     * - 异步、不阻塞任务 stepTimer/heartbeat；新帧/换角色/销毁使旧结果作废；失败折叠为 error/busy 观测；
     * - 只写 visionObservation 并 notify()，绝不写 person_found / fire_detected / task_result，
     *   绝不自动确认人员或火警；规则仍是最终闸门。
     */
    async submitVisionFrame(imageBase64: string, source?: VisionSource): Promise<VisionObservation> {
        const role: NodeRole = this.state.config.role as NodeRole;
        if (this.disposed || !isVisionApplicableRole(role)) {
            return cloneVisionObservation(this.state.visionObservation);
        }
        this.visionSeq = this.visionSeq + 1;
        const seq: number = this.visionSeq;
        // 新帧取代旧帧：中止在飞 HTTP，旧 Promise 的回调因 seq 不匹配不会写状态。
        this.visionClient.cancelActive();
        const loading: VisionObservation = createInitialVisionObservation(role);
        loading.status = 'loading';
        loading.lastFrameAt = Date.now();
        this.state.visionObservation = cloneVisionObservation(loading);
        this.notify();
        let obs: VisionObservation;
        try {
            obs = await this.visionClient.detectForRole(role, imageBase64, source);
        }
        catch (err) {
            obs = createInitialVisionObservation(role);
            obs.status = 'error';
            obs.error = '视觉观测异常（已忽略，不影响任务）';
            obs.lastFrameAt = Date.now();
        }
        if (this.disposed || seq !== this.visionSeq || this.state.config.role !== role) {
            return cloneVisionObservation(obs);
        }
        this.state.visionObservation = cloneVisionObservation(obs);
        this.notify();
        return cloneVisionObservation(obs);
    }
    getPeers(): Array<PeerInfo> {
        return copyPeerList(this.peers);
    }
    getSocket(): RescueSocket {
        return this.socket;
    }
    getRelay(): DistributedRelay {
        return this.relay;
    }
    private notify(): void {
        for (let i = 0; i < this.listeners.length; i++) {
            const listener: SimStateListener = this.listeners[i];
            try {
                listener(cloneState(this.state));
            }
            catch (err) {
                // 单个界面监听器出错不能打断模拟器的定时器
            }
        }
    }
    private notifyPeers(): void {
        for (let i = 0; i < this.peerListeners.length; i++) {
            const listener: SimPeerListener = this.peerListeners[i];
            try {
                listener(copyPeerList(this.peers));
            }
            catch (err) {
                // 同上，隔离界面监听器的异常
            }
        }
    }
    private addLogAt(timestamp: number, text: string): void {
        this.state.logs = appendLog(this.state.logs, formatLogLine(timestamp, text), MAX_LOG_COUNT);
    }
    private addLog(text: string): void {
        this.addLogAt(Date.now(), text);
    }
    // ------------------------------------------------------------------
    // AI 旁路：只收展示快照，不改状态机、不发送任何指令
    // ------------------------------------------------------------------
    private isAdvisorCapable(role: string): boolean {
        return role === 'search' || role === 'scout' || role === 'transport';
    }
    /**
     * 门面会同步推 loading/thinking，也可能在微任务里推终态。只接受当前角色、当前任务、
     * 且属于本次触发（aiAwaitingDispatch 同步阶段或已登记的 requestId）的视图。
     * 旧轮迟到、跨角色、已完成任务迟到的结论都在这里丢弃，并保留当前展示不乱跳。
     */
    private handleAdvisorUpdate(view: AdvisorDisplayState): void {
        if (this.disposed || this.aiResetting || view === undefined || view === null) {
            return;
        }
        const role: NodeRole = this.state.config.role as NodeRole;
        if (view.role !== role) {
            return;
        }
        const copy: AdvisorDisplayState = cloneAdvisorDisplayState(view);
        if (!this.isAdvisorCapable(role)) {
            // 固定翼只允许门面给出的 not_applicable 初态；旧旋翼结论不得污染这里。
            if (copy.applicable || copy.phase !== 'not_applicable') {
                return;
            }
            this.state.advisor = copy;
            this.notify();
            return;
        }
        if (!copy.applicable) {
            return;
        }
        if (this.state.status === 'idle') {
            // 待命只接受无任务归属的初始化快照，迟到研判结果不落回待命态。
            if (copy.missionId.length > 0 || copy.taskId.length > 0 || copy.requestId.length > 0 ||
                copy.phase !== 'idle') {
                return;
            }
            this.state.advisor = copy;
            this.notify();
            return;
        }
        if (copy.missionId !== this.state.missionId || copy.taskId !== this.state.taskId) {
            return;
        }
        if (this.aiAwaitingDispatch) {
            this.aiExpectedRequestId = copy.requestId;
        }
        else if (copy.requestId.length === 0 || copy.requestId !== this.aiExpectedRequestId) {
            return;
        }
        this.state.advisor = copy;
        this.notify();
    }
    /** 取消旧展示/在飞请求，并把门面重置为指定角色的 idle 或 not_applicable。 */
    private resetAdvisorForRole(role: string): void {
        this.aiExpectedRequestId = '';
        this.aiMilestoneRequested = false;
        this.aiResultRequested = false;
        this.aiResetting = true;
        try {
            this.advisor.cancelAll();
            this.advisor.initializeRole(role as NodeRole);
            const view: AdvisorDisplayState = this.advisor.getDisplayState();
            this.state.advisor = view.role === role ? cloneAdvisorDisplayState(view)
                : createInitialAdvisorState(role as NodeRole);
        }
        catch (err) {
            this.state.advisor = createInitialAdvisorState(role as NodeRole);
        }
        this.aiResetting = false;
        this.syncLocalAdvisorForRole(role);
        try {
            const syncedView: AdvisorDisplayState = this.advisor.getDisplayState();
            if (syncedView.role === role) {
                this.state.advisor = cloneAdvisorDisplayState(syncedView);
            }
        }
        catch (err) {
            // 显示同步失败不影响任务/AI 旁路。
        }
        this.prewarmLocalModels(role);
    }
    /**
     * 仅默认生产单例按角色同步 Qwen：只有 03 transport 会注入并预热；01/02/04/05 恢复 Reserved backend。
     * 显式注入 advisor 的测试保持自己的 backend/spec，不被覆盖。
     */
    private syncLocalAdvisorForRole(role: string): void {
        if (this.advisor !== roleAdvisor || this.disposed) {
            return;
        }
        try {
            this.localModelsInstalled = applyLocalAdvisorForRole(this.advisor, role as NodeRole, { transport: new OhosModelHttpTransport() });
        }
        catch (err) {
            this.localModelsInstalled = false;
        }
    }
    /** 只对 03 transport 异步预热本地 Qwen；01/02 视觉角色与 04/05 永不调用；失败不抛出，不影响任务定时器。 */
    private prewarmLocalModels(role: string): void {
        if (!this.localModelsInstalled || this.disposed || role !== 'transport') {
            return;
        }
        prewarmLocalAdvisor(this.advisor, role as NodeRole).catch((err: Error): void => {
            // 预热只是把 load 移出 2500ms 请求计时；失败由 RoleAdvisor 的 load 失败路径安全兜底规则。
        });
    }
    /** 作废在飞视觉结果并尽力中止 HTTP；换角色/替换状态/销毁时调用，不能影响任务主流程。 */
    private cancelVisionWork(): void {
        this.visionSeq = this.visionSeq + 1;
        try {
            this.visionClient.cancelActive();
        }
        catch (err) {
            // 视觉旁路异常不能阻断任务核心流程。
        }
    }
    /** 重连前先作废旧请求；新 state 生成后再按新角色初始化。 */
    private cancelAdvisorForTeardown(): void {
        this.aiExpectedRequestId = '';
        this.aiMilestoneRequested = false;
        this.aiResultRequested = false;
        this.aiResetting = true;
        try {
            this.advisor.cancelAll();
        }
        catch (err) {
            // AI 旁路异常不能阻断核心断连/换配置
        }
        this.aiResetting = false;
    }
    /** 非阻塞提交一次里程碑请求；入参只来自当前仿真遥测。 */
    private requestAdvisor(trigger: AdvisorTrigger): void {
        const role: NodeRole = this.state.config.role as NodeRole;
        if (this.disposed || this.aiResetting || !this.isAdvisorCapable(role)) {
            return;
        }
        const input: AdvisorRequestInput = {
            role: role,
            missionId: this.state.missionId,
            taskId: this.state.taskId,
            trigger: trigger,
            progress: this.state.progress,
            battery: this.state.battery,
            position: { x: this.state.position.x, y: this.state.position.y },
            targetPosition: { x: this.state.targetPosition.x, y: this.state.targetPosition.y }
        };
        this.aiAwaitingDispatch = true;
        try {
            this.advisor.request(input);
        }
        catch (err) {
            // 门面自身已兜底；终端再兜一层，只记日志，核心进度/定时器/上报不受影响。
            const error: Error = err as Error;
            this.addLog('[AI] 研判旁路异常（不影响任务）：' + errorText(error));
        }
        finally {
            this.aiAwaitingDispatch = false;
        }
    }
    private requestAdvisorAtStart(): void {
        const role: string = this.state.config.role;
        if (role === 'search') {
            this.requestAdvisor('search_candidate');
        }
        else if (role === 'transport') {
            this.requestAdvisor('delivery_order');
        }
        // scout 等烟热证据首次达到评估点（>=45%，本模拟步进首次为 50%）才请求，避免开局伪造火情。
    }
    private requestAdvisorAtStep(progress: number, src: TaskSource): void {
        const role: string = this.state.config.role;
        if (role === 'search' && progress >= 50 && !this.aiMilestoneRequested) {
            this.aiMilestoneRequested = true;
            this.requestAdvisor('search_candidate');
        }
        else if (role === 'scout' && progress >= 45 && !this.aiMilestoneRequested) {
            this.aiMilestoneRequested = true;
            this.requestAdvisor('fire_observation');
        }
        else if (role === 'transport' && progress >= 100 && !this.aiResultRequested && src === 'pc') {
            // 只有指挥中心正式派单并回传的完成结果才研判交付成功；Want 预执行完成仍等 PC 认领。
            this.aiResultRequested = true;
            this.requestAdvisor('delivery_result');
        }
    }
    /** 固定翼只把纯函数给出的归一化轨道采样点写入遥测；01–03 的插值路径不变。 */
    private refreshFixedWingPosition(): void {
        const role: string = this.state.config.role;
        if (role !== 'relay' && role !== 'coordinate') {
            return;
        }
        const position: PointLike = { x: this.state.position.x, y: this.state.position.y };
        const target: PointLike = { x: this.state.targetPosition.x, y: this.state.targetPosition.y };
        const view: FlightMotionView = describeFlight(role, this.state.status, this.state.progress, position, target);
        this.state.position = { x: view.position.x, y: view.position.y };
    }
    // ------------------------------------------------------------------
    // 生命周期
    // ------------------------------------------------------------------
    /** 绑定 UIAbility 上下文、开始心跳并异步加载持久化配置。只生效一次。 */
    attach(context: common.UIAbilityContext): void {
        if (this.attached) {
            return;
        }
        this.attached = true;
        this.disposed = false;
        this.context = context;
        this.startHeartbeat();
        this.bootstrap().catch((err: Error): void => {
            this.addLog('[启动] 初始化失败：' + errorText(err));
            this.notify();
        });
    }
    private async bootstrap(): Promise<void> {
        const ctx: common.UIAbilityContext | undefined = this.context;
        let loaded: NodeConfig = createDefaultConfig();
        if (ctx !== undefined) {
            try {
                loaded = await configStore.loadConfig(ctx);
            }
            catch (err) {
                loaded = createDefaultConfig();
            }
        }
        if (this.userTouchedConfig || this.disposed) {
            return;
        }
        this.replaceWith(createInitialState(loaded));
        this.resetAdvisorForRole(loaded.role);
        this.addLog('[配置] 加载节点配置：' + loaded.displayName + ' / ' + loaded.nodeId + ' / ' + loaded.deviceName +
            '，指挥中心 ' + loaded.serverHost + '（' + transportLabel(loaded.transportMode) + '）');
        this.notify();
        this.connectCurrent();
    }
    /** 释放定时器、断开连接、清空调度。退出进程前调用。 */
    dispose(): void {
        this.disposed = true;
        this.runSeq++;
        this.stopStepTimer();
        this.stopHeartbeat();
        this.cancelVisionWork();
        this.suspending = true;
        try {
            this.socket.disconnect();
        }
        catch (err) {
            // 退出阶段不再抛出
        }
        this.suspending = false;
        this.source = 'none';
        this.eventSent = false;
        // 先作废旧请求，再按当前角色清回待命展示；dispose 后 listener 不会再发布任何结果。
        this.resetAdvisorForRole(this.state.config.role);
    }
    // ------------------------------------------------------------------
    // M3 回调注册
    // ------------------------------------------------------------------
    private registerSocketCallbacks(): void {
        this.socket.onConnectionChange((connected: boolean, info: string): void => {
            this.handleConnectionChange(connected, info);
        });
        this.socket.onCommand((cmd: CommandMessage): void => {
            this.handleCommand(cmd);
        });
        this.socket.onReset((msg: ResetMessage): void => {
            this.handleReset(msg);
        });
        this.socket.onFleetSummary((summary: FleetSummaryMessage): void => {
            this.handleFleetSummary(summary);
        });
    }
    private registerRelayCallbacks(): void {
        this.relay.onPeersChange((peers: Array<PeerInfo>): void => {
            this.peers = copyPeerList(peers);
            this.notifyPeers();
        });
        this.relay.onNotice((message: string): void => {
            if (this.disposed) {
                return;
            }
            this.addLog('[分布式] ' + message);
            this.notify();
        });
        this.relay.onRescueCardReceived((card: RescueHandoffCard): void => {
            this.handleRescueCard(card);
        });
    }
    // ------------------------------------------------------------------
    // 连接 / 配置
    // ------------------------------------------------------------------
    private transportOf(config: NodeConfig): TransportMode {
        return config.transportMode === 'http' ? 'http' : 'ws';
    }
    /** 停掉旧任务计时器和旧 socket；期间旧连接同步回调被屏蔽 */
    private teardownConnection(): void {
        this.runSeq++;
        this.stopStepTimer();
        this.source = 'none';
        this.eventSent = false;
        this.cancelAdvisorForTeardown();
        this.suspending = true;
        try {
            this.socket.disconnect();
        }
        catch (err) {
            // 旧连接清理失败不阻止新配置生效
        }
        this.suspending = false;
    }
    private replaceWith(next: DroneRuntimeState): void {
        this.cancelVisionWork();
        this.state = next;
    }
    private connectCurrent(): void {
        if (this.disposed) {
            return;
        }
        const cfg: NodeConfig = cloneNodeConfig(this.state.config);
        this.state.connected = false;
        this.state.connText = '正在连接指挥中心…';
        this.addLog('[链路] 正在连接指挥中心 ' + cfg.serverHost + '（' + transportLabel(cfg.transportMode) + '）…');
        this.notify();
        try {
            this.socket.connect(cfg);
        }
        catch (err) {
            const error: Error = err as Error;
            this.state.connected = false;
            this.state.connText = '未连接/重连中';
            this.addLog('[链路] 启动连接失败：' + errorText(error));
            this.notify();
        }
    }
    private handleConnectionChange(connected: boolean, info: string): void {
        if (this.suspending || this.disposed) {
            return;
        }
        const now: number = Date.now();
        this.state.connected = connected;
        if (connected) {
            this.state.connText = '已连指挥中心';
            this.addLogAt(now, '[链路] 已连接指挥中心' + (info.length > 0 ? '：' + info : ''));
            if (this.source === 'local') {
                // 单机自测只属于离线状态；指挥中心恢复后立即回到可受控的待命态
                this.resetInternal('指挥中心链路恢复，结束本机离线自测', 'mission_idle');
                this.notify();
                return;
            }
            this.socket.sendStatus(buildStatusMessage(this.state, now));
        }
        else {
            this.state.connText = '未连接/重连中';
            this.addLogAt(now, '[链路] 连接断开' + (info.length > 0 ? '：' + info : '') + '，等待自动重连');
        }
        this.notify();
    }
    /**
     * 切换节点角色：停旧任务/旧连接 → 新角色干净待命 → 立即连接并异步持久化。
     * 保持当前已保存的指挥中心地址与传输方式。
     */
    selectRole(nodeId: string): void {
        const preset: NodePreset | undefined = findNodePreset(nodeId);
        if (preset === undefined) {
            this.addLog('[配置] 未知节点角色：' + nodeId + '，已忽略');
            this.notify();
            return;
        }
        if (preset.nodeId === this.state.config.nodeId) {
            return;
        }
        this.userTouchedConfig = true;
        const old: NodeConfig = this.state.config;
        this.teardownConnection();
        const next: NodeConfig = {
            nodeId: preset.nodeId,
            role: preset.role,
            displayName: preset.displayName,
            deviceName: preset.deviceName,
            serverHost: old.serverHost,
            transportMode: this.transportOf(old)
        };
        this.replaceWith(createInitialState(next));
        this.resetAdvisorForRole(next.role);
        this.addLogAt(Date.now(), '[配置] 切换角色：' + old.nodeId + ' → ' + next.nodeId + ' ' + next.displayName +
            '，已停止旧任务与旧连接');
        this.notify();
        this.enqueueSave(next);
        this.connectCurrent();
    }
    /**
     * 校验并应用新的指挥中心地址/传输方式，随后重连。
     * 返回空串表示已开始重连；否则返回给界面显示的校验错误，状态不变。
     */
    saveAndReconnect(hostInput: string, mode: TransportMode): string {
        const invalid: string = validateServerHostInput(hostInput);
        if (invalid.length > 0) {
            this.addLog('[配置] 地址未保存：' + invalid);
            this.notify();
            return invalid;
        }
        const host: string = normalizeServerHostInput(hostInput);
        const old: NodeConfig = this.state.config;
        const next: NodeConfig = {
            nodeId: old.nodeId,
            role: old.role,
            displayName: old.displayName,
            deviceName: old.deviceName,
            serverHost: host,
            transportMode: mode === 'http' ? 'http' : 'ws'
        };
        this.userTouchedConfig = true;
        this.teardownConnection();
        this.replaceWith(createInitialState(next));
        this.resetAdvisorForRole(next.role);
        this.addLogAt(Date.now(), '[配置] 应用新配置：' + next.nodeId + ' @ ' + next.serverHost + '（' +
            transportLabel(next.transportMode) + '），旧任务与旧连接已停止');
        this.notify();
        this.enqueueSave(next);
        this.connectCurrent();
        return '';
    }
    private enqueueSave(config: NodeConfig): void {
        const snapshot: NodeConfig = cloneNodeConfig(config);
        const job: Promise<void> = this.saveTail.then((): Promise<void> => {
            return this.writeConfigSnapshot(snapshot);
        }).catch((err: Error): void => {
            this.handleSaveFailure(err);
        });
        this.saveTail = job;
    }
    private async writeConfigSnapshot(snapshot: NodeConfig): Promise<void> {
        const ctx: common.UIAbilityContext | undefined = this.context;
        if (ctx === undefined) {
            throw new Error('应用上下文尚未就绪，配置未写入本机');
        }
        await configStore.saveConfig(ctx, snapshot);
        this.addLogAt(Date.now(), '[配置] 已写入本机：' + snapshot.nodeId + ' @ ' + snapshot.serverHost + '（' +
            transportLabel(snapshot.transportMode) + '）');
        this.notify();
    }
    private handleSaveFailure(err: Error): void {
        this.addLogAt(Date.now(), '[配置] 保存失败：' + errorText(err) + '（本次连接仍使用界面上的新配置）');
        this.notify();
    }
    // ------------------------------------------------------------------
    // 定时器
    // ------------------------------------------------------------------
    private startHeartbeat(): void {
        if (this.heartbeatTimer !== -1) {
            return;
        }
        this.heartbeatTimer = setInterval((): void => {
            if (this.disposed || this.suspending) {
                return;
            }
            if (this.socket.isConnected()) {
                this.socket.sendStatus(buildStatusMessage(this.state, Date.now()));
            }
        }, 1500);
    }
    private stopHeartbeat(): void {
        if (this.heartbeatTimer !== -1) {
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = -1;
        }
    }
    private startStepTimer(): void {
        this.stopStepTimer();
        this.runSeq++;
        const seq: number = this.runSeq;
        this.stepTimer = setInterval((): void => {
            if (seq !== this.runSeq || this.disposed || this.suspending) {
                return;
            }
            this.onStep();
        }, 1000);
    }
    private stopStepTimer(): void {
        if (this.stepTimer !== -1) {
            clearInterval(this.stepTimer);
            this.stepTimer = -1;
        }
    }
    // ------------------------------------------------------------------
    // PC 指令 / 复位 / 汇总
    // ------------------------------------------------------------------
    private handleCommand(cmd: CommandMessage): void {
        if (this.suspending || this.disposed) {
            return;
        }
        if (cmd === undefined || cmd === null) {
            return;
        }
        if (cmd.target !== this.state.config.nodeId) {
            this.addLog('[指令] 忽略非本机指令：target=' + cmd.target + '，本机=' + this.state.config.nodeId);
            this.notify();
            return;
        }
        this.startTask(cmd);
    }
    private isDeliveryCommand(cmd: CommandMessage): boolean {
        return cmd.action === 'deliver' || cmd.action === 'transport';
    }
    /** 开始执行来自指挥中心（或由本机自测构造）的任务。 */
    startTask(cmd: CommandMessage): void {
        const cfg: NodeConfig = this.state.config;
        if (cmd.target !== cfg.nodeId) {
            this.addLog('[指令] 忽略非本机任务：target=' + cmd.target);
            this.notify();
            return;
        }
        const now: number = Date.now();
        // 已经由 PC 正式派发过的同一任务：不重跑
        if (this.source === 'pc' && this.state.taskId === cmd.taskId && this.state.missionId === cmd.missionId &&
            (this.state.status === 'executing' || this.state.status === 'completed')) {
            this.addLogAt(now, '[指令] 忽略重复派单：' + cmd.taskId);
            this.notify();
            return;
        }
        // 本地投送（Want 触发）已经在跑：PC 正式指令只接管身份，不重启进度
        if (this.source === 'want' && this.isDeliveryCommand(cmd)) {
            if (this.state.status === 'executing' || this.state.status === 'completed') {
                this.adoptWantTask(cmd, now);
                return;
            }
        }
        this.stopStepTimer();
        this.runSeq++;
        this.eventSent = false;
        this.source = 'pc';
        // 全新任务：取消并清空上一轮 AI 展示，核心字段仍由旧状态机唯一决定。
        this.resetAdvisorForRole(cfg.role);
        this.startPosition = clonePoint(this.state.position);
        const fallbackTarget: Point2D = { x: this.state.targetPosition.x, y: this.state.targetPosition.y };
        this.state.targetPosition = safePoint(cmd.targetPosition, fallbackTarget);
        this.state.missionId = cmd.missionId;
        this.state.taskId = cmd.taskId;
        this.state.taskName = cmd.taskName.length > 0 ? cmd.taskName : '未命名任务';
        this.state.progress = 0;
        this.state.status = 'executing';
        if (this.state.battery < 30) {
            this.state.battery = 100;
        }
        this.state.lastCommandText = '[PC 指令] ' + cmd.action + ' · ' + this.state.taskName;
        this.state.lastResultText = '';
        this.state.incomingRescueCard = undefined;
        this.addLogAt(now, '[指令] 收到 ' + cmd.action + ' 任务「' + this.state.taskName + '」，飞往 (' +
            this.state.targetPosition.x + ', ' + this.state.targetPosition.y + ')');
        if (cfg.role === 'relay' || cfg.role === 'coordinate') {
            this.startPosition = clonePoint(this.state.position);
        }
        this.refreshFixedWingPosition();
        this.startStepTimer();
        this.requestAdvisorAtStart();
        this.notify();
        if (this.socket.isConnected()) {
            this.socket.sendStatus(buildStatusMessage(this.state, now));
        }
    }
    private adoptWantTask(cmd: CommandMessage, now: number): void {
        const wasCompleted: boolean = this.state.status === 'completed';
        const fallbackTarget: Point2D = { x: this.state.targetPosition.x, y: this.state.targetPosition.y };
        this.state.missionId = cmd.missionId;
        this.state.taskId = cmd.taskId;
        this.state.taskName = cmd.taskName.length > 0 ? cmd.taskName : this.state.taskName;
        this.state.targetPosition = safePoint(cmd.targetPosition, fallbackTarget);
        this.state.lastCommandText = '[PC 指令] ' + cmd.action + ' · ' + this.state.taskName;
        this.source = 'pc';
        // 认领已执行/完成的 Want：不重发 delivery_order，只开启正式完成阶段的旁路。
        this.resetAdvisorForRole(this.state.config.role);
        if (wasCompleted) {
            const message: string = roleCompletionMessage(this.state.config.role);
            this.state.lastResultText = message;
            this.addLogAt(now, '[指令] 收到 PC 正式投送指令：本机已沿同一路线完成投送，复用当前结果并只上报一次 task_result');
            // 任务已完成，定时器早已停下；这里只补一次正式结果与状态
            const result: TaskResultMessage = buildTaskResultMessage(this.state.config.nodeId, this.state.missionId, this.state.taskId, this.state.config.role, now);
            this.socket.sendTaskResult(result);
            this.socket.sendStatus(buildStatusMessage(this.state, now));
        }
        else {
            this.addLogAt(now, '[指令] 收到 PC 正式投送指令：接管正在进行的本地救援任务，不重派、不重启、不重置进度');
            this.socket.sendStatus(buildStatusMessage(this.state, now));
        }
        if (wasCompleted && this.state.config.role === 'transport') {
            this.aiResultRequested = true;
            this.requestAdvisor('delivery_result');
        }
        this.notify();
    }
    private handleReset(msg: ResetMessage): void {
        if (this.suspending || this.disposed) {
            return;
        }
        const reason: string = msg.reason !== undefined && msg.reason !== null && msg.reason.length > 0 ? msg.reason : '指挥中心复位';
        const missionId: string = msg.missionId !== undefined && msg.missionId !== null && msg.missionId.length > 0
            ? msg.missionId : 'mission_idle';
        this.resetInternal(reason, missionId);
        this.notify();
    }
    /** 界面或 PC 都可调用的复位：停任务、清事件/横幅/汇总、回基地满电待命并上报 idle。 */
    resetToBase(reason: string, missionId: string = 'mission_idle'): void {
        const targetMission: string = missionId.length > 0 ? missionId : 'mission_idle';
        const displayReason: string = reason.length > 0 ? reason : '复位';
        this.resetInternal(displayReason, targetMission);
        this.notify();
    }
    private resetInternal(reason: string, missionId: string): void {
        const now: number = Date.now();
        this.stopStepTimer();
        this.runSeq++;
        this.source = 'none';
        this.eventSent = false;
        this.state.status = 'idle';
        this.state.progress = 0;
        this.state.battery = 100;
        this.state.position = { x: BASE_X, y: BASE_Y };
        this.state.targetPosition = { x: BASE_X, y: BASE_Y };
        this.state.missionId = missionId;
        this.state.taskId = '';
        this.state.taskName = '';
        this.state.signalQuality = 'normal';
        this.state.incomingRescueCard = undefined;
        this.state.fleetSummary = undefined;
        this.state.lastCommandText = '';
        this.state.lastResultText = '已复位：' + reason;
        // 核心状态已回待命后再清 AI 展示，确保取消通知不会把旧结论写回。
        this.resetAdvisorForRole(this.state.config.role);
        this.addLogAt(now, '[复位] ' + reason + '，已回到基地待命 (' + BASE_X + ', ' + BASE_Y + ')');
        if (this.socket.isConnected()) {
            this.socket.sendStatus(buildStatusMessage(this.state, now));
        }
    }
    private handleFleetSummary(summary: FleetSummaryMessage): void {
        if (this.suspending || this.disposed || summary === undefined || summary === null) {
            return;
        }
        const next: FleetSummaryMessage = copyFleetSummary(summary);
        const prev: FleetSummaryMessage | undefined = this.state.fleetSummary;
        const changed: boolean = prev === undefined || prev.onlineCount !== next.onlineCount ||
            prev.executingCount !== next.executingCount || prev.completedCount !== next.completedCount ||
            prev.personFound !== next.personFound || prev.fireDetected !== next.fireDetected ||
            prev.relayActive !== next.relayActive || prev.deliveryCompleted !== next.deliveryCompleted ||
            prev.aiSummary !== next.aiSummary;
        this.state.fleetSummary = next;
        if (changed) {
            this.addLog('[汇总] 全队态势更新：在线 ' + next.onlineCount + '，执行中 ' + next.executingCount +
                '，已完成 ' + next.completedCount);
        }
        this.notify();
    }
    // ------------------------------------------------------------------
    // 步进模拟
    // ------------------------------------------------------------------
    private onStep(): void {
        if (this.state.status !== 'executing') {
            this.stopStepTimer();
            return;
        }
        const now: number = Date.now();
        const src: TaskSource = this.source;
        const cfg: NodeConfig = this.state.config;
        const progress: number = nextProgress(this.state.progress);
        this.state.progress = progress;
        this.state.position = interpolatePosition(this.startPosition, this.state.targetPosition, progress);
        this.state.battery = nextBattery(this.state.battery);
        this.refreshFixedWingPosition();
        if (src === 'pc' || src === 'local') {
            const event: RoleEventResult | undefined = evaluateRoleEvent(cfg.nodeId, cfg.role, this.state.missionId, progress, this.eventSent, now);
            if (event !== undefined) {
                this.eventSent = true;
                if (event.type === 'relay_ready') {
                    this.state.signalQuality = 'strong';
                }
                if (src === 'pc') {
                    if (event.personFound !== undefined) {
                        this.socket.sendPersonFound(event.personFound);
                    }
                    else if (event.fireDetected !== undefined) {
                        this.socket.sendFireDetected(event.fireDetected);
                    }
                    else if (event.relayReady !== undefined) {
                        this.socket.sendRelayReady(event.relayReady);
                    }
                    this.addLogAt(now, '[事件] ' + event.logText + '，已上报指挥中心');
                }
                else {
                    this.addLogAt(now, '[自测] 模拟 ' + event.logText + '（仅本机，不上报）');
                }
            }
        }
        if (progress >= 100) {
            this.stopStepTimer();
            this.state.status = 'completed';
            this.refreshFixedWingPosition();
            const message: string = roleCompletionMessage(cfg.role);
            this.state.lastResultText = message;
            if (src === 'pc') {
                const result: TaskResultMessage = buildTaskResultMessage(cfg.nodeId, this.state.missionId, this.state.taskId, cfg.role, now);
                this.socket.sendTaskResult(result);
                this.addLogAt(now, '[完成] ' + message + '；已上报 task_result');
                this.socket.sendStatus(buildStatusMessage(this.state, now));
            }
            else if (src === 'want') {
                this.addLogAt(now, '[完成] ' + message + '；本地救援已完成，等待 PC 正式指令再回传结果');
                if (this.socket.isConnected()) {
                    this.socket.sendStatus(buildStatusMessage(this.state, now));
                }
            }
            else {
                this.addLogAt(now, '[自测完成] ' + message + '（本机自测，未上报指挥中心）');
            }
        }
        // 只在关键评估点触发；相同任务/阶段只请求一次，本地自测不冒称已完成正式投递。
        this.requestAdvisorAtStep(progress, src);
        this.notify();
    }
    // ------------------------------------------------------------------
    // 单机离线自测
    // ------------------------------------------------------------------
    /**
     * 离线单机自测：从基地满电起飞，0%→100% 每步 10%，只在本机模拟角色事件。
     * 已连接指挥中心时拒绝；正式任务或已接管的 PC 任务执行中时拒绝。
     * 返回 true 表示自测已开始。
     */
    simulateLocalRun(): boolean {
        if (this.disposed) {
            return false;
        }
        const now: number = Date.now();
        if (this.socket.isConnected() || this.state.connected) {
            this.addLogAt(now, '[自测] 已连接指挥中心，单机本地自测仅在离线时可用');
            this.notify();
            return false;
        }
        if (this.state.status === 'executing' && (this.source === 'pc' || this.source === 'want')) {
            this.addLogAt(now, '[自测] 正式任务正在执行，暂不能启动本地自测');
            this.notify();
            return false;
        }
        const cfg: NodeConfig = this.state.config;
        const plan: LocalTaskPlan = getLocalTaskPlan(cfg.role);
        this.stopStepTimer();
        this.runSeq++;
        this.eventSent = false;
        this.source = 'local';
        this.resetAdvisorForRole(cfg.role);
        this.startPosition = { x: BASE_X, y: BASE_Y };
        this.state.missionId = 'local_mission_' + now.toString();
        this.state.taskId = 'local_task_' + now.toString();
        this.state.taskName = plan.taskName;
        this.state.targetPosition = clonePoint(plan.targetPosition);
        this.state.position = { x: BASE_X, y: BASE_Y };
        this.state.progress = 0;
        this.state.battery = 100;
        this.state.status = 'executing';
        this.state.signalQuality = 'normal';
        this.state.incomingRescueCard = undefined;
        this.state.fleetSummary = undefined;
        this.state.lastCommandText = '[本机自测] ' + plan.taskName;
        this.state.lastResultText = '';
        if (cfg.role === 'relay' || cfg.role === 'coordinate') {
            this.startPosition = clonePoint(this.state.position);
        }
        this.refreshFixedWingPosition();
        this.addLogAt(now, '[自测] 开始离线单机自测「' + plan.taskName + '」，目标 (' + plan.targetPosition.x +
            ', ' + plan.targetPosition.y + ')，只在本机模拟、不上报指挥中心');
        this.startStepTimer();
        this.requestAdvisorAtStart();
        this.notify();
        return true;
    }
    // ------------------------------------------------------------------
    // 分布式发现 / 绑定 / 直推救援卡
    // ------------------------------------------------------------------
    startDiscovery(): void {
        if (this.disposed) {
            return;
        }
        try {
            this.relay.startDiscover();
        }
        catch (err) {
            const error: Error = err as Error;
            this.addLog('[分布式] 启动发现失败：' + errorText(error));
            this.notify();
        }
    }
    stopDiscovery(): void {
        try {
            this.relay.stopDiscover();
        }
        catch (err) {
            // 忽略停止发现时的异常
        }
    }
    async bindPeer(deviceId: string): Promise<boolean> {
        if (this.disposed || deviceId.length === 0) {
            return false;
        }
        try {
            await this.relay.bindPeer(deviceId);
            return true;
        }
        catch (err) {
            // M3 bindPeer 失败时已经通过 onNotice 给出原因，这里不重复记日志
            return false;
        }
    }
    /**
     * drone_01 专属：把救援交接卡经 DistributedRelay 直推给已绑定的节点（drone_03）。
     * 必须先在本轮任务中发现被困人员（进度达到 60%）；没有绑定节点时给出日志提示并返回 false。
     */
    async pushRescueCardToBound(): Promise<boolean> {
        const cfg: NodeConfig = this.state.config;
        if (this.disposed || cfg.role !== 'search') {
            return false;
        }
        const now: number = Date.now();
        if (!this.eventSent) {
            this.addLogAt(now, '[分布式] 尚未发现被困人员：本轮搜索进度达到 60% 后才可直推救援卡');
            this.notify();
            return false;
        }
        const bound: Array<PeerInfo> = [];
        for (let i = 0; i < this.peers.length; i++) {
            if (this.peers[i].bound) {
                bound.push(this.peers[i]);
            }
        }
        if (bound.length === 0) {
            this.addLogAt(now, '[分布式] 未发送：尚未绑定目标节点，请先展开「发现 / 绑定」搜索并绑定 drone_03');
            this.notify();
            return false;
        }
        // 有多个已绑定设备时优先选名称里带 03 的物资机
        let target: PeerInfo = bound[0];
        for (let i = 0; i < bound.length; i++) {
            if (bound[i].deviceName.indexOf('03') >= 0 || bound[i].deviceName.indexOf('物资') >= 0) {
                target = bound[i];
                break;
            }
        }
        const targetId: string = target.networkId.length > 0 ? target.networkId : target.deviceId;
        if (targetId.length === 0) {
            this.addLogAt(now, '[分布式] 未发送：绑定节点 ' + target.deviceName + ' 缺少有效的设备标识');
            this.notify();
            return false;
        }
        const card: RescueHandoffCard = {
            handoffType: RESCUE_HANDOFF_TYPE,
            fromNodeId: cfg.nodeId,
            toNodeId: 'drone_03',
            zone: 'A',
            position: { x: PERSON_X, y: PERSON_Y },
            peopleCount: 1,
            note: 'A 区发现被困人员，请立即准备物资投送',
            timestamp: now
        };
        let ok: boolean = false;
        try {
            ok = await this.relay.sendRescueCard(targetId, card);
        }
        catch (err) {
            ok = false;
        }
        this.addLogAt(Date.now(), ok
            ? '[分布式] 救援卡已直推至 ' + target.deviceName + '（networkId=' + targetId + '）'
            : '[分布式] 救援卡直推失败：目标节点 ' + target.deviceName + ' 当前不可达');
        this.notify();
        return ok;
    }
    // ------------------------------------------------------------------
    // 接收 OpenHarmony 分布式直推的救援卡（Want）
    // ------------------------------------------------------------------
    private handleRescueCard(card: RescueHandoffCard): void {
        if (this.suspending || this.disposed || card === undefined || card === null) {
            return;
        }
        const now: number = Date.now();
        const cfg: NodeConfig = this.state.config;
        if (card.toNodeId !== cfg.nodeId) {
            this.addLogAt(now, '[分布式] 收到发往 ' + card.toNodeId + ' 的救援卡，本机是 ' + cfg.nodeId + '，已忽略');
            this.notify();
            return;
        }
        this.state.incomingRescueCard = copyRescueCard(card);
        this.addLogAt(now, '[分布式] 收到 ' + card.fromNodeId + ' 直推的救援卡：' + card.zone + ' 区 (' +
            card.position.x + ', ' + card.position.y + ') · ' + card.note);
        if (cfg.role !== 'transport') {
            this.addLogAt(now, '[分布式] 本机不是物资投送机，仅显示提示，不启动投送');
            this.notify();
            return;
        }
        if (this.source === 'pc' || this.source === 'local') {
            this.addLogAt(now, '[分布式] 本机已有正式投送任务，救援卡只作提示，不重启、不另派');
        }
        else if (this.source === 'want') {
            this.addLogAt(now, '[分布式] 本机已在对同一救援卡执行本地投送，忽略重复触发');
        }
        else {
            this.startWantTask(card, now);
        }
        this.notify();
    }
    /** 没有 PC 正式指令时，drone_03 被 Want 救援卡唤起：从基地起飞前往卡上坐标，结果只留本机等 PC 认领。 */
    private startWantTask(card: RescueHandoffCard, now: number): void {
        const fallback: Point2D = { x: PERSON_X, y: PERSON_Y };
        const target: Point2D = safePoint(card.position, fallback);
        this.stopStepTimer();
        this.runSeq++;
        this.eventSent = false;
        this.source = 'want';
        this.resetAdvisorForRole(this.state.config.role);
        this.startPosition = { x: BASE_X, y: BASE_Y };
        const haveMission: boolean = this.state.missionId.length > 0 && this.state.missionId !== 'mission_idle';
        this.state.missionId = haveMission ? this.state.missionId : 'mission_want_' + now.toString();
        this.state.taskId = 'want_' + now.toString();
        this.state.taskName = '跨设备救援 · 紧急物资投送';
        this.state.status = 'executing';
        this.state.progress = 0;
        this.state.battery = 100;
        this.state.position = { x: BASE_X, y: BASE_Y };
        this.state.targetPosition = target;
        this.state.signalQuality = 'normal';
        this.state.lastCommandText = '[Want 救援卡] 来自 ' + card.fromNodeId + ' → ' + card.zone + ' 区 (' +
            target.x + ', ' + target.y + ')';
        this.state.lastResultText = '';
        this.addLogAt(now, '[分布式] 救援卡唤起本地投送：无需 PC 指令，立即飞往 (' + target.x + ', ' + target.y +
            ')，结果暂存本机');
        this.startStepTimer();
        this.requestAdvisorAtStart();
    }
}
/** 全进程唯一的 M3 通信底座实例与任务模拟器实例 */
export const rescueSocket: RescueSocket = new RescueSocket();
export const distributedRelay: DistributedRelay = new DistributedRelay();
export const taskSimulator: TaskSimulator = new TaskSimulator(rescueSocket, distributedRelay);
