// M2-V5.1 平滑演示数据生成器（隔离夹具，仅演示/联调验证；不是 M1 正式后端，也不修改 server/ 或真机）。
// 在原 mock 最终消息形状上增加仅 dev 的 M2_SMOOTH_SPEED 与 pose.aglM/pose.kinematic 可选字段。
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.resolve(HERE, '../../DroneRescue/public');
const PORT = Number(process.env.M2_PORT || 8765);
const nodeIds = ['drone_01', 'drone_02', 'drone_03', 'drone_04', 'drone_05'];
const presets = {
  drone_01: ['search', '人员搜索无人机'],
  drone_02: ['scout', '火情侦察无人机'],
  drone_03: ['transport', '物资运输无人机'],
  drone_04: ['relay', '通信中继无人机'],
  drone_05: ['coordinate', '综合协调无人机'],
};
const targets = {
  drone_01: { x: 25, y: 40 },
  drone_02: { x: 75, y: 68 },
  drone_03: { x: 30, y: 45 },
  drone_04: { x: 58, y: 25 },
  drone_05: { x: 22, y: 76 },
};
const base = { x: 12, y: 82 };
let logSeq = 1;
let missionSerial = 0;
let clock = Date.now();
const dashboards = new Set();
const state = initialState();
// Smooth demo engine is exclusive to this dev fixture; it never changes the final message schema.
let smoothTimer = null;
let smoothRunning = false;
let smoothFinalizing = false;
let smoothDurationOverride = null;

function newNode(id) {
  const [role, displayName] = presets[id];
  const index = nodeIds.indexOf(id) + 1;
  return {
    nodeId: id, role, displayName, online: true, status: 'idle', battery: 100,
    progress: 0, taskId: '', taskName: '', position: { ...base },
    signalQuality: 'normal', lastSeenAt: clock, deviceName: `RoboPi-0${index}`,
    targetPosition: null, zone: null, missionId: 'mission_idle', priority: 0,
    commandId: null, result: null, resultMessage: null, taskStartedAt: null, completedAt: null,
  };
}
function initialState() {
  return {
    missionId: 'mission_idle', disasterActive: false, aiMode: 'rule_fallback',
    planMode: null,
    nodes: nodeIds.map(newNode), markers: { person: null, fire: null, relay: null },
    report: null, logs: [],
  };
}
const LOG_SOURCES = { ai: 'AI 智能体', rule: '规则引擎', device: '设备', alert: '设备', system: '系统' };
function log(source, message, level) {
  const resolvedSource = LOG_SOURCES[source] || source;
  const resolvedLevel = level || (source === 'alert' ? 'danger' : 'info');
  const entry = {
    id: `log_${Date.now()}_${logSeq++}`, timestamp: (clock += 37),
    source: resolvedSource, level: resolvedLevel, category: 'event', message,
  };
  state.logs.push(entry);
  if (state.logs.length > 100) state.logs = state.logs.slice(-100);
  return entry;
}
function snapshot() {
  return {
    type: 'snapshot', timestamp: (clock += 11),
    missionId: state.missionId, disasterActive: state.disasterActive, aiMode: state.aiMode,
    plan: { mode: state.planMode },
    nodes: state.nodes.map((n) => ({ ...n, position: { ...n.position } })),
    markers: JSON.parse(JSON.stringify(state.markers)),
    report: state.report ? JSON.parse(JSON.stringify(state.report)) : null,
    logs: state.logs.map((e) => ({ ...e })),
  };
}
function eventLog(entry) {
  return {
    type: 'event_log', timestamp: entry.timestamp, log: entry, event: entry,
    message: entry.message, source: entry.source, level: entry.level,
    nodeId: entry.nodeId, missionId: entry.missionId,
  };
}
function wsFrame(text, opcode = 1) {
  const payload = Buffer.from(text);
  let header;
  if (payload.length < 126) {
    header = Buffer.from([0x80 | opcode, payload.length]);
  } else if (payload.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode; header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode; header[1] = 127;
    header.writeBigUInt64BE(BigInt(payload.length), 2);
  }
  return Buffer.concat([header, payload]);
}
function broadcastObject(obj) {
  const frame = wsFrame(JSON.stringify(obj));
  for (const ws of dashboards) {
    if (!ws.destroyed) ws.write(frame);
  }
}
function emitLog(entry) { broadcastObject(eventLog(entry)); }
function broadcastSnapshot() { broadcastObject(snapshot()); }
function emitNode(node, event = 'status') {
  broadcastObject({
    type: 'node_update', nodeId: node.nodeId, event,
    node: JSON.parse(JSON.stringify(node)),
    markers: JSON.parse(JSON.stringify(state.markers)),
    aiMode: state.aiMode, disasterActive: state.disasterActive,
    missionId: state.missionId, timestamp: (clock += 13),
  });
}

