import type { Point2D, DroneStatusValue, SignalQuality, FleetSummaryMessage, RescueHandoffCard, CommandMessage, StatusMessage, PersonFoundMessage, FireDetectedMessage, RelayReadyMessage, TaskResultMessage } from '../common/Protocol';
import { cloneNodeConfig } from "@bundle:com.ache.aeromesh/entry/ets/common/NodeConfig";
import type { NodeConfig } from "@bundle:com.ache.aeromesh/entry/ets/common/NodeConfig";
import { createInitialAdvisorState, cloneAdvisorDisplayState } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/AiTypes";
import type { NodeRole, AdvisorDisplayState } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/AiTypes";
import { createInitialVisionObservation, cloneVisionObservation } from "@bundle:com.ache.aeromesh/entry/ets/model/vision/VisionTypes";
import type { VisionObservation } from "@bundle:com.ache.aeromesh/entry/ets/model/vision/VisionTypes";
/** 基地坐标（所有无人机起飞与复位归位点） */
export const BASE_X: number = 12;
export const BASE_Y: number = 82;
/** 机载运行日志保留的最大条数 */
export const MAX_LOG_COUNT: number = 20;
/** 单次步进增加的进度（%） */
export const PROGRESS_STEP: number = 10;
/** 进度上限 */
export const MAX_PROGRESS: number = 100;
/** 模拟电量下限 */
export const MIN_BATTERY: number = 30;
/** 模拟电量初始值 */
export const INITIAL_BATTERY: number = 100;
/** 搜索角色上报人员事件的进度阈值 */
export const SEARCH_EVENT_THRESHOLD: number = 60;
/** 侦察角色上报火情事件的进度阈值 */
export const SCOUT_EVENT_THRESHOLD: number = 50;
/** 中继角色上报中继就绪事件的进度阈值 */
export const RELAY_EVENT_THRESHOLD: number = 70;
/** 人员被困坐标（drone_01 发现点 / drone_03 投送目标点） */
export const PERSON_X: number = 30;
export const PERSON_Y: number = 45;
/** 火情核心与危险半径 */
export const FIRE_X: number = 75;
export const FIRE_Y: number = 68;
export const FIRE_RADIUS: number = 14;
/** 中继部署点与覆盖半径 */
export const RELAY_X: number = 58;
export const RELAY_Y: number = 25;
export const RELAY_RADIUS: number = 18;
/** 界面渲染所需的全部运行状态 */
export interface DroneRuntimeState {
    config: NodeConfig;
    connected: boolean;
    connText: string;
    missionId: string;
    taskId: string;
    taskName: string;
    status: DroneStatusValue;
    battery: number;
    progress: number;
    position: Point2D;
    targetPosition: Point2D;
    signalQuality: SignalQuality;
    lastCommandText: string;
    lastResultText: string;
    fleetSummary: FleetSummaryMessage | undefined;
    incomingRescueCard: RescueHandoffCard | undefined;
    // 本地 AI 旁路研判的只读展示快照；不参与任务状态机、不随控制帧下发。
    advisor: AdvisorDisplayState;
    // v0.3 视觉候选的只读观测快照（UI 通过 TaskSimulator.submitVisionFrame 更新）；不参与任务状态机、
    // 不触发人员/火情事件、不随控制帧下发。规则/协议事件仍由原流程决定。
    visionObservation: VisionObservation;
    logs: Array<string>;
}
/** 某一角色在单机自测时使用的本地任务计划 */
export interface LocalTaskPlan {
    action: string;
    taskName: string;
    zone: string;
    targetPosition: Point2D;
}
/** 角色专属事件判定结果：undefined 表示本轮此刻不发事件 */
export interface RoleEventResult {
    type: string;
    personFound?: PersonFoundMessage;
    fireDetected?: FireDetectedMessage;
    relayReady?: RelayReadyMessage;
    logText: string;
}
function pad2(value: number): string {
    return value < 10 ? '0' + value.toString() : value.toString();
}
/** 把毫秒时间戳格式化为 HH:mm:ss（本机时区） */
export function formatClock(timestamp: number): string {
    const date: Date = new Date(timestamp);
    return pad2(date.getHours()) + ':' + pad2(date.getMinutes()) + ':' + pad2(date.getSeconds());
}
/** 生成一条带时间戳前缀的机载日志 */
export function formatLogLine(timestamp: number, text: string): string {
    return formatClock(timestamp) + ' ' + text;
}
/** 只保留最近 max 条日志，返回新数组（不修改入参） */
export function appendLog(logs: Array<string>, line: string, max: number = MAX_LOG_COUNT): Array<string> {
    const limit: number = max > 0 ? max : MAX_LOG_COUNT;
    const next: Array<string> = logs.slice();
    next.push(line);
    while (next.length > limit) {
        next.shift();
    }
    return next;
}
/** 坐标取一位小数，便于界面和上行 JSON 稳定显示 */
export function round1(value: number): number {
    return Math.round(value * 10) / 10;
}
/** 乘员舱仪表盘的坐标文本，固定一位小数 */
export function formatCoord(value: number): string {
    return round1(value).toFixed(1);
}
/** 状态中文标签 */
export function statusLabel(status: DroneStatusValue): string {
    if (status === 'executing') {
        return '执行中';
    }
    if (status === 'completed') {
        return '已完成';
    }
    if (status === 'returning') {
        return '返航中';
    }
    return '待命';
}
/** 信号质量中文标签 */
export function signalLabel(quality: SignalQuality): string {
    if (quality === 'strong') {
        return '强';
    }
    if (quality === 'weak') {
        return '弱';
    }
    return '正常';
}
/** 把 drone_01 这样的节点编号转成界面用的 UAV-01 呼号 */
export function uavCallSign(nodeId: string): string {
    const prefix: string = 'drone_';
    if (nodeId.startsWith(prefix)) {
        const suffix: string = nodeId.substring(prefix.length);
        return 'UAV-' + suffix;
    }
    return nodeId.length > 0 ? nodeId.toUpperCase() : 'UAV';
}
/** 返回一份全新坐标对象 */
export function clonePoint(point: Point2D): Point2D {
    return { x: point.x, y: point.y };
}
/** 取合法坐标；非法（NaN/Infinity/缺失/越界）时回退到 fallback 并夹到 0–100 */
export function safePoint(point: Point2D | undefined, fallback: Point2D): Point2D {
    if (point === undefined || point === null) {
        return clonePoint(fallback);
    }
    const rawX: number = point.x;
    const rawY: number = point.y;
    const validX: number = typeof rawX === 'number' && Number.isFinite(rawX) ? rawX : fallback.x;
    const validY: number = typeof rawY === 'number' && Number.isFinite(rawY) ? rawY : fallback.y;
    return {
        x: Math.min(100, Math.max(0, round1(validX))),
        y: Math.min(100, Math.max(0, round1(validY)))
    };
}
/** 按节点编号创建一份干净的初始状态（待命、基地、满电） */
export function createInitialState(config: NodeConfig): DroneRuntimeState {
    const now: number = Date.now();
    const initialLogs: Array<string> = [formatLogLine(now, '[启动] ' + config.displayName + '（' + config.deviceName + '）就绪')];
    return {
        config: cloneNodeConfig(config),
        connected: false,
        connText: '未连接',
        missionId: 'mission_idle',
        taskId: '',
        taskName: '',
        status: 'idle',
        battery: INITIAL_BATTERY,
        progress: 0,
        position: { x: BASE_X, y: BASE_Y },
        targetPosition: { x: BASE_X, y: BASE_Y },
        signalQuality: 'normal',
        lastCommandText: '',
        lastResultText: '',
        fleetSummary: undefined,
        incomingRescueCard: undefined,
        advisor: createInitialAdvisorState(config.role as NodeRole),
        visionObservation: createInitialVisionObservation(config.role as NodeRole),
        logs: initialLogs
    };
}
/** 复制全队汇总对象，避免界面直接持有网络回调传来的引用 */
export function copyFleetSummary(summary: FleetSummaryMessage): FleetSummaryMessage {
    return {
        type: 'fleet_summary',
        missionId: summary.missionId,
        onlineCount: summary.onlineCount,
        executingCount: summary.executingCount,
        completedCount: summary.completedCount,
        personFound: summary.personFound,
        fireDetected: summary.fireDetected,
        relayActive: summary.relayActive,
        deliveryCompleted: summary.deliveryCompleted,
        aiSummary: summary.aiSummary,
        timestamp: summary.timestamp
    };
}
/** 复制救援交接卡对象 */
export function copyRescueCard(card: RescueHandoffCard): RescueHandoffCard {
    return {
        handoffType: card.handoffType,
        fromNodeId: card.fromNodeId,
        toNodeId: card.toNodeId,
        zone: card.zone,
        position: clonePoint(card.position),
        peopleCount: card.peopleCount,
        note: card.note,
        timestamp: card.timestamp
    };
}
/** 生成一份界面可安全持有的状态快照（整对象替换，保证 @State 能感知变化） */
export function cloneState(state: DroneRuntimeState): DroneRuntimeState {
    const summary: FleetSummaryMessage | undefined = state.fleetSummary !== undefined
        ? copyFleetSummary(state.fleetSummary) : undefined;
    const card: RescueHandoffCard | undefined = state.incomingRescueCard !== undefined
        ? copyRescueCard(state.incomingRescueCard) : undefined;
    return {
        config: cloneNodeConfig(state.config),
        connected: state.connected,
        connText: state.connText,
        missionId: state.missionId,
        taskId: state.taskId,
        taskName: state.taskName,
        status: state.status,
        battery: state.battery,
        progress: state.progress,
        position: clonePoint(state.position),
        targetPosition: clonePoint(state.targetPosition),
        signalQuality: state.signalQuality,
        lastCommandText: state.lastCommandText,
        lastResultText: state.lastResultText,
        fleetSummary: summary,
        incomingRescueCard: card,
        advisor: cloneAdvisorDisplayState(state.advisor),
        visionObservation: cloneVisionObservation(state.visionObservation),
        logs: state.logs.slice()
    };
}
/** 该角色自动上报事件的进度阈值；没有自动事件的返回 -1 */
export function roleEventThreshold(role: string): number {
    if (role === 'search') {
        return SEARCH_EVENT_THRESHOLD;
    }
    if (role === 'scout') {
        return SCOUT_EVENT_THRESHOLD;
    }
    if (role === 'relay') {
        return RELAY_EVENT_THRESHOLD;
    }
    return -1;
}
/** 输入进度，返回下一步进度（每次 +10，最高 100） */
export function nextProgress(progress: number): number {
    if (progress >= MAX_PROGRESS) {
        return MAX_PROGRESS;
    }
    const stepped: number = progress + PROGRESS_STEP;
    return stepped > MAX_PROGRESS ? MAX_PROGRESS : stepped;
}
/** 每步电量 -1，最低不低于 30 */
export function nextBattery(battery: number): number {
    const decreased: number = battery - 1;
    return decreased < MIN_BATTERY ? MIN_BATTERY : decreased;
}
/** 线性插值：position = start + (target - start) * progress / 100，结果保留一位小数 */
export function interpolatePosition(start: Point2D, target: Point2D, progress: number): Point2D {
    const clamped: number = Math.min(100, Math.max(0, progress));
    const ratio: number = clamped / 100;
    return {
        x: round1(start.x + (target.x - start.x) * ratio),
        y: round1(start.y + (target.y - start.y) * ratio)
    };
}
/** 根据角色返回本机自测用的任务计划（不依赖 PC 指令） */
export function getLocalTaskPlan(role: string): LocalTaskPlan {
    if (role === 'search') {
        return { action: 'search', taskName: '搜索 A 区人员', zone: 'A', targetPosition: { x: 25, y: 40 } };
    }
    if (role === 'scout') {
        return { action: 'scout', taskName: '侦察 C 区火情', zone: 'C', targetPosition: { x: FIRE_X, y: FIRE_Y } };
    }
    if (role === 'transport') {
        return { action: 'deliver', taskName: '投送救援物资', zone: 'A', targetPosition: { x: PERSON_X, y: PERSON_Y } };
    }
    if (role === 'relay') {
        return { action: 'relay', taskName: '部署 B 区通信中继', zone: 'B', targetPosition: { x: RELAY_X, y: RELAY_Y } };
    }
    return { action: 'coordinate', taskName: '综合协调巡航', zone: 'BASE', targetPosition: { x: 22, y: 76 } };
}
/** 角色任务完成时的中文结果说明 */
export function roleCompletionMessage(role: string): string {
    if (role === 'search') {
        return 'A 区人员搜索完成，被困人员位置已上报';
    }
    if (role === 'scout') {
        return 'C 区火情侦察完成，火势范围与危险半径已上报';
    }
    if (role === 'relay') {
        return 'B 区通信中继部署完成，链路信号已增强';
    }
    if (role === 'transport') {
        return '急救与饮水物资已精准投送至被困人员点';
    }
    return '综合协调巡航完成，全队态势已汇总';
}
/**
 * 判定本轮步进是否应触发角色专属事件；严格每轮只发一次。
 * 只在 eventSent=false 且进度达到阈值时返回事件，否则返回 undefined。
 */
