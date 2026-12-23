'use strict';

/**
 * DroneRescue 全局状态：五架无人机槽位、轮次隔离、心跳/离线检测、日志、HTTP 待发队列。
 * 设计要点：
 *  - bindNodeSocket 先 terminate 旧连接；unbindNodeSocket 仅当 node.ws === closedWs 才清空，旧连接延迟关闭不会误杀新连接。
 *  - 6 秒心跳阈值（status 每 1.5 秒）；离线由 setInterval 每秒巡检。
 *  - 状态类消息（status）也按 missionId 核对当前轮，旧轮迟到上报只刷新在线心跳，不污染节点字段。
 */

const {
  MSG,
  NODE_IDS,
  NODE_PRESETS,
  makeEventLog,
  makeNodeUpdate,
  makeSnapshot,
} = require('./protocol');

const IDLE_MISSION_ID = 'mission_idle';
const BASE_POSITION = Object.freeze({ x: 12, y: 82 });
const HEARTBEAT_INTERVAL_MS = 1500;
const OFFLINE_TIMEOUT_MS = 6000;
const MAX_LOGS = 100;
const MAX_PENDING_PER_NODE = 100;

let logSeq = 0;

function createRoundState(seq) {
  return {
    seq: seq || 0,
    startedAt: null,
    endedAt: null,
    deliveryCompletedAt: null,
    deliveryDispatched: false,
    deliveryCompleted: false,
    deliveryCommandId: null,
    deliveryTaskId: null,
    personFound: false,
    fireDetected: false,
    relayReady: false,
    reportPending: false,
    commandCounter: 0,
    commands: {}, // commandId -> command
    roundCommands: {}, // nodeId -> 本轮最近一次任务命令（用于重连重发）
    passedGuards: [],
    safetyEvents: [],
    events: [],
    taskResults: [],
  };
}

function createInitialState() {
  const nodes = {};
  for (const id of NODE_IDS) {
    const p = NODE_PRESETS[id];
    nodes[id] = {
      nodeId: id,
      role: p.role,
      displayName: p.displayName,
      deviceName: p.deviceName,
      online: false,
      status: 'idle',
      battery: 100,
      progress: 0,
      position: { ...BASE_POSITION },
      targetPosition: null,
      missionId: null,
      taskId: '',
      taskName: '',
      signalQuality: 'normal',
      lastSeenAt: 0,
      startedAt: null,
      completedAt: null,
      ws: null,
      transport: 'none', // 'ws' | 'http' | 'none'
      staleStatusNotified: null,
    };
  }
  return {
    missionId: IDLE_MISSION_ID,
    disasterActive: false,
    nodes,
    markers: { person: null, fire: null, relay: null },
    logs: [],
    report: null,
    pendingHttpCommands: new Map(),
    round: createRoundState(0),
    ai: { mode: 'rule_fallback', configured: false, summary: '', taskReasons: {}, priorities: {}, keywords: null },
    scenarioText: '',
    control: { epoch: 0 },
    hooks: {},
  };
}

function setHooks(state, hooks) {
  state.hooks = hooks && typeof hooks === 'object' ? hooks : {};
}

function emit(state, name, payload) {
  const fn = state.hooks && state.hooks[name];
  if (typeof fn === 'function') {
    try {
      fn(payload);
    } catch (e) {
      console.error(`[state] hook ${name} 执行出错: ${e && e.message}`);
    }
  }
}

function addLog(state, entry) {
  const now = Date.now();
  const src = entry && typeof entry === 'object' ? entry : { message: String(entry) };
  const log = {
    id: `log_${++logSeq}`,
    timestamp: typeof src.timestamp === 'number' ? src.timestamp : now,
    source: src.source || '规则引擎',
    level: src.level || 'info',
    message: String(src.message === undefined ? '' : src.message),
    missionId: src.missionId || state.missionId,
  };
  state.logs.push(log);
  while (state.logs.length > MAX_LOGS) state.logs.shift();
  emit(state, 'eventLog', makeEventLog(log));
  return log;
}

function clonePoint(p) {
  return p ? { x: p.x, y: p.y } : null;
}

function cloneMarkers(markers) {
  const m = markers || {};
  const cloneOne = (v) => (v ? JSON.parse(JSON.stringify(v)) : null);
  return { person: cloneOne(m.person), fire: cloneOne(m.fire), relay: cloneOne(m.relay) };
}

function toPublicNode(node) {
  return {
    nodeId: node.nodeId,
    role: node.role,
    displayName: node.displayName,
    deviceName: node.deviceName,
    online: !!node.online,
    status: node.status,
    battery: node.battery,
    progress: node.progress,
    position: clonePoint(node.position),
    targetPosition: clonePoint(node.targetPosition),
    missionId: node.missionId || IDLE_MISSION_ID,
    taskId: node.taskId || '',
    taskName: node.taskName || '',
    signalQuality: node.signalQuality || 'normal',
    lastSeenAt: node.lastSeenAt || 0,
    startedAt: node.startedAt || null,
    completedAt: node.completedAt || null,
  };
}