function progressNode(node, progress) {
  const target = targets[node.nodeId];
  node.progress = progress;
  node.status = progress >= 100 ? 'completed' : 'executing';
  node.position = {
    x: +(base.x + (target.x - base.x) * progress / 100).toFixed(2),
    y: +(base.y + (target.y - base.y) * progress / 100).toFixed(2),
  };
  node.battery = Math.max(40, 100 - Math.round(progress / 10));
}

const actions = {
  trigger(useAi) {
    Object.assign(state, initialState());
    state.nodes = nodeIds.map(newNode);
    state.disasterActive = true;
    state.missionId = `m_${Date.now()}_${++missionSerial}`;
    state.aiMode = useAi ? 'hybrid' : 'rule_fallback';
    state.planMode = useAi ? 'llm' : 'rule_fallback';
    state.logs = [];
    const taskNames = {
      drone_01: '搜索 A 区人员', drone_02: '侦察 C 区火情',
      drone_04: '部署 B 区通信中继', drone_05: '升空综合协调', drone_03: '基地待命',
    };
    for (const node of state.nodes) {
      node.taskName = taskNames[node.nodeId];
      node.missionId = state.missionId;
      node.taskId = node.nodeId === 'drone_03' ? 'task_003' : `task_0${nodeIds.indexOf(node.nodeId) + 1}`;
    }
    for (const id of ['drone_01', 'drone_02', 'drone_04', 'drone_05']) {
      state.nodes.find((n) => n.nodeId === id).status = 'executing';
    }
    log(useAi ? 'ai' : 'rule', useAi
      ? 'AI 智能体完成灾情语义拆解，已生成五机协同任务并交由安全护栏校验。'
      : '离线规则护栏：识别到火情、失联与通信中断，生成五机初始任务。');
    log('rule', '安全护栏通过：坐标有效、在线、电量≥25%，未重复派单。');
    broadcastSnapshot();
  },
  move(progress = 30) {
    log('device', '五机模拟遥测开始更新：位置、电量、进度持续上报。');
    emitLog(state.logs.at(-1));
    for (const id of ['drone_01', 'drone_02', 'drone_04', 'drone_05']) {
      const node = state.nodes.find((n) => n.nodeId === id);
      progressNode(node, Math.min(100, progress));
      emitNode(node);
    }
  },
  fire() {
    const n = state.nodes.find((x) => x.nodeId === 'drone_02');
    progressNode(n, Math.max(n.progress, 50));
    state.markers.fire = { nodeId: 'drone_02', zone: 'C', position: { x: 75, y: 68 }, radius: 14, severity: 'high', timestamp: Date.now() };
    n.taskName = '侦察 C 区火情';
    log('alert', '高危告警：C 区发现火情，危险半径 14，等级 high。');
    emitLog(state.logs.at(-1));
    emitNode(n, 'fire_detected');
  },
  relay() {
    const n = state.nodes.find((x) => x.nodeId === 'drone_04');
    // 供视觉回归使用稍晚时刻的状态：中继节点已抵达并完成部署。
    progressNode(n, 100);
    state.markers.relay = { nodeId: 'drone_04', zone: 'B', position: { x: 58, y: 25 }, radius: 18, timestamp: Date.now() };
    for (const node of state.nodes) node.signalQuality = 'strong';
    log('device', 'UAV-04 在 B 区点亮通信中继，覆盖半径 18，链路恢复。');
    emitLog(state.logs.at(-1));
    for (const node of state.nodes) emitNode(node, 'relay_ready');
  },
  person() {
    const n = state.nodes.find((x) => x.nodeId === 'drone_01');
    progressNode(n, Math.max(n.progress, 60));
    state.markers.person = { nodeId: 'drone_01', zone: 'A', position: { x: 30, y: 45 }, peopleCount: 1, confidence: 0.91, timestamp: Date.now() };
    log('alert', '高危告警：UAV-01 在 A 区发现被困人员，坐标 (30,45)，人数 1。');
    emitLog(state.logs.at(-1));
    emitNode(n, 'person_found');
    const transport = state.nodes.find((x) => x.nodeId === 'drone_03');
    transport.status = 'executing';
    transport.taskName = '向被困人员投送急救物资';
    transport.progress = 0; transport.position = { ...base }; transport.taskId = 'task_deliver';
    log('rule', '规则调度：人员坐标已确认，派发 UAV-03 立即前往 (30,45) 投送物资。');
    emitLog(state.logs.at(-1));
    emitNode(transport, 'delivery_dispatched');
  },
  deliver() {
    const transport = state.nodes.find((x) => x.nodeId === 'drone_03');
    progressNode(transport, 100);
    transport.taskName = '向被困人员投送急救物资';
    for (const n of state.nodes) if (n.status === 'executing') { n.status = 'completed'; n.progress = 100; if (!smoothFinalizing) n.position = targets[n.nodeId]; }
    log('device', 'UAV-03 完成物资投送，急救包与饮水已送达被困人员点。', 'success');
    emitLog(state.logs.at(-1));
    emitNode(transport, 'task_result');
    const byAi = state.aiMode === 'hybrid' || state.aiMode === 'llm';
    const at = Date.now();
    const durationMs = smoothDurationOverride ? smoothDurationOverride.durationMs : 32300;
    const durationText = `${(durationMs / 1000).toFixed(1)} 秒`;
    const keyNodeEvents = state.logs.slice(-6).map((entry) =>
      `${new Date(entry.timestamp).toTimeString().slice(0, 8)} [${entry.source}] ${entry.message}`);
    const timeline = state.logs.slice(-12).map((entry) => ({
      timestamp: entry.timestamp, time: new Date(entry.timestamp).toTimeString().slice(0, 8),
      source: entry.source, level: entry.level, category: entry.category, message: entry.message,
    }));
    const durations = { drone_01: 12200, drone_02: 10100, drone_03: 20300, drone_04: 14100, drone_05: 11200 };
    const reportNodes = state.nodes.map((n) => ({
      nodeId: n.nodeId, role: n.role, displayName: n.displayName, online: n.online,
      status: n.status, battery: n.battery, progress: n.progress,
      taskId: n.taskId, taskName: n.taskName, durationMs: durations[n.nodeId],
      taskStartedAt: at - durationMs, completedAt: at - 1000,
    }));
    const safetyRules = {
      batteryThreshold: 25, coordinateRange: [0, 100], duplicateDeliveryGuard: true,
      enforced: true, checked: 5, allowed: 5, blocked: 0, blockedBy: {}, interceptions: [],
    };
    const disasterOverview = '山区林区突发森林火灾，A 区疑似有徒步人员失联，B 区通信中断。五机按搜索、侦察、运输、中继、协调分工进入灾区。';
    const fiveDroneDuration = smoothDurationOverride
      ? `本轮平滑演示自触发至任务汇总共 ${durationText}（仿真时钟，不是实机/救援用时）：UAV-01 搜索约 ${smoothDurationOverride.roles[0].toFixed(1)} 秒，UAV-02 侦察约 ${smoothDurationOverride.roles[1].toFixed(1)} 秒，UAV-04 中继约 ${smoothDurationOverride.roles[3].toFixed(1)} 秒，UAV-05 协调约 ${smoothDurationOverride.roles[4].toFixed(1)} 秒，UAV-03 投送约 ${smoothDurationOverride.roles[2].toFixed(1)} 秒。`
      : `本轮自触发至投送完成共 ${durationText}：UAV-01 搜索约 12.2 秒，UAV-02 侦察约 10.1 秒，UAV-04 中继约 14.1 秒，UAV-05 协调约 11.2 秒，UAV-03 投送约 20.3 秒。`;
    const safetyRuleExecution = '安全护栏已执行：在线检查、坐标范围 [0,100]、电量 ≥25%、重复投送保护；本轮检查 5 项，放行 5 项，拦截 0 项。';
    const summary = `${byAi ? 'AI 智能体综合评估：' : ''}五机协同救援闭环完成，火情已标记、通信已恢复、被困人员已获得物资投送。`;
    const sections = {
      '灾情概述': disasterOverview,
      '五机协同耗时': fiveDroneDuration,
      '关键节点事件': keyNodeEvents,
      '安全规则执行情况': safetyRuleExecution,
    };
    state.report = {
      id: `report_${state.missionId}`, type: 'rescue_report', missionId: state.missionId,
      title: '低空智援 · 多无人机协同应急救援评估报告',
      generatedAt: at, mode: byAi ? 'llm' : 'rule_fallback', aiGenerated: byAi,
      model: byAi ? 'mock-ai-model' : null, deliveryCompleted: true,
      durationMs, durationSeconds: durationMs / 1000, durationText,
      disasterOverview, fiveDroneDuration, keyNodeEvents, safetyRuleExecution, summary,
      timeline, nodes: reportNodes, safetyRules, sections,
      fullText: `【灾情概述】${disasterOverview}\n\n【五机协同耗时】${fiveDroneDuration}\n\n【关键节点事件】\n${keyNodeEvents.join('\n')}\n\n【安全规则执行情况】${safetyRuleExecution}`,
      ...(byAi ? {} : { fallbackReason: 'useAi_false' }),
    };
    log(byAi ? 'ai' : 'rule', byAi ? 'AI 智能体已生成救援评估报告，安全统计来自规则引擎。' : '规则模板已生成救援评估报告。', 'success');
    emitLog(state.logs.at(-1));
    broadcastSnapshot();
  },
  nodeOnly() {
    const n = state.nodes.find((x) => x.nodeId === 'drone_02');
    n.progress = Math.max(n.progress, 84); n.position = { x: 65, y: 70 }; n.battery = 81;
    log('device', 'UAV-02 遥测增量：进度 84%，电量 81%。');
    emitLog(state.logs.at(-1));
    emitNode(n);
  },
  offline() {
    const n = state.nodes.find((x) => x.nodeId === 'drone_02');
    n.online = false;
    log('system', 'UAV-02 心跳超时 6 秒，已标记离线。', 'warning');
    emitLog(state.logs.at(-1));
    emitNode(n, 'offline');
  },
  drop() {
    // 隔离测试夹具：模拟 Wi-Fi 抖动，关闭所有大屏连接验证前端自动重连。
    for (const socket of [...dashboards]) {
      try { socket.destroy(); } catch { /* already closed */ }
    }
    dashboards.clear();
  },
  reset() {
    stopSmoothDemo();
    smoothDurationOverride = null;
    const oldLogs = state.logs;
    Object.assign(state, initialState());
    state.nodes = nodeIds.map(newNode);
    state.report = null;
    // 空日志的初始快照用于检查前端清空是否彻底。
    broadcastSnapshot();
  },
  demo() {
    startSmoothDemo();
  },
};

