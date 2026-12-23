/**
 * DroneRescue 指挥大屏 WebSocket 客户端。
 * 打开连接后自动发送 dashboard_register；异常断开后每 2 秒重连一次。
 * 只负责传输与消息分发，不解释业务状态。
 */

const OPEN = 1;
const RECONNECT_DELAY_MS = 2000;

export class DashboardSocket {
  /**
   * @param {{ path?: string, reconnectDelayMs?: number }} [options]
   */
  constructor(options = {}) {
    this.path = options.path || '/ws';
    this.reconnectDelayMs = Number.isFinite(options.reconnectDelayMs)
      ? Math.max(0, options.reconnectDelayMs)
      : RECONNECT_DELAY_MS;

    /** @type {WebSocket | null} */
    this.socket = null;
    /** @type {ReturnType<typeof setTimeout> | null} */
    this.reconnectTimer = null;
    this.messageHandlers = new Set();
    this.statusHandlers = new Set();
    this.status = 'connecting';
    this.detail = '正在连接指挥中心…';
    this.manualClose = false;
    this.attempt = 0;
  }

  /** 建立连接；已有连接或已在连接中时不重复创建。 */
  connect() {
    if (this.socket && (this.socket.readyState === 0 || this.socket.readyState === OPEN)) {
      return;
    }

    this.manualClose = false;
    this._clearReconnectTimer();
    this.attempt += 1;
    const url = this._buildUrl();

    if (this.attempt === 1) {
      this._setStatus('connecting', '正在连接指挥中心…');
    } else {
      this._setStatus('reconnecting', '连接中断 · 正在重连…');
    }

    let ws;
    try {
      ws = new WebSocket(url);
    } catch (error) {
      this._setStatus('reconnecting', '连接异常 · 等待重连');
      this._scheduleReconnect();
      return;
    }

    this.socket = ws;
    ws.addEventListener('open', () => this._onOpen(ws));
    ws.addEventListener('message', (event) => this._onRawMessage(ws, event));
    ws.addEventListener('close', (event) => this._onClose(ws, event));
    ws.addEventListener('error', () => this._onError(ws));
  }

  /** 主动关闭并停止自动重连。 */
  close() {
    this.manualClose = true;
    this._clearReconnectTimer();
    const ws = this.socket;
    this.socket = null;
    if (ws) {
      try {
        ws.close(1000, 'dashboard closed');
      } catch {
        // 忽略关闭已断开连接的异常。
      }
    }
    this._setStatus('closed', '链路已关闭');
  }

  /** @param {object} payload */
  send(payload) {
    if (!this.isConnected()) {
      return false;
    }
    try {
      this.socket.send(JSON.stringify(payload));
      return true;
    } catch (error) {
      console.warn('[DroneRescue] 消息发送失败', error);
      return false;
    }
  }

  isConnected() {
    return Boolean(this.socket && this.socket.readyState === OPEN);
  }

  /**
   * @param {(message: any) => void} handler
   * @returns {() => void}
   */
  onMessage(handler) {
    if (typeof handler !== 'function') return () => {};
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  /**
   * 注册状态监听，并立即回放当前状态。
   * @param {(state: string, info: string) => void} handler
   * @returns {() => void}
   */
  onStatusChange(handler) {
    if (typeof handler !== 'function') return () => {};
    this.statusHandlers.add(handler);
    handler(this.status, this.detail);
    return () => this.statusHandlers.delete(handler);
  }

  _buildUrl() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}${this.path}`;
  }

  _onOpen(ws) {
    if (ws !== this.socket) return;
    this._clearReconnectTimer();
    this.attempt = 0;
    this._setStatus('connected', '已连接');
    this.send({
      type: 'dashboard_register',
      timestamp: Date.now(),
    });
  }

  _onRawMessage(ws, event) {
    if (ws !== this.socket) return;
    this._decodeMessage(event.data).then((raw) => {
      if (ws !== this.socket) return;
      let message;
      try {
        message = JSON.parse(raw);
      } catch {
        console.warn('[DroneRescue] 忽略非 JSON 的 WebSocket 消息');
        return;
      }
      if (!message || typeof message !== 'object') return;
      for (const handler of this.messageHandlers) {
        try {
          handler(message);
        } catch (error) {
          console.error('[DroneRescue] 消息处理回调异常', error);
        }
      }
    }).catch((error) => {
      console.warn('[DroneRescue] 读取 WebSocket 消息失败', error);
    });
  }

  async _decodeMessage(data) {
    if (typeof data === 'string') return data;
    if (data instanceof ArrayBuffer) return new TextDecoder('utf-8').decode(new Uint8Array(data));
    if (ArrayBuffer.isView(data)) {
      return new TextDecoder('utf-8').decode(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    }
    if (typeof Blob !== 'undefined' && data instanceof Blob) return data.text();
    return String(data);
  }

  _onClose(ws, event) {
    if (ws !== this.socket) return;
    this.socket = null;
    if (this.manualClose) {
      this._setStatus('closed', '链路已关闭');
      return;
    }
    const codeText = event && typeof event.code === 'number' ? `（${event.code}）` : '';
    this._setStatus('reconnecting', `连接中断${codeText} · 正在重连…`);
    this._scheduleReconnect();
  }

  _onError(ws) {
    if (ws !== this.socket) return;
    // 通常 error 后紧跟 close，由 close 负责安排唯一的重连定时器。
    if (!this.manualClose && this.status === 'connected') {
      this._setStatus('reconnecting', '连接异常 · 等待重连');
    }
  }

  _scheduleReconnect() {
    if (this.manualClose || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.manualClose) this.connect();
    }, this.reconnectDelayMs);
  }

  _clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  _setStatus(status, detail) {
    if (this.status === status && this.detail === detail) return;
    this.status = status;
    this.detail = detail;
    for (const handler of this.statusHandlers) {
      try {
        handler(status, detail);
      } catch (error) {
        console.error('[DroneRescue] 连接状态回调异常', error);
      }
    }
  }
}
