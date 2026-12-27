/**
 * 无人机救援系统 —— 板端节点配置、五套角色预设与地址拼装助手。
 * 同一份 HAP 装到多块板上后，各板只靠这里的预设与 ConfigStore 区分身份，无需改代码重编。
 */
/** 上行传输方式：WebSocket 或 HTTP 心跳/事件 */
export type TransportMode = 'ws' | 'http';
/** 单块板子的完整节点配置 */
export interface NodeConfig {
    nodeId: string;
    role: string;
    displayName: string;
    deviceName: string;
    /** 例如 '192.168.100.10:8080'，不带协议前缀 */
    serverHost: string;
    transportMode: TransportMode;
}
/** 角色预设：只描述“我是谁”，不含服务端地址等可调项 */
export interface NodePreset {
    nodeId: string;
    role: string;
    displayName: string;
    deviceName: string;
}
/** 默认节点编号 */
export const DEFAULT_NODE_ID: string = 'drone_01';
/** 默认服务端地址：仅作为契约示例，界面里可以改 */
export const DEFAULT_SERVER_HOST: string = '192.168.100.10:8080';
/** 五套角色预设，普通可变数组，界面可直接按顺序展示 */
export const ROLE_PRESETS: Array<NodePreset> = [
    { nodeId: 'drone_01', role: 'search', displayName: '人员搜索无人机', deviceName: 'RoboPi-01' },
    { nodeId: 'drone_02', role: 'scout', displayName: '火情侦察无人机', deviceName: 'RoboPi-02' },
    { nodeId: 'drone_03', role: 'transport', displayName: '物资运输无人机', deviceName: 'RoboPi-03' },
    { nodeId: 'drone_04', role: 'relay', displayName: '通信中继无人机', deviceName: 'RoboPi-04' },
    { nodeId: 'drone_05', role: 'coordinate', displayName: '综合协调无人机', deviceName: 'RoboPi-05' }
];
/** 按节点编号查找角色预设，找不到返回 undefined */
export function findNodePreset(nodeId: string): NodePreset | undefined {
    for (let i = 0; i < ROLE_PRESETS.length; i++) {
        if (ROLE_PRESETS[i].nodeId === nodeId) {
            return ROLE_PRESETS[i];
        }
    }
    return undefined;
}
/** 生成一份全新的默认配置：drone_01 预设 + 默认服务端地址 + WebSocket 模式 */
export function createDefaultConfig(): NodeConfig {
    const found: NodePreset | undefined = findNodePreset(DEFAULT_NODE_ID);
    const preset: NodePreset = found !== undefined ? found : ROLE_PRESETS[0];
    return {
        nodeId: preset.nodeId,
        role: preset.role,
        displayName: preset.displayName,
        deviceName: preset.deviceName,
        serverHost: DEFAULT_SERVER_HOST,
        transportMode: 'ws'
    };
}
/** 简单字段拷贝，返回与原对象互不影响的新配置对象 */
export function cloneNodeConfig(config: NodeConfig): NodeConfig {
    return {
        nodeId: config.nodeId,
        role: config.role,
        displayName: config.displayName,
        deviceName: config.deviceName,
        serverHost: config.serverHost,
        transportMode: config.transportMode
    };
}
/**
 * 把用户输入的主机地址规整成“纯主机[:端口][/路径]”形式：
 * 去掉首尾空白、去掉可能多输的 ws:// wss:// http:// https:// 前缀（可叠加、大小写不敏感）、
 * 去掉末尾所有斜杠。空串或只有前缀/斜杠时返回空串。不做其它改写，也不回填任何默认地址。
 */
function normalizeServerHost(serverHost: string): string {
    let value: string = serverHost.trim();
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
 * 由服务端主机地址拼出 WebSocket 连接地址。
 * 例：'192.168.100.10:8080' → 'ws://192.168.100.10:8080/ws'；
 * 末尾已是 '/ws' 时不再重复拼接；空串返回空串（绝不自动填 localhost / 127.0.0.1）。
 */
export function buildWsUrl(serverHost: string): string {
    const host: string = normalizeServerHost(serverHost);
    if (host.length === 0) {
        return '';
    }
    if (host.toLowerCase().endsWith('/ws')) {
        return 'ws://' + host;
    }
    return 'ws://' + host + '/ws';
}
/**
 * 由服务端主机地址拼出 HTTP 基地址。
 * 例：'192.168.100.10:8080' → 'http://192.168.100.10:8080'；空串返回空串。
 */
export function buildHttpBase(serverHost: string): string {
    const host: string = normalizeServerHost(serverHost);
    if (host.length === 0) {
        return '';
    }
    return 'http://' + host;
}