// ───────────────────────────── Smooth demo timeline（仅演示数据生成器，不是M1正式后端） ─────────────────────────────
// 目的：按真实经过的墙钟时间连续造位置/进度/AGL，让 M2 能接收高频率遥测并平滑显示。
// 不变式：只广播现有 node_update/snapshot/event_log 结构；额外 pose.aglM / pose.kinematic 是向后兼容的可选字段。
// 时间均为可配置的“仿真演示时长”，不显示为实际救援计时，也不是飞控物理仿真。
const smoothSpeed = Math.max(0.25, Number(process.env.M2_SMOOTH_SPEED || 1));
const DEMO_MS = 45000;
/** 原92s编排等比例压缩到45s：所有阶段/事件/飞行时长×45/92，固定翼角速度÷该系数以保持同一轨迹形状。 */
const TIMELINE_SCALE = DEMO_MS / 92000;
const FIRE_AT = 35000 * TIMELINE_SCALE;
const PERSON_AT = 36000 * TIMELINE_SCALE;
const RELAY_AT = 42000 * TIMELINE_SCALE;
const DISPATCH03_AT = 42500 * TIMELINE_SCALE;
const DELIVERED03_AT = 87500 * TIMELINE_SCALE;
const SMOOTH_TICK_MS = 100;
const deg = (rad) => rad * 180 / Math.PI;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const mix = (a, b, u) => a + (b - a) * clamp01(u);
const ease = (u) => { u = clamp01(u); return u * u * (3 - 2 * u); };
const lerp2 = (a, b, u) => [mix(a[0], b[0], u), mix(a[1], b[1], u)];
const orbitPoint = (c, r, angle) => [c[0] + Math.cos(angle) * r, c[1] + Math.sin(angle) * r];