function listPublicNodes(state) {
  return NODE_IDS.map((id) => toPublicNode(state.nodes[id]));
}

function countOnline(state) {
  return NODE_IDS.reduce((acc, id) => acc + (state.nodes[id].online ? 1 : 0), 0);
}

function emitNodeUpdate(state, node) {
  const update = makeNodeUpdate(toPublicNode(node), cloneMarkers(state.markers), {
    missionId: state.missionId,
    disasterActive: state.disasterActive,
    onlineCount: countOnline(state),
    timestamp: Date.now(),
  });
  emit(state, 'nodeUpdate', update);
  return update;
}

function buildSnapshot(state) {
  const view = {
    missionId: state.missionId,
    disasterActive: !!state.disasterActive,
    aiMode: state.ai && state.ai.mode ? state.ai.mode : 'rule_fallback',
    nodes: listPublicNodes(state),
    markers: cloneMarkers(state.markers),
    report: state.report || null,
    logs: state.logs.slice(),
    timestamp: Date.now(),
  };
  const snap = makeSnapshot(view);
  snap.onlineCount = countOnline(state);
  snap.scenarioText = state.scenarioText || '';
  snap.ai = {
    mode: view.aiMode,
    summary: state.ai.summary || '',
    taskReasons: state.ai.taskReasons || {},
    priorities: state.ai.priorities || {},
    fallbackReason: state.ai.fallbackReason || null,
  };
  snap.round = {
    seq: state.round.seq,
    startedAt: state.round.startedAt,
    endedAt: state.round.endedAt,
    deliveryDispatched: state.round.deliveryDispatched,
    deliveryCompleted: state.round.deliveryCompleted,
    reportPending: state.round.reportPending,
  };
  return snap;
}

function emitSnapshot(state) {
  const snap = buildSnapshot(state);
  emit(state, 'snapshot', snap);
  return snap;
}

/**
 * 绑定节点 WebSocket：若该节点之前已有旧 ws 且未关闭，先 terminate 旧连接。
 */
function bindNodeSocket(state, nodeId, ws) {
  const node = state.nodes[nodeId];
  if (!node) return false;
  const old = node.ws;
  if (old && old !== ws) {
    try {
      old.terminate();
    } catch (e) {
      /* 旧连接可能已断开或已终止 */
    }
  }
  node.ws = ws;
  node.online = true;
  node.transport = 'ws';
  node.lastSeenAt = Date.now();
  return true;
}

/**
 * 解绑节点 WebSocket：仅当 node.ws === closedWs 才清空。
 * 旧连接延迟关闭时不得误杀刚重连的新连接。离线判定交给 6 秒心跳巡检。
 */
function unbindNodeSocket(state, nodeId, closedWs) {
  const node = state.nodes[nodeId];
  if (!node) return false;
  if (node.ws === closedWs) {
    node.ws = null;
    if (node.transport === 'ws') node.transport = 'none';
    return true;
  }
  return false;
}

/**
 * 注册（WS 或 HTTP）。不 terminate 已存在的新 ws 之外的东西；重复注册幂等刷新在线。
 */
function registerNode(state, msg, opts = {}) {
  const node = state.nodes[msg.nodeId];
  if (!node) return null;
  const via = opts.via || 'ws';
  const now = Date.now();
  if (via === 'ws' && opts.ws) {
    bindNodeSocket(state, msg.nodeId, opts.ws);
  } else {
    node.online = true;
    node.lastSeenAt = now;
    const wsOpen = node.ws && node.ws.readyState === 1;
    if (!wsOpen) node.transport = 'http';
  }
  node.online = true;
  node.lastSeenAt = now;
  if (typeof msg.displayName === 'string' && msg.displayName.trim()) node.displayName = msg.displayName;
  if (typeof msg.deviceName === 'string' && msg.deviceName.trim()) node.deviceName = msg.deviceName;
  // 注册代表新一轮连接会话，清掉旧轮 status 去重提示
  node.staleStatusNotified = null;
  addLog(state, {
    source: '设备',
    level: 'info',
    message: `节点注册：${node.nodeId}（${node.displayName} / ${node.deviceName}）已上线，通道 ${via.toUpperCase()}`,
  });
  emitNodeUpdate(state, node);
  return node;
}

