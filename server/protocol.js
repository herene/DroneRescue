'use strict';

/**
 * DroneRescue 统一通信协议（唯一真源：plan-v2/00-DroneRescue-总架构与接口契约.md 第四节）
 * - 消息类型常量 MSG（契约 4.1 表格 15 项，其中第 15 项含 trigger_disaster / reset_demo / manual_step 三条指令）
 * - validateMessage(raw) 校验 JSON、type、关键字段、枚举、坐标范围
 * - 各类下行消息工厂：统一自动补毫秒 timestamp
 */

const MSG = Object.freeze({
  REGISTER: 'register',
  REGISTERED: 'registered',
  STATUS: 'status',
  COMMAND: 'command',
  RESET: 'reset',
  PERSON_FOUND: 'person_found',
  FIRE_DETECTED: 'fire_detected',
  RELAY_READY: 'relay_ready',
  TASK_RESULT: 'task_result',
  FLEET_SUMMARY: 'fleet_summary',
  DASHBOARD_REGISTER: 'dashboard_register',
  SNAPSHOT: 'snapshot',
  NODE_UPDATE: 'node_update',
  EVENT_LOG: 'event_log',
  TRIGGER_DISASTER: 'trigger_disaster',
  RESET_DEMO: 'reset_demo',
  MANUAL_STEP: 'manual_step',
});

const ALL_MESSAGE_TYPES = Object.freeze(Object.values(MSG));

const NODE_IDS = Object.freeze(['drone_01', 'drone_02', 'drone_03', 'drone_04', 'drone_05']);

const ROLES = Object.freeze(['search', 'scout', 'transport', 'relay', 'coordinate']);

const ROLE_BY_NODE = Object.freeze({
  drone_01: 'search',
  drone_02: 'scout',
  drone_03: 'transport',
  drone_04: 'relay',
  drone_05: 'coordinate',
});

const NODE_PRESETS = Object.freeze({
  drone_01: Object.freeze({ nodeId: 'drone_01', role: 'search', displayName: '人员搜索无人机', deviceName: 'RoboPi-01' }),
  drone_02: Object.freeze({ nodeId: 'drone_02', role: 'scout', displayName: '火情侦察无人机', deviceName: 'RoboPi-02' }),
  drone_03: Object.freeze({ nodeId: 'drone_03', role: 'transport', displayName: '物资运输无人机', deviceName: 'RoboPi-03' }),
  drone_04: Object.freeze({ nodeId: 'drone_04', role: 'relay', displayName: '通信中继无人机', deviceName: 'RoboPi-04' }),
  drone_05: Object.freeze({ nodeId: 'drone_05', role: 'coordinate', displayName: '综合协调无人机', deviceName: 'RoboPi-05' }),
});

const STATUS_VALUES = Object.freeze(['idle', 'executing', 'completed', 'returning']);
const SIGNAL_VALUES = Object.freeze(['weak', 'normal', 'strong']);
const ACTIONS = Object.freeze(['search', 'scout', 'deliver', 'relay', 'coordinate']);
const MANUAL_STEPS = Object.freeze(['fire_detected', 'relay_ready', 'person_found', 'delivery_done']);

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}
function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}
function isPoint(v, range = true) {
  if (!isPlainObject(v)) return false;
  if (!isFiniteNumber(v.x) || !isFiniteNumber(v.y)) return false;
  if (range && (v.x < 0 || v.x > 100 || v.y < 0 || v.y > 100)) return false;
  return true;
}
function isKnownNode(v) {
  return typeof v === 'string' && NODE_IDS.includes(v);
}

function ok(type, message) {
  return { ok: true, type, message };
}
function fail(error, type) {
  return { ok: false, error, type: type || null };
}

/**
 * 校验一条上行/下行消息。
 * @param {string|Buffer|object} raw
 * @returns {{ok:true,type:string,message:object}|{ok:false,error:string,type:string|null}}
 * 合法消息返回规范化副本（缺失的 timestamp 会补当前毫秒；缺省的可选字段补默认值）。
 */