/** Catmull-Rom on logical [x,y] waypoints; endpoints duplicated to pass through start/end. */
function routePoint(route, s) {
  const n = route.length - 1, u = clamp01(s) * n, i = Math.min(n - 1, Math.floor(u)), t = u - i;
  const p0 = route[Math.max(0, i - 1)], p1 = route[i], p2 = route[i + 1], p3 = route[Math.min(n, i + 2)];
  const at = (k) => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t * t * t);
  return [at(0), at(1)];
}

// 每架机的连续路线（逻辑坐标0..100，非真实地理坐标）：山地绕行/到站搜索/到站盘旋。
// 到站后的位置也由生成器实际发出，M2 仅显示收到的航迹（外部运动学标记让M2不再额外叠派生绕飞）。
const smoothPlan = {
  drone_01: {
    delay: 900, climb: 3200, travel: 27000, target: [30, 45], orbit: { center: [30, 45], r: 1.8, start: 2.30, omega: 0.205 }, cruise: 68,
    route: [[12, 82], [15.5, 78.5], [19, 73.5], [20.5, 67], [23.5, 60.5], [26.5, 54], [28.0, 48.2], orbitPoint([30, 45], 1.8, 2.30)],
  },
  drone_02: {
    delay: 350, climb: 2800, travel: 29000, target: [75, 68], orbit: { center: [74, 68], r: 2.2, start: Math.PI, omega: 0.22 }, cruise: 76,
    route: [[12, 82], [17, 82.5], [25.5, 83], [34, 82.2], [42, 80.0], [50, 78.2], [58, 77.5], [64.5, 75.4], [69, 72.4], orbitPoint([74, 68], 2.2, Math.PI)],
  },
  drone_04: {
    delay: 1250, climb: 3000, travel: 33750, target: [58, 25], orbit: { center: [58, 25], r: 2.35, start: 2.28, omega: 0.255 }, cruise: 108,
    route: [[12, 82], [15, 78], [20, 72], [28, 66], [36, 60.5], [43, 54], [48, 46], [51.5, 39], [53.5, 33], [55.0, 28.1], orbitPoint([58, 25], 2.35, 2.28)],
  },
  drone_05: {
    delay: 600, climb: 2800, travel: 27100, target: [48, 52], orbit: { center: [48, 52], r: 4.2, start: 2.18, omega: 0.165 }, cruise: 155,
    route: [[12, 82], [15, 77.5], [19.5, 72], [25, 68.5], [31, 66], [36.5, 63.5], [40.5, 60.3], orbitPoint([48, 52], 4.2, 2.18)],
  },
};
// 同一套几何路线，只把各阶段时长/角速度归一到45s总时长。
for (const p of Object.values(smoothPlan)) {
  p.delay *= TIMELINE_SCALE;
  p.climb *= TIMELINE_SCALE;
  p.travel *= TIMELINE_SCALE;
  p.orbit.omega /= TIMELINE_SCALE;
}
const route03 = [[12, 82], [15, 78.5], [19.5, 74], [24, 69], [29, 63], [33, 58], [35.2, 53.3], [33.2, 49.5], [30, 45]];
const smoothState = {
  startedAt: 0, missionId: '', dispatched: false, delivered: false, reported: false,
  arrived: new Set(), logs: new Set(), completed: new Set(),
};

