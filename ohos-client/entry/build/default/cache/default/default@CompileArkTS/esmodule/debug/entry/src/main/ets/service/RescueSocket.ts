import webSocket from "@ohos:net.webSocket";
import http from "@ohos:net.http";
import type { BusinessError } from "@ohos:base";
import hilog from "@ohos:hilog";
import type { CommandMessage, ResetMessage, FleetSummaryMessage, StatusMessage, PersonFoundMessage, FireDetectedMessage, RelayReadyMessage, TaskResultMessage, RegisterMessage, RegisteredMessage } from '../common/Protocol';
import { buildWsUrl, buildHttpBase } from "@bundle:com.ache.aeromesh/entry/ets/common/NodeConfig";
import type { NodeConfig, TransportMode } from "@bundle:com.ache.aeromesh/entry/ets/common/NodeConfig";
const LOG_DOMAIN: number = 0x0402;
const LOG_TAG: string = 'RescueSocket';
/** 非主动断开后单次重连的等待时间（毫秒）。 */
const RECONNECT_DELAY_MS: number = 2500;
/** HTTP 模式看门狗周期（毫秒）。 */
const HTTP_WATCHDOG_MS: number = 1500;
/** 两次 HTTP 心跳发起之间的最小间隔（毫秒），防止 sendStatus 与看门狗同一瞬间重复发送。 */
const MIN_HEARTBEAT_GAP_MS: number = 1200;
/** HTTP 连接/读取超时（毫秒）。 */
const HTTP_TIMEOUT_MS: number = 3000;
/** 一次 HTTP POST 的结果（不抛异常，失败信息放在 error 里）。 */
interface HttpPostResult {
    ok: boolean;
    status: number;
    body: string;
    error: string;
}
/** 服务端 HTTP 应答的宽松形状：事件接口返回 {ok:true}，心跳返回 {ok:true, commands:[...]}。 */
interface HttpAck {
    ok?: boolean;
    success?: boolean;
    message?: string;
    error?: string;
    commands?: Object[];
}
/** 解析后的 JSON 信封：所有下行消息共有的最小字段集合。 */
interface IncomingEnvelope {
    type?: string;
    success?: boolean;
    nodeId?: string;
    missionId?: string;
    message?: string;
    timestamp?: number;
}
export class RescueSocket {
    // ---------- 配置与会话 ----------
    private config: NodeConfig | null = null;
    private mode: TransportMode = 'ws';
    /** 会话代号：connect/disconnect 时递增，用来作废所有旧的异步回调。 */
    private sessionId: number = 0;
    private intentionalClose: boolean = false;
    /** 只在注册成功（WS registered success / HTTP 心跳 ok）后为 true。 */
    private connected: boolean = false;
    private registered: boolean = false;
    /** 本轮断线是否已经通知过 false，避免 error+close 等重复通知。 */
    private outageNotified: boolean = false;
    private lastDisconnectReason: string = '';
    // ---------- WebSocket 状态 ----------
    private ws: webSocket.WebSocket | null = null;
    private wsOpen: boolean = false;
    private reconnectTimer: number = -1;
    /** 本轮连接累计的重连次数，仅用于日志。 */
    private reconnectAttempts: number = 0;
    // ---------- HTTP 降级状态 ----------
    private httpWatchdogTimer: number = -1;
    private httpInFlight: boolean = false;
    /** 下一次 HTTP 心跳前必须先重新注册。 */
    private httpNeedRegister: boolean = true;
    /** 上一次 HTTP 心跳（或本轮尝试）的发起时间。 */
    private lastHeartbeatAt: number = 0;
    /** 最近一次由上层送来的真实状态（HTTP 模式的心跳内容）。 */
    private lastStatus: StatusMessage | null = null;
    // ---------- 统计与回调 ----------
    private droppedCount: number = 0;
    private connectionCallbacks: Array<(connected: boolean, info: string) => void> = [];
    private commandCallbacks: Array<(cmd: CommandMessage) => void> = [];
    private resetCallbacks: Array<(msg: ResetMessage) => void> = [];
    private fleetSummaryCallbacks: Array<(summary: FleetSummaryMessage) => void> = [];
    constructor() {
    }
    // =====================================================================
    // 公开 API
    // =====================================================================
    /**
     * 建立连接（可重复调用，等价于重新连接）。
     * 会保存一份配置副本，之后外部修改原对象不影响本类。
     */
    connect(config: NodeConfig): void {
        if (config === null || config === undefined) {
            this.logError('connect 失败：配置为空');
            return;
        }
        const wasConnected: boolean = this.connected;
        // 先彻底收掉上一轮：清定时器、作废旧回调、主动关闭旧 socket（不触发重连、断线通知由下面单独处理）
        this.stopSession();
        const mode: TransportMode = config.transportMode === 'http' ? 'http' : 'ws';
        // 配置副本：只拷贝 NodeConfig 约定的字段
        const copy: NodeConfig = {
            nodeId: config.nodeId,
            role: config.role,
            displayName: config.displayName,
            deviceName: config.deviceName,
            serverHost: config.serverHost,
            transportMode: mode
        };
        this.config = copy;
        this.mode = mode;
        this.intentionalClose = false;
        this.connected = false;
        this.registered = false;
        this.outageNotified = false;
        this.lastDisconnectReason = '';
        this.lastStatus = null;
        this.httpInFlight = false;
        this.httpNeedRegister = true;
        this.lastHeartbeatAt = 0;
        this.wsOpen = false;
        this.droppedCount = 0;
        this.reconnectAttempts = 0;
        const sid: number = this.sessionId;
        this.logInfo('开始连接 nodeId=' + copy.nodeId + ' mode=' + mode + ' host=' + copy.serverHost);
        if (wasConnected) {
            // 上层此前看到的是已连接；重新连接期间先如实告知一次断开
            this.outageNotified = true;
            this.lastDisconnectReason = '正在重新连接';
            this.notifyConnection(false, '正在重新连接');
            // 回调里可能又调用了 connect/disconnect，重新核对会话
            if (this.sessionId !== sid || this.intentionalClose) {
                return;
            }
        }
        if (mode === 'http') {
            this.logInfo('进入 HTTP 降级模式 nodeId=' + copy.nodeId);
            this.scheduleHttpWatchdog(sid);
            // 冷启动：立即自己驱动注册与首个心跳，不依赖上层 sendStatus
            this.startHttpCycle(sid);
        }
        else {
            this.startWs(sid);
        }
    }
    /** 用户主动断开：不再重连、不再轮询，旧 socket 的迟到事件全部作废。 */
    disconnect(): void {
        const wasConnected: boolean = this.connected;
        this.stopSession();
        this.intentionalClose = true;
        this.config = null;
        this.lastStatus = null;
        this.outageNotified = true;
        this.lastDisconnectReason = '已断开连接';
        this.logInfo('用户主动断开连接');
        if (wasConnected) {
            this.notifyConnection(false, '已断开连接');
        }
    }
    /** 只有注册成功后才为 true。 */
    isConnected(): boolean {
        return this.connected;
    }
    /** 上报状态：WS 直接发 status；HTTP 缓存为最新状态并尽快触发心跳。 */
    sendStatus(payload: StatusMessage): void {
        if (this.config === null || payload === null || payload === undefined) {
            this.droppedCount++;
            this.logDebug('连接未建立，丢弃状态消息，累计=' + this.droppedCount);
            return;
        }
        if (this.mode === 'http') {
            this.lastStatus = this.cloneStatus(payload);
            if (this.intentionalClose) {
                return;
            }
            // 已连接时真实状态一到就尽快发一次；看门狗负责补位与断线重试
            if (this.connected && !this.httpInFlight &&
                Date.now() - this.lastHeartbeatAt >= MIN_HEARTBEAT_GAP_MS) {
                this.startHttpCycle(this.sessionId);
            }
            return;
        }
        this.sendWsPayload(payload);
    }
    sendPersonFound(payload: PersonFoundMessage): void {
        this.sendUplink(payload);
    }
    sendFireDetected(payload: FireDetectedMessage): void {
        this.sendUplink(payload);
    }
    sendRelayReady(payload: RelayReadyMessage): void {
        this.sendUplink(payload);
    }
    sendTaskResult(payload: TaskResultMessage): void {
        this.sendUplink(payload);
    }
    onConnectionChange(cb: (connected: boolean, info: string) => void): void {
        if (typeof cb !== 'function') {
            return;
        }
        this.connectionCallbacks.push(cb);
    }
    onCommand(cb: (cmd: CommandMessage) => void): void {
        if (typeof cb !== 'function') {
            return;
        }
        this.commandCallbacks.push(cb);
    }
    onReset(cb: (msg: ResetMessage) => void): void {
        if (typeof cb !== 'function') {
            return;
        }
        this.resetCallbacks.push(cb);
    }
    onFleetSummary(cb: (summary: FleetSummaryMessage) => void): void {
        if (typeof cb !== 'function') {
            return;
        }
        this.fleetSummaryCallbacks.push(cb);
    }
    // =====================================================================
    // 会话收尾
    // =====================================================================
    /** 停掉上一轮的一切：定时器、socket、HTTP 在飞标记；把所有旧异步回调作废。 */
    private stopSession(): void {
        this.intentionalClose = true;
        this.sessionId++;
        this.clearReconnectTimer();
        this.clearHttpWatchdog();
        this.httpInFlight = false;
        this.wsOpen = false;
        this.registered = false;
        this.connected = false;
        this.httpNeedRegister = true;
        this.lastHeartbeatAt = 0;
        const oldSocket: webSocket.WebSocket | null = this.ws;
        this.ws = null;
        if (oldSocket !== null) {
            this.closeSocketQuietly(oldSocket);
        }
    }
    private clearReconnectTimer(): void {
        if (this.reconnectTimer !== -1) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = -1;
        }
    }
    private clearHttpWatchdog(): void {
        if (this.httpWatchdogTimer !== -1) {
            clearTimeout(this.httpWatchdogTimer);
            this.httpWatchdogTimer = -1;
        }
    }
    /** 主动关闭一个 socket：只吞掉关闭本身的异常并记 debug，不触发任何状态变化。 */
    private closeSocketQuietly(socket: webSocket.WebSocket): void {
        try {
            socket.close().then((closed: boolean) => {
                this.logDebug('旧 socket 已关闭 result=' + closed);
            }).catch((err: BusinessError) => {
                this.logDebug('关闭旧 socket 出错 ' + this.errText(err));
            });
        }
        catch (e) {
            this.logDebug('关闭旧 socket 异常 ' + this.errText(e as Object));
        }
    }
    // =====================================================================
    // WebSocket：连接、注册、重连
    // =====================================================================
    /** socket 还是当前会话的当前 socket 且没有被主动关闭，才处理它的事件。 */
    private isCurrentWs(socket: webSocket.WebSocket, sid: number): boolean {
        return this.sessionId === sid && !this.intentionalClose && this.mode === 'ws' && this.ws === socket;
    }
    /** 新建一个 socket、先绑四类回调、再发起连接。每次重连都走这里。 */
    private startWs(sid: number): void {
        if (this.config === null || this.intentionalClose || this.sessionId !== sid || this.mode !== 'ws') {
            return;
        }
        const url: string = buildWsUrl(this.config.serverHost);
        if (url.length === 0) {
            // 空地址：不发连接、不崩溃；没有可重试的目标，等上层改配置后再次 connect
            this.logWarn('服务器地址为空，未发起 WebSocket 连接');
            this.notifyWsOutage('服务器地址为空');
            return;
        }
        let socket: webSocket.WebSocket;
        try {
            socket = webSocket.createWebSocket();
        }
        catch (e) {
            this.logError('创建 WebSocket 实例失败 ' + this.errText(e as Object));
            this.notifyWsOutage('创建 WebSocket 实例失败');
            this.scheduleReconnect();
            return;
        }
        this.ws = socket;
        this.wsOpen = false;
        this.registered = false;
        // 必须先绑回调再 connect
        socket.on('open', (err: BusinessError, value: Object) => {
            this.handleWsOpen(socket, sid, err, value);
        });
        socket.on('message', (err: BusinessError, value: string | ArrayBuffer) => {
            this.handleWsMessage(socket, sid, err, value);
        });
        socket.on('close', (err: BusinessError, value: webSocket.CloseResult) => {
            this.handleWsClose(socket, sid, err, value);
        });
        socket.on('error', (err: BusinessError) => {
            this.handleWsError(socket, sid, err);
        });
        this.logInfo('发起 WebSocket 连接 url=' + url);
        try {
            socket.connect(url).then((accepted: boolean) => {
                if (!this.isCurrentWs(socket, sid)) {
                    return;
                }
                if (accepted === false) {
                    this.handleWsFailure(socket, sid, '连接请求未被接受');
                }
                // 成功时等待 open 事件再注册
            }).catch((err: BusinessError) => {
                if (!this.isCurrentWs(socket, sid)) {
                    return;
                }
                this.handleWsFailure(socket, sid, '连接失败 ' + this.errText(err));
            });
        }
        catch (e) {
            this.handleWsFailure(socket, sid, '连接异常 ' + this.errText(e as Object));
        }
    }
    private handleWsOpen(socket: webSocket.WebSocket, sid: number, err: BusinessError, value: Object): void {
        if (!this.isCurrentWs(socket, sid)) {
            return;
        }
        if (err) {
            this.handleWsFailure(socket, sid, '连接打开失败 ' + this.errText(err));
            return;
        }
        this.wsOpen = true;
        this.logInfo('WebSocket 连接已打开 nodeId=' + (this.config !== null ? this.config.nodeId : ''));
        this.sendRegisterFrame(socket, sid);
    }
    /** 连接一打开就发注册消息。 */
    private sendRegisterFrame(socket: webSocket.WebSocket, sid: number): void {
        if (this.config === null) {
            return;
        }
        const register: RegisterMessage = {
            type: 'register',
            nodeId: this.config.nodeId,
            role: this.config.role,
            displayName: this.config.displayName,
            deviceName: this.config.deviceName,
            timestamp: Date.now()
        };
        const text: string = JSON.stringify(register);
        try {
            socket.send(text).then((sent: boolean) => {
                if (!this.isCurrentWs(socket, sid)) {
                    return;
                }
                if (sent === false) {
                    this.handleWsFailure(socket, sid, '注册消息发送失败');
                }
            }).catch((err: BusinessError) => {
                if (!this.isCurrentWs(socket, sid)) {
                    return;
                }
                this.handleWsFailure(socket, sid, '注册消息发送失败 ' + this.errText(err));
            });
        }
        catch (e) {
            if (this.isCurrentWs(socket, sid)) {
                this.handleWsFailure(socket, sid, '注册消息发送异常 ' + this.errText(e as Object));
            }
        }
    }
    /** 统一断线入口：open 失败、error、close、注册被拒、发送失败都走这里。只对当前 socket 生效一次。 */
    private handleWsFailure(socket: webSocket.WebSocket, sid: number, reason: string): void {
        if (this.sessionId !== sid || this.intentionalClose || this.mode !== 'ws') {
            return;
        }
        if (this.ws !== socket) {
            // 已经不是当前 socket（重复的 error+close、旧 socket 迟到事件、或已主动断开）→ 忽略
            return;
        }
        // 先摘掉当前 socket 引用，后续同一 socket 的任何事件都会在上面的身份比较处被丢弃
        this.ws = null;
        this.wsOpen = false;
        this.registered = false;
        this.connected = false;
        this.closeSocketQuietly(socket);
        this.logWarn('WebSocket 连接断开 nodeId=' + (this.config !== null ? this.config.nodeId : '') + ' 原因=' + reason);
        this.notifyWsOutage(reason);
        this.scheduleReconnect();
    }
    private handleWsError(socket: webSocket.WebSocket, sid: number, err: BusinessError): void {
        if (!this.isCurrentWs(socket, sid)) {
            return;
        }
        this.handleWsFailure(socket, sid, 'WebSocket 错误 ' + this.errText(err));
    }
    private handleWsClose(socket: webSocket.WebSocket, sid: number, err: BusinessError, value: webSocket.CloseResult): void {
        if (!this.isCurrentWs(socket, sid)) {
            return;
        }
        let detail: string = '';
        if (value !== null && value !== undefined) {
            detail = ' code=' + value.code + ' reason=' + value.reason;
        }
        if (err) {
            detail += ' err=' + this.errText(err);
        }
        this.handleWsFailure(socket, sid, '连接关闭' + detail);
    }
    /** 2500ms 后单次重连；先清旧定时器再设新的，保证任何时候至多一个待执行重连。 */
    private scheduleReconnect(): void {
        if (this.intentionalClose || this.config === null || this.mode !== 'ws') {
            return;
        }
        this.clearReconnectTimer();
        const sid: number = this.sessionId;
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = -1;
            this.onReconnectTimer(sid);
        }, RECONNECT_DELAY_MS);
    }
    private onReconnectTimer(sid: number): void {
        if (this.sessionId !== sid || this.intentionalClose || this.config === null || this.mode !== 'ws') {
            return;
        }
        if (this.ws !== null) {
            // 理论上不会发生（新 socket 只在定时器或 connect 中产生），保险起见不叠加连接
            return;
        }
        this.reconnectAttempts++;
        this.logInfo('重连尝试 第' + this.reconnectAttempts + '次 nodeId=' + this.config.nodeId);
        this.startWs(sid);
    }
    /** 非主动断线的 false 通知：一次断线只通知一次。 */
    private notifyWsOutage(info: string): void {
        if (this.outageNotified) {
            return;
        }
        this.outageNotified = true;
        this.lastDisconnectReason = info;
        this.notifyConnection(false, info);
    }
    // =====================================================================
    // WebSocket：收消息与分发
    // =====================================================================
    private handleWsMessage(socket: webSocket.WebSocket, sid: number, err: BusinessError, value: string | ArrayBuffer): void {
        if (!this.isCurrentWs(socket, sid)) {
            return;
        }
        if (err) {
            this.logWarn('WebSocket 消息回调报错 ' + this.errText(err));
            return;
        }
        if (typeof value !== 'string') {
            this.logWarn('收到二进制帧，暂不支持解码，已忽略');
            return;
        }
        const envelope: IncomingEnvelope | null = this.parseEnvelope(value);
        if (envelope === null) {
            this.logWarn('收到无法解析或缺少 type 的消息，已忽略');
            return;
        }
        if (envelope.type === 'registered') {
            this.handleRegisteredFrame(socket, sid, envelope as RegisteredMessage);
            return;
        }
        if (!this.dispatchDownlink(envelope)) {
            this.logWarn('收到未知类型消息 type=' + String(envelope.type) + '，已忽略');
        }
    }
    private handleRegisteredFrame(socket: webSocket.WebSocket, sid: number, msg: RegisteredMessage): void {
        if (!this.isCurrentWs(socket, sid)) {
            return;
        }
        if (msg.success === true) {
            if (this.connected) {
                // 重复的注册成功帧：不重复通知
                return;
            }
            this.registered = true;
            this.connected = true;
            this.outageNotified = false;
            this.lastDisconnectReason = '';
            const text: string = typeof msg.message === 'string' ? msg.message : '';
            const info: string = text.length > 0 ? text : '节点注册成功';
            const nodeId: string = this.config !== null ? this.config.nodeId : '';
            const missionId: string = typeof msg.missionId === 'string' ? msg.missionId : '';
            this.logInfo('节点注册成功 nodeId=' + nodeId + ' missionId=' + missionId);
            this.notifyConnection(true, info);
            return;
        }
        const text: string = typeof msg.message === 'string' ? msg.message : '';
        const why: string = text.length > 0 ? text : '服务端拒绝注册';
        this.logWarn('节点注册被拒绝: ' + why);
        // 视为连接失败：关闭当前 socket 并安排重连
        this.handleWsFailure(socket, sid, '注册被拒绝: ' + why);
    }
    /**
     * 分发下行数据类消息（command / reset / fleet_summary）。
     * 返回 true 表示类型已知并已分发；false 表示未知类型。
     */
    private dispatchDownlink(envelope: IncomingEnvelope): boolean {
        const type: string | undefined = envelope.type;
        if (type === 'command') {
            const cmd: CommandMessage = envelope as CommandMessage;
            const list: Array<(cmd: CommandMessage) => void> = this.commandCallbacks.slice();
            for (let i = 0; i < list.length; i++) {
                try {
                    list[i](cmd);
                }
                catch (e) {
                    this.logError('onCommand 回调异常 ' + this.errText(e as Object));
                }
            }
            return true;
        }
        if (type === 'reset') {
            const msg: ResetMessage = envelope as ResetMessage;
            const list: Array<(msg: ResetMessage) => void> = this.resetCallbacks.slice();
            for (let i = 0; i < list.length; i++) {
                try {
                    list[i](msg);
                }
                catch (e) {
                    this.logError('onReset 回调异常 ' + this.errText(e as Object));
                }
            }
            return true;
        }
        if (type === 'fleet_summary') {
            const summary: FleetSummaryMessage = envelope as FleetSummaryMessage;
            const list: Array<(summary: FleetSummaryMessage) => void> = this.fleetSummaryCallbacks.slice();
            for (let i = 0; i < list.length; i++) {
                try {
                    list[i](summary);
                }
                catch (e) {
                    this.logError('onFleetSummary 回调异常 ' + this.errText(e as Object));
                }
            }
            return true;
        }
        return false;
    }
    // =====================================================================
    // WebSocket：上行
    // =====================================================================
    /** 事件类上行入口：按模式分流。HTTP 事件不改变 lastStatus 缓存，也不改变连接状态。 */
    private sendUplink(payload: Object): void {
        if (this.config === null || payload === null || payload === undefined) {
            this.droppedCount++;
            this.logDebug('连接未建立，丢弃上行消息，累计=' + this.droppedCount);
            return;
        }
        if (this.mode === 'http') {
            this.sendHttpEvent(payload);
            return;
        }
        this.sendWsPayload(payload);
    }
    private sendWsPayload(payload: Object): void {
        if (!this.connected || !this.wsOpen || this.ws === null) {
            this.droppedCount++;
            this.logDebug('连接未就绪，丢弃上行消息，累计=' + this.droppedCount);
            return;
        }
        let text: string = '';
        try {
            text = JSON.stringify(payload);
        }
        catch (e) {
            this.logError('序列化上行消息失败 ' + this.errText(e as Object));
            return;
        }
        this.sendWsText(text);
    }
    /** 在已注册的当前 socket 上发送文本；返回 false 或 reject 都按断线处理。 */
    private sendWsText(text: string): void {
        const socket: webSocket.WebSocket | null = this.ws;
        if (socket === null || !this.wsOpen || !this.connected) {
            return;
        }
        const sid: number = this.sessionId;
        try {
            socket.send(text).then((sent: boolean) => {
                if (!this.isCurrentWs(socket, sid)) {
                    return;
                }
                if (sent === false) {
                    this.handleWsFailure(socket, sid, '上行消息发送失败');
                }
            }).catch((err: BusinessError) => {
                if (!this.isCurrentWs(socket, sid)) {
                    return;
                }
                this.handleWsFailure(socket, sid, '上行消息发送失败 ' + this.errText(err));
            });
        }
        catch (e) {
            if (this.isCurrentWs(socket, sid)) {
                this.handleWsFailure(socket, sid, '上行消息发送异常 ' + this.errText(e as Object));
            }
        }
    }
    // =====================================================================
    // HTTP 降级：看门狗、注册、心跳、事件
    // =====================================================================
    private isHttpActive(sid: number): boolean {
        return this.sessionId === sid && !this.intentionalClose && this.mode === 'http' && this.config !== null;
    }
    /** 约 1500ms 一次的看门狗：到点尝试一次心跳周期并续上下一次。 */
    private scheduleHttpWatchdog(sid: number): void {
        if (!this.isHttpActive(sid)) {
            return;
        }
        this.clearHttpWatchdog();
        this.httpWatchdogTimer = setTimeout(() => {
            this.httpWatchdogTimer = -1;
            if (!this.isHttpActive(sid)) {
                return;
            }
            this.startHttpCycle(sid);
            this.scheduleHttpWatchdog(sid);
        }, HTTP_WATCHDOG_MS);
    }
    /** 启动一轮异步 HTTP 周期；所有异常都在 httpCycle 内消化，这里再兜一层底。 */
    private startHttpCycle(sid: number): void {
        this.httpCycle(sid).catch((err: BusinessError) => {
            if (this.isHttpActive(sid)) {
                this.logError('HTTP 轮询未捕获异常 ' + this.errText(err));
            }
        });
    }
    /**
     * 一个 HTTP 心跳周期：
     *  - 需要时先 POST /api/node/event 发 register（冷启动、或上一次失败后的重试）；
     *  - 再 POST /api/node/heartbeat，body 为最新真实状态或合成的 idle 状态；
     *  - 心跳成功才置已连接并通知 true，然后分发 commands；失败则统一走 handleHttpFailure。
     * 任何时刻至多一轮在飞（httpInFlight），每个 await 回来后都核对会话是否还是原来那个。
     */
    private async httpCycle(sid: number): Promise<void> {
        if (!this.isHttpActive(sid) || this.httpInFlight || this.config === null) {
            return;
        }
        const now: number = Date.now();
        if (now - this.lastHeartbeatAt < MIN_HEARTBEAT_GAP_MS) {
            return;
        }
        const config: NodeConfig = this.config;
        const base: string = buildHttpBase(config.serverHost);
        if (base.length === 0) {
            this.handleHttpFailure(sid, '服务器地址为空');
            return;
        }
        this.httpInFlight = true;
        try {
            if (this.httpNeedRegister) {
                const register: RegisterMessage = {
                    type: 'register',
                    nodeId: config.nodeId,
                    role: config.role,
                    displayName: config.displayName,
                    deviceName: config.deviceName,
                    timestamp: Date.now()
                };
                const regResult: HttpPostResult = await this.httpPost(base + '/api/node/event', JSON.stringify(register));
                if (!this.isHttpActive(sid)) {
                    return;
                }
                const regError: string = this.inspectEventAck(regResult);
                if (regError.length > 0) {
                    this.handleHttpFailure(sid, regError);
                    return;
                }
                this.httpNeedRegister = false;
            }
            if (!this.isHttpActive(sid)) {
                return;
            }
            this.lastHeartbeatAt = Date.now();
            const body: StatusMessage = this.lastStatus !== null ? this.lastStatus : this.buildIdleStatus(config);
            const hbResult: HttpPostResult = await this.httpPost(base + '/api/node/heartbeat', JSON.stringify(body));
            if (!this.isHttpActive(sid)) {
                return;
            }
            this.onHeartbeatResult(sid, hbResult, config);
        }
        catch (e) {
            if (this.isHttpActive(sid)) {
                this.handleHttpFailure(sid, 'HTTP 轮询异常 ' + this.errText(e as Object));
            }
        }
        finally {
            if (this.sessionId === sid) {
                this.httpInFlight = false;
            }
        }
    }
    /** 事件/注册接口的应答检查：非 2xx 或显式 ok:false / success:false 算失败；空体或非 JSON 的 2xx 放过。 */
    private inspectEventAck(res: HttpPostResult): string {
        if (!res.ok) {
            return '注册请求失败 ' + res.error;
        }
        if (res.body.length === 0) {
            return '';
        }
        const obj: Object | null = this.parseJsonObject(res.body);
        if (obj === null) {
            return '';
        }
        const ack: HttpAck = obj as HttpAck;
        if (ack.ok === false || ack.success === false) {
            const detail: string = this.pickAckText(ack);
            return '注册被拒绝' + (detail.length > 0 ? ': ' + detail : '');
        }
        return '';
    }
    /** 处理心跳响应：非 2xx、非 JSON、ok!==true 都算失败；成功则恢复连接并分发 commands。 */
    private onHeartbeatResult(sid: number, res: HttpPostResult, config: NodeConfig): void {
        if (!res.ok) {
            this.handleHttpFailure(sid, '心跳请求失败 ' + res.error);
            return;
        }
        const obj: Object | null = this.parseJsonObject(res.body);
        if (obj === null) {
            this.handleHttpFailure(sid, '心跳响应不是有效 JSON');
            return;
        }
        const ack: HttpAck = obj as HttpAck;
        if (ack.ok !== true) {
            const detail: string = this.pickAckText(ack);
            this.handleHttpFailure(sid, '心跳未被接受' + (detail.length > 0 ? ': ' + detail : ''));
            return;
        }
        const recovered: boolean = !this.connected;
        this.connected = true;
        this.registered = true;
        this.outageNotified = false;
        this.lastDisconnectReason = '';
        if (recovered) {
            this.logInfo('节点注册成功（HTTP 降级模式） nodeId=' + config.nodeId);
            this.notifyConnection(true, '节点注册成功');
            if (!this.isHttpActive(sid)) {
                // 上层回调里可能主动断开了
                return;
            }
        }
        else {
            this.logDebug('HTTP 心跳成功 nodeId=' + config.nodeId);
        }
        this.dispatchHttpCommands(ack);
    }
    /** 心跳失败/被拒：置未连接，按原因去重通知 false，看门狗继续重试（重试前会重新注册）。 */
    private handleHttpFailure(sid: number, reason: string): void {
        if (!this.isHttpActive(sid)) {
            return;
        }
        this.connected = false;
        this.registered = false;
        this.httpNeedRegister = true;
        this.logWarn('HTTP 心跳/注册失败 nodeId=' + (this.config !== null ? this.config.nodeId : '') + ' 原因=' + reason);
        if (this.outageNotified && this.lastDisconnectReason === reason) {
            return;
        }
        this.outageNotified = true;
        this.lastDisconnectReason = reason;
        this.notifyConnection(false, reason);
    }
    /** 心跳响应里捎回的 commands：元素可能是 command / reset（也兼容 fleet_summary），逐个分发。 */
    private dispatchHttpCommands(ack: HttpAck): void {
        const cmds: Object[] | undefined = ack.commands;
        if (cmds === undefined || cmds === null) {
            return;
        }
        if (!Array.isArray(cmds)) {
            return;
        }
        for (let i = 0; i < cmds.length; i++) {
            const item: Object = cmds[i];
            if (item === null || item === undefined) {
                continue;
            }
            const envelope: IncomingEnvelope = item as IncomingEnvelope;
            if (typeof envelope.type !== 'string') {
                continue;
            }
            if (!this.dispatchDownlink(envelope)) {
                this.logWarn('HTTP 心跳携带未知类型 ' + String(envelope.type) + '，已忽略');
            }
        }
    }
    /** HTTP 事件上行：POST /api/node/event；失败只记日志，不改心跳连接状态、不改 lastStatus。 */
    private sendHttpEvent(payload: Object): void {
        const sid: number = this.sessionId;
        if (!this.isHttpActive(sid) || this.config === null) {
            this.droppedCount++;
            this.logDebug('HTTP 未激活，丢弃事件，累计=' + this.droppedCount);
            return;
        }
        const base: string = buildHttpBase(this.config.serverHost);
        if (base.length === 0) {
            this.logWarn('HTTP 事件未发送：服务器地址为空');
            return;
        }
        let body: string = '';
        try {
            body = JSON.stringify(payload);
        }
        catch (e) {
            this.logError('序列化 HTTP 事件失败 ' + this.errText(e as Object));
            return;
        }
        this.httpPost(base + '/api/node/event', body).then((res: HttpPostResult) => {
            if (this.sessionId !== sid) {
                return;
            }
            if (!res.ok) {
                this.logWarn('HTTP 事件发送失败 ' + res.error);
            }
            else {
                this.logDebug('HTTP 事件已发送');
            }
        }).catch((err: BusinessError) => {
            this.logWarn('HTTP 事件发送异常 ' + this.errText(err));
        });
    }
    /** 不含任何业务状态的初始 idle 状态，只在还没有收到过真实状态时用于首拍/兜底心跳。 */
    private buildIdleStatus(config: NodeConfig): StatusMessage {
        const status: StatusMessage = {
            type: 'status',
            nodeId: config.nodeId,
            missionId: '',
            status: 'idle',
            battery: 100,
            progress: 0,
            taskId: '',
            taskName: '',
            position: { x: 0, y: 0 },
            signalQuality: 'normal',
            timestamp: Date.now()
        };
        return status;
    }
    /** 保存真实状态时做一份浅拷贝，防止上层复用/改写同一对象污染缓存。 */
    private cloneStatus(payload: StatusMessage): StatusMessage {
        const copy: StatusMessage = {
            type: payload.type,
            nodeId: payload.nodeId,
            missionId: payload.missionId,
            status: payload.status,
            battery: payload.battery,
            progress: payload.progress,
            taskId: payload.taskId,
            taskName: payload.taskName,
            position: { x: payload.position.x, y: payload.position.y },
            signalQuality: payload.signalQuality,
            timestamp: payload.timestamp
        };
        return copy;
    }
    /**
     * 发一次 HTTP POST。每次新建 http.createHttp()，结束时一定 destroy()。
     * 永不抛异常：非 2xx、超时、网络错误都折成 ok:false + error 文本返回。
     */
    private async httpPost(url: string, body: string): Promise<HttpPostResult> {
        const request: http.HttpRequest = http.createHttp();
        const result: HttpPostResult = { ok: false, status: 0, body: '', error: '' };
        try {
            const header: Record<string, string> = { 'Content-Type': 'application/json' };
            const options: http.HttpRequestOptions = {
                method: http.RequestMethod.POST,
                header: header,
                extraData: body,
                expectDataType: http.HttpDataType.STRING,
                connectTimeout: HTTP_TIMEOUT_MS,
                readTimeout: HTTP_TIMEOUT_MS
            };
            const response: http.HttpResponse = await request.request(url, options);
            const status: number = typeof response.responseCode === 'number' ? response.responseCode : 0;
            result.status = status;
            if (typeof response.result === 'string') {
                result.body = response.result;
            }
            if (status >= 200 && status < 300) {
                result.ok = true;
            }
            else {
                result.error = 'HTTP ' + status;
            }
        }
        catch (e) {
            result.ok = false;
            result.error = '请求异常 ' + this.errText(e as Object);
        }
        finally {
            try {
                request.destroy();
            }
            catch (e2) {
                this.logDebug('销毁 HTTP 请求对象异常 ' + this.errText(e2 as Object));
            }
        }
        return result;
    }
    // =====================================================================
    // 解析与通知的小工具
    // =====================================================================
    /** 只接受 JSON 对象（数组/原始值一律当作无效），解析失败返回 null。 */
    private parseJsonObject(text: string): Object | null {
        if (text.length === 0) {
            return null;
        }
        try {
            const value: Object | null = JSON.parse(text) as Object | null;
            if (value === null || value === undefined) {
                return null;
            }
            if (typeof value !== 'object') {
                return null;
            }
            return value;
        }
        catch (e) {
            return null;
        }
    }
    /** 文本帧 → 信封；必须是 JSON 对象且带字符串 type，否则视为坏消息。 */
    private parseEnvelope(text: string): IncomingEnvelope | null {
        const obj: Object | null = this.parseJsonObject(text);
        if (obj === null) {
            return null;
        }
        const envelope: IncomingEnvelope = obj as IncomingEnvelope;
        if (typeof envelope.type !== 'string' || envelope.type.length === 0) {
            return null;
        }
        return envelope;
    }
    private pickAckText(ack: HttpAck): string {
        if (typeof ack.message === 'string' && ack.message.length > 0) {
            return ack.message;
        }
        if (typeof ack.error === 'string' && ack.error.length > 0) {
            return ack.error;
        }
        return '';
    }
    private notifyConnection(connected: boolean, info: string): void {
        const list: Array<(connected: boolean, info: string) => void> = this.connectionCallbacks.slice();
        for (let i = 0; i < list.length; i++) {
            try {
                list[i](connected, info);
            }
            catch (e) {
                this.logError('onConnectionChange 回调异常 ' + this.errText(e as Object));
            }
        }
    }
    private errText(err: Object): string {
        if (err === null || err === undefined) {
            return '未知错误';
        }
        const be: BusinessError = err as BusinessError;
        if (typeof be.message === 'string' && be.message.length > 0) {
            if (typeof be.code === 'number') {
                return be.code + ': ' + be.message;
            }
            return be.message;
        }
        try {
            const text: string = JSON.stringify(err);
            return typeof text === 'string' && text.length > 0 ? text : '未知错误';
        }
        catch (e) {
            return '未知错误';
        }
    }
    private logInfo(message: string): void {
        hilog.info(LOG_DOMAIN, LOG_TAG, '%{public}s', message);
    }
    private logWarn(message: string): void {
        hilog.warn(LOG_DOMAIN, LOG_TAG, '%{public}s', message);
    }
    private logError(message: string): void {
        hilog.error(LOG_DOMAIN, LOG_TAG, '%{public}s', message);
    }
    private logDebug(message: string): void {
        hilog.debug(LOG_DOMAIN, LOG_TAG, '%{public}s', message);
    }
}