function applyStatusFields(state, node, msg, now) {
  node.status = msg.status;
  node.battery = msg.battery;
  node.progress = msg.progress;
  node.position = { x: msg.position.x, y: msg.position.y };
  if (typeof msg.taskId === 'string') node.taskId = msg.taskId;
  if (typeof msg.taskName === 'string') node.taskName = msg.taskName;
  if (typeof msg.signalQuality === 'string') node.signalQuality = msg.signalQuality;
  node.missionId = msg.missionId;
  if (msg.status === 'executing' && !node.startedAt) node.startedAt = now;
  if (msg.status === 'completed' && !node.completedAt) node.completedAt = now;
}

/**
 * 处理 status（WS 收包或 HTTP heartbeat 共用）。
 * 在线心跳始终刷新；仅当 msg.missionId === state.missionId 时才应用遥测字段。
 */
function handleStatusMessage(state, msg, opts = {}) {
  const node = state.nodes[msg.nodeId];
  if (!node) return { ok: false, ignored: true, reason: 'unknown_node' };
  const via = opts.via || 'ws';
  const now = Date.now();
  const wasOnline = node.online;
  node.online = true;
  node.lastSeenAt = now;
  if (via === 'http') {
    const wsOpen = node.ws && node.ws.readyState === 1;
    if (!wsOpen) node.transport = 'http';
  } else if (node.ws) {
    node.transport = 'ws';
  }
  if (!wasOnline) {
    addLog(state, { source: '设备', level: 'info', message: `节点上线：${node.nodeId}（${node.displayName}）心跳恢复，通道 ${String(via).toUpperCase()}` });
  }
  let telemetryApplied = false;
  if (msg.missionId === state.missionId) {
    telemetryApplied = true;
    node.staleStatusNotified = null;
    applyStatusFields(state, node, msg, now);
  } else {
    const token = `${msg.missionId}@${state.missionId}`;
    if (node.staleStatusNotified !== token) {
      node.staleStatusNotified = token;
      addLog(state, {
        source: '设备',
        level: 'warn',
        message: `丢弃过期状态：${node.nodeId} 上报 missionId=${msg.missionId}，当前轮次为 ${state.missionId}（仅刷新在线心跳，不污染节点字段）`,
      });
    }
  }
  emitNodeUpdate(state, node);
  return { ok: true, online: true, telemetryApplied, presenceRecovered: !wasOnline };
}

function enqueuePending(state, nodeId, message) {
  let q = state.pendingHttpCommands.get(nodeId);
  if (!q) {
    q = [];
    state.pendingHttpCommands.set(nodeId, q);
  }
  q.push(message);
  while (q.length > MAX_PENDING_PER_NODE) q.shift();
  return q.length;
}

function drainPendingCommands(state, nodeId) {
  const q = state.pendingHttpCommands.get(nodeId);
  if (!q || q.length === 0) {
    state.pendingHttpCommands.delete(nodeId);
    return [];
  }
  state.pendingHttpCommands.delete(nodeId);
  return q.slice();
}

/**
 * 每 1 秒巡检：online 且超过 timeoutMs 未上报心跳 → 标为离线、写日志、广播 node_update。
 * @returns {NodeJS.Timeout} setInterval 句柄（已 unref，可由调用方 clearInterval）
 */
function startOfflineMonitor(state, options = {}) {
  const intervalMs = options.intervalMs || 1000;
  const timeoutMs = options.timeoutMs || OFFLINE_TIMEOUT_MS;
  const timer = setInterval(() => {
    const now = Date.now();
    for (const id of NODE_IDS) {
      const node = state.nodes[id];
      if (node.online && now - (node.lastSeenAt || 0) > timeoutMs) {
        node.online = false;
        if (node.transport === 'http') node.transport = 'none';
        addLog(state, {
          source: '设备',
          level: 'warn',
          message: `节点离线：${id}（${node.displayName}）超过 ${Math.round(timeoutMs / 1000)} 秒未上报心跳`,
        });
        emitNodeUpdate(state, node);
        if (typeof options.onOffline === 'function') {
          try {
            options.onOffline(id);
          } catch (e) {
            /* ignore */
          }
        }
      }
    }
  }, intervalMs);
  if (timer.unref) timer.unref();
  return timer;
}

module.exports = {
  IDLE_MISSION_ID,
  BASE_POSITION,
  HEARTBEAT_INTERVAL_MS,
  OFFLINE_TIMEOUT_MS,
  MAX_LOGS,
  createRoundState,
  createInitialState,
  setHooks,
  emit,
  addLog,
  cloneMarkers,
  toPublicNode,
  listPublicNodes,
  countOnline,
  emitNodeUpdate,
  emitSnapshot,
  buildSnapshot,
  bindNodeSocket,
  unbindNodeSocket,
  registerNode,
  handleStatusMessage,
  enqueuePending,
  drainPendingCommands,
  startOfflineMonitor,
};