function validateMessage(raw) {
  let msg = raw;
  if (typeof raw === 'string' || Buffer.isBuffer(raw)) {
    const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : raw;
    try {
      msg = JSON.parse(text);
    } catch (e) {
      return fail('JSON 解析失败: ' + e.message);
    }
  }
  if (!isPlainObject(msg)) return fail('消息必须是 JSON 对象');
  const type = msg.type;
  if (typeof type !== 'string' || !ALL_MESSAGE_TYPES.includes(type)) {
    return fail('未知或缺失的 type: ' + String(type));
  }
  if (msg.timestamp !== undefined && !isFiniteNumber(msg.timestamp)) {
    return fail('timestamp 必须为毫秒数字', type);
  }
  const m = Object.assign({}, msg);
  if (m.timestamp === undefined) m.timestamp = Date.now();

  switch (type) {
    case MSG.REGISTER: {
      if (!isKnownNode(m.nodeId)) return fail('register.nodeId 必须为 drone_01~drone_05', type);
      if (typeof m.role !== 'string' || !ROLES.includes(m.role)) return fail('register.role 非法: ' + String(m.role), type);
      if (m.role !== ROLE_BY_NODE[m.nodeId]) return fail(`register.role 与节点 ${m.nodeId} 固定角色 ${ROLE_BY_NODE[m.nodeId]} 不一致`, type);
      if (m.displayName !== undefined && typeof m.displayName !== 'string') return fail('register.displayName 必须为字符串', type);
      if (m.deviceName !== undefined && typeof m.deviceName !== 'string') return fail('register.deviceName 必须为字符串', type);
      return ok(type, m);
    }
    case MSG.REGISTERED: {
      if (typeof m.success !== 'boolean') return fail('registered.success 必须为布尔值', type);
      if (!isKnownNode(m.nodeId)) return fail('registered.nodeId 非法', type);
      if (!isNonEmptyString(m.missionId)) return fail('registered.missionId 必须为非空字符串', type);
      if (typeof m.message !== 'string') return fail('registered.message 必须为字符串', type);
      return ok(type, m);
    }
    case MSG.STATUS: {
      if (!isKnownNode(m.nodeId)) return fail('status.nodeId 非法', type);
      if (!isNonEmptyString(m.missionId)) return fail('status.missionId 必须为非空字符串', type);
      if (!STATUS_VALUES.includes(m.status)) return fail('status.status 枚举非法: ' + String(m.status), type);
      if (!isFiniteNumber(m.battery) || m.battery < 0 || m.battery > 100) return fail('status.battery 必须为 0~100 的数字', type);
      if (!isFiniteNumber(m.progress) || m.progress < 0 || m.progress > 100) return fail('status.progress 必须为 0~100 的数字', type);
      if (!isPoint(m.position)) return fail('status.position 缺省或坐标越界（应在 [0,100]）', type);
      if (m.taskId !== undefined && typeof m.taskId !== 'string') return fail('status.taskId 必须为字符串', type);
      if (m.taskName !== undefined && typeof m.taskName !== 'string') return fail('status.taskName 必须为字符串', type);
      if (m.signalQuality !== undefined && !SIGNAL_VALUES.includes(m.signalQuality)) return fail('status.signalQuality 枚举非法', type);
      if (m.taskId === undefined) m.taskId = '';
      if (m.taskName === undefined) m.taskName = '';
      if (m.signalQuality === undefined) m.signalQuality = 'normal';
      return ok(type, m);
    }
    case MSG.COMMAND: {
      if (!isNonEmptyString(m.commandId)) return fail('command.commandId 必须为非空字符串', type);
      if (!isNonEmptyString(m.missionId)) return fail('command.missionId 必须为非空字符串', type);
      if (!isNonEmptyString(m.taskId)) return fail('command.taskId 必须为非空字符串', type);
      if (!isKnownNode(m.target)) return fail('command.target 非法', type);
      if (!ACTIONS.includes(m.action)) return fail('command.action 枚举非法: ' + String(m.action), type);
      if (!isNonEmptyString(m.taskName)) return fail('command.taskName 必须为非空字符串', type);
      if (!isNonEmptyString(m.zone)) return fail('command.zone 必须为非空字符串', type);
      if (!isPoint(m.targetPosition)) return fail('command.targetPosition 缺省或坐标越界', type);
      if (typeof m.reason !== 'string') return fail('command.reason 必须为字符串', type);
      return ok(type, m);
    }
    case MSG.RESET: {
      if (!isNonEmptyString(m.missionId)) return fail('reset.missionId 必须为非空字符串', type);
      if (m.reason !== undefined && typeof m.reason !== 'string') return fail('reset.reason 必须为字符串', type);
      if (m.reason === undefined) m.reason = '';
      return ok(type, m);
    }
    case MSG.PERSON_FOUND: {
      if (!isKnownNode(m.nodeId)) return fail('person_found.nodeId 非法', type);
      if (!isNonEmptyString(m.missionId)) return fail('person_found.missionId 必须为非空字符串', type);
      if (m.zone !== undefined && !isNonEmptyString(m.zone)) return fail('person_found.zone 必须为非空字符串', type);
      if (!isPoint(m.position)) return fail('person_found.position 缺省或坐标越界', type);
      if (m.peopleCount !== undefined && (!isFiniteNumber(m.peopleCount) || m.peopleCount < 0 || m.peopleCount > 1000)) return fail('person_found.peopleCount 非法', type);
      if (m.confidence !== undefined && (!isFiniteNumber(m.confidence) || m.confidence < 0 || m.confidence > 1)) return fail('person_found.confidence 必须在 0~1', type);
      if (m.zone === undefined) m.zone = 'A';
      if (m.peopleCount === undefined) m.peopleCount = 1;
      if (m.confidence === undefined) m.confidence = 0.9;
      return ok(type, m);
    }
    case MSG.FIRE_DETECTED: {
      if (!isKnownNode(m.nodeId)) return fail('fire_detected.nodeId 非法', type);
      if (!isNonEmptyString(m.missionId)) return fail('fire_detected.missionId 必须为非空字符串', type);
      if (m.zone !== undefined && !isNonEmptyString(m.zone)) return fail('fire_detected.zone 必须为非空字符串', type);
      if (!isPoint(m.position)) return fail('fire_detected.position 缺省或坐标越界', type);
      if (!isFiniteNumber(m.radius) || m.radius <= 0 || m.radius > 100) return fail('fire_detected.radius 必须为 (0,100] 的数字', type);
      if (m.severity !== undefined && !isNonEmptyString(m.severity)) return fail('fire_detected.severity 必须为非空字符串', type);
      if (m.zone === undefined) m.zone = 'C';
      if (m.severity === undefined) m.severity = 'high';
      return ok(type, m);
    }
    case MSG.RELAY_READY: {
      if (!isKnownNode(m.nodeId)) return fail('relay_ready.nodeId 非法', type);
      if (!isNonEmptyString(m.missionId)) return fail('relay_ready.missionId 必须为非空字符串', type);
      if (m.zone !== undefined && !isNonEmptyString(m.zone)) return fail('relay_ready.zone 必须为非空字符串', type);
      if (!isPoint(m.position)) return fail('relay_ready.position 缺省或坐标越界', type);
      if (!isFiniteNumber(m.radius) || m.radius <= 0 || m.radius > 100) return fail('relay_ready.radius 必须为 (0,100] 的数字', type);
      if (m.zone === undefined) m.zone = 'B';
      return ok(type, m);
    }
    case MSG.TASK_RESULT: {
      if (!isKnownNode(m.nodeId)) return fail('task_result.nodeId 非法', type);
      if (!isNonEmptyString(m.missionId)) return fail('task_result.missionId 必须为非空字符串', type);
      if (!isNonEmptyString(m.taskId)) return fail('task_result.taskId 必须为非空字符串', type);
      if (!isNonEmptyString(m.result)) return fail('task_result.result 必须为非空字符串', type);
      if (m.message !== undefined && typeof m.message !== 'string') return fail('task_result.message 必须为字符串', type);
      if (m.message === undefined) m.message = '';
      return ok(type, m);
    }
    case MSG.FLEET_SUMMARY: {
      if (!isNonEmptyString(m.missionId)) return fail('fleet_summary.missionId 必须为非空字符串', type);
      for (const k of ['onlineCount', 'executingCount', 'completedCount']) {
        if (!isFiniteNumber(m[k]) || m[k] < 0) return fail(`fleet_summary.${k} 必须为非负数字`, type);
      }
      for (const k of ['personFound', 'fireDetected', 'relayActive', 'deliveryCompleted']) {
        if (typeof m[k] !== 'boolean') return fail(`fleet_summary.${k} 必须为布尔值`, type);
      }
      if (typeof m.aiSummary !== 'string') return fail('fleet_summary.aiSummary 必须为字符串', type);
      return ok(type, m);
    }
    case MSG.DASHBOARD_REGISTER: {
      return ok(type, m);
    }
    case MSG.SNAPSHOT: {
      if (!isNonEmptyString(m.missionId)) return fail('snapshot.missionId 必须为非空字符串', type);
      if (typeof m.disasterActive !== 'boolean') return fail('snapshot.disasterActive 必须为布尔值', type);
      if (typeof m.aiMode !== 'string') return fail('snapshot.aiMode 必须为字符串', type);
      if (!Array.isArray(m.nodes)) return fail('snapshot.nodes 必须为数组', type);
      if (!isPlainObject(m.markers)) return fail('snapshot.markers 必须为对象', type);
      if (!Array.isArray(m.logs)) return fail('snapshot.logs 必须为数组', type);
      if (m.report !== null && m.report !== undefined && typeof m.report !== 'object' && typeof m.report !== 'string') return fail('snapshot.report 类型非法', type);
      return ok(type, m);
    }
    case MSG.NODE_UPDATE: {
      if (!isPlainObject(m.node) || !isKnownNode(m.node.nodeId)) return fail('node_update.node 缺省或 nodeId 非法', type);
      if (m.markers !== undefined && m.markers !== null && !isPlainObject(m.markers)) return fail('node_update.markers 必须为对象', type);
      return ok(type, m);
    }
    case MSG.EVENT_LOG: {
      if (!isPlainObject(m.log) || typeof m.log.message !== 'string') return fail('event_log.log.message 必须为字符串', type);
      return ok(type, m);
    }
    case MSG.TRIGGER_DISASTER: {
      if (m.scenarioText !== undefined && typeof m.scenarioText !== 'string') return fail('trigger_disaster.scenarioText 必须为字符串', type);
      if (m.useAi !== undefined && typeof m.useAi !== 'boolean') return fail('trigger_disaster.useAi 必须为布尔值', type);
      if (m.scenarioText === undefined) m.scenarioText = '';
      if (m.useAi === undefined) m.useAi = true;
      return ok(type, m);
    }
    case MSG.RESET_DEMO: {
      return ok(type, m);
    }
    case MSG.MANUAL_STEP: {
      if (!MANUAL_STEPS.includes(m.step)) return fail('manual_step.step 必须为 fire_detected|relay_ready|person_found|delivery_done', type);
      return ok(type, m);
    }
    default:
      return fail('未处理的 type: ' + String(type), type);
  }
}

