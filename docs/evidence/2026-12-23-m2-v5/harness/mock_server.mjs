// M2 独立联调用的隔离 mock。只写 .tmp，不属于交付代码，也不修改 server/。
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
    for (const n of state.nodes) if (n.status === 'executing') { n.status = 'completed'; n.progress = 100; n.position = targets[n.nodeId]; }
    log('device', 'UAV-03 完成物资投送，急救包与饮水已送达被困人员点。', 'success');
    emitLog(state.logs.at(-1));
    emitNode(transport, 'task_result');
    const byAi = state.aiMode === 'hybrid' || state.aiMode === 'llm';
    const at = Date.now();
    const durationMs = 32300;
    const durationText = '32.3 秒';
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
    const fiveDroneDuration = `本轮自触发至投送完成共 ${durationText}：UAV-01 搜索约 12.2 秒，UAV-02 侦察约 10.1 秒，UAV-04 中继约 14.1 秒，UAV-05 协调约 11.2 秒，UAV-03 投送约 20.3 秒。`;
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
      durationMs, durationSeconds: 32.3, durationText,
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
    const oldLogs = state.logs;
    Object.assign(state, initialState());
    state.nodes = nodeIds.map(newNode);
    state.report = null;
    // 空日志的初始快照用于检查前端清空是否彻底。
    broadcastSnapshot();
  },
};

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
        actions.trigger(msg.useAi === true);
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
