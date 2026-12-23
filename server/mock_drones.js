'use strict';

/**
 * DroneRescue 五机模拟器（演示 / 联调 / 自测用）。
 * 五个独立模拟设备客户端：注册 → 1.5s 心跳 → 收到 command 后每 1s 步进 10% → 按角色触发一次业务事件 → task_result → reset 立即归位。
 *
 * 命令行：
 *   node mock_drones.js                    # 启动全部 5 台（默认 ws://127.0.0.1:8080/ws）
 *   node mock_drones.js --only drone_03    # 只启动指定的一台（可重复 --only 或逗号分隔多台）
 *   node mock_drones.js --url ws://192.168.1.8:8080/ws
 *   node mock_drones.js --manual           # 只注册/心跳/执行进度，不自动上报发现类事件（task_result 仍上报）
 *   node mock_drones.js --quiet            # 少打印
 *   node mock_drones.js --tick 200         # 可选：加快步进节奏（演示彩排时用，默认 1000ms）
 *   环境变量 DRONE_WS_URL 也可覆盖地址（--url 优先级最高）。
 *
 * 作为模块：
 *   const { MockDrone, createMockFleet } = require('./mock_drones');
 *   const d = new MockDrone('drone_01', { url, auto: true, tickMs: 1000, log: false, onEvent });
 *   await d.connect();
 */

const WebSocket = require('ws');
const { MSG, NODE_IDS, NODE_PRESETS } = require('./protocol');
const { BASE_POSITION, IDLE_MISSION_ID } = require('./state');

const DEFAULT_URL = process.env.DRONE_WS_URL || 'ws://127.0.0.1:8080/ws';

const COMPLETE_MESSAGES = Object.freeze({
  drone_01: 'A 区搜索完成，已确认被困人员位置',
  drone_02: 'C 区火情侦察完成，已回传火点坐标与危险半径',
  drone_03: '急救与饮水物资已精准投送至被困人员点',
  drone_04: 'B 区通信中继已建立，链路稳定',
  drone_05: '基地观测点巡航到位，已完成全队态势汇总',
});

function round1(v) {
  return Math.round(v * 10) / 10;
}

class MockDrone {
  constructor(nodeId, options = {}) {
    const preset = NODE_PRESETS[nodeId];
    if (!preset) throw new Error(`未知节点 ${nodeId}`);
    this.nodeId = nodeId;
    this.preset = preset;
    this.options = Object.assign(
      {
        url: DEFAULT_URL,
        auto: true,
        log: false,
        heartbeatMs: 1500,
        tickMs: 1000,
        reconnect: true,
        reconnectDelayMs: 2000,
        connectTimeoutMs: 8000,
      },
      options
    );
    this.ws = null;
    this.registered = false;
    this.explicitlyClosed = false;
    this._everRegistered = false;
    this.missionId = IDLE_MISSION_ID;
    this.status = 'idle';
    this.battery = 100;
    this.progress = 0;
    this.position = { x: BASE_POSITION.x, y: BASE_POSITION.y };
    this.basePosition = { x: BASE_POSITION.x, y: BASE_POSITION.y };
    this.travelStart = { x: BASE_POSITION.x, y: BASE_POSITION.y };
    this.targetPosition = null;
    this.taskId = '';
    this.taskName = '';
    this.currentAction = '';
    this.signalQuality = 'normal';
    this.lastCommandId = null;
    this.lastFleetSummary = null;
    this.heartbeatTimer = null;
    this.taskTimer = null;
    this.reconnectTimer = null;
    this._pendingConnect = null;
    this._taskFlags = this._freshFlags();
    this._waiters = new Set();
  }

  _freshFlags() {
    return { personReported: false, fireReported: false, relayReported: false, resultReported: false };
  }

  log(text) {
    if (this.options.log) console.log(`[mock ${this.nodeId}] ${text}`);
  }