export function evaluateRoleEvent(nodeId: string, role: string, missionId: string, progress: number, eventSent: boolean, timestamp: number): RoleEventResult | undefined {
    if (eventSent) {
        return undefined;
    }
    if (role === 'search' && progress >= SEARCH_EVENT_THRESHOLD) {
        const person: PersonFoundMessage = {
            type: 'person_found',
            nodeId: nodeId,
            missionId: missionId,
            zone: 'A',
            position: { x: PERSON_X, y: PERSON_Y },
            peopleCount: 1,
            confidence: 0.91,
            timestamp: timestamp
        };
        return { type: 'person_found', personFound: person, logText: '发现被困人员（person_found）：A 区 (30, 45)，1 人' };
    }
    if (role === 'scout' && progress >= SCOUT_EVENT_THRESHOLD) {
        const fire: FireDetectedMessage = {
            type: 'fire_detected',
            nodeId: nodeId,
            missionId: missionId,
            zone: 'C',
            position: { x: FIRE_X, y: FIRE_Y },
            radius: FIRE_RADIUS,
            severity: 'high',
            timestamp: timestamp
        };
        return { type: 'fire_detected', fireDetected: fire, logText: '发现火情（fire_detected）：C 区 (75, 68)，危险半径 14，严重度 high' };
    }
    if (role === 'relay' && progress >= RELAY_EVENT_THRESHOLD) {
        const relay: RelayReadyMessage = {
            type: 'relay_ready',
            nodeId: nodeId,
            missionId: missionId,
            zone: 'B',
            position: { x: RELAY_X, y: RELAY_Y },
            radius: RELAY_RADIUS,
            timestamp: timestamp
        };
        return { type: 'relay_ready', relayReady: relay, logText: '通信中继就位（relay_ready）：B 区 (58, 25)，覆盖半径 18，链路信号切为强' };
    }
    return undefined;
}
/** 按当前状态构造一条合规的 status 心跳消息（全部字段必填） */
export function buildStatusMessage(state: DroneRuntimeState, timestamp: number): StatusMessage {
    return {
        type: 'status',
        nodeId: state.config.nodeId,
        missionId: state.missionId,
        status: state.status,
        battery: state.battery,
        progress: state.progress,
        taskId: state.taskId,
        taskName: state.taskName,
        position: clonePoint(state.position),
        signalQuality: state.signalQuality,
        timestamp: timestamp
    };
}
/** 构造任务完成上报 task_result */
export function buildTaskResultMessage(nodeId: string, missionId: string, taskId: string, role: string, timestamp: number): TaskResultMessage {
    return {
        type: 'task_result',
        nodeId: nodeId,
        missionId: missionId,
        taskId: taskId,
        result: 'completed',
        message: roleCompletionMessage(role),
        timestamp: timestamp
    };
}
/** 把用户输入的地址规整为纯主机[:端口][/路径]，去掉首尾空白、协议前缀和末尾斜杠 */
export function normalizeServerHostInput(raw: string): string {
    let value: string = raw.trim();
    let stripped: boolean = true;
    while (stripped) {
        stripped = false;
        const lower: string = value.toLowerCase();
        if (lower.startsWith('ws://')) {
            value = value.substring(5);
            stripped = true;
        }
        else if (lower.startsWith('wss://')) {
            value = value.substring(6);
            stripped = true;
        }
        else if (lower.startsWith('http://')) {
            value = value.substring(7);
            stripped = true;
        }
        else if (lower.startsWith('https://')) {
            value = value.substring(8);
            stripped = true;
        }
        if (stripped) {
            value = value.trim();
        }
    }
    while (value.endsWith('/')) {
        value = value.substring(0, value.length - 1);
    }
    return value.trim();
}
/**
 * 校验指挥中心地址输入。合法返回空串，不合法返回给用户看的中文原因。
 * 允许：IP/主机名 + 可选端口 + 可选路径，例如 192.168.10.2:8080；可带 ws:// http:// 前缀。
 */