function stopSmoothDemo() {
  smoothRunning = false;
  if (smoothTimer) { clearInterval(smoothTimer); smoothTimer = null; }
}

function smoothNode(id) { return state.nodes.find((n) => n.nodeId === id); }
function emitSmoothTelemetry(nodes, event = 'telemetry') {
  broadcastObject({
    type: 'node_update', nodes: nodes.map((n) => JSON.parse(JSON.stringify(n))),
    markers: JSON.parse(JSON.stringify(state.markers)), aiMode: state.aiMode,
    disasterActive: state.disasterActive, missionId: state.missionId, timestamp: (clock += 13), event,
  });
}
function smoothLog(source, message, level) {
  const entry = log(source, message, level);
  emitLog(entry);
  return entry;
}

function startSmoothDemo(useAi = true) {
  stopSmoothDemo();
  actions.reset();
  actions.trigger(useAi === true); // reset already stopped any timer; honors UI AI toggle
  smoothState.startedAt = Date.now();
  smoothState.missionId = state.missionId;
  smoothState.dispatched = false; smoothState.delivered = false; smoothState.reported = false;
  smoothState.arrived = new Set(); smoothState.logs = new Set(); smoothState.completed = new Set();
  smoothRunning = true;
  smoothLog('device', '平滑演示遥测启动：五机按 10Hz 连续上报位置/进度/AGL（仿真数据，非实机）。', 'info');
  const tick = () => {
    if (!smoothRunning || state.missionId !== smoothState.missionId) return;
    const elapsed = (Date.now() - smoothState.startedAt) * smoothSpeed;
    const t = Math.min(DEMO_MS, elapsed);
    const changed = [];
    // ---------- marker/event thresholds; never teleport nodes ----------
    if (t >= FIRE_AT && !smoothState.logs.has('fire')) {
      smoothState.logs.add('fire');
      state.markers.fire = { nodeId: 'drone_02', zone: 'C', position: { x: 75, y: 68 }, radius: 14, severity: 'high', timestamp: Date.now() };
      smoothLog('alert', '高危告警：UAV-02 在 C 区连续观测确认火情，危险半径 14，等级 high。', 'danger');
    }
    if (t >= PERSON_AT && !smoothState.logs.has('person')) {
      smoothState.logs.add('person');
      state.markers.person = { nodeId: 'drone_01', zone: 'A', position: { x: 30, y: 45 }, peopleCount: 1, confidence: 0.91, timestamp: Date.now() };
      smoothLog('alert', '高危告警：UAV-01 在 A 区搜索发现 1 名被困人员，置信度 0.91。', 'danger');
    }
    if (t >= RELAY_AT && !smoothState.logs.has('relay')) {
      smoothState.logs.add('relay');
      state.markers.relay = { nodeId: 'drone_04', zone: 'B', position: { x: 58, y: 25 }, radius: 18, timestamp: Date.now() };
      for (const n of state.nodes) n.signalQuality = 'strong';
      smoothLog('device', 'UAV-04 到达 B 区驻留点并完成中继部署，覆盖半径 18，全队链路恢复。', 'success');
    }
    // ---------- per-node kinematics ----------
    for (const id of nodeIds) {
      const n = smoothNode(id);
      if (!n.online) continue;
      let x, y, agl, progress, status = 'executing', event = 'telemetry';
      if (id === 'drone_03') {
        if (t < DISPATCH03_AT) continue; // still idle at base; trigger snapshot already announced it
        if (!smoothState.dispatched) {
          smoothState.dispatched = true;
          n.status = 'executing'; n.taskId = 'task_deliver'; n.taskName = '向被困人员投送急救物资'; n.progress = 0; n.position = { ...base };
          smoothLog('rule', '人员坐标已确认、安全规则通过：派发 UAV-03 前往 A 区投送急救物资（连续平滑航迹）。', 'info');
          event = 'delivery_dispatched';
        }
        const local = t - DISPATCH03_AT;
        const climbEnd = 2500 * TIMELINE_SCALE, travelEnd = climbEnd + 36000 * TIMELINE_SCALE, descendEnd = travelEnd + 6500 * TIMELINE_SCALE; // ends at 42.799s absolute
        if (local < climbEnd) {
          const u = clamp01(local / climbEnd); [x, y] = routePoint(route03, 0); agl = 60 * ease(u); progress = 1.0 * ease(u);
        } else if (local < travelEnd) {
          const u = (local - climbEnd) / (travelEnd - climbEnd); [x, y] = routePoint(route03, u); agl = 60 + 2 * Math.sin(u * Math.PI); progress = 1 + 89 * u;
        } else if (local < descendEnd) {
          const u = (local - travelEnd) / (descendEnd - travelEnd); [x, y] = routePoint(route03, 1); agl = 60 * (1 - ease(u)); progress = 90 + 9 * ease(u);
          if (!smoothState.logs.has('descent')) { smoothState.logs.add('descent'); smoothLog('device', 'UAV-03 抵达 A 区被困人员附近，开始悬停下降并投放急救物资。', 'info'); }
        } else {
          [x, y] = routePoint(route03, 1); agl = 0; progress = 100; status = 'completed';
        }
        if (t >= DELIVERED03_AT && !smoothState.delivered) {
          smoothState.delivered = true; x = 30; y = 45; agl = 0; progress = 100; status = 'completed'; event = 'task_result';
          smoothLog('device', 'UAV-03 已抵达 A 区并完成急救物资投送，等待任务评估汇总。', 'success');
        }
        Object.assign(n, { status, progress: +Math.min(100, progress).toFixed(2), position: { x: +x.toFixed(4), y: +y.toFixed(4) }, battery: Math.max(40, 100 - Math.round(progress / 10)), pose: { aglM: +agl.toFixed(2), kinematic: true } });
        n.lastSeenAt = Date.now(); n.result = status === 'completed' ? 'success' : null;
        changed.push(n);
        continue;
      }
      const p = smoothPlan[id]; const t0 = p.delay, climbEnd = t0 + p.climb, arrive = climbEnd + p.travel;
      if (t < t0) continue;
      const orbit = p.orbit;
      if (t < climbEnd) {
        const u = (t - t0) / p.climb; [x, y] = routePoint(p.route, 0); agl = p.cruise * 0.12 + p.cruise * .88 * ease(u); progress = 1.0 * ease(u);
      } else if (t < arrive) {
        const u = (t - climbEnd) / p.travel; [x, y] = routePoint(p.route, u); agl = p.cruise + Math.sin(u * Math.PI * 2) * 1.6; progress = 1 + 80 * u;
        if (!smoothState.arrived.has(id) && u > .01) smoothState.arrived.add(id);
      } else {
        const dt = (t - arrive) / 1000, angle = orbit.start + orbit.omega * dt;
        [x, y] = orbitPoint(orbit.center, orbit.r, angle);
        agl = p.cruise + (id === 'drone_04' ? 0 : Math.sin(dt * .8 + orbit.start) * 1.8);
        progress = Math.min(99, 81 + 18 * clamp01((t - arrive) / (DEMO_MS - arrive)));
        if (!smoothState.arrived.has(id)) {
          smoothState.arrived.add(id);
          if (id === 'drone_04') smoothLog('device', 'UAV-04 抵达 B 区上空，开始绕飞驻留并建立中继覆盖。', 'info');
          if (id === 'drone_05') smoothLog('device', 'UAV-05 已飞抵 A/B/C 之间中央协调阵位，开始高空绕飞协调。', 'info');
        }
        if (id === 'drone_04' && t >= RELAY_AT) { status = 'completed'; progress = 100; }
      }
      Object.assign(n, { status, progress: +Math.min(100, progress).toFixed(2), position: { x: +x.toFixed(4), y: +y.toFixed(4) }, battery: Math.max(40, 100 - Math.round(progress / 10)), pose: { aglM: +agl.toFixed(2), kinematic: true } });
      n.lastSeenAt = Date.now(); n.targetPosition = { x: p.target[0], y: p.target[1] };
      changed.push(n);
    }
    if (changed.length) emitSmoothTelemetry(changed, 'telemetry');
    if (t >= DEMO_MS && !smoothState.reported) {
      smoothState.reported = true;
      stopSmoothDemo();
      smoothDurationOverride = { durationMs: DEMO_MS, roles: [91.1, 91.65, 45.0, 40.75, 91.4].map(v => +(v * TIMELINE_SCALE).toFixed(2)) };
      smoothFinalizing = true;
      actions.deliver();
      smoothFinalizing = false;
    }
  };
  tick();
  smoothTimer = setInterval(tick, SMOOTH_TICK_MS);
  smoothTimer.unref?.();
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png',
};
const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (reqUrl.pathname === '/__mock/state') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ state: snapshot(), dashboards: dashboards.size }));
    return;
  }
  if (reqUrl.pathname === '/__mock/action' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      try {
        const payload = body ? JSON.parse(body) : {};
        const fn = actions[payload.action];
        if (typeof fn !== 'function') throw new Error('unknown action');
        fn(payload.value, payload);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, missionId: state.missionId, dashboards: dashboards.size }));
      } catch (error) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: String(error) }));
      }
    });
    return;
  }
  let rel = decodeURIComponent(reqUrl.pathname);
  if (rel === '/') rel = '/index.html';
  const target = path.resolve(PUBLIC, '.' + rel);
  if (!target.startsWith(PUBLIC) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(target)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(target).pipe(res);
});