  send(obj) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(obj));
      return true;
    } catch (e) {
      return false;
    }
  }

  sendStatus() {
    return this.send({
      type: MSG.STATUS,
      nodeId: this.nodeId,
      missionId: this.missionId || IDLE_MISSION_ID,
      status: this.status,
      battery: this.battery,
      progress: this.progress,
      position: { x: this.position.x, y: this.position.y },
      taskId: this.taskId,
      taskName: this.taskName,
      signalQuality: this.signalQuality,
      timestamp: Date.now(),
    });
  }

  _finishConnect(err) {
    const pending = this._pendingConnect;
    if (!pending || pending.settled) return;
    pending.settled = true;
    clearTimeout(pending.timer);
    this._pendingConnect = null;
    if (err) pending.reject(err);
    else pending.resolve(this);
  }

  _clearHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  _clearTaskTimer() {
    if (this.taskTimer) {
      clearInterval(this.taskTimer);
      this.taskTimer = null;
    }
  }

  _clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  _stopAllTimers() {
    this._clearHeartbeat();
    this._clearTaskTimer();
    this._clearReconnectTimer();
  }

  _resetLocalTask(keepBattery) {
    this._clearTaskTimer();
    this.status = 'idle';
    this.progress = 0;
    this.position = { x: this.basePosition.x, y: this.basePosition.y };
    this.travelStart = { x: this.basePosition.x, y: this.basePosition.y };
    this.targetPosition = null;
    this.taskId = '';
    this.taskName = '';
    this.currentAction = '';
    this.lastCommandId = null;
    this.signalQuality = 'normal';
    this._taskFlags = this._freshFlags();
    if (!keepBattery) this.battery = 100;
  }

  connect() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.registered) return Promise.resolve(this);
    this.explicitlyClosed = false;
    this._clearReconnectTimer();
    return this._dial();
  }

  _dial() {
    return new Promise((resolve, reject) => {
      const timeoutMs = this.options.connectTimeoutMs;
      const pending = {
        settled: false,
        timer: null,
        resolve,
        reject,
      };
      pending.timer = setTimeout(() => {
        this._finishConnect(new Error(`${this.nodeId} 连接/注册超时（${timeoutMs}ms）：${this.options.url}`));
      }, timeoutMs);
      if (pending.timer.unref) pending.timer.unref();
      this._pendingConnect = pending;

      const ws = new WebSocket(this.options.url, { handshakeTimeout: timeoutMs, perMessageDeflate: false });
      this.ws = ws;
      ws.on('open', () => {
        if (this.ws !== ws) return;
        this.log(`已连接 ${this.options.url}，发送 register（role=${this.preset.role}）`);
        this.send({
          type: MSG.REGISTER,
          nodeId: this.nodeId,
          role: this.preset.role,
          displayName: this.preset.displayName,
          deviceName: this.preset.deviceName,
          timestamp: Date.now(),
        });
      });
      ws.on('message', (data) => {
        if (this.ws !== ws) return;
        this._onMessage(data);
      });
      ws.on('error', (err) => {
        this.log(`连接错误：${err && err.message ? err.message : err}`);
        // 错误事件后 ws 通常会继续触发 close；若尚未注册成功，尽快让 connect() 感知失败
        if (!this.registered) this._finishConnect(err instanceof Error ? err : new Error(String(err)));
      });
      ws.on('close', (code) => {
        if (this.ws !== ws) return;
        this.log(`连接关闭（code=${code}）`);
        const wasRegistered = this.registered;
        this.registered = false;
        this._clearHeartbeat();
        this._clearTaskTimer();
        // 断线时把本地任务归位，重连后由服务端 resumeRoundForNode 重发原 commandId；旧定时器已清空，不会泄漏或重复上报
        this._resetLocalTask(true);
        if (!wasRegistered) this._finishConnect(new Error(`${this.nodeId} 连接在注册完成前关闭（code=${code}）`));
        if (this.explicitlyClosed) return;
        if (wasRegistered && this.options.reconnect !== false) this._scheduleReconnect();
      });
    });
  }

  _scheduleReconnect() {
    if (this.explicitlyClosed || this.options.reconnect === false) return;
    this._clearReconnectTimer();
    this.log(`将在 ${this.options.reconnectDelayMs}ms 后自动重连…`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.explicitlyClosed) return;
      this._dial().catch((e) => {
        this.log(`重连失败：${e && e.message ? e.message : e}`);
        if (!this.explicitlyClosed) this._scheduleReconnect();
      });
    }, this.options.reconnectDelayMs);
    if (this.reconnectTimer.unref) this.reconnectTimer.unref();
  }

  close() {
    this.explicitlyClosed = true;
    this._stopAllTimers();
    this.registered = false;
    this._finishConnect(new Error('模拟器已关闭'));
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      try {
        ws.removeAllListeners();
        ws.on('error', () => {});
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.close();
      } catch (e) {
        /* ignore */
      }
    }
  }

  _onMessage(data) {
    let msg;
    try {
      msg = JSON.parse(data.toString('utf8'));
    } catch (e) {
      this.log('收到非 JSON 帧，已忽略');
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case MSG.REGISTERED: {
        if (msg.nodeId && msg.nodeId !== this.nodeId) return;
        if (msg.success !== true) {
          this._finishConnect(new Error(`${this.nodeId} 注册被拒绝：${msg.message || '未知原因'}`));
          return;
        }
        this.registered = true;
        this._everRegistered = true;
        this.missionId = msg.missionId || IDLE_MISSION_ID;
        this.log(`注册成功，missionId=${this.missionId}`);
        this._finishConnect(null);
        if (!this.heartbeatTimer) {
          this.heartbeatTimer = setInterval(() => this.sendStatus(), this.options.heartbeatMs);
          if (this.heartbeatTimer.unref) this.heartbeatTimer.unref();
          this.sendStatus();
        }
        this.emit('registered', { missionId: this.missionId });
        return;
      }
      case MSG.COMMAND: {
        this._onCommand(msg);
        return;
      }
      case MSG.RESET: {
        this._clearTaskTimer();
        this.missionId = msg.missionId || IDLE_MISSION_ID;
        this._resetLocalTask(false);
        this.log(`收到 reset（${msg.reason || '未说明'}），已立即归位待命 missionId=${this.missionId}`);
        this.sendStatus();
        this.emit('reset', { missionId: this.missionId, reason: msg.reason || '' });
        return;
      }
      case MSG.FLEET_SUMMARY: {
        this.lastFleetSummary = msg;
        this.emit('fleet_summary', msg);
        return;
      }
      default:
        return;
    }
  }

  _onCommand(msg) {
    if (msg.target && msg.target !== this.nodeId) return;
    if (this.lastCommandId && msg.commandId === this.lastCommandId && this.status !== 'idle') {
      this.log(`忽略重复下发的同一命令 ${msg.commandId}`);
      return;
    }
    this._clearTaskTimer();
    this.lastCommandId = msg.commandId;
    this.missionId = msg.missionId;
    this.taskId = msg.taskId;
    this.taskName = msg.taskName || '';
    this.currentAction = msg.action || '';
    this.status = 'executing';
    this.progress = 0;
    this.travelStart = { x: this.position.x, y: this.position.y };
    this.targetPosition = { x: msg.targetPosition.x, y: msg.targetPosition.y };
    this.signalQuality = 'strong';
    this._taskFlags = this._freshFlags();
    this.log(`收到 command action=${msg.action} 任务="${msg.taskName}" 目标(${this.targetPosition.x},${this.targetPosition.y}) missionId=${this.missionId} taskId=${this.taskId}，开始按 ${this.options.tickMs}ms 步进`);
    this.sendStatus();
    this.emit('command', msg);
    if (!this.options.auto) return;
    const tickMs = Math.max(5, Number(this.options.tickMs) || 1000);
    this.taskTimer = setInterval(() => this._tick(), tickMs);
    if (this.taskTimer.unref) this.taskTimer.unref();
  }

  _tick() {
    if (this.status !== 'executing') {
      this._clearTaskTimer();
      return;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this._clearTaskTimer();
      return;
    }
    const next = Math.min(100, this.progress + 10);
    this.progress = next;
    this.battery = Math.max(30, this.battery - 1);
    if (this.targetPosition) {
      const k = this.progress / 100;
      this.position = {
        x: round1(this.travelStart.x + (this.targetPosition.x - this.travelStart.x) * k),
        y: round1(this.travelStart.y + (this.targetPosition.y - this.travelStart.y) * k),
      };
    }
    const f = this._taskFlags;
    // 角色阈值事件：每个任务每个事件至多一次
    if (this.nodeId === 'drone_01' && this.currentAction === 'search' && this.progress >= 60 && !f.personReported) {
      f.personReported = true;
      this.emitPersonFound();
    }
    if (this.nodeId === 'drone_02' && this.currentAction === 'scout' && this.progress >= 50 && !f.fireReported) {
      f.fireReported = true;
      this.emitFireDetected();
    }
    if (this.nodeId === 'drone_04' && this.currentAction === 'relay' && this.progress >= 70 && !f.relayReported) {
      f.relayReported = true;
      this.emitRelayReady();
    }
    this.sendStatus();
    if (this.progress >= 100) {
      this._clearTaskTimer();
      if (this.targetPosition) this.position = { x: this.targetPosition.x, y: this.targetPosition.y };
      this.status = 'completed';
      this.signalQuality = 'strong';
      this.sendStatus();
      if (!f.resultReported) {
        f.resultReported = true;
        this.emitTaskResult({ result: 'completed', message: COMPLETE_MESSAGES[this.nodeId] || '任务已完成' });
      }
    }
  }

  // ---- 供测试/演示直接触发的事件上报 ----

  emitPersonFound(overrides = {}) {
    const msg = Object.assign({
      type: MSG.PERSON_FOUND,
      nodeId: this.nodeId,
      missionId: this.missionId,
      zone: 'A',
      position: { x: 30, y: 45 },
      peopleCount: 1,
      confidence: 0.92,
      timestamp: Date.now(),
    }, overrides);
    this.log(`上报 person_found zone=${msg.zone} position=(${msg.position.x},${msg.position.y}) missionId=${msg.missionId}`);
    this.emit('person_found', msg);
    return this.send(msg);
  }

  emitFireDetected(overrides = {}) {
    const msg = Object.assign({
      type: MSG.FIRE_DETECTED,
      nodeId: this.nodeId,
      missionId: this.missionId,
      zone: 'C',
      position: { x: 75, y: 68 },
      radius: 14,
      severity: 'high',
      timestamp: Date.now(),
    }, overrides);
    this.log(`上报 fire_detected zone=${msg.zone} position=(${msg.position.x},${msg.position.y}) missionId=${msg.missionId}`);
    this.emit('fire_detected', msg);
    return this.send(msg);
  }

  emitRelayReady(overrides = {}) {
    const msg = Object.assign({
      type: MSG.RELAY_READY,
      nodeId: this.nodeId,
      missionId: this.missionId,
      zone: 'B',
      position: { x: 58, y: 25 },
      radius: 18,
      timestamp: Date.now(),
    }, overrides);
    this.log(`上报 relay_ready zone=${msg.zone} position=(${msg.position.x},${msg.position.y}) missionId=${this.missionId}`);
    this.emit('relay_ready', msg);
    return this.send(msg);
  }

  emitTaskResult(overrides = {}) {
    if (!overrides.taskId && !this.taskId) {
      this.log('尚未收到任务 command，无法上报 task_result');
      return false;
    }
    const msg = Object.assign({
      type: MSG.TASK_RESULT,
      nodeId: this.nodeId,
      missionId: this.missionId,
      taskId: overrides.taskId || this.taskId,
      result: 'completed',
      message: COMPLETE_MESSAGES[this.nodeId] || '',
      timestamp: Date.now(),
    }, overrides);
    this.log(`上报 task_result result=${msg.result} taskId=${msg.taskId} missionId=${msg.missionId}`);
    this.emit('task_result', msg);
    return this.send(msg);
  }

  completeTask(message) {
    this._clearTaskTimer();
    if (this.targetPosition) this.position = { x: this.targetPosition.x, y: this.targetPosition.y };
    this.progress = 100;
    this.status = 'completed';
    this.sendStatus();
    if (this._taskFlags.resultReported) return true;
    this._taskFlags.resultReported = true;
    return this.emitTaskResult({ result: 'completed', message: message || COMPLETE_MESSAGES[this.nodeId] || '任务已完成' });
  }

  emit(name, payload) {
    if (typeof this.options.onEvent === 'function') {
      try {
        this.options.onEvent({ name, nodeId: this.nodeId, payload, at: Date.now() });
      } catch (e) {
        /* 回调异常不影响模拟器 */
      }
    }
  }
}