// ---------------------------------------------------------------------------
// 工厂函数：统一自动补毫秒时间戳
// ---------------------------------------------------------------------------
function stamp(ts) {
  return isFiniteNumber(ts) ? ts : Date.now();
}

let commandSeq = 0;

/**
 * @param {string} nodeId
 * @param {{success?:boolean, missionId?:string, message?:string, timestamp?:number}|string} [options]
 */
function makeRegistered(nodeId, options = {}) {
  const opts = typeof options === 'string' ? { missionId: options } : (options || {});
  return {
    type: MSG.REGISTERED,
    success: opts.success !== false,
    nodeId,
    missionId: opts.missionId || 'mission_idle',
    message: typeof opts.message === 'string' ? opts.message : (opts.success === false ? '节点注册失败' : '节点注册成功'),
    timestamp: stamp(opts.timestamp),
  };
}

/**
 * @param {{commandId?:string, missionId:string, taskId:string, target:string, action:string, taskName:string, zone:string, targetPosition:{x:number,y:number}, reason?:string, timestamp?:number}} input
 */
function makeCommand(input) {
  const timestamp = stamp(input.timestamp);
  return {
    type: MSG.COMMAND,
    commandId: input.commandId || `cmd_${timestamp}_${++commandSeq}`,
    missionId: input.missionId,
    taskId: input.taskId,
    target: input.target,
    action: input.action,
    taskName: input.taskName,
    zone: input.zone,
    targetPosition: { x: input.targetPosition.x, y: input.targetPosition.y },
    reason: typeof input.reason === 'string' ? input.reason : '',
    timestamp,
  };
}