server.on('upgrade', (req, socket) => {
  if (req.url !== '/ws') { socket.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write([
    'HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${accept}`, '\r\n',
  ].join('\r\n'));
  let buffer = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      if (buffer.length < 2) break;
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let len = buffer[1] & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buffer.length < 4) break;
        len = buffer.readUInt16BE(2); offset = 4;
      } else if (len === 127) {
        if (buffer.length < 10) break;
        len = Number(buffer.readBigUInt64BE(2)); offset = 10;
      }
      if (masked) {
        if (buffer.length < offset + 4 + len) break;
        var mask = buffer.subarray(offset, offset + 4); offset += 4;
      } else if (buffer.length < offset + len) break;
      const payload = Buffer.from(buffer.subarray(offset, offset + len));
      if (masked) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      buffer = buffer.subarray(offset + len);
      if (opcode === 8) { try { socket.write(wsFrame('', 8)); } catch {} socket.end(); return; }
      if (opcode === 9) { socket.write(wsFrame(payload.toString(), 10)); continue; }
      if (opcode !== 1) continue;
      let msg;
      try { msg = JSON.parse(payload.toString()); } catch { continue; }
      if (msg.type === 'dashboard_register') {
        dashboards.add(socket);
        broadcastSnapshot();
      } else if (msg.type === 'trigger_disaster') {
        // In this dev fixture, clicking “下发协同救援指令” starts the continuous 92s demo automatically.
        startSmoothDemo(msg.useAi === true);
      } else if (msg.type === 'reset_demo') {
        actions.reset();
      } else if (msg.type === 'manual_step') {
        const map = { fire_detected: 'fire', relay_ready: 'relay', person_found: 'person', delivery_done: 'deliver' };
        const fnName = map[msg.step];
        if (fnName) actions[fnName]();
      }
    }
  });
  socket.on('close', () => dashboards.delete(socket));
  socket.on('error', () => dashboards.delete(socket));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`M2 mock listening http://127.0.0.1:${PORT}  static=${PUBLIC}`);
});