function createMockFleet(options = {}) {
  const fleet = {};
  for (const id of NODE_IDS) {
    fleet[id] = new MockDrone(id, Object.assign({}, options, { log: options.log !== undefined ? options.log : false }));
  }
  return fleet;
}

// ---------------------------------------------------------------------------
// 命令行入口
// ---------------------------------------------------------------------------
function parseCliArgs(argv) {
  const out = { only: [], url: '', manual: false, quiet: false, tickMs: undefined };
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i]);
    if (a === '--manual') out.manual = true;
    else if (a === '--quiet') out.quiet = true;
    else if (a === '--only' || a === '--url' || a === '--tick') {
      const v = argv[i + 1];
      if (v === undefined || String(v).startsWith('--')) throw new Error(`${a} 缺少参数`);
      i += 1;
      if (a === '--only') out.only.push(...String(v).split(',').map((s) => s.trim()).filter(Boolean));
      else if (a === '--url') out.url = String(v).trim();
      else out.tickMs = Number(v);
    } else if (a.startsWith('--only=')) out.only.push(...a.slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean));
    else if (a.startsWith('--url=')) out.url = a.slice('--url='.length).trim();
    else if (a.startsWith('--tick=')) out.tickMs = Number(a.slice('--tick='.length));
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error(`未知参数：${a}`);
  }
  if (out.only.length === 0) out.only = NODE_IDS.slice();
  out.only = Array.from(new Set(out.only));
  for (const id of out.only) {
    if (!NODE_IDS.includes(id)) throw new Error(`未知节点 "${id}"，可选：${NODE_IDS.join(' | ')}`);
  }
  if (out.tickMs !== undefined && (!Number.isFinite(out.tickMs) || out.tickMs <= 0)) throw new Error('--tick 必须为正数毫秒');
  return out;
}