/**
 * @param {string} [missionId]
 * @param {string} [reason]
 * @param {number} [timestamp]
 */
function makeReset(missionId = 'mission_idle', reason = '指挥中心重置演示', timestamp) {
  return {
    type: MSG.RESET,
    missionId: missionId || 'mission_idle',
    reason: typeof reason === 'string' ? reason : '指挥中心重置演示',
    timestamp: stamp(timestamp),
  };
}

/**
 * @param {{missionId:string, disasterActive:boolean, aiMode:string, nodes:Array, markers:object, report?:any, logs?:Array, timestamp?:number}} view
 */
function makeSnapshot(view) {
  const markers = isPlainObject(view.markers) ? view.markers : {};
  return {
    type: MSG.SNAPSHOT,
    missionId: view.missionId,
    disasterActive: !!view.disasterActive,
    aiMode: view.aiMode || 'rule_fallback',
    nodes: Array.isArray(view.nodes) ? view.nodes : [],
    markers: {
      person: markers.person === undefined ? null : markers.person,
      fire: markers.fire === undefined ? null : markers.fire,
      relay: markers.relay === undefined ? null : markers.relay,
    },
    report: view.report === undefined ? null : view.report,
    logs: Array.isArray(view.logs) ? view.logs : [],
    timestamp: stamp(view.timestamp),
  };
}

