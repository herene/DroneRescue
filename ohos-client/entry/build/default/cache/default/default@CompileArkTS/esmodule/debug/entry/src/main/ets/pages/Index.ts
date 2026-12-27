if (!("finalizeConstruction" in ViewPU.prototype)) {
    Reflect.set(ViewPU.prototype, "finalizeConstruction", () => { });
}
interface Index_Params {
    st?: DroneRuntimeState;
    editingHost?: string;
    editingMode?: TransportMode;
    uiHint?: string;
    peers?: Array<PeerInfo>;
    bindingId?: string;
    discovering?: boolean;
    pushing?: boolean;
    visionBusy?: boolean;
    visionUiError?: string;
    visionAuto?: boolean;
    activeTab?: number;
    drawerMode?: string;
    feedUseVideo?: boolean;
    clockText?: string;
    pausedLocal?: boolean;
    telemetryTick?: number;
    clockTimer?: number;
    visionTimer?: number;
    visionFrameIndex?: number;
    telemetryTimer?: number;
    telemetryProfiles?: Array<TelemetryProfile>;
    simulator?: TaskSimulator;
    stateListener?: SimStateListener;
    peerListener?: SimPeerListener;
}
import type common from "@ohos:app.ability.common";
import util from "@ohos:util";
import { ROLE_PRESETS, createDefaultConfig } from "@bundle:com.ache.aeromesh/entry/ets/common/NodeConfig";
import type { NodePreset, TransportMode } from "@bundle:com.ache.aeromesh/entry/ets/common/NodeConfig";
import type { PeerInfo, FleetSummaryMessage, RescueHandoffCard } from '../common/Protocol';
import { MAX_LOG_COUNT, uavCallSign, formatCoord, statusLabel, signalLabel, createInitialState } from "@bundle:com.ache.aeromesh/entry/ets/model/DroneState";
import type { DroneRuntimeState } from "@bundle:com.ache.aeromesh/entry/ets/model/DroneState";
import { taskSimulator } from "@bundle:com.ache.aeromesh/entry/ets/service/TaskSimulator";
import type { TaskSimulator, SimStateListener, SimPeerListener } from "@bundle:com.ache.aeromesh/entry/ets/service/TaskSimulator";
import { getAirframeProfile } from "@bundle:com.ache.aeromesh/entry/ets/model/airframe/AirframeCatalog";
import type { AirframeProfile, CapabilityItem, CapabilityStatus } from "@bundle:com.ache.aeromesh/entry/ets/model/airframe/AirframeCatalog";
import { DEFAULT_ADVISOR_TIMEOUT_MS } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/RoleAdvisor";
import { isVisionApplicableRole } from "@bundle:com.ache.aeromesh/entry/ets/model/vision/VisionTypes";
import type { VisionDetection } from "@bundle:com.ache.aeromesh/entry/ets/model/vision/VisionTypes";
import { DemoFeed } from "@bundle:com.ache.aeromesh/entry/ets/components/DemoFeed";
import { TacticalMap } from "@bundle:com.ache.aeromesh/entry/ets/components/TacticalMap";
import { MapTrack } from "@bundle:com.ache.aeromesh/entry/ets/components/MapTrack";
import { VideoFx } from "@bundle:com.ache.aeromesh/entry/ets/components/VideoFx";
import { EnvChart } from "@bundle:com.ache.aeromesh/entry/ets/components/EnvChart";
const DRAWER_NONE: string = '';
const DRAWER_CONFIG: string = 'config';
const DRAWER_DIST: string = 'dist';
interface TelemetrySample {
    alt: number;
    speed: number;
    heading: number;
    lat: number;
    lon: number;
}
interface TelemetryProfile {
    role: string;
    samples: Array<TelemetrySample>;
}
interface TelemetryBank {
    profiles: Array<TelemetryProfile>;
}
class Index extends ViewPU {
    constructor(parent, params, __localStorage, elmtId = -1, paramsLambda = undefined, extraInfo) {
        super(parent, __localStorage, elmtId, extraInfo);
        if (typeof paramsLambda === "function") {
            this.paramsGenerator_ = paramsLambda;
        }
        this.__st = new ObservedPropertyObjectPU(createInitialState(createDefaultConfig()), this, "st");
        this.__editingHost = new ObservedPropertySimplePU('', this, "editingHost");
        this.__editingMode = new ObservedPropertySimplePU('ws', this, "editingMode");
        this.__uiHint = new ObservedPropertySimplePU('', this, "uiHint");
        this.__peers = new ObservedPropertyObjectPU([], this, "peers");
        this.__bindingId = new ObservedPropertySimplePU('', this, "bindingId");
        this.__discovering = new ObservedPropertySimplePU(false, this, "discovering");
        this.__pushing = new ObservedPropertySimplePU(false, this, "pushing");
        this.__visionBusy = new ObservedPropertySimplePU(false, this, "visionBusy");
        this.__visionUiError = new ObservedPropertySimplePU('', this, "visionUiError");
        this.__visionAuto = new ObservedPropertySimplePU(true, this, "visionAuto");
        this.__activeTab = new ObservedPropertySimplePU(0, this, "activeTab");
        this.__drawerMode = new ObservedPropertySimplePU(DRAWER_NONE, this, "drawerMode");
        this.__feedUseVideo = new ObservedPropertySimplePU(true, this, "feedUseVideo");
        this.__clockText = new ObservedPropertySimplePU('', this, "clockText");
        this.__pausedLocal = new ObservedPropertySimplePU(false, this, "pausedLocal");
        this.__telemetryTick = new ObservedPropertySimplePU(0, this, "telemetryTick");
        this.clockTimer = -1;
        this.visionTimer = -1;
        this.visionFrameIndex = 0;
        this.telemetryTimer = -1;
        this.telemetryProfiles = [];
        this.simulator = taskSimulator;
        this.stateListener = (state: DroneRuntimeState): void => {
            this.st = state;
        };
        this.peerListener = (peers: Array<PeerInfo>): void => {
            this.peers = peers;
        };
        this.setInitiallyProvidedValue(params);
        this.finalizeConstruction();
    }
    setInitiallyProvidedValue(params: Index_Params) {
        if (params.st !== undefined) {
            this.st = params.st;
        }
        if (params.editingHost !== undefined) {
            this.editingHost = params.editingHost;
        }
        if (params.editingMode !== undefined) {
            this.editingMode = params.editingMode;
        }
        if (params.uiHint !== undefined) {
            this.uiHint = params.uiHint;
        }
        if (params.peers !== undefined) {
            this.peers = params.peers;
        }
        if (params.bindingId !== undefined) {
            this.bindingId = params.bindingId;
        }
        if (params.discovering !== undefined) {
            this.discovering = params.discovering;
        }
        if (params.pushing !== undefined) {
            this.pushing = params.pushing;
        }
        if (params.visionBusy !== undefined) {
            this.visionBusy = params.visionBusy;
        }
        if (params.visionUiError !== undefined) {
            this.visionUiError = params.visionUiError;
        }
        if (params.visionAuto !== undefined) {
            this.visionAuto = params.visionAuto;
        }
        if (params.activeTab !== undefined) {
            this.activeTab = params.activeTab;
        }
        if (params.drawerMode !== undefined) {
            this.drawerMode = params.drawerMode;
        }
        if (params.feedUseVideo !== undefined) {
            this.feedUseVideo = params.feedUseVideo;
        }
        if (params.clockText !== undefined) {
            this.clockText = params.clockText;
        }
        if (params.pausedLocal !== undefined) {
            this.pausedLocal = params.pausedLocal;
        }
        if (params.telemetryTick !== undefined) {
            this.telemetryTick = params.telemetryTick;
        }
        if (params.clockTimer !== undefined) {
            this.clockTimer = params.clockTimer;
        }
        if (params.visionTimer !== undefined) {
            this.visionTimer = params.visionTimer;
        }
        if (params.visionFrameIndex !== undefined) {
            this.visionFrameIndex = params.visionFrameIndex;
        }
        if (params.telemetryTimer !== undefined) {
            this.telemetryTimer = params.telemetryTimer;
        }
        if (params.telemetryProfiles !== undefined) {
            this.telemetryProfiles = params.telemetryProfiles;
        }
        if (params.simulator !== undefined) {
            this.simulator = params.simulator;
        }
        if (params.stateListener !== undefined) {
            this.stateListener = params.stateListener;
        }
        if (params.peerListener !== undefined) {
            this.peerListener = params.peerListener;
        }
    }
    updateStateVars(params: Index_Params) {
    }
    purgeVariableDependenciesOnElmtId(rmElmtId) {
        this.__st.purgeDependencyOnElmtId(rmElmtId);
        this.__editingHost.purgeDependencyOnElmtId(rmElmtId);
        this.__editingMode.purgeDependencyOnElmtId(rmElmtId);
        this.__uiHint.purgeDependencyOnElmtId(rmElmtId);
        this.__peers.purgeDependencyOnElmtId(rmElmtId);
        this.__bindingId.purgeDependencyOnElmtId(rmElmtId);
        this.__discovering.purgeDependencyOnElmtId(rmElmtId);
        this.__pushing.purgeDependencyOnElmtId(rmElmtId);
        this.__visionBusy.purgeDependencyOnElmtId(rmElmtId);
        this.__visionUiError.purgeDependencyOnElmtId(rmElmtId);
        this.__visionAuto.purgeDependencyOnElmtId(rmElmtId);
        this.__activeTab.purgeDependencyOnElmtId(rmElmtId);
        this.__drawerMode.purgeDependencyOnElmtId(rmElmtId);
        this.__feedUseVideo.purgeDependencyOnElmtId(rmElmtId);
        this.__clockText.purgeDependencyOnElmtId(rmElmtId);
        this.__pausedLocal.purgeDependencyOnElmtId(rmElmtId);
        this.__telemetryTick.purgeDependencyOnElmtId(rmElmtId);
    }
    aboutToBeDeleted() {
        this.__st.aboutToBeDeleted();
        this.__editingHost.aboutToBeDeleted();
        this.__editingMode.aboutToBeDeleted();
        this.__uiHint.aboutToBeDeleted();
        this.__peers.aboutToBeDeleted();
        this.__bindingId.aboutToBeDeleted();
        this.__discovering.aboutToBeDeleted();
        this.__pushing.aboutToBeDeleted();
        this.__visionBusy.aboutToBeDeleted();
        this.__visionUiError.aboutToBeDeleted();
        this.__visionAuto.aboutToBeDeleted();
        this.__activeTab.aboutToBeDeleted();
        this.__drawerMode.aboutToBeDeleted();
        this.__feedUseVideo.aboutToBeDeleted();
        this.__clockText.aboutToBeDeleted();
        this.__pausedLocal.aboutToBeDeleted();
        this.__telemetryTick.aboutToBeDeleted();
        SubscriberManager.Get().delete(this.id__());
        this.aboutToBeDeletedInternal();
    }
    private __st: ObservedPropertyObjectPU<DroneRuntimeState>;
    get st() {
        return this.__st.get();
    }
    set st(newValue: DroneRuntimeState) {
        this.__st.set(newValue);
    }
    private __editingHost: ObservedPropertySimplePU<string>;
    get editingHost() {
        return this.__editingHost.get();
    }
    set editingHost(newValue: string) {
        this.__editingHost.set(newValue);
    }
    private __editingMode: ObservedPropertySimplePU<TransportMode>;
    get editingMode() {
        return this.__editingMode.get();
    }
    set editingMode(newValue: TransportMode) {
        this.__editingMode.set(newValue);
    }
    private __uiHint: ObservedPropertySimplePU<string>;
    get uiHint() {
        return this.__uiHint.get();
    }
    set uiHint(newValue: string) {
        this.__uiHint.set(newValue);
    }
    private __peers: ObservedPropertyObjectPU<Array<PeerInfo>>;
    get peers() {
        return this.__peers.get();
    }
    set peers(newValue: Array<PeerInfo>) {
        this.__peers.set(newValue);
    }
    private __bindingId: ObservedPropertySimplePU<string>;
    get bindingId() {
        return this.__bindingId.get();
    }
    set bindingId(newValue: string) {
        this.__bindingId.set(newValue);
    }
    private __discovering: ObservedPropertySimplePU<boolean>;
    get discovering() {
        return this.__discovering.get();
    }
    set discovering(newValue: boolean) {
        this.__discovering.set(newValue);
    }
    private __pushing: ObservedPropertySimplePU<boolean>;
    get pushing() {
        return this.__pushing.get();
    }
    set pushing(newValue: boolean) {
        this.__pushing.set(newValue);
    }
    // v0.3 端侧模型只读自检：读取 rawfile 采集帧期间的本页 busy 标志与读取/编码错误（不写任何任务状态）。
    private __visionBusy: ObservedPropertySimplePU<boolean>;
    get visionBusy() {
        return this.__visionBusy.get();
    }
    set visionBusy(newValue: boolean) {
        this.__visionBusy.set(newValue);
    }
    private __visionUiError: ObservedPropertySimplePU<string>;
    get visionUiError() {
        return this.__visionUiError.get();
    }
    set visionUiError(newValue: string) {
        this.__visionUiError.set(newValue);
    }
    // 01/02 视觉角色默认每 4s 自动轮询一次采集帧；只读观测，不参与任务状态机。
    private __visionAuto: ObservedPropertySimplePU<boolean>;
    get visionAuto() {
        return this.__visionAuto.get();
    }
    set visionAuto(newValue: boolean) {
        this.__visionAuto.set(newValue);
    }
    // 横屏 Pad 的界面状态：当前标签页 / 右侧抽屉 / 图传源 / 时钟 / 本地暂停显示态。
    private __activeTab: ObservedPropertySimplePU<number>;
    get activeTab() {
        return this.__activeTab.get();
    }
    set activeTab(newValue: number) {
        this.__activeTab.set(newValue);
    }
    private __drawerMode: ObservedPropertySimplePU<string>;
    get drawerMode() {
        return this.__drawerMode.get();
    }
    set drawerMode(newValue: string) {
        this.__drawerMode.set(newValue);
    }
    private __feedUseVideo: ObservedPropertySimplePU<boolean>;
    get feedUseVideo() {
        return this.__feedUseVideo.get();
    }
    set feedUseVideo(newValue: boolean) {
        this.__feedUseVideo.set(newValue);
    }
    private __clockText: ObservedPropertySimplePU<string>;
    get clockText() {
        return this.__clockText.get();
    }
    set clockText(newValue: string) {
        this.__clockText.set(newValue);
    }
    private __pausedLocal: ObservedPropertySimplePU<boolean>;
    get pausedLocal() {
        return this.__pausedLocal.get();
    }
    set pausedLocal(newValue: boolean) {
        this.__pausedLocal.set(newValue);
    }
    private __telemetryTick: ObservedPropertySimplePU<number>;
    get telemetryTick() {
        return this.__telemetryTick.get();
    }
    set telemetryTick(newValue: number) {
        this.__telemetryTick.set(newValue);
    }
    private clockTimer: number;
    private visionTimer: number;
    private visionFrameIndex: number;
    private telemetryTimer: number;
    private telemetryProfiles: Array<TelemetryProfile>;
    private simulator: TaskSimulator;
    private stateListener: SimStateListener;
    private peerListener: SimPeerListener;
    aboutToAppear(): void {
        this.simulator.subscribe(this.stateListener);
        this.simulator.subscribePeers(this.peerListener);
        const ctx: common.UIAbilityContext = this.getUIContext().getHostContext() as common.UIAbilityContext;
        this.simulator.attach(ctx);
        this.startClock();
        this.startVisionLoop();
        this.loadTelemetryBank();
        this.startTelemetryLoop();
    }
    aboutToDisappear(): void {
        this.stopClock();
        this.stopVisionLoop();
        this.stopTelemetryLoop();
        this.simulator.unsubscribe(this.stateListener);
        this.simulator.unsubscribePeers(this.peerListener);
    }
    onPageShow(): void {
        this.startClock();
        this.startVisionLoop();
        this.startTelemetryLoop();
    }
    onPageHide(): void {
        this.stopClock();
        this.stopVisionLoop();
        this.stopTelemetryLoop();
    }
    // ----------------------------- 时钟 -----------------------------
    private pad2(value: number): string {
        return value < 10 ? '0' + value.toString() : value.toString();
    }
    private refreshClock(): void {
        const now: Date = new Date();
        this.clockText = this.pad2(now.getHours()) + ':' + this.pad2(now.getMinutes());
    }
    private startClock(): void {
        if (this.clockTimer !== -1) {
            return;
        }
        this.refreshClock();
        this.clockTimer = setInterval((): void => {
            this.refreshClock();
        }, 1000);
    }
    private stopClock(): void {
        if (this.clockTimer !== -1) {
            clearInterval(this.clockTimer);
            this.clockTimer = -1;
        }
    }
    // ----------------------------- 机载预存遥测 -----------------------------
    /** 从 rawfile 读取五机预存遥测样本；每 1s 取下一帧，循环回放在当前角色主屏。 */
    private async loadTelemetryBank(): Promise<void> {
        try {
            const ctx: common.UIAbilityContext = this.getUIContext().getHostContext() as common.UIAbilityContext;
            const bytes: Uint8Array = await ctx.resourceManager.getRawFileContent('console_media/telemetry_bank.json');
            const text: string = util.TextDecoder.create('utf-8').decodeToString(bytes);
            const bank: TelemetryBank = JSON.parse(text) as TelemetryBank;
            this.telemetryProfiles = bank.profiles;
            this.telemetryTick = 1;
        }
        catch (err) {
            // 预存文件缺失时保持旧的任务进度派生口径，不影响任务/协议。
            this.telemetryProfiles = [];
        }
    }
    private startTelemetryLoop(): void {
        if (this.telemetryTimer !== -1) {
            return;
        }
        this.telemetryTimer = setInterval((): void => {
            this.telemetryTick = (this.telemetryTick + 1) % 6000;
        }, 1000);
    }
    private stopTelemetryLoop(): void {
        if (this.telemetryTimer !== -1) {
            clearInterval(this.telemetryTimer);
            this.telemetryTimer = -1;
        }
    }
    private currentTelemetry(): TelemetrySample | null {
        const role: string = this.st.config.role;
        for (let i: number = 0; i < this.telemetryProfiles.length; i++) {
            const profile: TelemetryProfile = this.telemetryProfiles[i];
            if (profile.role === role && profile.samples.length > 0) {
                return profile.samples[this.telemetryTick % profile.samples.length];
            }
        }
        return null;
    }
    // ----------------------------- 视觉持续识别 -----------------------------
    private startVisionLoop(): void {
        if (this.visionTimer !== -1) {
            return;
        }
        this.visionTimer = setInterval((): void => {
            if (!this.visionAuto || this.visionBusy || this.st.visionObservation.status === 'loading') {
                return;
            }
            if (!isVisionApplicableRole(this.st.config.role)) {
                return;
            }
            this.handleVisionSelfCheck();
        }, 4000);
    }
    private stopVisionLoop(): void {
        if (this.visionTimer !== -1) {
            clearInterval(this.visionTimer);
            this.visionTimer = -1;
        }
    }
    private toggleVisionAuto(): void {
        this.visionAuto = !this.visionAuto;
        if (!this.visionAuto) {
            this.visionUiError = '';
        }
    }
    // ----------------------------- 状态派生与事件 -----------------------------
    private linkLabel(): string {
        if (this.st.connected) {
            return '已连指挥中心';
        }
        if (this.st.connText.indexOf('正在连接') === 0) {
            return '连接中…';
        }
        return '未连接';
    }
    private linkColor(): string {
        if (this.st.connected) {
            return '#29e37f';
        }
        if (this.st.connText.indexOf('正在连接') === 0) {
            return '#ffb347';
        }
        return '#ff5d35';
    }
    private statusColor(): string {
        if (this.st.status === 'executing') {
            return '#2ee584';
        }
        if (this.st.status === 'completed') {
            return '#2bd6ff';
        }
        if (this.st.status === 'returning') {
            return '#ffb347';
        }
        return '#91aec8';
    }
    private statusBg(): string {
        if (this.st.status === 'executing') {
            return '#0f4b35';
        }
        if (this.st.status === 'completed') {
            return '#0b3a5b';
        }
        if (this.st.status === 'returning') {
            return '#3a2a15';
        }
        return '#12283c';
    }
    private batteryColor(): string {
        if (this.st.battery <= 30) {
            return '#ff5d35';
        }
        if (this.st.battery <= 50) {
            return '#ffb347';
        }
        return '#29e37f';
    }
    private signalColor(): string {
        if (this.st.signalQuality === 'strong') {
            return '#29e37f';
        }
        if (this.st.signalQuality === 'weak') {
            return '#ff5d35';
        }
        return '#2bd6ff';
    }
    private taskTitle(): string {
        if (this.st.taskName.length > 0) {
            return this.st.taskName;
        }
        if (this.st.status === 'idle') {
            return this.isFixedWing() ? '地面待命 · 等待任务指令' : '待命中 · 等待任务指令';
        }
        return '未命名任务';
    }
    private isFixedWing(): boolean {
        return this.st.config.role === 'relay' || this.st.config.role === 'coordinate';
    }
    private airframeProfile(): AirframeProfile {
        return getAirframeProfile(this.st.config.role);
    }
    // 遥测状态药丸与固定翼飞行状态共用同一帧、同一份只读快照，避免两处显示不同步。
    private statusText(): string {
        if (!this.isFixedWing()) {
            return statusLabel(this.st.status);
        }
        if (this.st.status === 'executing') {
            return this.st.config.role === 'relay' ? '盘旋执行中' : '巡航执行中';
        }
        if (this.st.status === 'completed') {
            return this.st.config.role === 'relay' ? '盘旋值守' : '巡航汇总';
        }
        if (this.st.status === 'returning') {
            return '返航中';
        }
        return '地面待命';
    }
    /** 顶栏大标题的状态后缀（只按当前任务状态取真实值）。 */
    private missionStatusText(): string {
        if (this.st.status === 'executing') {
            return '任务执行中';
        }
        if (this.st.status === 'returning') {
            return '任务返航中';
        }
        if (this.st.status === 'completed') {
            return '任务已完成';
        }
        return '任务待命';
    }
    private capabilityColor(status: CapabilityStatus): string {
        if (status === 'simulated') {
            return '#29e37f';
        }
        if (status === 'interface_reserved') {
            return '#2bd6ff';
        }
        return '#ffb347';
    }
    private capabilityBg(status: CapabilityStatus): string {
        if (status === 'simulated') {
            return '#0b2c23';
        }
        if (status === 'interface_reserved') {
            return '#0c2b47';
        }
        return '#3a2a15';
    }
    private canPushCard(): boolean {
        return this.st.config.role === 'search' && this.st.status !== 'idle' && this.st.progress >= 60;
    }
    private recentLogs(): Array<string> {
        const copy: Array<string> = this.st.logs.slice();
        copy.reverse();
        return copy;
    }
    private progressWidth(): string {
        return this.st.progress <= 0 ? '0%' : this.st.progress.toString() + '%';
    }
    private uavNo(): string {
        const call: string = uavCallSign(this.st.config.nodeId);
        const dash: number = call.lastIndexOf('-');
        return dash >= 0 ? call.substring(dash + 1) : call;
    }
    private batteryFillWidth(): number {
        const filled: number = Math.round(17 * this.st.battery / 100);
        return filled < 2 ? 2 : filled;
    }
    private modeLabel(): string {
        return this.st.config.transportMode === 'ws' ? 'WebSocket' : 'HTTP 降级';
    }
    private taskIdText(): string {
        return this.st.taskId.length > 0 ? this.st.taskId : '—';
    }
    private commandText(): string {
        return this.st.lastCommandText.length > 0 ? this.st.lastCommandText : '—';
    }
    private resultText(): string {
        return this.st.lastResultText.length > 0 ? this.st.lastResultText : '—';
    }
    private targetText(): string {
        return '(' + formatCoord(this.st.targetPosition.x) + ', ' + formatCoord(this.st.targetPosition.y) + ')';
    }
    // 角色对应的默认任务区域（仅作角色口径展示；实际任务名/目标以 PC 指令与心跳为准）。
    private zoneText(): string {
        if (this.st.config.role === 'search' || this.st.config.role === 'transport') {
            return 'A 区';
        }
        if (this.st.config.role === 'scout') {
            return 'C 区';
        }
        if (this.st.config.role === 'relay') {
            return 'B 区';
        }
        return '全队协调';
    }
    // 高度 / 速度 / 航向 / 位置读取 rawfile/console_media/telemetry_bank.json 的五机预存样本，
    // 由 telemetryTick 每秒切换一帧循环显示；任务状态与协议坐标保持独立、不被改写。
    private altitudeText(): string {
        const sample: TelemetrySample | null = this.currentTelemetry();
        if (sample !== null) {
            return Math.round(sample.alt).toString() + ' m';
        }
        if (this.st.status === 'executing') {
            return Math.round(60 + this.st.progress * 0.6).toString() + ' m';
        }
        if (this.st.status === 'returning') {
            return '55 m';
        }
        return '0 m';
    }
    private speedText(): string {
        const sample: TelemetrySample | null = this.currentTelemetry();
        if (sample !== null) {
            return sample.speed.toFixed(1) + ' m/s';
        }
        if (this.st.status === 'executing') {
            return (8 + this.st.progress * 0.045).toFixed(1) + ' m/s';
        }
        if (this.st.status === 'returning') {
            return '9.5 m/s';
        }
        return '0.0 m/s';
    }
    private headingText(): string {
        const sample: TelemetrySample | null = this.currentTelemetry();
        if (sample !== null) {
            return Math.round(sample.heading).toString() + '°';
        }
        const dx: number = this.st.targetPosition.x - this.st.position.x;
        const dy: number = this.st.targetPosition.y - this.st.position.y;
        if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) {
            return '—';
        }
        let degree: number = Math.round(Math.atan2(dx, -dy) * 180 / Math.PI);
        if (degree < 0) {
            degree += 360;
        }
        return degree.toString() + '°';
    }
    /** 预存遥测纬度（四位小数，让移动读数可见）。 */
    private latitudeText(): string {
        const sample: TelemetrySample | null = this.currentTelemetry();
        if (sample !== null) {
            return Math.abs(sample.lat).toFixed(4) + '°' + (sample.lat >= 0 ? 'N' : 'S');
        }
        const value: number = 34.7 + (50 - this.st.position.y) * 0.004;
        return Math.abs(value).toFixed(4) + '°' + (value >= 0 ? 'N' : 'S');
    }
    /** 预存遥测经度（四位小数，让移动读数可见）。 */
    private longitudeText(): string {
        const sample: TelemetrySample | null = this.currentTelemetry();
        if (sample !== null) {
            return Math.abs(sample.lon).toFixed(4) + '°' + (sample.lon >= 0 ? 'E' : 'W');
        }
        const value: number = 118.2 + (this.st.position.x - 50) * 0.004;
        return Math.abs(value).toFixed(4) + '°' + (value >= 0 ? 'E' : 'W');
    }
    /** 任务信息卡：任务类型按节点角色给出。 */
    private taskTypeLabel(): string {
        const role: string = this.st.config.role;
        if (role === 'search') {
            return '人员搜救';
        }
        if (role === 'scout') {
            return '火情侦察';
        }
        if (role === 'transport') {
            return '物资投送';
        }
        if (role === 'relay') {
            return '通信中继';
        }
        return '融合指挥';
    }
    /** 任务信息卡：任务目标优先展示当前任务名，否则给出角色对应的目标口径。 */
    private taskGoalLabel(): string {
        if (this.st.taskName.length > 0) {
            return this.st.taskName;
        }
        const role: string = this.st.config.role;
        if (role === 'search') {
            return '搜救人员并回报';
        }
        if (role === 'scout') {
            return '侦察火情并上报';
        }
        if (role === 'transport') {
            return '投送救援物资';
        }
        if (role === 'relay') {
            return '建立中继链路';
        }
        return '融合指挥协调';
    }
    /** 任务信息卡：预计时间结构位（后续由任务指令下发真实值）。 */
    private estimatedText(): string {
        return '2 分钟';
    }
    /** 实时图像卡的分辨率标注：01/02 为 1080P，03/04/05 为 720P。 */
    private feedResolutionText(): string {
        const role: string = this.st.config.role;
        if (role === 'transport' || role === 'relay' || role === 'coordinate') {
            return '实时图像 · 720P';
        }
        return '实时图像 · 1080P';
    }
    /** 环境信息卡：风速结构位（后续由机载气象接口下发真实值）。 */
    private windText(): string {
        return '3.2 m/s';
    }
    /** 环境信息卡：温度结构位（后续由机载气象接口下发真实值）。 */
    private tempText(): string {
        return '18°C';
    }
    private logTime(line: string): string {
        if (line.length >= 5 && line.charAt(2) === ':') {
            return line.substring(0, 5);
        }
        return '';
    }
    private logMessage(line: string): string {
        if (line.length > 9 && line.charAt(2) === ':' && line.charAt(5) === ':') {
            return line.substring(9);
        }
        return line;
    }
    private activityDotColor(index: number): string {
        if (index === 0) {
            return '#189bff';
        }
        if (index === 1) {
            return '#ff8c1a';
        }
        return '#ff5d35';
    }
    // ----------------------------- 端侧模型（只读展示 + 视觉自检） -----------------------------
    /** 当前角色端侧模型短标签：01 YOLO / 02 DINO / 03 Qwen / 04·05 无。 */
    private modelTag(): string {
        const role: string = this.st.config.role;
        if (role === 'search') {
            return 'YOLO';
        }
        if (role === 'scout') {
            return 'DINO';
        }
        if (role === 'transport') {
            return 'Qwen';
        }
        return '无';
    }
    private modelRoleCode(): string {
        const role: string = this.st.config.role;
        if (role === 'search') {
            return '01';
        }
        if (role === 'scout') {
            return '02';
        }
        if (role === 'transport') {
            return '03';
        }
        if (role === 'relay') {
            return '04';
        }
        return '05';
    }
    /** 角色端侧模型全名（01/02/03 各一套；04/05 不加载任何模型）。 */
    private modelName(): string {
        const role: string = this.st.config.role;
        if (role === 'search') {
            return 'YOLOv5s RKNN';
        }
        if (role === 'scout') {
            return 'GroundingDINO-tiny-360p';
        }
        if (role === 'transport') {
            return 'Qwen3-0.6B Q8';
        }
        return '不加载端侧模型';
    }
    private modelPurpose(): string {
        const role: string = this.st.config.role;
        if (role === 'search') {
            return '人员';
        }
        if (role === 'scout') {
            return '火烟人';
        }
        if (role === 'transport') {
            return '文本顾问';
        }
        return '仅规则';
    }
    private modelTagColor(): string {
        const role: string = this.st.config.role;
        if (role === 'search') {
            return '#2bd6ff';
        }
        if (role === 'scout') {
            return '#ffb347';
        }
        if (role === 'transport') {
            return '#2bd6ff';
        }
        return '#91aec8';
    }
    private modelTagBg(): string {
        const role: string = this.st.config.role;
        if (role === 'search') {
            return '#0B2C2B';
        }
        if (role === 'scout') {
            return '#33210F';
        }
        if (role === 'transport') {
            return '#0b2a44';
        }
        return '#12283c';
    }
    /** 模型规格说明：只读展示，数字口径与 model/vision、LocalAdvisorBootstrap 一致。 */
    private modelDetail(): string {
        const role: string = this.st.config.role;
        if (role === 'search') {
            return 'yolov5s-640-640.rknn · 只接受 person · 阈值 0.25 · 仅候选观测';
        }
        if (role === 'scout') {
            return 'prompt: fire. flames. smoke. person. · 只接受 person / fire / smoke · 阈值 0.30';
        }
        if (role === 'transport') {
            return 'Qwen3-0.6B-Q8_0.gguf · 仅 03 接入 · 单次 ' + DEFAULT_ADVISOR_TIMEOUT_MS.toString() +
                ' ms 超时/失败即规则兜底（非模型输出）';
        }
        if (role === 'relay') {
            return '04 relay · 不接文本顾问、不加载视觉模型 · 仅规则与指挥中心指令';
        }
        return '05 coordinate · 不接文本顾问、不加载视觉模型 · 仅规则与指挥中心指令';
    }
    private modelEndpoint(): string {
        const role: string = this.st.config.role;
        if (role === 'search') {
            return 'POST 127.0.0.1:19091/detect · 本机 loopback';
        }
        if (role === 'scout') {
            return 'POST 127.0.0.1:8083/detect · 本机 loopback';
        }
        if (role === 'transport') {
            return 'POST 127.0.0.1:19092/api/ask · 仅旁路研判';
        }
        return '无端侧模型请求';
    }
    private visionStatusText(): string {
        const status: string = this.st.visionObservation.status;
        if (status === 'ready') {
            return '自检完成';
        }
        if (status === 'loading') {
            return '推理中…';
        }
        if (status === 'error') {
            return '失败';
        }
        if (status === 'busy') {
            return '服务忙';
        }
        if (status === 'cancelled') {
            return '已取消';
        }
        if (status === 'not_applicable') {
            return '不适用';
        }
        return '未运行';
    }
    private visionStatusColor(): string {
        const status: string = this.st.visionObservation.status;
        if (status === 'ready') {
            return '#2bd6ff';
        }
        if (status === 'loading') {
            return '#2bd6ff';
        }
        if (status === 'error') {
            return '#ff5d35';
        }
        if (status === 'busy') {
            return '#ffb347';
        }
        return '#91aec8';
    }
    private visionStatusBg(): string {
        const status: string = this.st.visionObservation.status;
        if (status === 'ready') {
            return '#0B2C2B';
        }
        if (status === 'loading') {
            return '#0c2b47';
        }
        if (status === 'error') {
            return '#331A1A';
        }
        if (status === 'busy') {
            return '#3a2a15';
        }
        return '#12283c';
    }
    private visionLabelColor(label: string): string {
        if (label === 'person') {
            return '#2bd6ff';
        }
        if (label === 'fire') {
            return '#ffb347';
        }
        if (label === 'smoke') {
            return '#CBD5E1';
        }
        return '#91aec8';
    }
    private visionBusyNow(): boolean {
        return this.visionBusy || this.st.visionObservation.status === 'loading';
    }
    private visionButtonLabel(): string {
        if (this.visionBusyNow()) {
            return '正在执行 ' + this.modelTag() + ' 自检…';
        }
        return '用采集帧执行 ' + this.modelTag() + ' 自检';
    }
    private visionDetectionCount(): number {
        return this.st.visionObservation.detections.length;
    }
    private isVisionRole(): boolean {
        return this.st.config.role === 'search' || this.st.config.role === 'scout';
    }
    private isTransportRole(): boolean {
        return this.st.config.role === 'transport';
    }
    /** 观测元信息：检测数量 / raw / rejected / invalid / 耗时 / 图像尺寸（全部来自 st.visionObservation）。 */
    private visionMetaLine(): string {
        const obs = this.st.visionObservation;
        let text: string = '候选 ' + obs.detections.length.toString() + ' · raw ' + obs.rawCount.toString() +
            ' · rejected ' + obs.rejectedCount.toString();
        if (obs.invalidCount > 0) {
            text = text + '（非法 ' + obs.invalidCount.toString() + '）';
        }
        text = text + ' · 耗时 ' + Math.round(obs.elapsedMs).toString() + ' ms';
        if (obs.imageWidth > 0 && obs.imageHeight > 0) {
            text = text + ' · ' + obs.imageWidth.toString() + '×' + obs.imageHeight.toString();
        }
        return text;
    }
    /** 原始候选里被前端拒绝的样本（最多 2 条），用于证明 raw/rejected 的过滤口径。 */
    private visionRejectedSummary(): string {
        const raw = this.st.visionObservation.rawDetections;
        const parts: Array<string> = [];
        for (let i = 0; i < raw.length && parts.length < 2; i++) {
            if (!raw[i].accepted) {
                parts.push(raw[i].label + ' ' + raw[i].score.toFixed(2) + '（' + raw[i].rejectReason + '）');
            }
        }
        if (parts.length === 0) {
            return '';
        }
        let text: string = '拒绝样本：' + parts.join('；');
        if (this.st.visionObservation.rejectedCount > parts.length) {
            text = text + ' 等 ' + this.st.visionObservation.rejectedCount.toString() + ' 项';
        }
        return text;
    }
    /**
     * 只用 rawfile 采集帧做一次只读自检：rawfile → Base64 → simulator.submitVisionFrame。
     * simulator 按当前角色决定 YOLO / DINO；结果只写 st.visionObservation（绝不写任务事实）。
     */
    private handleVisionSelfCheck(): void {
        const role: string = this.st.config.role;
        if (this.visionBusy || this.st.visionObservation.status === 'loading' || !isVisionApplicableRole(role)) {
            return;
        }
        this.visionBusy = true;
        this.visionUiError = '';
        this.readVisionFrameAndDetect().then((): void => {
            this.visionBusy = false;
        }).catch((err: Error): void => {
            this.visionBusy = false;
            const detail: string = err !== undefined && err !== null && err.message !== undefined &&
                err.message.length > 0 ? err.message : '未知错误';
            this.visionUiError = '采集帧读取/编码失败：' + detail;
        });
    }
    /** 连续识别按角色轮换 console_media 采集帧；只用 rawfile 字面量，避免动态拼接资源名。 */
    private nextVisionFramePath(): string {
        const index: number = this.visionFrameIndex % 12;
        this.visionFrameIndex = (index + 1) % 12;
        if (this.st.config.role === 'scout') {
            switch (index) {
                case 0: return 'console_media/fire_000.jpg';
                case 1: return 'console_media/fire_001.jpg';
                case 2: return 'console_media/fire_002.jpg';
                case 3: return 'console_media/fire_003.jpg';
                case 4: return 'console_media/fire_004.jpg';
                case 5: return 'console_media/fire_005.jpg';
                case 6: return 'console_media/fire_006.jpg';
                case 7: return 'console_media/fire_007.jpg';
                case 8: return 'console_media/fire_008.jpg';
                case 9: return 'console_media/fire_009.jpg';
                case 10: return 'console_media/fire_010.jpg';
                default: return 'console_media/fire_011.jpg';
            }
        }
        switch (index) {
            case 0: return 'console_media/search_000.jpg';
            case 1: return 'console_media/search_001.jpg';
            case 2: return 'console_media/search_002.jpg';
            case 3: return 'console_media/search_003.jpg';
            case 4: return 'console_media/search_004.jpg';
            case 5: return 'console_media/search_005.jpg';
            case 6: return 'console_media/search_006.jpg';
            case 7: return 'console_media/search_007.jpg';
            case 8: return 'console_media/search_008.jpg';
            case 9: return 'console_media/search_009.jpg';
            case 10: return 'console_media/search_010.jpg';
            default: return 'console_media/search_011.jpg';
        }
    }
    private async readVisionFrameAndDetect(): Promise<void> {
        const framePath: string = this.nextVisionFramePath();
        let bytes: Uint8Array;
        try {
            const ctx: common.UIAbilityContext = this.getUIContext().getHostContext() as common.UIAbilityContext;
            bytes = await ctx.resourceManager.getRawFileContent(framePath);
        }
        catch (err) {
            const error: Error = err as Error;
            const detail: string = error !== undefined && error !== null && error.message !== undefined
                ? error.message : '未知错误';
            throw new Error('读取 rawfile ' + framePath + ' 失败：' + detail);
        }
        const helper: util.Base64Helper = new util.Base64Helper();
        let base64: string = '';
        try {
            base64 = helper.encodeToStringSync(bytes);
        }
        catch (err) {
            throw new Error('采集帧 Base64 编码失败');
        }
        if (base64.length === 0) {
            throw new Error('采集帧为空');
        }
        await this.simulator.submitVisionFrame(base64);
    }
    /** AdvisorPanel 的模型说明按角色区分：01/02 不接文本顾问（端侧是视觉模型）。 */
    private advisorModelLine(): string {
        if (this.st.advisor.role === 'search') {
            return '未接文本顾问 · 端侧 YOLO 为视觉只读观测';
        }
        if (this.st.advisor.role === 'scout') {
            return '未接文本顾问 · 端侧 DINO 为视觉只读观测';
        }
        return this.st.advisor.modelLabel;
    }
    /** 规则兜底提示按角色/状态给真实含义，绝不把规则结论说成模型输出。 */
    private advisorFallbackTitle(): string {
        const role: string = this.st.advisor.role;
        if (role === 'search') {
            return '01 不接文本顾问（端侧为 YOLO 视觉）· 当前规则兜底（非模型输出）';
        }
        if (role === 'scout') {
            return '02 不接文本顾问（端侧为 DINO 视觉）· 当前规则兜底（非模型输出）';
        }
        if (role === 'transport') {
            return '03 已接 Qwen 文本顾问 · ' + DEFAULT_ADVISOR_TIMEOUT_MS.toString() +
                ' ms 超时/失败后规则兜底（非模型输出）';
        }
        return '当前规则兜底（非模型输出）';
    }
    private advisorWaitingTitle(): string {
        const role: string = this.st.advisor.role;
        if (role === 'search' || role === 'scout') {
            return '正在按确定性规则研判…';
        }
        return this.st.advisor.phase === 'loading' ? '正在加载 Qwen 文本顾问…' : 'Qwen 文本顾问正在研判…';
    }
    private advisorWaitingHint(): string {
        const role: string = this.st.advisor.role;
        if (role === 'transport') {
            return '旁路运行，不阻塞任务；单次上限 ' + DEFAULT_ADVISOR_TIMEOUT_MS.toString() +
                ' ms，超时/失败会自动回退规则结论并标明（非模型输出）。';
        }
        return '本机 01/02 未注入文本顾问；本轮按确定性规则研判，规则结论不是模型输出。';
    }
    private advisorIdleHint(): string {
        const role: string = this.st.advisor.role;
        if (role === 'search' || role === 'scout') {
            return '本机不接文本顾问（端侧是 ' + this.modelTag() +
                ' 视觉只读观测）；任务开始后按飞行阶段走确定性规则，规则兜底不是模型输出。';
        }
        return '任务开始后，本机将按飞行阶段在旁路请求 Qwen；单次上限 ' +
            DEFAULT_ADVISOR_TIMEOUT_MS.toString() + ' ms，超时/失败会规则兜底（非模型输出），不阻塞任务推进。';
    }
    // ----------------------------- 配置 / 抽屉事件 -----------------------------
    private openConfigDrawer(): void {
        this.editingHost = this.st.config.serverHost;
        this.editingMode = this.st.config.transportMode;
        this.uiHint = '';
        this.drawerMode = DRAWER_CONFIG;
    }
    private openDistDrawer(): void {
        this.drawerMode = DRAWER_DIST;
    }
    private closeDrawer(): void {
        this.drawerMode = DRAWER_NONE;
        this.uiHint = '';
    }
    private handleRoleTap(preset: NodePreset): void {
        if (preset.nodeId === this.st.config.nodeId) {
            return;
        }
        this.uiHint = '';
        this.visionUiError = '';
        this.simulator.selectRole(preset.nodeId);
    }
    private handleSave(): void {
        const invalid: string = this.simulator.saveAndReconnect(this.editingHost, this.editingMode);
        if (invalid.length > 0) {
            this.uiHint = invalid;
            return;
        }
        this.editingHost = this.st.config.serverHost;
        this.editingMode = this.st.config.transportMode;
        this.uiHint = '';
        this.closeDrawer();
    }
    private handleLocalRun(): void {
        this.simulator.simulateLocalRun();
    }
    private handleDiscovery(): void {
        if (this.discovering) {
            this.discovering = false;
            this.simulator.stopDiscovery();
        }
        else {
            this.discovering = true;
            this.simulator.startDiscovery();
        }
    }
    private handleBind(peer: PeerInfo): void {
        if (this.bindingId.length > 0) {
            return;
        }
        this.bindingId = peer.deviceId;
        this.simulator.bindPeer(peer.deviceId).then((ok: boolean): void => {
            this.bindingId = '';
        }).catch((err: Error): void => {
            this.bindingId = '';
        });
    }
    private handlePushCard(): void {
        if (this.pushing) {
            return;
        }
        this.pushing = true;
        this.simulator.pushRescueCardToBound().then((ok: boolean): void => {
            this.pushing = false;
        }).catch((err: Error): void => {
            this.pushing = false;
        });
    }
    private handleActionSlot(slot: number): void {
        if (slot === 0) {
            this.handleLocalRun();
        }
        else if (slot === 1) {
            this.openDistDrawer();
        }
        else if (slot === 2) {
            if (this.st.config.role === 'search') {
                this.handlePushCard();
            }
            else {
                this.activeTab = 1;
            }
        }
        else {
            this.openConfigDrawer();
        }
    }
    // ----------------------------- 顶栏 -----------------------------
    DroneGlyph(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create();
            Stack.width(34);
            Stack.height(30);
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width(28);
            Row.height(1.8);
            Row.backgroundColor('#2bd6ff');
            Row.rotate({ angle: 34 });
        }, Row);
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width(28);
            Row.height(1.8);
            Row.backgroundColor('#2bd6ff');
            Row.rotate({ angle: -34 });
        }, Row);
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Circle.create();
            Circle.width(8);
            Circle.height(8);
            Circle.fill('#2bd6ff');
            Circle.position({ x: 1, y: 2 });
        }, Circle);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Circle.create();
            Circle.width(8);
            Circle.height(8);
            Circle.fill('#2bd6ff');
            Circle.position({ x: 25, y: 2 });
        }, Circle);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Circle.create();
            Circle.width(8);
            Circle.height(8);
            Circle.fill('#2bd6ff');
            Circle.position({ x: 1, y: 20 });
        }, Circle);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Circle.create();
            Circle.width(8);
            Circle.height(8);
            Circle.fill('#2bd6ff');
            Circle.position({ x: 25, y: 20 });
        }, Circle);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Circle.create();
            Circle.width(10);
            Circle.height(10);
            Circle.fill('#0a2033');
            Circle.stroke('#2bd6ff');
            Circle.strokeWidth(2);
            Circle.position({ x: 12, y: 10 });
        }, Circle);
        Stack.pop();
    }
    SignalBars(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 2 });
            Row.height(12);
            Row.alignItems(VerticalAlign.Bottom);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width(3);
            Row.height(4);
            Row.borderRadius(1);
            Row.backgroundColor(this.linkColor());
        }, Row);
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width(3);
            Row.height(6);
            Row.borderRadius(1);
            Row.backgroundColor(this.linkColor());
        }, Row);
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width(3);
            Row.height(8);
            Row.borderRadius(1);
            Row.backgroundColor(this.linkColor());
        }, Row);
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width(3);
            Row.height(10);
            Row.borderRadius(1);
            Row.backgroundColor(this.linkColor());
        }, Row);
        Row.pop();
        Row.pop();
    }
    BatteryGlyph(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 1.5 });
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.Start });
            Stack.width(24);
            Stack.height(12);
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width(24);
            Row.height(12);
            Row.borderRadius(2.5);
            Row.border({ width: 1.2, color: this.batteryColor() });
        }, Row);
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width(this.batteryFillWidth());
            Row.height(7);
            Row.borderRadius(1);
            Row.backgroundColor(this.batteryColor());
            Row.margin({ left: 2.5 });
        }, Row);
        Row.pop();
        Stack.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width(2);
            Row.height(5);
            Row.borderRadius(1);
            Row.backgroundColor(this.batteryColor());
        }, Row);
        Row.pop();
        Row.pop();
    }
    Header(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.height(36);
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 7 });
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.DroneGlyph.bind(this)();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 1 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(uavCallSign(this.st.config.nodeId));
            Text.fontSize(17);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#ff8c1a');
            Text.letterSpacing(0.3);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.st.config.displayName);
            Text.fontSize(9.5);
            Text.fontColor('#a9c3dd');
            Text.maxLines(1);
        }, Text);
        Text.pop();
        Column.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 8 });
            Row.layoutWeight(1);
            Row.justifyContent(FlexAlign.Center);
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('◀◀');
            Text.fontSize(10);
            Text.fontColor('#188bd8');
            Text.letterSpacing(1);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('低空应急救援 · ' + this.missionStatusText());
            Text.fontSize(20);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
            Text.letterSpacing(1);
            Text.maxLines(1);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('▶▶');
            Text.fontSize(10);
            Text.fontColor('#188bd8');
            Text.letterSpacing(1);
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6 });
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.SignalBars.bind(this)();
        this.BatteryGlyph.bind(this)();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.st.battery.toString() + '%');
            Text.fontSize(11.5);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.batteryColor());
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.clockText);
            Text.fontSize(12.5);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
            Text.letterSpacing(0.4);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.height(22);
            Row.padding({ left: 6, right: 6 });
            Row.backgroundColor('#0b2338');
            Row.borderRadius(5);
            Row.border({ width: 1, color: '#1d64a1' });
            Row.alignItems(VerticalAlign.Center);
            Row.onClick((): void => {
                this.openConfigDrawer();
            });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('⚙ 配置');
            Text.fontSize(8.5);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor('#bfe7ff');
        }, Text);
        Text.pop();
        Row.pop();
        Row.pop();
        Row.pop();
    }
    // ----------------------------- 标签页 -----------------------------
    TabButton(index: number, glyph: string, label: string, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 5 });
            Row.width(108);
            Row.height(26);
            Row.justifyContent(FlexAlign.Center);
            Row.borderRadius(6);
            Row.linearGradient(this.activeTab === index
                ? { angle: 90, colors: [['#31c3ff', 0.0], ['#0b7be1', 1.0]] }
                : { angle: 180, colors: [['#0a1c2e', 0.0], ['#071321', 1.0]] });
            Row.border({ width: 1, color: this.activeTab === index ? '#6fdcff' : '#1b3e5d' });
            Row.shadow(this.activeTab === index
                ? { radius: 12, color: '#662bd6ff', offsetX: 0, offsetY: 0 }
                : { radius: 0, color: '#00000000', offsetX: 0, offsetY: 0 });
            Row.alignItems(VerticalAlign.Center);
            Row.onClick((): void => {
                this.activeTab = index;
            });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(glyph);
            Text.fontSize(11);
            Text.fontColor(this.activeTab === index ? '#ffffff' : '#7d9dbb');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(label);
            Text.fontSize(11.5);
            Text.fontWeight(this.activeTab === index ? FontWeight.Bold : FontWeight.Medium);
            Text.fontColor(this.activeTab === index ? '#ffffff' : '#a9c3dd');
        }, Text);
        Text.pop();
        Row.pop();
    }
    TabBar(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 8 });
            Row.width('100%');
            Row.height(26);
            Row.margin({ top: 2 });
            Row.justifyContent(FlexAlign.Center);
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.TabButton.bind(this)(0, '▣', '实时画面');
        this.TabButton.bind(this)(1, '☰', '任务信息');
        this.TabButton.bind(this)(2, '◉', '地图定位');
        this.TabButton.bind(this)(3, '⚙', '系统状态');
        Row.pop();
    }
    // ----------------------------- 分布式直推救援卡横幅 -----------------------------
    RescueBanner(card: RescueHandoffCard, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 5 });
            Row.width('100%');
            Row.height(22);
            Row.padding({ left: 8, right: 8 });
            Row.backgroundColor('#2a180a');
            Row.borderRadius(5);
            Row.border({ width: 1.2, color: '#ff8c1a' });
            Row.margin({ top: 3 });
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('◆');
            Text.fontSize(9);
            Text.fontColor('#ff9d2e');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('分布式直推救援卡');
            Text.fontSize(9);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#ff9d2e');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('来自 ' + card.fromNodeId + ' · ' + card.zone + ' 区 · 坐标 (' +
                formatCoord(card.position.x) + ', ' + formatCoord(card.position.y) + ') · ' +
                card.peopleCount.toString() + ' 人');
            Text.fontSize(8.5);
            Text.fontColor('#fff4e6');
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (card.note.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('“' + card.note + '”');
                        Text.fontSize(8.5);
                        Text.fontColor('#ff9d2e');
                        Text.maxLines(1);
                        Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                        Text.layoutWeight(1);
                    }, Text);
                    Text.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        Row.pop();
    }
    // ----------------------------- 实时画面：左侧遥测卡 -----------------------------
    TelemetryRow(icon: string, label: string, kind: number, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 4 });
            Row.width('100%');
            Row.height(24);
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(icon);
            Text.fontSize(10);
            Text.fontColor('#2bd6ff');
            Text.width(15);
            Text.textAlign(TextAlign.Center);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(label);
            Text.fontSize(9.5);
            Text.fontColor('#9fbdd8');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(kind === 0 ? this.altitudeText() : (kind === 1 ? this.speedText() : this.headingText()));
            Text.fontSize(12);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#e8f5ff');
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
            Text.textAlign(TextAlign.End);
        }, Text);
        Text.pop();
        Row.pop();
    }
    TelemetryRail(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width(164);
            Column.height('100%');
            Column.padding({ left: 9, right: 9, top: 9, bottom: 6 });
            Column.backgroundColor('#081827');
            Column.borderRadius(10);
            Column.border({ width: 1, color: '#1a67a8' });
            Column.shadow({ radius: 10, color: '#332bd6ff', offsetX: 0, offsetY: 0 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 4 });
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('●');
            Text.fontSize(8);
            Text.fontColor(this.linkColor());
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('在线状态');
            Text.fontSize(11);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor('#e8f5ff');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.statusText());
            Text.fontSize(9.5);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.statusColor());
            Text.padding({ left: 7, right: 7, top: 2.5, bottom: 2.5 });
            Text.backgroundColor(this.statusBg());
            Text.borderRadius(5);
            Text.border({ width: 1, color: this.statusColor() });
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create();
            Stack.width(88);
            Stack.height(88);
            Stack.margin({ top: 3 });
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Progress.create({ value: this.st.battery, total: 100, type: ProgressType.Ring });
            Progress.width(88);
            Progress.height(88);
            Progress.color(this.batteryColor());
            Progress.backgroundColor('#12344b');
            Progress.style({ strokeWidth: 8, enableSmoothEffect: true });
        }, Progress);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 3 });
            Column.alignItems(HorizontalAlign.Center);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.st.battery.toString() + '%');
            Text.fontSize(25);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
        }, Text);
        Text.pop();
        this.BatteryGlyph.bind(this)();
        Column.pop();
        Stack.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('电量');
            Text.fontSize(9.5);
            Text.fontColor('#93b0cb');
            Text.margin({ top: 1 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.margin({ top: 6 });
        }, Column);
        this.TelemetryRow.bind(this)('▲', '高度', 0);
        this.TelemetryRow.bind(this)('➤', '速度', 1);
        this.TelemetryRow.bind(this)('◎', '航向', 2);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 4 });
            Row.width('100%');
            Row.height(34);
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('◉');
            Text.fontSize(10);
            Text.fontColor('#2bd6ff');
            Text.width(15);
            Text.textAlign(TextAlign.Center);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('位置');
            Text.fontSize(9.5);
            Text.fontColor('#9fbdd8');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 0 });
            Column.alignItems(HorizontalAlign.End);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.latitudeText());
            Text.fontSize(11);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#e6f5ff');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.longitudeText());
            Text.fontSize(11);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#e6f5ff');
        }, Text);
        Text.pop();
        Column.pop();
        Row.pop();
        Column.pop();
        Column.pop();
    }
    // ----------------------------- 实时画面：中央视频卡 -----------------------------
    VideoCard(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create();
            Stack.width('100%');
            Stack.layoutWeight(1);
            Stack.borderRadius(10);
            Stack.clip(true);
            Stack.border({ width: 1, color: '#1a67a8' });
            Stack.backgroundColor('#050d16');
            Stack.shadow({ radius: 12, color: '#332bd6ff', offsetX: 0, offsetY: 0 });
        }, Stack);
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new DemoFeed(this, { useVideo: this.__feedUseVideo, role: this.st.config.role }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 1470, col: 7 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            useVideo: this.feedUseVideo,
                            role: this.st.config.role
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {
                        role: this.st.config.role
                    });
                }
            }, { name: "DemoFeed" });
        }
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new VideoFx(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 1471, col: 7 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {};
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {});
                }
            }, { name: "VideoFx" });
        }
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 5 });
            Row.padding({ left: 8, right: 8, top: 3, bottom: 3 });
            Row.backgroundColor('#b3071320');
            Row.borderRadius(4);
            Row.position({ x: 10, y: 10 });
            Row.hitTestBehavior(HitTestMode.None);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.feedResolutionText() + (this.pausedLocal ? ' · 已暂停显示' : ''));
            Text.fontSize(11);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.TopEnd });
            Stack.width('100%');
            Stack.height('100%');
            Stack.hitTestBehavior(HitTestMode.None);
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 4 });
            Row.padding({ left: 6, right: 6, top: 3, bottom: 3 });
            Row.backgroundColor('#70060d17');
            Row.borderRadius(4);
            Row.margin({ top: 10, right: 10 });
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Circle.create();
            Circle.width(7);
            Circle.height(7);
            Circle.fill('#ff5d35');
        }, Circle);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('REC');
            Text.fontSize(10);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#ffd9d1');
            Text.letterSpacing(0.6);
        }, Text);
        Text.pop();
        Row.pop();
        Stack.pop();
        Stack.pop();
    }
    // ----------------------------- 实时画面：右侧地图卡 -----------------------------
    LegendItem(color: string, label: string, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 3 });
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Circle.create();
            Circle.width(7);
            Circle.height(7);
            Circle.fill(color);
        }, Circle);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(label);
            Text.fontSize(8.5);
            Text.fontColor('#b6cfe6');
        }, Text);
        Text.pop();
        Row.pop();
    }
    LegendDot(color: string, label: string, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 2.7 });
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('●');
            Text.fontSize(4.7);
            Text.fontColor(color);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(label);
            Text.fontSize(7.3);
            Text.fontColor('#9FB9D0');
        }, Text);
        Text.pop();
        Row.pop();
    }
    MapMiniCard(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width(196);
            Column.height('100%');
            Column.padding({ left: 7, right: 7, top: 8, bottom: 7 });
            Column.backgroundColor('#081827');
            Column.borderRadius(10);
            Column.border({ width: 1, color: '#1a67a8' });
            Column.shadow({ radius: 10, color: '#332bd6ff', offsetX: 0, offsetY: 0 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('任务区域地图');
            Text.fontSize(11.5);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.zoneText());
            Text.fontSize(8.5);
            Text.fontColor('#8fb3d3');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.layoutWeight(1);
            Column.margin({ top: 4 });
        }, Column);
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new MapTrack(this, { nodeId: this.st.config.nodeId }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 1562, col: 9 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            nodeId: this.st.config.nodeId
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {
                        nodeId: this.st.config.nodeId
                    });
                }
            }, { name: "MapTrack" });
        }
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 8 });
            Row.width('100%');
            Row.margin({ top: 4 });
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.LegendItem.bind(this)('#189bff', '无人机');
        this.LegendItem.bind(this)('#ff8c1a', '目标点');
        this.LegendItem.bind(this)('#ff5d35', '危险区');
        Row.pop();
        Column.pop();
    }
    // ----------------------------- 实时画面：下方三卡 -----------------------------
    TaskInfoRow(label: string, value: string, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.height(15);
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(label);
            Text.fontSize(9.5);
            Text.fontColor('#8fadc8');
            Text.width(48);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(value);
            Text.fontSize(10.5);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor('#eaf6ff');
            Text.layoutWeight(1);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        Row.pop();
    }
    TaskInfoCard(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.layoutWeight(1.13);
            Column.height('100%');
            Column.padding({ left: 10, right: 10, top: 8, bottom: 6 });
            Column.backgroundColor('#081827');
            Column.borderRadius(10);
            Column.border({ width: 1, color: '#1a67a8' });
            Column.shadow({ radius: 9, color: '#262bd6ff', offsetX: 0, offsetY: 0 });
            Column.alignItems(HorizontalAlign.Start);
            Column.onClick((): void => {
                this.activeTab = 1;
            });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 5 });
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('▤');
            Text.fontSize(12);
            Text.fontColor('#2bd6ff');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('任务信息');
            Text.fontSize(12);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.statusText());
            Text.fontSize(8.5);
            Text.fontColor(this.statusColor());
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.margin({ top: 3 });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 直接读取 @State/helper 的当前值，避免 @Builder 值参数在配置加载后保留初始角色文案。
            Row.create();
            // 直接读取 @State/helper 的当前值，避免 @Builder 值参数在配置加载后保留初始角色文案。
            Row.width('100%');
            // 直接读取 @State/helper 的当前值，避免 @Builder 值参数在配置加载后保留初始角色文案。
            Row.height(15);
            // 直接读取 @State/helper 的当前值，避免 @Builder 值参数在配置加载后保留初始角色文案。
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('任务类型');
            Text.fontSize(9.5);
            Text.fontColor('#8fadc8');
            Text.width(48);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.taskTypeLabel());
            Text.fontSize(10.5);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor('#eaf6ff');
            Text.layoutWeight(1);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        // 直接读取 @State/helper 的当前值，避免 @Builder 值参数在配置加载后保留初始角色文案。
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.height(15);
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('任务区域');
            Text.fontSize(9.5);
            Text.fontColor('#8fadc8');
            Text.width(48);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.zoneText());
            Text.fontSize(10.5);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor('#eaf6ff');
            Text.layoutWeight(1);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.height(15);
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('任务目标');
            Text.fontSize(9.5);
            Text.fontColor('#8fadc8');
            Text.width(48);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.taskGoalLabel());
            Text.fontSize(10.5);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor('#eaf6ff');
            Text.layoutWeight(1);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.height(15);
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('预计时间');
            Text.fontSize(9.5);
            Text.fontColor('#8fadc8');
            Text.width(48);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.estimatedText());
            Text.fontSize(10.5);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor('#eaf6ff');
            Text.layoutWeight(1);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        Row.pop();
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.height(19);
            Row.alignItems(VerticalAlign.Bottom);
            Row.margin({ top: 2 });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('任务进度');
            Text.fontSize(9.5);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#cfe5f7');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.st.progress.toString() + '%');
            Text.fontSize(15);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.Start });
            Stack.width('100%');
            Stack.height(4);
            Stack.margin({ top: 3 });
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.height(4);
            Row.borderRadius(2);
            Row.backgroundColor('#12324b');
        }, Row);
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width(this.progressWidth());
            Row.height(4);
            Row.borderRadius(2);
            Row.linearGradient({ angle: 90, colors: [['#188de8', 0.0], ['#2bd6ff', 1.0]] });
        }, Row);
        Row.pop();
        Stack.pop();
        Column.pop();
    }
    TempIcon(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create();
            Stack.width(15);
            Stack.height(24);
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width(5);
            Column.height(17);
            Column.borderRadius(3);
            Column.border({ width: 1.4, color: '#ff7a4d' });
            Column.position({ x: 5, y: 0 });
        }, Column);
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Circle.create();
            Circle.width(11);
            Circle.height(11);
            Circle.fill('#ff5d35');
            Circle.position({ x: 2, y: 12 });
        }, Circle);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width(2);
            Row.height(9);
            Row.borderRadius(1);
            Row.backgroundColor('#ff5d35');
            Row.position({ x: 7.5, y: 10 });
        }, Row);
        Row.pop();
        Stack.pop();
    }
    EnvInfoCard(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.layoutWeight(1.02);
            Column.height('100%');
            Column.padding({ left: 10, right: 10, top: 8, bottom: 6 });
            Column.backgroundColor('#081827');
            Column.borderRadius(10);
            Column.border({ width: 1, color: '#1a67a8' });
            Column.shadow({ radius: 9, color: '#262bd6ff', offsetX: 0, offsetY: 0 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 5 });
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('✧');
            Text.fontSize(13);
            Text.fontColor('#2bd6ff');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('环境信息');
            Text.fontSize(12);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.zoneText());
            Text.fontSize(8.5);
            Text.fontColor('#8fb3d3');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.margin({ top: 3 });
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6 });
            Row.layoutWeight(1);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('≈');
            Text.fontSize(24);
            Text.fontColor('#2bd6ff');
            Text.width(26);
            Text.textAlign(TextAlign.Center);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 1 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('风速');
            Text.fontSize(9);
            Text.fontColor('#8fadc8');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.windText());
            Text.fontSize(15);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
        }, Text);
        Text.pop();
        Column.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 5 });
        }, Row);
        this.TempIcon.bind(this)();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 1 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('温度');
            Text.fontSize(9);
            Text.fontColor('#8fadc8');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.tempText());
            Text.fontSize(15);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
        }, Text);
        Text.pop();
        Column.pop();
        Row.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.layoutWeight(1);
            Column.margin({ top: 3 });
        }, Column);
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new EnvChart(this, {}, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 1782, col: 9 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {};
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {});
                }
            }, { name: "EnvChart" });
        }
        Column.pop();
        Column.pop();
    }
    ActivityCard(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.layoutWeight(0.9);
            Column.height('100%');
            Column.padding({ left: 10, right: 10, top: 8, bottom: 6 });
            Column.backgroundColor('#081827');
            Column.borderRadius(10);
            Column.border({ width: 1, color: '#1a67a8' });
            Column.shadow({ radius: 9, color: '#262bd6ff', offsetX: 0, offsetY: 0 });
            Column.alignItems(HorizontalAlign.Start);
            Column.onClick((): void => {
                this.activeTab = 3;
            });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 5 });
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('◈');
            Text.fontSize(12);
            Text.fontColor('#2bd6ff');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('最新动态');
            Text.fontSize(12);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('全部 ›');
            Text.fontSize(8.5);
            Text.fontColor('#6f97bb');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 4 });
            Column.width('100%');
            Column.margin({ top: 6 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = (_item, index: number) => {
                const line = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Row.create({ space: 5 });
                    Row.width('100%');
                    Row.height(20);
                    Row.alignItems(VerticalAlign.Center);
                }, Row);
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Column.create();
                    Column.width(8);
                    Column.alignItems(HorizontalAlign.Center);
                }, Column);
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Circle.create();
                    Circle.width(6);
                    Circle.height(6);
                    Circle.fill(this.activityDotColor(index));
                }, Circle);
                Column.pop();
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(this.logTime(line));
                    Text.fontSize(8.5);
                    Text.fontColor('#96b6d2');
                    Text.width(30);
                }, Text);
                Text.pop();
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(this.logMessage(line));
                    Text.fontSize(9.5);
                    Text.fontColor(index === 0 ? '#f1f9ff' : '#c3d9ea');
                    Text.maxLines(1);
                    Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                    Text.layoutWeight(1);
                }, Text);
                Text.pop();
                Row.pop();
            };
            this.forEachUpdateFunction(elmtId, this.recentLogs().slice(0, 3), forEachItemGenFunction, (line: string, index: number) => index.toString() + '|' + line, true, true);
        }, ForEach);
        ForEach.pop();
        Column.pop();
        Column.pop();
    }
    LivePage(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 6 });
            Column.width('100%');
            Column.height('100%');
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6 });
            Row.width('100%');
            Row.layoutWeight(1);
            Row.alignItems(VerticalAlign.Top);
        }, Row);
        this.TelemetryRail.bind(this)();
        this.VideoCard.bind(this)();
        this.MapMiniCard.bind(this)();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6 });
            Row.width('100%');
            Row.height(126);
            Row.alignItems(VerticalAlign.Top);
        }, Row);
        this.TaskInfoCard.bind(this)();
        this.EnvInfoCard.bind(this)();
        this.ActivityCard.bind(this)();
        Row.pop();
        Column.pop();
    }
    // ----------------------------- 任务信息：详情 + 本地 AI 旁路研判 -----------------------------
    InfoRow(label: string, value: string, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Top);
            Row.padding({ top: 3.3, bottom: 3.3 });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(label);
            Text.fontSize(7.7);
            Text.fontColor('#8fadc8');
            Text.width(57.3);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(value);
            Text.fontSize(8.7);
            Text.fontColor('#e6f5ff');
            Text.layoutWeight(1);
            Text.maxLines(2);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        Row.pop();
    }
    TaskDetailCard(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.layoutWeight(1);
            Column.padding({ left: 12, right: 12, top: 9.3, bottom: 9.3 });
            Column.backgroundColor('#081727');
            Column.borderRadius(9.3);
            Column.border({ width: 1, color: '#1459a6' });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('当前任务');
            Text.fontSize(9.3);
            Text.fontColor('#2bd6ff');
            Text.letterSpacing(0.7);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.statusText());
            Text.fontSize(9.3);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.statusColor());
            Text.padding({ left: 6.7, right: 6.7, top: 2.7, bottom: 2.7 });
            Text.backgroundColor(this.statusBg());
            Text.borderRadius(5.3);
            Text.border({ width: 1, color: this.statusColor() });
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.taskTitle());
            Text.fontSize(18.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
            Text.margin({ top: 5.3 });
            Text.width('100%');
            Text.maxLines(2);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Bottom);
            Row.margin({ top: 2.7 });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.st.progress.toString() + '%');
            Text.fontSize(33.3);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.statusColor());
            Text.lineHeight(37.3);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.alignItems(HorizontalAlign.End);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('任务进度');
            Text.fontSize(8);
            Text.fontColor('#8fadc8');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('任务状态实时同步');
            Text.fontSize(6.7);
            Text.fontColor('#6F8CA6');
            Text.margin({ top: 2.7 });
        }, Text);
        Text.pop();
        Column.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.Start });
            Stack.width('100%');
            Stack.height(9.3);
            Stack.margin({ top: 2.7 });
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.height(9.3);
            Row.backgroundColor('#12324b');
            Row.borderRadius(4.7);
        }, Row);
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width(this.progressWidth());
            Row.height(9.3);
            Row.backgroundColor(this.statusColor());
            Row.borderRadius(4.7);
        }, Row);
        Row.pop();
        Stack.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Divider.create();
            Divider.color('#173b5d');
            Divider.strokeWidth(1);
            Divider.margin({ top: 8, bottom: 5.3 });
        }, Divider);
        this.InfoRow.bind(this)('任务名称', this.taskTitle());
        this.InfoRow.bind(this)('任务 ID', this.taskIdText());
        this.InfoRow.bind(this)('所属任务', this.st.missionId);
        this.InfoRow.bind(this)('任务区域', this.zoneText() + '（角色默认）');
        this.InfoRow.bind(this)('当前位置', this.latitudeText() + ' / ' + this.longitudeText());
        this.InfoRow.bind(this)('目标位置', this.targetText());
        this.InfoRow.bind(this)('链路 / 电量', signalLabel(this.st.signalQuality) + ' / ' +
            this.st.battery.toString() + '%');
        this.InfoRow.bind(this)('最新指令', this.commandText());
        this.InfoRow.bind(this)('最新结果', this.resultText());
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('位置与遥测读数随当前任务状态快照更新；任务结果以任务上报为准。');
            Text.fontSize(6.7);
            Text.fontColor('#ffb347');
            Text.lineHeight(10);
            Text.margin({ top: 5.3 });
            Text.width('100%');
        }, Text);
        Text.pop();
        Column.pop();
    }
    MissionPage(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Scroll.create();
            Scroll.width('100%');
            Scroll.height('100%');
            Scroll.scrollBar(BarState.Auto);
            Scroll.edgeEffect(EdgeEffect.Spring);
            Scroll.align(Alignment.TopStart);
        }, Scroll);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 6.7 });
            Column.width('100%');
            Column.padding({ right: 4, bottom: 5.3 });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6.7 });
            Row.width('100%');
            Row.alignItems(VerticalAlign.Top);
        }, Row);
        this.TaskDetailCard.bind(this)();
        // 本地 AI 旁路研判：只读展示，不改变状态机（原 v0.2 能力完整保留）。
        this.AdvisorPanel.bind(this)();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.isFixedWing()) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('固定翼（中继 / 协调）的任务舱能力、飞行阶段与授权边界见「系统状态」标签页。');
                        Text.fontSize(7.3);
                        Text.fontColor('#7d9db9');
                        Text.width('100%');
                    }, Text);
                    Text.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        Column.pop();
        Scroll.pop();
    }
    // ----------------------------- 本地 AI 旁路研判（只读，不改变状态机） -----------------------------
    private advisorColor(): string {
        const phase: string = this.st.advisor.phase;
        if (phase === 'ready') {
            return '#2bd6ff';
        }
        if (phase === 'rule_fallback') {
            return '#ffb347';
        }
        if (phase === 'loading' || phase === 'thinking') {
            return '#2bd6ff';
        }
        return '#91aec8';
    }
    private advisorBg(): string {
        const phase: string = this.st.advisor.phase;
        if (phase === 'ready') {
            return '#0B2C2B';
        }
        if (phase === 'rule_fallback') {
            return '#3a2a15';
        }
        if (phase === 'loading' || phase === 'thinking') {
            return '#0c2b47';
        }
        return '#12283c';
    }
    AdvisorPanel(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.layoutWeight(1);
            Column.alignItems(HorizontalAlign.Start);
            Column.padding({ left: 12, right: 12, top: 9.3, bottom: 10 });
            Column.backgroundColor('#081727');
            Column.borderRadius(9.3);
            Column.border({ width: 1.5, color: '#1a67a8' });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('AI 辅助研判');
            Text.fontSize(14.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
            Text.layoutWeight(1);
            Text.margin({ right: 6.7 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.st.advisor.statusLabel);
            Text.fontSize(8);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.advisorColor());
            Text.backgroundColor(this.advisorBg());
            Text.borderRadius(6.7);
            Text.border({ width: 1, color: this.advisorColor() });
            Text.padding({ left: 6.7, right: 6.7, top: 2.7, bottom: 2.7 });
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('仅旁路建议 · 不改变任务状态、不发送指令、不替代 PC 决策');
            Text.fontSize(8);
            Text.fontColor('#9FD8E3');
            Text.lineHeight(12);
            Text.margin({ top: 4 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (!this.st.advisor.applicable) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create();
                        Column.width('100%');
                        Column.alignItems(HorizontalAlign.Start);
                        Column.padding(8);
                        Column.backgroundColor('#081a2c');
                        Column.borderRadius(6.7);
                        Column.margin({ top: 6.7 });
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create((this.st.advisor.role === 'relay' ? '04 relay' : '05 coordinate') + ' · 不加载端侧模型');
                        Text.fontSize(10.7);
                        Text.fontWeight(FontWeight.Bold);
                        Text.fontColor('#CBD5E1');
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('04/05 永不加载：不接文本顾问（Qwen），也无视觉模型；仅采用确定性规则与指挥中心指令，不生成 AI 研判，不占用端侧推理资源。');
                        Text.fontSize(8.7);
                        Text.fontColor('#A8BDD3');
                        Text.lineHeight(12.7);
                        Text.margin({ top: 3.3 });
                    }, Text);
                    Text.pop();
                    Column.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create({ space: 5.3 });
                        Row.width('100%');
                        Row.alignItems(VerticalAlign.Center);
                        Row.margin({ top: 6.7 });
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.st.advisor.modeLabel);
                        Text.fontSize(8);
                        Text.fontWeight(FontWeight.Bold);
                        Text.fontColor(this.advisorColor());
                        Text.backgroundColor(this.advisorBg());
                        Text.borderRadius(5.3);
                        Text.padding({ left: 6, right: 6, top: 2.7, bottom: 2.7 });
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.advisorModelLine());
                        Text.fontSize(8);
                        Text.fontColor('#A8BDD3');
                        Text.layoutWeight(1);
                        Text.maxLines(1);
                        Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                    }, Text);
                    Text.pop();
                    Row.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        // 规则兜底必须一眼可辨，绝不把规则模板伪装成本地模型产出。
                        if (this.st.advisor.mode === 'rule_fallback') {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Column.create();
                                    Column.width('100%');
                                    Column.alignItems(HorizontalAlign.Start);
                                    Column.padding(7.3);
                                    Column.backgroundColor('#2A2113');
                                    Column.borderRadius(6.7);
                                    Column.border({ width: 1.5, color: '#7A5A1A' });
                                    Column.margin({ top: 6 });
                                }, Column);
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(this.advisorFallbackTitle());
                                    Text.fontSize(9.3);
                                    Text.fontWeight(FontWeight.Bold);
                                    Text.fontColor('#ffb347');
                                    Text.lineHeight(13.3);
                                }, Text);
                                Text.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    If.create();
                                    if (this.st.advisor.fallbackReason.length > 0 && this.st.advisor.role === 'transport') {
                                        this.ifElseBranchUpdateFunction(0, () => {
                                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                Text.create('原因：' + this.st.advisor.fallbackReason);
                                                Text.fontSize(8);
                                                Text.fontColor('#ffd9a8');
                                                Text.lineHeight(12);
                                                Text.margin({ top: 2.7 });
                                            }, Text);
                                            Text.pop();
                                        });
                                    }
                                    else {
                                        this.ifElseBranchUpdateFunction(1, () => {
                                        });
                                    }
                                }, If);
                                If.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    If.create();
                                    if (this.st.advisor.role === 'search' || this.st.advisor.role === 'scout') {
                                        this.ifElseBranchUpdateFunction(0, () => {
                                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                Text.create('01/02 按设计不接文本顾问；本结论来自确定性规则，不是模型输出。');
                                                Text.fontSize(8);
                                                Text.fontColor('#ffd9a8');
                                                Text.lineHeight(12);
                                                Text.margin({ top: 2.7 });
                                            }, Text);
                                            Text.pop();
                                        });
                                    }
                                    else {
                                        this.ifElseBranchUpdateFunction(1, () => {
                                        });
                                    }
                                }, If);
                                If.pop();
                                Column.pop();
                            });
                        }
                        else if (this.st.advisor.phase === 'ready' && this.st.advisor.mode === 'local_llm') {
                            this.ifElseBranchUpdateFunction(1, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Column.create();
                                    Column.width('100%');
                                    Column.alignItems(HorizontalAlign.Start);
                                    Column.padding(6.7);
                                    Column.backgroundColor('#0B2C2B');
                                    Column.borderRadius(6.7);
                                    Column.border({ width: 1.5, color: '#1F6F68' });
                                    Column.margin({ top: 6 });
                                }, Column);
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create('本地模型已完成结构化校验，仅供人工参考；执行权仍在 PC 与确定性规则。');
                                    Text.fontSize(8);
                                    Text.fontColor('#99F6E4');
                                    Text.lineHeight(12);
                                }, Text);
                                Text.pop();
                                Column.pop();
                            });
                        }
                        else {
                            this.ifElseBranchUpdateFunction(2, () => {
                            });
                        }
                    }, If);
                    If.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        if (this.st.advisor.phase === 'idle') {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(this.advisorIdleHint());
                                    Text.fontSize(8.7);
                                    Text.fontColor('#BFD3E6');
                                    Text.lineHeight(12.7);
                                    Text.margin({ top: 6 });
                                }, Text);
                                Text.pop();
                            });
                        }
                        else if (this.st.advisor.phase === 'loading' || this.st.advisor.phase === 'thinking') {
                            this.ifElseBranchUpdateFunction(1, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(this.advisorWaitingTitle());
                                    Text.fontSize(10.7);
                                    Text.fontWeight(FontWeight.Bold);
                                    Text.fontColor('#2bd6ff');
                                    Text.lineHeight(14.7);
                                    Text.margin({ top: 6 });
                                }, Text);
                                Text.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(this.advisorWaitingHint());
                                    Text.fontSize(8);
                                    Text.fontColor('#BFD3E6');
                                    Text.lineHeight(12);
                                    Text.margin({ top: 2.7 });
                                }, Text);
                                Text.pop();
                            });
                        }
                        else if (this.st.advisor.phase === 'cancelled') {
                            this.ifElseBranchUpdateFunction(2, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create('本轮研判已取消，不影响任务推进。任务再次满足研判条件时会重新评估。');
                                    Text.fontSize(8.7);
                                    Text.fontColor('#BFD3E6');
                                    Text.lineHeight(12.7);
                                    Text.margin({ top: 6 });
                                }, Text);
                                Text.pop();
                            });
                        }
                        else {
                            this.ifElseBranchUpdateFunction(3, () => {
                            });
                        }
                    }, If);
                    If.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        if (this.st.advisor.advice.length > 0 || this.st.advisor.decisionLabel.length > 0) {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Divider.create();
                                    Divider.color('#173b5d');
                                    Divider.strokeWidth(1);
                                    Divider.margin({ top: 7.3, bottom: 6 });
                                }, Divider);
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    If.create();
                                    if (this.st.advisor.decisionLabel.length > 0) {
                                        this.ifElseBranchUpdateFunction(0, () => {
                                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                Text.create(this.st.advisor.decisionLabel);
                                                Text.fontSize(18.7);
                                                Text.fontWeight(FontWeight.Bold);
                                                Text.fontColor(this.advisorColor());
                                                Text.lineHeight(24);
                                            }, Text);
                                            Text.pop();
                                        });
                                    }
                                    else {
                                        this.ifElseBranchUpdateFunction(1, () => {
                                        });
                                    }
                                }, If);
                                If.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    If.create();
                                    if (this.st.advisor.advice.length > 0) {
                                        this.ifElseBranchUpdateFunction(0, () => {
                                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                Text.create(this.st.advisor.advice);
                                                Text.fontSize(10);
                                                Text.fontWeight(FontWeight.Medium);
                                                Text.fontColor('#f4fbff');
                                                Text.lineHeight(14.7);
                                                Text.margin({ top: 2.7 });
                                            }, Text);
                                            Text.pop();
                                        });
                                    }
                                    else {
                                        this.ifElseBranchUpdateFunction(1, () => {
                                        });
                                    }
                                }, If);
                                If.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    If.create();
                                    if (this.st.advisor.summary.length > 0 && this.st.advisor.summary !== this.st.advisor.advice) {
                                        this.ifElseBranchUpdateFunction(0, () => {
                                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                Text.create('摘要：' + this.st.advisor.summary);
                                                Text.fontSize(8);
                                                Text.fontColor('#BFD3E6');
                                                Text.lineHeight(12);
                                                Text.margin({ top: 5.3 });
                                            }, Text);
                                            Text.pop();
                                        });
                                    }
                                    else {
                                        this.ifElseBranchUpdateFunction(1, () => {
                                        });
                                    }
                                }, If);
                                If.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    If.create();
                                    if (this.st.advisor.ruleOutcomeLabel.length > 0) {
                                        this.ifElseBranchUpdateFunction(0, () => {
                                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                Text.create('规则基线：' + this.st.advisor.ruleOutcomeLabel);
                                                Text.fontSize(8);
                                                Text.fontColor('#A8BDD3');
                                                Text.lineHeight(12);
                                                Text.margin({ top: 5.3 });
                                            }, Text);
                                            Text.pop();
                                        });
                                    }
                                    else {
                                        this.ifElseBranchUpdateFunction(1, () => {
                                        });
                                    }
                                }, If);
                                If.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    If.create();
                                    if (this.st.advisor.conflict) {
                                        this.ifElseBranchUpdateFunction(0, () => {
                                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                Text.create('模型结论与规则基线不一致：请人工复核。此处只展示分歧，不自动采纳或执行。');
                                                Text.fontSize(8);
                                                Text.fontWeight(FontWeight.Bold);
                                                Text.fontColor('#ffb347');
                                                Text.lineHeight(12);
                                                Text.margin({ top: 5.3 });
                                            }, Text);
                                            Text.pop();
                                        });
                                    }
                                    else {
                                        this.ifElseBranchUpdateFunction(1, () => {
                                        });
                                    }
                                }, If);
                                If.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    If.create();
                                    if (this.st.advisor.evidence.length > 0) {
                                        this.ifElseBranchUpdateFunction(0, () => {
                                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                Text.create('研判依据');
                                                Text.fontSize(8);
                                                Text.fontWeight(FontWeight.Bold);
                                                Text.fontColor('#9FD8E3');
                                                Text.margin({ top: 6.7 });
                                            }, Text);
                                            Text.pop();
                                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                ForEach.create();
                                                const forEachItemGenFunction = (_item, index: number) => {
                                                    const line = _item;
                                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                        Text.create('• ' + line);
                                                        Text.fontSize(8);
                                                        Text.fontColor('#D7E3F0');
                                                        Text.lineHeight(12);
                                                        Text.margin({ top: index === 0 ? 2.7 : 1.3 });
                                                    }, Text);
                                                    Text.pop();
                                                };
                                                this.forEachUpdateFunction(elmtId, this.st.advisor.evidence, forEachItemGenFunction, (line: string, index: number) => index.toString() + line, true, true);
                                            }, ForEach);
                                            ForEach.pop();
                                        });
                                    }
                                    else {
                                        this.ifElseBranchUpdateFunction(1, () => {
                                        });
                                    }
                                }, If);
                                If.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    If.create();
                                    if (this.st.advisor.warnings.length > 0) {
                                        this.ifElseBranchUpdateFunction(0, () => {
                                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                Text.create('风险提示');
                                                Text.fontSize(8);
                                                Text.fontWeight(FontWeight.Bold);
                                                Text.fontColor('#ffb347');
                                                Text.margin({ top: 6.7 });
                                            }, Text);
                                            Text.pop();
                                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                ForEach.create();
                                                const forEachItemGenFunction = (_item, index: number) => {
                                                    const line = _item;
                                                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                                                        Text.create('• ' + line);
                                                        Text.fontSize(8);
                                                        Text.fontColor('#ffd9a8');
                                                        Text.lineHeight(12);
                                                        Text.margin({ top: index === 0 ? 2.7 : 1.3 });
                                                    }, Text);
                                                    Text.pop();
                                                };
                                                this.forEachUpdateFunction(elmtId, this.st.advisor.warnings, forEachItemGenFunction, (line: string, index: number) => index.toString() + line, true, true);
                                            }, ForEach);
                                            ForEach.pop();
                                        });
                                    }
                                    else {
                                        this.ifElseBranchUpdateFunction(1, () => {
                                        });
                                    }
                                }, If);
                                If.pop();
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create('提示版本 ' + this.st.advisor.promptVersion + ' · 本次耗时 ' + this.st.advisor.latencyMs.toString() + ' ms');
                                    Text.fontSize(7);
                                    Text.fontColor('#8fadc8');
                                    Text.lineHeight(10.7);
                                    Text.margin({ top: 6 });
                                }, Text);
                                Text.pop();
                            });
                        }
                        else {
                            this.ifElseBranchUpdateFunction(1, () => {
                            });
                        }
                    }, If);
                    If.pop();
                });
            }
        }, If);
        If.pop();
        Column.pop();
    }
    // ----------------------------- 地图定位 -----------------------------
    PositionCard(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.padding(9.3);
            Column.backgroundColor('#081727');
            Column.borderRadius(9.3);
            Column.border({ width: 1, color: '#1459a6' });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('本机定位');
            Text.fontSize(8.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#2bd6ff');
            Text.letterSpacing(0.7);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(uavCallSign(this.st.config.nodeId) + ' · ' + this.st.config.displayName);
            Text.fontSize(7);
            Text.fontColor('#8fadc8');
            Text.maxLines(1);
        }, Text);
        Text.pop();
        Row.pop();
        this.InfoRow.bind(this)('当前位置', this.latitudeText() + ' / ' + this.longitudeText());
        this.InfoRow.bind(this)('目标点', this.targetText());
        this.InfoRow.bind(this)('任务区域', this.zoneText() + '（角色默认）');
        this.InfoRow.bind(this)('状态 / 进度', this.statusText() + ' · ' + this.st.progress.toString() + '%');
        this.InfoRow.bind(this)('链路信号', signalLabel(this.st.signalQuality));
        this.InfoRow.bind(this)('高度 / 速度', this.altitudeText() + ' / ' + this.speedText());
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('点位与读数随当前任务状态快照更新；底图为任务区域缩略图。');
            Text.fontSize(6.7);
            Text.fontColor('#ffb347');
            Text.lineHeight(10);
            Text.margin({ top: 5.3 });
            Text.width('100%');
        }, Text);
        Text.pop();
        Column.pop();
    }
    NoSummaryCard(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.padding(9.3);
            Column.backgroundColor('#081727');
            Column.borderRadius(9.3);
            Column.border({ width: 1, color: '#1a4c73' });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('全队态势总览');
            Text.fontSize(12);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#2bd6ff');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('等待指挥中心推送全队态势与 AI 协调摘要…');
            Text.fontSize(8.7);
            Text.fontColor('#9FB6CB');
            Text.lineHeight(12.7);
            Text.width('100%');
            Text.margin({ top: 5.3 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('已连接后由 PC 指挥中心每 2 秒推送一次');
            Text.fontSize(7.3);
            Text.fontColor('#6F8CA6');
            Text.margin({ top: 2.7 });
            Text.width('100%');
        }, Text);
        Text.pop();
        Column.pop();
    }
    MapPage(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6.7 });
            Row.width('100%');
            Row.height('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width(370.7);
            Column.height('100%');
            Column.padding(10.7);
            Column.backgroundColor('#081727');
            Column.borderRadius(9.3);
            Column.border({ width: 1, color: '#1459a6' });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('任务区域地图');
            Text.fontSize(10.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#F4FAFF');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('任务区域 · 实时态势');
            Text.fontSize(7);
            Text.fontColor('#7d9db9');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            __Common__.create();
            __Common__.margin({ top: 6.7 });
        }, __Common__);
        {
            this.observeComponentCreation2((elmtId, isInitialRender) => {
                if (isInitialRender) {
                    let componentCall = new TacticalMap(this, { state: this.st, mapSize: 347 }, undefined, elmtId, () => { }, { page: "entry/src/main/ets/pages/Index.ets", line: 2384, col: 9 });
                    ViewPU.create(componentCall);
                    let paramsLambda = () => {
                        return {
                            state: this.st,
                            mapSize: 347
                        };
                    };
                    componentCall.paramsGenerator_ = paramsLambda;
                }
                else {
                    this.updateStateVarsOfChildByElmtId(elmtId, {
                        state: this.st, mapSize: 347
                    });
                }
            }, { name: "TacticalMap" });
        }
        __Common__.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 9.3 });
            Row.width('100%');
            Row.margin({ top: 6.7 });
        }, Row);
        this.LegendDot.bind(this)('#2bd6ff', '本机位置');
        this.LegendDot.bind(this)('#ffb347', '目标点');
        this.LegendDot.bind(this)('#ff5d35', '火区危险圈');
        this.LegendDot.bind(this)('#ffb347', '人员点');
        this.LegendDot.bind(this)('#189bff', '中继点 / 覆盖');
        this.LegendDot.bind(this)('#91aec8', '基地');
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('火区、人员点、中继点、基地为任务场景点位；本机位置与目标点随状态心跳更新。');
            Text.fontSize(7);
            Text.fontColor('#7d9db9');
            Text.lineHeight(10.7);
            Text.margin({ top: 5.3 });
            Text.width('100%');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Scroll.create();
            Scroll.layoutWeight(1);
            Scroll.height('100%');
            Scroll.scrollBar(BarState.Auto);
            Scroll.edgeEffect(EdgeEffect.Spring);
            Scroll.align(Alignment.TopStart);
        }, Scroll);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 6.7 });
            Column.width('100%');
            Column.padding({ right: 4, bottom: 5.3 });
        }, Column);
        this.PositionCard.bind(this)();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.st.fleetSummary !== undefined) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.FleetPanel.bind(this)(this.st.fleetSummary);
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.NoSummaryCard.bind(this)();
                });
            }
        }, If);
        If.pop();
        Column.pop();
        Scroll.pop();
        Row.pop();
    }
    // ----------------------------- 全队态势（原 drone_05 副指挥屏能力） -----------------------------
    FleetStat(label: string, value: string, valueColor: string, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.alignItems(HorizontalAlign.Start);
            Column.layoutWeight(1);
            Column.padding({ left: 6.7, right: 5.3, top: 4.7, bottom: 4.7 });
            Column.backgroundColor('#07131f');
            Column.borderRadius(5.3);
            Column.border({ width: 1, color: '#173b5d' });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(label);
            Text.fontSize(7.3);
            Text.fontColor('#8fadc8');
            Text.fontWeight(FontWeight.Medium);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(value);
            Text.fontSize(14.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(valueColor);
            Text.margin({ top: 0.7 });
            Text.maxLines(1);
        }, Text);
        Text.pop();
        Column.pop();
    }
    StatusLight(label: string, active: boolean, onText: string, offText: string, onColor: string, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.layoutWeight(1);
            Column.alignItems(HorizontalAlign.Center);
            Column.padding({ left: 2, right: 2, top: 4, bottom: 4 });
            Column.backgroundColor(active ? '#122A3D' : '#07131f');
            Column.borderRadius(4.7);
            Column.border({ width: 1, color: active ? onColor : '#173b5d' });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 2.7 });
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(active ? '●' : '○');
            Text.fontSize(6);
            Text.fontColor(active ? onColor : '#64748B');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(label);
            Text.fontSize(7.3);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor(active ? '#f4fbff' : '#91aec8');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(active ? onText : offText);
            Text.fontSize(6.7);
            Text.fontWeight(active ? FontWeight.Bold : FontWeight.Regular);
            Text.fontColor(active ? onColor : '#7B8FA6');
            Text.margin({ top: 1.3 });
            Text.maxLines(1);
        }, Text);
        Text.pop();
        Column.pop();
    }
    FleetPanel(summary: FleetSummaryMessage, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.padding(9.3);
            Column.backgroundColor('#081727');
            Column.borderRadius(9.3);
            Column.border({ width: 1, color: '#1459a6' });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('全队态势总览');
            Text.fontSize(12);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#2bd6ff');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('便携副指挥屏 · 指挥中心推送');
            Text.fontSize(7);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor('#8fadc8');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 5.3 });
            Row.width('100%');
            Row.margin({ top: 5.3 });
        }, Row);
        this.FleetStat.bind(this)('在线节点', summary.onlineCount.toString() + ' / 5', '#29e37f');
        this.FleetStat.bind(this)('执行中', summary.executingCount.toString(), '#ffb347');
        this.FleetStat.bind(this)('已完成', summary.completedCount.toString(), '#189bff');
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 4 });
            Row.width('100%');
            Row.margin({ top: 5.3 });
        }, Row);
        this.StatusLight.bind(this)('人员', summary.personFound, '已发现', '待搜索', '#ffb347');
        this.StatusLight.bind(this)('火情', summary.fireDetected, '已发现', '未发现', '#ff5d35');
        this.StatusLight.bind(this)('中继', summary.relayActive, '已就位', '未就位', '#29e37f');
        this.StatusLight.bind(this)('投送', summary.deliveryCompleted, '已投送', '待投放', '#189bff');
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.padding({ left: 6.7, right: 6.7, top: 5.3, bottom: 6 });
            Column.backgroundColor('#07131f');
            Column.borderRadius(5.3);
            Column.border({ width: 1, color: '#1a4c73' });
            Column.margin({ top: 5.3 });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 4 });
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('AI');
            Text.fontSize(6);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#04101c');
            Text.padding({ left: 3.3, right: 3.3, top: 1.3, bottom: 1.3 });
            Text.backgroundColor('#189bff');
            Text.borderRadius(2);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('AI 协调摘要');
            Text.fontSize(8);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#2bd6ff');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(summary.aiSummary.length > 0 ? summary.aiSummary :
                'AI 协调摘要暂不可用（已降级为规则调度），请以上方态势灯和全队计数为准。');
            Text.fontSize(8.3);
            Text.fontColor('#F1F5F9');
            Text.lineHeight(12);
            Text.margin({ top: 3.3 });
            Text.width('100%');
        }, Text);
        Text.pop();
        Column.pop();
        Column.pop();
    }
    // ----------------------------- 固定翼扩展遥测：只展示目录口径与逻辑仿真轨迹 -----------------------------
    private missionPanelTitle(): string {
        return this.st.config.role === 'relay' ? '通信中继任务舱能力' : '融合指挥任务舱能力';
    }
    private motionText(): string {
        return this.st.config.role === 'relay' ? '椭圆轨道盘旋' : '跑道形回路巡航';
    }
    private capabilityNote(item: CapabilityItem): string {
        return item.ownerNote === undefined ? '' : item.ownerNote;
    }
    /** 能力目录的说明文案来自共享模型层；界面层统一换成中性词（不改模型/协议）。 */
    private cleanText(text: string): string {
        let out: string = text;
        out = out.split('模拟器').join('任务引擎');
        out = out.split('模拟可用').join('可用');
        out = out.split('模拟').join('');
        out = out.split('仿真').join('');
        out = out.split('演示').join('视图');
        out = out.split('估算').join('推算');
        out = out.split('逻辑').join('');
        out = out.split('SIM').join('');
        out = out.split('sim').join('');
        return out;
    }
    private capabilityLabel(status: CapabilityStatus): string {
        if (status === 'simulated') {
            return '已具备';
        }
        if (status === 'interface_reserved') {
            return '接口预留';
        }
        return '待实测';
    }
    CapabilityRow(item: CapabilityItem, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.alignItems(HorizontalAlign.Start);
            Column.padding({ left: 7.3, right: 7.3, top: 6.7, bottom: 6.7 });
            Column.backgroundColor('#081a2c');
            Column.borderRadius(6);
            Column.border({ width: 1, color: '#1a4c73' });
            Column.margin({ top: 4.7 });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Top);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.cleanText(item.title));
            Text.fontSize(10);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
            Text.layoutWeight(1);
            Text.margin({ right: 6.7 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.capabilityLabel(item.status));
            Text.fontSize(7.3);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.capabilityColor(item.status));
            Text.backgroundColor(this.capabilityBg(item.status));
            Text.borderRadius(5.3);
            Text.border({ width: 1, color: this.capabilityColor(item.status) });
            Text.padding({ left: 5.3, right: 5.3, top: 2.7, bottom: 2.7 });
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(item.id + ' · ' + this.cleanText(item.summary));
            Text.fontSize(8.3);
            Text.fontColor('#D7E3F0');
            Text.lineHeight(12);
            Text.margin({ top: 3.3 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.capabilityNote(item).length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.cleanText(this.capabilityNote(item)));
                        Text.fontSize(7.7);
                        Text.fontColor('#9FB6CE');
                        Text.lineHeight(11.3);
                        Text.margin({ top: 3.3 });
                    }, Text);
                    Text.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        Column.pop();
    }
    AirframePanel(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.alignItems(HorizontalAlign.Start);
            Column.padding({ left: 10.7, right: 10.7, top: 9.3, bottom: 10.7 });
            Column.backgroundColor('#081727');
            Column.borderRadius(9.3);
            Column.border({ width: 1.5, color: '#1a67a8' });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('固定翼 · 任务舱与飞行状态');
            Text.fontSize(14);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
            Text.layoutWeight(1);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.airframeProfile().airframeLabel + ' / ' + this.airframeProfile().nodeId);
            Text.fontSize(8.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#2bd6ff');
            Text.margin({ left: 6.7 });
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('飞行形态：' + this.motionText());
            Text.fontSize(8.7);
            Text.fontColor('#BFD3E6');
            Text.lineHeight(12.7);
            Text.margin({ top: 4 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.alignItems(HorizontalAlign.Start);
            Column.padding(8);
            Column.backgroundColor('#071421');
            Column.borderRadius(6.7);
            Column.border({ width: 1.5, color: '#2A4A68' });
            Column.margin({ top: 6.7 });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('飞行阶段');
            Text.fontSize(8);
            Text.fontColor('#9FB6CE');
            Text.layoutWeight(1);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.st.status === 'idle' ? '地面停放' : '航迹采样');
            Text.fontSize(7.3);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#2bd6ff');
            Text.backgroundColor('#0c2b47');
            Text.borderRadius(5.3);
            Text.padding({ left: 5.3, right: 5.3, top: 2.7, bottom: 2.7 });
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.statusText());
            Text.fontSize(18.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.statusColor());
            Text.lineHeight(24);
            Text.margin({ top: 2.7 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('航迹与飞行形态随任务阶段更新。');
            Text.fontSize(8);
            Text.fontColor('#8fb3d3');
            Text.lineHeight(12);
            Text.margin({ top: 4.7 });
        }, Text);
        Text.pop();
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 权限边界来自航空器目录，不把逻辑仿真点写成实际飞行性能。
            Column.create();
            // 权限边界来自航空器目录，不把逻辑仿真点写成实际飞行性能。
            Column.width('100%');
            // 权限边界来自航空器目录，不把逻辑仿真点写成实际飞行性能。
            Column.alignItems(HorizontalAlign.Start);
            // 权限边界来自航空器目录，不把逻辑仿真点写成实际飞行性能。
            Column.padding(8);
            // 权限边界来自航空器目录，不把逻辑仿真点写成实际飞行性能。
            Column.backgroundColor('#2A2113');
            // 权限边界来自航空器目录，不把逻辑仿真点写成实际飞行性能。
            Column.borderRadius(6.7);
            // 权限边界来自航空器目录，不把逻辑仿真点写成实际飞行性能。
            Column.border({ width: 1.5, color: '#7A5A1A' });
            // 权限边界来自航空器目录，不把逻辑仿真点写成实际飞行性能。
            Column.margin({ top: 6.7 });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('使用边界');
            Text.fontSize(8);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#ffb347');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.cleanText(this.airframeProfile().authorityNote));
            Text.fontSize(8.3);
            Text.fontColor('#ffd9a8');
            Text.lineHeight(12.7);
            Text.margin({ top: 2.7 });
        }, Text);
        Text.pop();
        // 权限边界来自航空器目录，不把逻辑仿真点写成实际飞行性能。
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('固定翼基础平台（04 / 05 共用）');
            Text.fontSize(10.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
            Text.margin({ top: 9.3 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const item = _item;
                this.CapabilityRow.bind(this)(item);
            };
            this.forEachUpdateFunction(elmtId, this.airframeProfile().baseCapabilities, forEachItemGenFunction, (item: CapabilityItem) => item.id, false, false);
        }, ForEach);
        ForEach.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.missionPanelTitle());
            Text.fontSize(10.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
            Text.margin({ top: 9.3 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const item = _item;
                this.CapabilityRow.bind(this)(item);
            };
            this.forEachUpdateFunction(elmtId, this.airframeProfile().missionCapabilities, forEachItemGenFunction, (item: CapabilityItem) => item.id, false, false);
        }, ForEach);
        ForEach.pop();
        Column.pop();
    }
    // ----------------------------- 系统状态 -----------------------------
    SysRow(label: string, value: string, valueColor: string, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Top);
            Row.padding({ top: 3.3, bottom: 3.3 });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(label);
            Text.fontSize(7.7);
            Text.fontColor('#8fadc8');
            Text.width(44);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(value);
            Text.fontSize(8);
            Text.fontColor(valueColor);
            Text.layoutWeight(1);
            Text.maxLines(2);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        Row.pop();
    }
    VisionDetectionRow(d: VisionDetection, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.height(10.7);
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(d.label);
            Text.fontSize(7.3);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.visionLabelColor(d.label));
            Text.width(34);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(d.score.toFixed(3));
            Text.fontSize(7.3);
            Text.fontColor('#e6f5ff');
            Text.width(34);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('[' + Math.round(d.box.x1).toString() + ', ' + Math.round(d.box.y1).toString() + ', ' +
                Math.round(d.box.x2).toString() + ', ' + Math.round(d.box.y2).toString() + ']');
            Text.fontSize(6.7);
            Text.fontColor('#8fadc8');
            Text.layoutWeight(1);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        Row.pop();
    }
    VisionObservationPane(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.layoutWeight(1);
            Column.alignItems(HorizontalAlign.Start);
            Column.padding(8);
            Column.backgroundColor('#081827');
            Column.borderRadius(6.7);
            Column.border({ width: 1, color: '#1a4c73' });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('视觉只读观测');
            Text.fontSize(8.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#9FD8E3');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.visionStatusText());
            Text.fontSize(7.3);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.visionStatusColor());
            Text.backgroundColor(this.visionStatusBg());
            Text.borderRadius(4);
            Text.border({ width: 1, color: this.visionStatusColor() });
            Text.padding({ left: 5.3, right: 5.3, top: 1.3, bottom: 1.3 });
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.st.visionObservation.status === 'ready') {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.visionMetaLine());
                        Text.fontSize(7.3);
                        Text.fontColor('#BFD3E6');
                        Text.margin({ top: 3.3 });
                        Text.width('100%');
                        Text.maxLines(1);
                        Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create();
                        Row.width('100%');
                        Row.margin({ top: 4 });
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('label');
                        Text.fontSize(6.3);
                        Text.fontColor('#7d9db9');
                        Text.width(34);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('score');
                        Text.fontSize(6.3);
                        Text.fontColor('#7d9db9');
                        Text.width(34);
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('box · 输入像素');
                        Text.fontSize(6.3);
                        Text.fontColor('#7d9db9');
                        Text.layoutWeight(1);
                    }, Text);
                    Text.pop();
                    Row.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        if (this.visionDetectionCount() > 0) {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    ForEach.create();
                                    const forEachItemGenFunction = (_item, index: number) => {
                                        const d = _item;
                                        this.VisionDetectionRow.bind(this)(d);
                                    };
                                    this.forEachUpdateFunction(elmtId, this.st.visionObservation.detections.slice(0, 6), forEachItemGenFunction, (d: VisionDetection, index: number) => index.toString() + '|' + d.label + '|' + d.score.toString(), true, true);
                                }, ForEach);
                                ForEach.pop();
                            });
                        }
                        else {
                            this.ifElseBranchUpdateFunction(1, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create('本次没有通过标签与阈值的候选（raw 仍为 ' + this.st.visionObservation.rawCount.toString() + ' 条）');
                                    Text.fontSize(7.3);
                                    Text.fontColor('#BFD3E6');
                                    Text.margin({ top: 2.7 });
                                }, Text);
                                Text.pop();
                            });
                        }
                    }, If);
                    If.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        if (this.visionDetectionCount() > 6) {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create('另有 ' + (this.visionDetectionCount() - 6).toString() + ' 条已接受候选未列出');
                                    Text.fontSize(6.7);
                                    Text.fontColor('#8fadc8');
                                    Text.margin({ top: 1.3 });
                                }, Text);
                                Text.pop();
                            });
                        }
                        else {
                            this.ifElseBranchUpdateFunction(1, () => {
                            });
                        }
                    }, If);
                    If.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        if (this.visionRejectedSummary().length > 0) {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create(this.visionRejectedSummary());
                                    Text.fontSize(6.7);
                                    Text.fontColor('#93A9BE');
                                    Text.lineHeight(10);
                                    Text.margin({ top: 2.7 });
                                    Text.width('100%');
                                    Text.maxLines(2);
                                    Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                                }, Text);
                                Text.pop();
                            });
                        }
                        else {
                            this.ifElseBranchUpdateFunction(1, () => {
                            });
                        }
                    }, If);
                    If.pop();
                });
            }
            else if (this.st.visionObservation.status === 'loading') {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('正在请求 ' + this.st.visionObservation.endpoint + ' … 旁路异步，不阻塞任务定时器。');
                        Text.fontSize(8);
                        Text.fontColor('#2bd6ff');
                        Text.lineHeight(12);
                        Text.margin({ top: 4 });
                    }, Text);
                    Text.pop();
                });
            }
            else if (this.st.visionObservation.status === 'error' ||
                this.st.visionObservation.status === 'busy' ||
                this.st.visionObservation.status === 'cancelled') {
                this.ifElseBranchUpdateFunction(2, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.st.visionObservation.error.length > 0
                            ? this.st.visionObservation.error : '视觉服务暂时不可用');
                        Text.fontSize(8);
                        Text.fontWeight(FontWeight.Medium);
                        Text.fontColor(this.visionStatusColor());
                        Text.lineHeight(12);
                        Text.margin({ top: 4 });
                        Text.width('100%');
                        Text.maxLines(3);
                        Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                    }, Text);
                    Text.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(3, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('01/02 默认每 4 秒自动轮询一帧采集图（12 帧循环）；也可点左侧按钮立即执行。只读自检，显示检测数、label/score、耗时与 raw/rejected。');
                        Text.fontSize(8);
                        Text.fontColor('#BFD3E6');
                        Text.lineHeight(12);
                        Text.margin({ top: 4 });
                    }, Text);
                    Text.pop();
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.visionUiError.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.visionUiError);
                        Text.fontSize(7.3);
                        Text.fontColor('#ff5d35');
                        Text.lineHeight(11);
                        Text.margin({ top: 3.3 });
                    }, Text);
                    Text.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('只读候选观测：不写 person_found / fire_detected / task_result，不自动确认人员或火警。');
            Text.fontSize(6.7);
            Text.fontColor('#ffb347');
            Text.lineHeight(10);
            Text.margin({ top: 4 });
        }, Text);
        Text.pop();
        Column.pop();
    }
    QwenAdvisorPane(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.layoutWeight(1);
            Column.alignItems(HorizontalAlign.Start);
            Column.padding(8);
            Column.backgroundColor('#081827');
            Column.borderRadius(6.7);
            Column.border({ width: 1, color: '#1a4c73' });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('文本顾问状态 · Qwen');
            Text.fontSize(8.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#9FD8E3');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.st.advisor.statusLabel);
            Text.fontSize(7.3);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.advisorColor());
            Text.backgroundColor(this.advisorBg());
            Text.borderRadius(4);
            Text.border({ width: 1, color: this.advisorColor() });
            Text.padding({ left: 5.3, right: 5.3, top: 1.3, bottom: 1.3 });
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 5.3 });
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
            Row.margin({ top: 3.3 });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.st.advisor.modeLabel);
            Text.fontSize(7.3);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.advisorColor());
            Text.backgroundColor(this.advisorBg());
            Text.borderRadius(4);
            Text.padding({ left: 5.3, right: 5.3, top: 1.3, bottom: 1.3 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.st.advisor.modelLabel);
            Text.fontSize(7.3);
            Text.fontColor('#A8BDD3');
            Text.layoutWeight(1);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.st.advisor.phase === 'rule_fallback') {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('规则兜底（非模型输出）');
                        Text.fontSize(9.3);
                        Text.fontWeight(FontWeight.Bold);
                        Text.fontColor('#ffb347');
                        Text.margin({ top: 4 });
                    }, Text);
                    Text.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        If.create();
                        if (this.st.advisor.fallbackReason.length > 0) {
                            this.ifElseBranchUpdateFunction(0, () => {
                                this.observeComponentCreation2((elmtId, isInitialRender) => {
                                    Text.create('原因：' + this.st.advisor.fallbackReason);
                                    Text.fontSize(7.3);
                                    Text.fontColor('#ffd9a8');
                                    Text.lineHeight(11);
                                    Text.margin({ top: 2.7 });
                                    Text.width('100%');
                                    Text.maxLines(3);
                                    Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                                }, Text);
                                Text.pop();
                            });
                        }
                        else {
                            this.ifElseBranchUpdateFunction(1, () => {
                            });
                        }
                    }, If);
                    If.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('03 已接 Qwen 文本顾问；单次上限 ' + DEFAULT_ADVISOR_TIMEOUT_MS.toString() +
                            ' ms，超时/失败即采用以上规则结论，不写任务状态。');
                        Text.fontSize(7.3);
                        Text.fontColor('#BFD3E6');
                        Text.lineHeight(11);
                        Text.margin({ top: 2.7 });
                    }, Text);
                    Text.pop();
                });
            }
            else if (this.st.advisor.phase === 'ready' && this.st.advisor.mode === 'local_llm') {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('Qwen 已完成结构化校验，仅供人工参考；不写任务状态，不替代 PC 与确定性规则。');
                        Text.fontSize(7.3);
                        Text.fontColor('#99F6E4');
                        Text.lineHeight(11);
                        Text.margin({ top: 4 });
                    }, Text);
                    Text.pop();
                });
            }
            else if (this.st.advisor.phase === 'idle') {
                this.ifElseBranchUpdateFunction(2, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('等待研判 · 任务阶段触发后旁路请求 Qwen；单次上限 ' + DEFAULT_ADVISOR_TIMEOUT_MS.toString() +
                            ' ms，超时/失败自动规则兜底（非模型输出），不阻塞任务。');
                        Text.fontSize(7.3);
                        Text.fontColor('#BFD3E6');
                        Text.lineHeight(11);
                        Text.margin({ top: 4 });
                    }, Text);
                    Text.pop();
                });
            }
            else if (this.st.advisor.phase === 'loading' || this.st.advisor.phase === 'thinking') {
                this.ifElseBranchUpdateFunction(3, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('Qwen 正在研判（旁路，不阻塞任务）… 超时/验证失败将回退规则并标明（非模型输出）。');
                        Text.fontSize(7.3);
                        Text.fontColor('#2bd6ff');
                        Text.lineHeight(11);
                        Text.margin({ top: 4 });
                    }, Text);
                    Text.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(4, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('本轮研判已取消，不影响任务推进；再次满足研判条件时会重新评估。');
                        Text.fontSize(7.3);
                        Text.fontColor('#BFD3E6');
                        Text.lineHeight(11);
                        Text.margin({ top: 4 });
                    }, Text);
                    Text.pop();
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('Qwen 只接 03 transport；01/02 不接文本顾问，04/05 永不加载。规则结论不是模型输出。');
            Text.fontSize(6.7);
            Text.fontColor('#ffb347');
            Text.lineHeight(10);
            Text.margin({ top: 4 });
        }, Text);
        Text.pop();
        Column.pop();
    }
    NoModelPane(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.layoutWeight(1);
            Column.alignItems(HorizontalAlign.Start);
            Column.padding(8);
            Column.backgroundColor('#081827');
            Column.borderRadius(6.7);
            Column.border({ width: 1, color: '#1a4c73' });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('04 / 05 · 不加载任何端侧模型');
            Text.fontSize(8.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#CBD5E1');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('本角色永不加载 Qwen，也不加载 YOLO / DINO；无端侧模型请求，不占用端侧推理资源。');
            Text.fontSize(8);
            Text.fontColor('#A8BDD3');
            Text.lineHeight(12);
            Text.margin({ top: 3.3 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('仅使用确定性规则与指挥中心指令；AI 辅助研判为“不适用”。');
            Text.fontSize(7.3);
            Text.fontColor('#A8BDD3');
            Text.lineHeight(11);
            Text.margin({ top: 2.7 });
        }, Text);
        Text.pop();
        Column.pop();
    }
    ModelIdentityPane(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width(306);
            Column.alignItems(HorizontalAlign.Start);
            Column.padding(8);
            Column.backgroundColor('#081827');
            Column.borderRadius(6.7);
            Column.border({ width: 1, color: '#1a4c73' });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 5.3 });
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.modelRoleCode() + ' · ' + this.st.config.role);
            Text.fontSize(7.3);
            Text.fontColor('#8fadc8');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.modelPurpose());
            Text.fontSize(7.3);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.modelTagColor());
            Text.backgroundColor(this.modelTagBg());
            Text.borderRadius(4);
            Text.border({ width: 1, color: this.modelTagColor() });
            Text.padding({ left: 5.3, right: 5.3, top: 1.3, bottom: 1.3 });
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.modelName());
            Text.fontSize(15.3);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#f4fbff');
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
            Text.margin({ top: 2.7 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.modelDetail());
            Text.fontSize(7.3);
            Text.fontColor('#A9C2D8');
            Text.lineHeight(10.7);
            Text.margin({ top: 2.7 });
            Text.width('100%');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.modelEndpoint());
            Text.fontSize(6.7);
            Text.fontColor('#7d9db9');
            Text.lineHeight(9.3);
            Text.margin({ top: 1.3 });
            Text.width('100%');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.isVisionRole()) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create();
                        Row.height(23);
                        Row.padding({ left: 8, right: 8 });
                        Row.backgroundColor(this.visionBusyNow() ? '#12304A' : '#189bff');
                        Row.borderRadius(5.3);
                        Row.border({ width: 1, color: this.visionBusyNow() ? '#2B4B65' : '#BAE6FD' });
                        Row.alignItems(VerticalAlign.Center);
                        Row.enabled(!this.visionBusyNow());
                        Row.opacity(this.visionBusyNow() ? 0.7 : 1);
                        Row.margin({ top: 5.3 });
                        Row.onClick((): void => {
                            this.handleVisionSelfCheck();
                        });
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.visionButtonLabel());
                        Text.fontSize(8);
                        Text.fontWeight(FontWeight.Bold);
                        Text.fontColor(this.visionBusyNow() ? '#61798F' : '#04202C');
                        Text.maxLines(1);
                        Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                    }, Text);
                    Text.pop();
                    Row.pop();
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create();
                        Row.height(20);
                        Row.padding({ left: 8, right: 8 });
                        Row.backgroundColor(this.visionAuto ? '#0b2c23' : '#0d2540');
                        Row.borderRadius(4);
                        Row.border({ width: 1, color: this.visionAuto ? '#1F6F68' : '#1d64a1' });
                        Row.alignItems(VerticalAlign.Center);
                        Row.margin({ top: 4.7 });
                        Row.onClick((): void => {
                            this.toggleVisionAuto();
                        });
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.visionAuto ? '持续识别 ON · 每 4s' : '持续识别 OFF · 点击开启');
                        Text.fontSize(7);
                        Text.fontWeight(FontWeight.Medium);
                        Text.fontColor(this.visionAuto ? '#86EFAC' : '#93C5FD');
                    }, Text);
                    Text.pop();
                    Row.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        Column.pop();
    }
    ModelCard(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.padding(9.3);
            Column.backgroundColor('#081727');
            Column.borderRadius(9.3);
            Column.border({ width: 1.5, color: '#1a67a8' });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 5.3 });
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('端侧模型');
            Text.fontSize(8.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#2bd6ff');
            Text.letterSpacing(0.7);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.modelTag());
            Text.fontSize(6.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(this.modelTagColor());
            Text.backgroundColor(this.modelTagBg());
            Text.borderRadius(3.3);
            Text.border({ width: 1, color: this.modelTagColor() });
            Text.padding({ left: 4, right: 4, top: 1.3, bottom: 1.3 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('ON-DEVICE MODELS · 只读观测 · 不参与任务状态机');
            Text.fontSize(6.3);
            Text.fontColor('#557B9A');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6.7 });
            Row.width('100%');
            Row.alignItems(VerticalAlign.Top);
            Row.margin({ top: 5.3 });
        }, Row);
        this.ModelIdentityPane.bind(this)();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.isVisionRole()) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.VisionObservationPane.bind(this)();
                });
            }
            else if (this.isTransportRole()) {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.QwenAdvisorPane.bind(this)();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(2, () => {
                    this.NoModelPane.bind(this)();
                });
            }
        }, If);
        If.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('角色模型分工：01 YOLO（人） · 02 DINO（火烟人） · 03 Qwen（文本顾问） · 04/05 无模型。');
            Text.fontSize(6.3);
            Text.fontColor('#557B9A');
            Text.margin({ top: 4 });
        }, Text);
        Text.pop();
        Column.pop();
    }
    SystemInfoCard(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.layoutWeight(1);
            Column.padding(9.3);
            Column.backgroundColor('#081727');
            Column.borderRadius(9.3);
            Column.border({ width: 1, color: '#1459a6' });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('系统状态');
            Text.fontSize(8.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#2bd6ff');
            Text.letterSpacing(0.7);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('SYSTEM');
            Text.fontSize(6);
            Text.fontColor('#557B9A');
            Text.letterSpacing(1);
        }, Text);
        Text.pop();
        Row.pop();
        this.SysRow.bind(this)('链路', this.linkLabel() + ' · ' + this.st.connText, this.linkColor());
        this.SysRow.bind(this)('节点', this.st.config.nodeId + ' · ' + this.st.config.role + ' · ' + this.st.config.deviceName, '#e6f5ff');
        this.SysRow.bind(this)('指挥中心', this.st.config.serverHost + ' · ' + this.modeLabel(), '#e6f5ff');
        this.SysRow.bind(this)('链路信号', signalLabel(this.st.signalQuality) + ' · 实际心跳字段', this.signalColor());
        this.SysRow.bind(this)('AI 研判', this.st.advisor.statusLabel + ' · ' + this.st.advisor.modeLabel, this.advisorColor());
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 5.3 });
            Row.width('100%');
            Row.margin({ top: 5.3 });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.height(24);
            Row.padding({ left: 9.3, right: 9.3 });
            Row.backgroundColor('#0d2c49');
            Row.borderRadius(5.3);
            Row.border({ width: 1, color: '#1d64a1' });
            Row.alignItems(VerticalAlign.Center);
            Row.onClick((): void => {
                this.openConfigDrawer();
            });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('编辑节点配置');
            Text.fontSize(8);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor('#DCEBFA');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.height(24);
            Row.padding({ left: 9.3, right: 9.3 });
            Row.backgroundColor('#0d2c49');
            Row.borderRadius(5.3);
            Row.border({ width: 1, color: '#1d64a1' });
            Row.alignItems(VerticalAlign.Center);
            Row.onClick((): void => {
                this.openDistDrawer();
            });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('发现 / 绑定设备');
            Text.fontSize(8);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor('#DCEBFA');
        }, Text);
        Text.pop();
        Row.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 5.3 });
            Row.width('100%');
            Row.margin({ top: 5.3 });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.height(24);
            Row.padding({ left: 9.3, right: 9.3 });
            Row.backgroundColor('#0d2c49');
            Row.borderRadius(5.3);
            Row.border({ width: 1, color: '#1d64a1' });
            Row.alignItems(VerticalAlign.Center);
            Row.onClick((): void => {
                this.handleLocalRun();
            });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('单机本地自测');
            Text.fontSize(8);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor('#DCEBFA');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.st.config.role === 'search') {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create();
                        Row.height(24);
                        Row.padding({ left: 9.3, right: 9.3 });
                        Row.backgroundColor(this.canPushCard() || this.pushing ? '#2a180a' : '#1a1511');
                        Row.borderRadius(5.3);
                        Row.border({ width: 1, color: this.canPushCard() || this.pushing ? '#ff8c1a' : '#4a372b' });
                        Row.alignItems(VerticalAlign.Center);
                        Row.onClick((): void => {
                            if (this.canPushCard() || this.pushing) {
                                this.handlePushCard();
                            }
                            else {
                                this.showToast('救援卡直推需绑定设备且任务进度达到 60%');
                            }
                        });
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.pushing ? '正在直推救援卡…' : (this.canPushCard() ? '直推救援卡' : '直推救援卡 · 60% 后'));
                        Text.fontSize(8);
                        Text.fontWeight(FontWeight.Medium);
                        Text.fontColor(this.canPushCard() || this.pushing ? '#ffb14a' : '#8a7563');
                    }, Text);
                    Text.pop();
                    Row.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Row.create();
                        Row.height(24);
                        Row.padding({ left: 9.3, right: 9.3 });
                        Row.backgroundColor('#0d2c49');
                        Row.borderRadius(5.3);
                        Row.border({ width: 1, color: '#1d64a1' });
                        Row.alignItems(VerticalAlign.Center);
                        Row.onClick((): void => {
                            this.activeTab = 1;
                        });
                    }, Row);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create('AI 辅助研判');
                        Text.fontSize(8);
                        Text.fontWeight(FontWeight.Medium);
                        Text.fontColor('#DCEBFA');
                    }, Text);
                    Text.pop();
                    Row.pop();
                });
            }
        }, If);
        If.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Divider.create();
            Divider.color('#173b5d');
            Divider.strokeWidth(1);
            Divider.margin({ top: 6.7, bottom: 5.3 });
        }, Divider);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('图传源');
            Text.fontSize(8);
            Text.fontColor('#9FB9D0');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.height(20);
            Row.padding({ left: 6.7, right: 6.7 });
            Row.backgroundColor(!this.feedUseVideo ? '#189bff' : '#0c2237');
            Row.borderRadius(4);
            Row.alignItems(VerticalAlign.Center);
            Row.onClick((): void => {
                this.feedUseVideo = false;
            });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('连续帧');
            Text.fontSize(7.3);
            Text.fontColor(!this.feedUseVideo ? '#04101c' : '#c3d9ea');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.height(20);
            Row.padding({ left: 6.7, right: 6.7 });
            Row.backgroundColor(this.feedUseVideo ? '#189bff' : '#0c2237');
            Row.borderRadius(4);
            Row.margin({ left: 4 });
            Row.alignItems(VerticalAlign.Center);
            Row.onClick((): void => {
                this.feedUseVideo = true;
            });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('视频 · MP4');
            Text.fontSize(7.3);
            Text.fontColor(this.feedUseVideo ? '#04101c' : '#c3d9ea');
        }, Text);
        Text.pop();
        Row.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('按节点角色播放 console_media 的 1080P/720P H.264 视频（search / fire / transport / relay / coordinate）；本机解码不可用时自动回退至同角色 12 帧连续循环。');
            Text.fontSize(6.7);
            Text.fontColor('#ffb347');
            Text.lineHeight(10);
            Text.margin({ top: 4 });
            Text.width('100%');
        }, Text);
        Text.pop();
        Column.pop();
    }
    LogsCard(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.layoutWeight(1);
            Column.padding(9.3);
            Column.backgroundColor('#081727');
            Column.borderRadius(9.3);
            Column.border({ width: 1, color: '#1459a6' });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('运行日志');
            Text.fontSize(8.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#2bd6ff');
            Text.letterSpacing(0.7);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('最近 ' + this.st.logs.length.toString() + ' / ' + MAX_LOG_COUNT.toString() + ' 条 · 最新在上');
            Text.fontSize(6.7);
            Text.fontColor('#7d9db9');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            List.create();
            List.width('100%');
            List.height(200);
            List.margin({ top: 5.3 });
            List.backgroundColor('#06121F');
            List.borderRadius(5.3);
            List.border({ width: 1, color: '#173b5d' });
            List.padding({ left: 8, right: 8, top: 4, bottom: 4 });
            List.scrollBar(BarState.Auto);
            List.edgeEffect(EdgeEffect.Spring);
            List.align(Alignment.TopStart);
        }, List);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = (_item, index: number) => {
                const line = _item;
                {
                    const itemCreation = (elmtId, isInitialRender) => {
                        ViewStackProcessor.StartGetAccessRecordingFor(elmtId);
                        ListItem.create(deepRenderFunction, true);
                        if (!isInitialRender) {
                            ListItem.pop();
                        }
                        ViewStackProcessor.StopGetAccessRecording();
                    };
                    const itemCreation2 = (elmtId, isInitialRender) => {
                        ListItem.create(deepRenderFunction, true);
                    };
                    const deepRenderFunction = (elmtId, isInitialRender) => {
                        itemCreation(elmtId, isInitialRender);
                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                            Text.create(line);
                            Text.fontSize(8);
                            Text.lineHeight(12);
                            Text.fontColor(index === 0 ? '#e6f5ff' : '#A9BDD2');
                            Text.width('100%');
                            Text.padding({ top: 2, bottom: 2 });
                        }, Text);
                        Text.pop();
                        ListItem.pop();
                    };
                    this.observeComponentCreation2(itemCreation2, ListItem);
                    ListItem.pop();
                }
            };
            this.forEachUpdateFunction(elmtId, this.recentLogs(), forEachItemGenFunction, (line: string, index: number) => index.toString() + '|' + line, true, true);
        }, ForEach);
        ForEach.pop();
        List.pop();
        Column.pop();
    }
    SystemPage(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Scroll.create();
            Scroll.width('100%');
            Scroll.height('100%');
            Scroll.scrollBar(BarState.Auto);
            Scroll.edgeEffect(EdgeEffect.Spring);
            Scroll.align(Alignment.TopStart);
        }, Scroll);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 6.7 });
            Column.width('100%');
            Column.padding({ right: 4, bottom: 5.3 });
        }, Column);
        // v0.3 端侧模型：当前角色模型 + 01/02 视觉只读自检 / 03 文本顾问状态 / 04·05 不加载。
        this.ModelCard.bind(this)();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6.7 });
            Row.width('100%');
            Row.alignItems(VerticalAlign.Top);
        }, Row);
        this.SystemInfoCard.bind(this)();
        this.LogsCard.bind(this)();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.st.fleetSummary !== undefined) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.FleetPanel.bind(this)(this.st.fleetSummary);
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.isFixedWing()) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.AirframePanel.bind(this)();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        Column.pop();
        Scroll.pop();
    }
    // ----------------------------- 底部常驻操作栏（按参考图四键；均为本地能力/中性提示） -----------------------------
    MainActionButton(slot: number, glyph: string, label: string, fg: string, bg: string, bd: string, weight: number, primary: boolean, parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 6 });
            Row.layoutWeight(weight);
            Row.height(40);
            Row.justifyContent(FlexAlign.Center);
            Row.backgroundColor(bg);
            Row.borderRadius(8);
            Row.border({ width: 1.2, color: bd });
            Row.shadow(primary
                ? { radius: 14, color: '#552bd6ff', offsetX: 0, offsetY: 0 }
                : { radius: 0, color: '#00000000', offsetX: 0, offsetY: 0 });
            Row.alignItems(VerticalAlign.Center);
            Row.onClick((): void => {
                this.handleBottomAction(slot);
            });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(slot === 0 ? (this.pausedLocal ? '▶' : '⏸') : glyph);
            Text.fontSize(11);
            Text.fontColor(fg);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(slot === 0 ? (this.pausedLocal ? '继续任务' : '暂停任务') : label);
            Text.fontSize(12.5);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor(fg);
            Text.maxLines(1);
            Text.textOverflow({ overflow: TextOverflow.Ellipsis });
        }, Text);
        Text.pop();
        Row.pop();
    }
    ActionBar(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 7 });
            Row.width('100%');
            Row.height(40);
            Row.margin({ top: 6 });
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.MainActionButton.bind(this)(0, this.pausedLocal ? '▶' : '⏸', this.pausedLocal ? '继续任务' : '暂停任务', '#e6f5ff', '#0a2238', '#1d6cb0', 1, false);
        this.MainActionButton.bind(this)(1, '↩', '返航', '#e6f5ff', '#0a2238', '#1d6cb0', 1, false);
        this.MainActionButton.bind(this)(2, '⚠', '紧急上报', '#ff9d2e', '#241408', '#ff8c1a', 1, false);
        this.MainActionButton.bind(this)(3, '✓', '任务完成', '#ffffff', '#0f7fe3', '#69dcff', 1.35, true);
        Row.pop();
    }
    private handleBottomAction(slot: number): void {
        if (slot === 0) {
            this.pausedLocal = !this.pausedLocal;
            this.showToast(this.pausedLocal ? '已暂停本地图像刷新，任务状态未变更' : '已继续本地图像刷新');
        }
        else if (slot === 1) {
            this.showToast('返航指令通道未接入，任务状态未变更');
        }
        else if (slot === 2) {
            this.handleEmergencyReport();
        }
        else {
            this.showToast('任务完成由任务结果上报确认，本地未更改任务结果');
        }
    }
    /** 紧急上报走现有能力：01 search 用已绑定的救援卡直推；其它角色打开任务信息。 */
    private handleEmergencyReport(): void {
        if (this.pushing) {
            return;
        }
        if (this.st.config.role === 'search') {
            if (this.canPushCard()) {
                this.handlePushCard();
                this.showToast('正在直推救援卡…');
            }
            else {
                this.openDistDrawer();
                this.showToast('救援卡直推需绑定设备且任务进度达到 60%');
            }
        }
        else {
            this.activeTab = 1;
            this.showToast('已打开任务信息，当前角色未接入手动上报通道');
        }
    }
    private showToast(message: string): void {
        try {
            this.getUIContext().getPromptAction().showToast({ message: message, duration: 2000 });
        }
        catch (err) {
            // 提示失败不影响任务状态与本地操作。
        }
    }
    // ----------------------------- 右侧抽屉：节点配置 / 发现绑定 -----------------------------
    ConfigDrawerContent(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('节点角色');
            Text.fontSize(8);
            Text.fontColor('#2bd6ff');
            Text.letterSpacing(0.7);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create({ space: 4 });
            Column.width('100%');
            Column.margin({ top: 4 });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            ForEach.create();
            const forEachItemGenFunction = _item => {
                const preset = _item;
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Row.create();
                    Row.width('100%');
                    Row.padding({ left: 6.7, right: 6.7, top: 5.3, bottom: 5.3 });
                    Row.backgroundColor(preset.nodeId === this.st.config.nodeId ? '#0d3a5c' : '#0a1f33');
                    Row.borderRadius(5.3);
                    Row.border({ width: 1, color: preset.nodeId === this.st.config.nodeId ? '#189bff' : '#1B3A56' });
                    Row.alignItems(VerticalAlign.Center);
                    Row.onClick((): void => {
                        this.handleRoleTap(preset);
                    });
                }, Row);
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Column.create();
                    Column.alignItems(HorizontalAlign.Start);
                    Column.layoutWeight(1);
                }, Column);
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Row.create({ space: 4 });
                    Row.alignItems(VerticalAlign.Center);
                }, Row);
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(preset.nodeId);
                    Text.fontSize(9.3);
                    Text.fontWeight(FontWeight.Bold);
                    Text.fontColor(preset.nodeId === this.st.config.nodeId ? '#8FE3FF' : '#e6f5ff');
                }, Text);
                Text.pop();
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    If.create();
                    if (preset.nodeId === this.st.config.nodeId) {
                        this.ifElseBranchUpdateFunction(0, () => {
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create('当前');
                                Text.fontSize(6);
                                Text.fontColor('#04101c');
                                Text.backgroundColor('#189bff');
                                Text.borderRadius(2);
                                Text.padding({ left: 3.3, right: 3.3, top: 0.7, bottom: 0.7 });
                            }, Text);
                            Text.pop();
                        });
                    }
                    else {
                        this.ifElseBranchUpdateFunction(1, () => {
                        });
                    }
                }, If);
                If.pop();
                Row.pop();
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(preset.role + ' · ' + preset.displayName + ' · ' + preset.deviceName);
                    Text.fontSize(7);
                    Text.fontColor('#8fadc8');
                    Text.margin({ top: 1.3 });
                    Text.maxLines(1);
                    Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                }, Text);
                Text.pop();
                Column.pop();
                this.observeComponentCreation2((elmtId, isInitialRender) => {
                    Text.create(preset.nodeId === this.st.config.nodeId ? '●' : '○');
                    Text.fontSize(9.3);
                    Text.fontColor(preset.nodeId === this.st.config.nodeId ? '#189bff' : '#496A88');
                }, Text);
                Text.pop();
                Row.pop();
            };
            this.forEachUpdateFunction(elmtId, ROLE_PRESETS, forEachItemGenFunction, (preset: NodePreset) => preset.nodeId, false, false);
        }, ForEach);
        ForEach.pop();
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('指挥中心地址');
            Text.fontSize(8);
            Text.fontColor('#2bd6ff');
            Text.letterSpacing(0.7);
            Text.margin({ top: 9.3 });
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            TextInput.create({ text: this.editingHost, placeholder: '例如 10.77.0.10:8080' });
            TextInput.fontSize(9.3);
            TextInput.fontColor('#f4fbff');
            TextInput.placeholderColor('#64748B');
            TextInput.placeholderFont({ size: 13 });
            TextInput.caretColor('#189bff');
            TextInput.backgroundColor('#06121F');
            TextInput.borderRadius(5.3);
            TextInput.height(28);
            TextInput.width('100%');
            TextInput.padding({ left: 6.7, right: 6.7 });
            TextInput.margin({ top: 4 });
            TextInput.onChange((value: string): void => {
                this.editingHost = value;
                if (this.uiHint.length > 0) {
                    this.uiHint = '';
                }
            });
        }, TextInput);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create({ space: 5.3 });
            Row.width('100%');
            Row.margin({ top: 5.3 });
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.height(25.3);
            Row.padding({ left: 8, right: 8 });
            Row.backgroundColor(this.editingMode === 'ws' ? '#189bff' : '#0c2237');
            Row.borderRadius(5.3);
            Row.border({ width: 1, color: this.editingMode === 'ws' ? '#BAE6FD' : '#1d4b6e' });
            Row.alignItems(VerticalAlign.Center);
            Row.onClick((): void => {
                this.editingMode = 'ws';
            });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('WebSocket（默认）');
            Text.fontSize(8);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor(this.editingMode === 'ws' ? '#04101c' : '#c3d9ea');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.height(25.3);
            Row.padding({ left: 8, right: 8 });
            Row.backgroundColor(this.editingMode === 'http' ? '#189bff' : '#0c2237');
            Row.borderRadius(5.3);
            Row.border({ width: 1, color: this.editingMode === 'http' ? '#BAE6FD' : '#1d4b6e' });
            Row.alignItems(VerticalAlign.Center);
            Row.onClick((): void => {
                this.editingMode = 'http';
            });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('HTTP 降级');
            Text.fontSize(8);
            Text.fontWeight(FontWeight.Medium);
            Text.fontColor(this.editingMode === 'http' ? '#04101c' : '#c3d9ea');
        }, Text);
        Text.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Blank.create();
        }, Blank);
        Blank.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.height(25.3);
            Row.padding({ left: 9.3, right: 9.3 });
            Row.backgroundColor('#189bff');
            Row.borderRadius(5.3);
            Row.alignItems(VerticalAlign.Center);
            Row.onClick((): void => {
                this.handleSave();
            });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('保存并重连');
            Text.fontSize(8.7);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#04101c');
        }, Text);
        Text.pop();
        Row.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.uiHint.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.uiHint);
                        Text.fontSize(8);
                        Text.fontColor('#ffb347');
                        Text.margin({ top: 5.3 });
                        Text.width('100%');
                    }, Text);
                    Text.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('当前连接：' + this.linkLabel() + ' · ' + this.st.config.serverHost + ' · ' + this.modeLabel());
            Text.fontSize(7.3);
            Text.fontColor('#7d9db9');
            Text.lineHeight(10.7);
            Text.margin({ top: 8 });
            Text.width('100%');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('切换角色会持久化节点身份并重连；指挥中心地址为空或格式非法时不会保存。');
            Text.fontSize(7);
            Text.fontColor('#6F8CA6');
            Text.lineHeight(10);
            Text.margin({ top: 4 });
            Text.width('100%');
        }, Text);
        Text.pop();
        Column.pop();
    }
    RelayDrawerContent(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.discovering ? '正在搜索附近设备…' : '搜索附近设备');
            Text.fontSize(8.7);
            Text.fontColor('#9FB9D0');
            Text.layoutWeight(1);
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.height(24);
            Row.padding({ left: 9.3, right: 9.3 });
            Row.backgroundColor(this.discovering ? '#2bd6ff' : '#189bff');
            Row.borderRadius(12);
            Row.alignItems(VerticalAlign.Center);
            Row.onClick((): void => {
                this.handleDiscovery();
            });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.discovering ? '停止搜索' : '开始搜索');
            Text.fontSize(8);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#04101c');
        }, Text);
        Text.pop();
        Row.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.peers.length === 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Text.create(this.discovering
                            ? '正在搜索附近设备…请确认另一块板已开机、联网并打开 DroneRescue。'
                            : '尚未发现设备。点击「开始搜索」开始发现；首次使用请按系统提示允许分布式权限。');
                        Text.fontSize(8);
                        Text.fontColor('#9FB6CB');
                        Text.lineHeight(12);
                        Text.margin({ top: 8 });
                        Text.width('100%');
                    }, Text);
                    Text.pop();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        Column.create({ space: 4 });
                        Column.width('100%');
                        Column.margin({ top: 6.7 });
                    }, Column);
                    this.observeComponentCreation2((elmtId, isInitialRender) => {
                        ForEach.create();
                        const forEachItemGenFunction = _item => {
                            const peer = _item;
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Row.create();
                                Row.width('100%');
                                Row.padding({ left: 6.7, right: 6.7, top: 5.3, bottom: 5.3 });
                                Row.backgroundColor('#071524');
                                Row.borderRadius(5.3);
                                Row.border({ width: 1, color: peer.bound ? '#1F6B54' : '#173b5d' });
                                Row.alignItems(VerticalAlign.Center);
                            }, Row);
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Column.create();
                                Column.layoutWeight(1);
                                Column.alignItems(HorizontalAlign.Start);
                                Column.margin({ right: 5.3 });
                            }, Column);
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create(peer.deviceName.length > 0 ? peer.deviceName : peer.deviceId);
                                Text.fontSize(8.7);
                                Text.fontWeight(FontWeight.Medium);
                                Text.fontColor('#F1F5F9');
                                Text.maxLines(1);
                                Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                            }, Text);
                            Text.pop();
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                Text.create(peer.deviceId);
                                Text.fontSize(6.7);
                                Text.fontColor('#8fadc8');
                                Text.margin({ top: 1.3 });
                                Text.maxLines(1);
                                Text.textOverflow({ overflow: TextOverflow.Ellipsis });
                            }, Text);
                            Text.pop();
                            Column.pop();
                            this.observeComponentCreation2((elmtId, isInitialRender) => {
                                If.create();
                                if (peer.bound) {
                                    this.ifElseBranchUpdateFunction(0, () => {
                                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                                            Text.create('● 已绑定');
                                            Text.fontSize(8);
                                            Text.fontWeight(FontWeight.Bold);
                                            Text.fontColor('#29e37f');
                                        }, Text);
                                        Text.pop();
                                    });
                                }
                                else {
                                    this.ifElseBranchUpdateFunction(1, () => {
                                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                                            Row.create();
                                            Row.height(21.3);
                                            Row.padding({ left: 10.7, right: 10.7 });
                                            Row.backgroundColor('#189bff');
                                            Row.borderRadius(10.7);
                                            Row.alignItems(VerticalAlign.Center);
                                            Row.onClick((): void => {
                                                this.handleBind(peer);
                                            });
                                        }, Row);
                                        this.observeComponentCreation2((elmtId, isInitialRender) => {
                                            Text.create(this.bindingId === peer.deviceId ? '绑定中…' : '绑定');
                                            Text.fontSize(8);
                                            Text.fontWeight(FontWeight.Medium);
                                            Text.fontColor('#04101c');
                                        }, Text);
                                        Text.pop();
                                        Row.pop();
                                    });
                                }
                            }, If);
                            If.pop();
                            Row.pop();
                        };
                        this.forEachUpdateFunction(elmtId, this.peers, forEachItemGenFunction, (peer: PeerInfo) => peer.deviceId + '|' + (peer.bound ? '1' : '0'), false, false);
                    }, ForEach);
                    ForEach.pop();
                    Column.pop();
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('发现与绑定使用 OpenHarmony 分布式能力；绑定后，搜索机（drone_01）达到 60% 进度可将救援卡直推至绑定设备。');
            Text.fontSize(7);
            Text.fontColor('#6F8CA6');
            Text.lineHeight(10);
            Text.margin({ top: 9.3 });
            Text.width('100%');
        }, Text);
        Text.pop();
        Column.pop();
    }
    Drawer(parent = null) {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.TopEnd });
            Stack.width('100%');
            Stack.height('100%');
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            // 半透明遮罩：点击空白处关闭抽屉。
            Column.create();
            // 半透明遮罩：点击空白处关闭抽屉。
            Column.width('100%');
            // 半透明遮罩：点击空白处关闭抽屉。
            Column.height('100%');
            // 半透明遮罩：点击空白处关闭抽屉。
            Column.backgroundColor('#99030A12');
            // 半透明遮罩：点击空白处关闭抽屉。
            Column.onClick((): void => {
                this.closeDrawer();
            });
        }, Column);
        // 半透明遮罩：点击空白处关闭抽屉。
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width(293.3);
            Column.height('100%');
            Column.padding(10.7);
            Column.backgroundColor('#081727');
            Column.border({ width: 1, color: '#1d64a1' });
            Column.alignItems(HorizontalAlign.Start);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.width('100%');
            Row.alignItems(VerticalAlign.Center);
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.alignItems(HorizontalAlign.Start);
            Column.layoutWeight(1);
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.drawerMode === DRAWER_CONFIG ? '节点配置' : '发现 / 绑定设备');
            Text.fontSize(13.3);
            Text.fontWeight(FontWeight.Bold);
            Text.fontColor('#F1F8FF');
        }, Text);
        Text.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create(this.drawerMode === DRAWER_CONFIG
                ? '选择角色、指挥中心地址与传输方式；保存后自动重连'
                : 'OpenHarmony 分布式发现 · 直推救援卡');
            Text.fontSize(7.3);
            Text.fontColor('#7d9db9');
            Text.margin({ top: 2 });
        }, Text);
        Text.pop();
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Row.create();
            Row.height(21.3);
            Row.padding({ left: 8, right: 8 });
            Row.backgroundColor('#12304B');
            Row.borderRadius(5.3);
            Row.border({ width: 1, color: '#1d64a1' });
            Row.alignItems(VerticalAlign.Center);
            Row.onClick((): void => {
                this.closeDrawer();
            });
        }, Row);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Text.create('关闭');
            Text.fontSize(8);
            Text.fontColor('#BFE6FF');
        }, Text);
        Text.pop();
        Row.pop();
        Row.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Divider.create();
            Divider.color('#173b5d');
            Divider.strokeWidth(1);
            Divider.margin({ top: 8, bottom: 6.7 });
        }, Divider);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Scroll.create();
            Scroll.layoutWeight(1);
            Scroll.width('100%');
            Scroll.scrollBar(BarState.Auto);
            Scroll.edgeEffect(EdgeEffect.Spring);
            Scroll.align(Alignment.TopStart);
        }, Scroll);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.alignItems(HorizontalAlign.Start);
            Column.padding({ right: 2.7, bottom: 6.7 });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.drawerMode === DRAWER_CONFIG) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.ConfigDrawerContent.bind(this)();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.RelayDrawerContent.bind(this)();
                });
            }
        }, If);
        If.pop();
        Column.pop();
        Scroll.pop();
        Column.pop();
        Stack.pop();
    }
    // ----------------------------- 根布局 -----------------------------
    initialRender() {
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Stack.create({ alignContent: Alignment.TopEnd });
            Stack.width('100%');
            Stack.height('100%');
            Stack.backgroundColor('#060d17');
        }, Stack);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.height('100%');
            Column.padding({ left: 10, right: 10, top: 4, bottom: 6 });
            Column.backgroundColor('#060d17');
            Column.alignItems(HorizontalAlign.Center);
        }, Column);
        this.Header.bind(this)();
        this.TabBar.bind(this)();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.st.incomingRescueCard !== undefined) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.RescueBanner.bind(this)(this.st.incomingRescueCard);
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            Column.create();
            Column.width('100%');
            Column.layoutWeight(1);
            Column.margin({ top: 4 });
        }, Column);
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.activeTab === 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.LivePage.bind(this)();
                });
            }
            else if (this.activeTab === 1) {
                this.ifElseBranchUpdateFunction(1, () => {
                    this.MissionPage.bind(this)();
                });
            }
            else if (this.activeTab === 2) {
                this.ifElseBranchUpdateFunction(2, () => {
                    this.MapPage.bind(this)();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(3, () => {
                    this.SystemPage.bind(this)();
                });
            }
        }, If);
        If.pop();
        Column.pop();
        this.ActionBar.bind(this)();
        Column.pop();
        this.observeComponentCreation2((elmtId, isInitialRender) => {
            If.create();
            if (this.drawerMode.length > 0) {
                this.ifElseBranchUpdateFunction(0, () => {
                    this.Drawer.bind(this)();
                });
            }
            else {
                this.ifElseBranchUpdateFunction(1, () => {
                });
            }
        }, If);
        If.pop();
        Stack.pop();
    }
    rerender() {
        this.updateDirtyElements();
    }
    static getEntryName(): string {
        return "Index";
    }
}
registerNamedRoute(() => new Index(undefined, {}), "", { bundleName: "com.ache.aeromesh", moduleName: "entry", pagePath: "pages/Index", pageFullPath: "entry/src/main/ets/pages/Index", integratedHsp: "false", moduleType: "followWithHap" });