async function main() {
  let args;
  try {
    args = parseCliArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`[mock] 参数错误：${e.message}`);
    process.exit(1);
  }
  if (args.help) {
    console.log('用法：node mock_drones.js [--only drone_03] [--url ws://IP:8080/ws] [--manual] [--quiet] [--tick 1000]');
    return;
  }
  const url = args.url || process.env.DRONE_WS_URL || DEFAULT_URL;
  const auto = !args.manual;
  const opts = { url, auto, log: !args.quiet, heartbeatMs: 1500, tickMs: args.tickMs || 1000, reconnect: true };
  const drones = args.only.map((id) => new MockDrone(id, opts));
  try {
    await Promise.all(drones.map((d) => d.connect()));
  } catch (e) {
    console.error(`[mock] 启动失败：${e && e.message ? e.message : e}`);
    for (const d of drones) d.close();
    process.exit(1);
  }
  console.log(`[mock] 已连接 ${url} 并注册 ${drones.length} 台模拟机：${args.only.join(', ')}（自动协同：${auto ? '开' : '关'}，心跳 1500ms，步进 ${opts.tickMs}ms，Ctrl+C 退出；断线每 2 秒自动重连）`);
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    for (const d of drones) d.close();
    setTimeout(() => process.exit(0), 150);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('SIGBREAK', shutdown);
}

if (require.main === module) {
  main().catch((e) => {
    console.error(`[mock] 未捕获异常：${e && e.stack ? e.stack : e}`);
    process.exit(1);
  });
}

module.exports = { MockDrone, createMockFleet, parseCliArgs, DEFAULT_URL, COMPLETE_MESSAGES };