/**
 * @param {object} node 公开节点快照（不含 socket）
 * @param {object} [markers]
 * @param {{missionId?:string, disasterActive?:boolean, onlineCount?:number, timestamp?:number}} [meta]
 */
function makeNodeUpdate(node, markers, meta = {}) {
  const m = isPlainObject(markers) ? markers : { person: null, fire: null, relay: null };
  const out = {
    type: MSG.NODE_UPDATE,
    missionId: meta.missionId !== undefined ? meta.missionId : (node.missionId || null),
    node: Object.assign({}, node),
    nodeId: node.nodeId,
    markers: {
      person: m.person === undefined ? null : m.person,
      fire: m.fire === undefined ? null : m.fire,
      relay: m.relay === undefined ? null : m.relay,
    },
    timestamp: stamp(meta.timestamp),
  };
  if (typeof meta.disasterActive === 'boolean') out.disasterActive = meta.disasterActive;
  if (typeof meta.onlineCount === 'number') out.onlineCount = meta.onlineCount;
  return out;
}

/**
 * @param {object|string} log 日志条目或纯文本
 * @param {{source?:string, level?:string, timestamp?:number, missionId?:string}} [extra]
 */
function makeEventLog(log, extra = {}) {
  let entry;
  if (typeof log === 'string') {
    entry = {
      id: `log_${stamp(extra.timestamp)}_${Math.floor(Math.random() * 1e6)}`,
      timestamp: stamp(extra.timestamp),
      source: extra.source || '规则引擎',
      level: extra.level || 'info',
      message: log,
      missionId: extra.missionId || null,
    };
  } else {
    const src = isPlainObject(log) ? log : {};
    entry = Object.assign({}, src);
    if (entry.timestamp === undefined) entry.timestamp = stamp(extra.timestamp);
    if (!entry.source) entry.source = extra.source || '规则引擎';
    if (!entry.level) entry.level = extra.level || 'info';
    if (typeof entry.id !== 'string') entry.id = `log_${stamp(entry.timestamp)}_${Math.floor(Math.random() * 1e6)}`;
    if (typeof entry.message !== 'string') entry.message = String(entry.message === undefined ? '' : entry.message);
  }
  return {
    type: MSG.EVENT_LOG,
    log: entry,
    id: entry.id,
    source: entry.source,
    level: entry.level,
    message: entry.message,
    missionId: entry.missionId === undefined ? null : entry.missionId,
    timestamp: stamp(entry.timestamp),
  };
}

/**
 * @param {{missionId:string, onlineCount:number, executingCount:number, completedCount:number, personFound:boolean, fireDetected:boolean, relayActive:boolean, deliveryCompleted:boolean, aiSummary:string, timestamp?:number}} input
 */
function makeFleetSummary(input) {
  return {
    type: MSG.FLEET_SUMMARY,
    missionId: input.missionId,
    onlineCount: input.onlineCount,
    executingCount: input.executingCount,
    completedCount: input.completedCount,
    personFound: !!input.personFound,
    fireDetected: !!input.fireDetected,
    relayActive: !!input.relayActive,
    deliveryCompleted: !!input.deliveryCompleted,
    aiSummary: typeof input.aiSummary === 'string' ? input.aiSummary : '',
    timestamp: stamp(input.timestamp),
  };
}

module.exports = {
  MSG,
  ALL_MESSAGE_TYPES,
  NODE_IDS,
  ROLES,
  ROLE_BY_NODE,
  NODE_PRESETS,
  STATUS_VALUES,
  SIGNAL_VALUES,
  ACTIONS,
  MANUAL_STEPS,
  validateMessage,
  makeRegistered,
  makeCommand,
  makeReset,
  makeSnapshot,
  makeNodeUpdate,
  makeEventLog,
  makeFleetSummary,
};
