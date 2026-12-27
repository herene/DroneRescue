/**
 * 无人机救援系统 —— 板端与 PC 服务端之间的消息协议定义。
 * 约定：
 *  - 所有 timestamp 均为毫秒级 number；
 *  - 字段名、类型、字面量是跨端共享契约，界面、网络层、分布式中继都从这里引用，不得私改。
 */
/** 二维平面坐标 */
export interface Point2D {
    x: number;
    y: number;
}
/** 无人机任务状态 */
export type DroneStatusValue = 'idle' | 'executing' | 'completed' | 'returning';
// 兼容别名，方便调用方用更短的名字
export type DroneStatus = DroneStatusValue;
/** 链路信号质量 */
export type SignalQuality = 'weak' | 'normal' | 'strong';
export type SignalLevel = SignalQuality;
/** 节点上行：注册请求 */
export interface RegisterMessage {
    type: 'register';
    nodeId: string;
    role: string;
    displayName: string;
    deviceName: string;
    timestamp: number;
}
/** 节点下行：注册应答 */
export interface RegisteredMessage {
    type: 'registered';
    success: boolean;
    nodeId: string;
    missionId: string;
    message: string;
    timestamp: number;
}
/** 节点上行：运行状态遥测 */
export interface StatusMessage {
    type: 'status';
    nodeId: string;
    missionId: string;
    status: DroneStatusValue;
    battery: number;
    progress: number;
    taskId: string;
    taskName: string;
    position: Point2D;
    signalQuality: SignalQuality;
    timestamp: number;
}
/** 节点下行：任务指令 */
export interface CommandMessage {
    type: 'command';
    commandId: string;
    missionId: string;
    taskId: string;
    target: string;
    action: string;
    taskName: string;
    zone: string;
    targetPosition: Point2D;
    timestamp: number;
    reason: string;
}
/** 节点下行：复位 / 中止当前任务 */
export interface ResetMessage {
    type: 'reset';
    missionId: string;
    reason: string;
    timestamp: number;
}
/** 节点上行：发现待救人员 */
export interface PersonFoundMessage {
    type: 'person_found';
    nodeId: string;
    missionId: string;
    zone: string;
    position: Point2D;
    peopleCount: number;
    confidence: number;
    timestamp: number;
}
/** 节点上行：检测到火情 */
export interface FireDetectedMessage {
    type: 'fire_detected';
    nodeId: string;
    missionId: string;
    zone: string;
    position: Point2D;
    radius: number;
    severity: string;
    timestamp: number;
}
/** 节点上行：通信中继就位 */
export interface RelayReadyMessage {
    type: 'relay_ready';
    nodeId: string;
    missionId: string;
    zone: string;
    position: Point2D;
    radius: number;
    timestamp: number;
}
/** 节点上行：单条任务执行结果 */
export interface TaskResultMessage {
    type: 'task_result';
    nodeId: string;
    missionId: string;
    taskId: string;
    result: string;
    message: string;
    timestamp: number;
}
/** 节点下行：全局态势汇总 */
export interface FleetSummaryMessage {
    type: 'fleet_summary';
    missionId: string;
    onlineCount: number;
    executingCount: number;
    completedCount: number;
    personFound: boolean;
    fireDetected: boolean;
    relayActive: boolean;
    deliveryCompleted: boolean;
    aiSummary: string;
    timestamp: number;
}
/** 跨设备救援交接卡片（随分布式 Want 传递的业务载荷） */
export interface RescueHandoffCard {
    handoffType: string;
    fromNodeId: string;
    toNodeId: string;
    zone: string;
    position: Point2D;
    peopleCount: number;
    note: string;
    timestamp: number;
}
/** 已发现的对端设备信息 */
export interface PeerInfo {
    deviceId: string;
    networkId: string;
    deviceName: string;
    bound: boolean;
}
/** 救援交接卡片的固定类型标识 */
export const RESCUE_HANDOFF_TYPE: string = 'PERSON_RESCUE_CARD';
/** 分布式 Want 参数中携带救援交接卡片的键名 */
export const RESCUE_HANDOFF_KEY: string = 'rescue_handoff';
/** 板端发往服务端的全部上行消息 */
export type DeviceUplinkMessage = RegisterMessage | StatusMessage | PersonFoundMessage | FireDetectedMessage | RelayReadyMessage | TaskResultMessage;
/** 服务端发往板端的全部下行消息 */
export type DeviceDownlinkMessage = RegisteredMessage | CommandMessage | ResetMessage | FleetSummaryMessage;