export function validateServerHostInput(raw: string): string {
    if (raw === undefined || raw === null || raw.trim().length === 0) {
        return '请输入指挥中心地址，例如 192.168.10.2:8080';
    }
    const value: string = normalizeServerHostInput(raw);
    if (value.length === 0) {
        return '请输入指挥中心地址，例如 192.168.10.2:8080';
    }
    if (value.length > 128) {
        return '地址过长，最多 128 个字符';
    }
    const pattern: RegExp = /^([A-Za-z0-9][A-Za-z0-9.\-]*)(?::([0-9]{1,5}))?(?:\/([A-Za-z0-9._\-]+))?$/;
    const matched: RegExpMatchArray | null = value.match(pattern);
    if (matched === null) {
        return '地址格式不正确，应为 192.168.x.x:8080，不能包含空格或其它符号';
    }
    if (matched[2] !== undefined) {
        const port: number = Number(matched[2]);
        if (!(port >= 1 && port <= 65535)) {
            return '端口号应在 1–65535 之间';
        }
    }
    return '';
}
/** 构造本机离线自测用的本地指令（不经过网络、不上报 PC） */
export function buildLocalCommand(nodeId: string, role: string, timestamp: number): CommandMessage {
    const plan: LocalTaskPlan = getLocalTaskPlan(role);
    return {
        type: 'command',
        commandId: 'local_cmd_' + timestamp.toString(),
        missionId: 'local_mission_' + timestamp.toString(),
        taskId: 'local_task_' + timestamp.toString(),
        target: nodeId,
        action: plan.action,
        taskName: plan.taskName,
        zone: plan.zone,
        targetPosition: clonePoint(plan.targetPosition),
        timestamp: timestamp,
        reason: '本机离线自测'
    };
}
