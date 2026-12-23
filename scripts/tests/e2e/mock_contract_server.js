#!/usr/bin/env node
'use strict';

/**
 * SELF-TEST ONLY - DroneRescue protocol contract simulator.
 *
 * This is a small in-memory WebSocket mock that exists ONLY to prove that
 * scripts/verify_e2e.js can drive the protocol and detect missing/duplicate
 * messages. It is NOT the DroneRescue production backend, it has no HTTP
 * fallback / AI / persistence, and a run against it must never be reported as
 * "the real backend passed acceptance".
 *
 * It is intentionally limited to what the acceptance script needs:
 *   register / registered, dashboard_register / snapshot / node_update,
 *   trigger_disaster -> 4 initial commands, fire_detected, relay_ready,
 *   person_found -> deliver, task_result -> report, reset_demo -> reset.
 *
 * Fault injection (for negative self-tests):
 *   --fault duplicate-deliver  dispatch a second deliver on a repeated person_found
 *   --fault empty-report       answer task_result with an empty report
 *   --fault drop-reset         do not send reset to the nodes
 *
 * CLI defaults to 127.0.0.1:18080 (a high port, never 8080).
 */

const { WebSocketServer, WebSocket } = require('ws');

const HOST = '127.0.0.1';
const WS_PATH = '/ws';
const DEFAULT_PORT = 18080;
const FAULTS = ['duplicate-deliver', 'empty-report', 'drop-reset'];

const NODE_DEFS = [
  { nodeId: 'drone_01', role: 'search', displayName: '人员搜索无人机', deviceName: 'RoboPi-01' },
  { nodeId: 'drone_02', role: 'scout', displayName: '火情侦察无人机', deviceName: 'RoboPi-02' },
  { nodeId: 'drone_03', role: 'transport', displayName: '物资运输无人机', deviceName: 'RoboPi-03' },
  { nodeId: 'drone_04', role: 'relay', displayName: '通信中继无人机', deviceName: 'RoboPi-04' },
  { nodeId: 'drone_05', role: 'coordinate', displayName: '综合协调无人机', deviceName: 'RoboPi-05' },
];

const BASE = { x: 12, y: 82 };

const INITIAL_PLANS = [
  {
    nodeId: 'drone_01',
    action: 'search',
    taskName: '搜索 A 区人员',
    zone: 'A',
    targetPosition: { x: 25, y: 40 },
    taskId: 'task_001',
    commandId: 'cmd_001',
    reason: '规则/AI 调度：A 区疑似有徒步人员失联',
  },
  {
    nodeId: 'drone_02',
    action: 'scout',
    taskName: '侦察 C 区火情',
    zone: 'C',
    targetPosition: { x: 75, y: 68 },
    taskId: 'task_002',
    commandId: 'cmd_002',
    reason: '规则/AI 调度：C 区森林火灾需抵近侦察',
  },
  {
    nodeId: 'drone_04',
    action: 'relay',
    taskName: '部署 B 区通信中继',
    zone: 'B',
    targetPosition: { x: 58, y: 25 },
    taskId: 'task_004',
    commandId: 'cmd_004',
    reason: '规则/AI 调度：B 区通信盲区需部署中继',
  },
  {
    nodeId: 'drone_05',
    action: 'coordinate',
    taskName: '综合协调巡航',
    zone: 'BASE',
    targetPosition: { x: 22, y: 76 },
    taskId: 'task_005',
    commandId: 'cmd_005',
    reason: '规则/AI 调度：综合协调节点巡航汇总',
  },
];

function normalizePosition(position) {
  if (!position || typeof position !== 'object') return null;
  if (typeof position.x !== 'number' || typeof position.y !== 'number') return null;
  if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) return null;
  return { x: position.x, y: position.y };
}

async function createMockContractServer({ port = 0, fault = null, host = HOST, verbose = false } = {}) {
  if (fault !== null && fault !== undefined && !FAULTS.includes(fault)) {
    throw new Error(`Unknown fault ${JSON.stringify(fault)}; expected one of: ${FAULTS.join(', ')}`);
  }
  const activeFault = fault || null;
  const log = (...args) => {
    if (verbose) console.log('[mock]', ...args);
  };

  const state = {
    missionId: 'mission_idle',
    disasterActive: false,
    aiMode: 'hybrid',
    markers: { person: null, fire: null, relay: null },
    report: null,
    logs: [],
    nodes: {},
    deliverDispatched: false,
    deliverTaskId: null,
    deliverSeq: 0,
  };
  for (const def of NODE_DEFS) {
    state.nodes[def.nodeId] = {
      ...def,
      online: false,
      status: 'idle',
      battery: 100,
      progress: 0,
      position: { ...BASE },
      signalQuality: 'strong',
      taskId: null,
      taskName: null,
      ws: null,
    };
  }

  const clients = new Set();
  const dashboards = new Set();
  let lastMissionMs = 0;

  const wss = new WebSocketServer({ host, port, path: WS_PATH });
  await new Promise((resolve, reject) => {
    const onError = (err) => {
      wss.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      wss.removeListener('error', onError);
      resolve();
    };
    wss.once('listening', onListening);
    wss.once('error', onError);
  });
  wss.on('error', (err) => log(`server error: ${err && err.message ? err.message : err}`));

  function nodeView(node) {
    return {
      nodeId: node.nodeId,
      role: node.role,
      displayName: node.displayName,
      deviceName: node.deviceName,
      online: node.online,
      status: node.status,
      battery: node.battery,
      progress: node.progress,
      position: { ...node.position },
      taskId: node.taskId,
      taskName: node.taskName,
      signalQuality: node.signalQuality,
    };
  }

  function makeSnapshot() {
    return {
      type: 'snapshot',
      missionId: state.missionId,
      disasterActive: state.disasterActive,
      aiMode: state.aiMode,
      nodes: NODE_DEFS.map((def) => nodeView(state.nodes[def.nodeId])),
      markers: { person: state.markers.person, fire: state.markers.fire, relay: state.markers.relay },
      report: state.report,
      logs: state.logs.slice(-30),
      timestamp: Date.now(),
    };
  }

  function send(ws, message) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    const payload = { ...message };
    if (payload.timestamp === undefined) payload.timestamp = Date.now();
    try {
      ws.send(JSON.stringify(payload));
      return true;
    } catch (err) {
      log(`send failed: ${err.message}`);
      return false;
    }
  }

  function broadcastDashboard(message) {
    for (const ws of dashboards) send(ws, message);
  }

  function sendToNode(nodeId, message) {
    const node = state.nodes[nodeId];
    return node && node.ws ? send(node.ws, message) : false;
  }

  function nextMissionId() {
    let ms = Date.now();
    if (ms <= lastMissionMs) ms = lastMissionMs + 1;
    lastMissionMs = ms;
    return `m_${ms}`;
  }

  function dispatchInitialMission(msg) {
    const missionId = nextMissionId();
    state.missionId = missionId;
    state.disasterActive = true;
    state.aiMode = msg.useAi === true ? 'hybrid' : 'rule';
    state.markers = { person: null, fire: null, relay: null };
    state.report = null;
    state.logs = [];
    state.deliverDispatched = false;
    state.deliverTaskId = null;
    state.deliverSeq = 0;

    for (const node of Object.values(state.nodes)) {
      node.status = 'idle';
      node.progress = 0;
      node.position = { ...BASE };
      node.taskId = null;
      node.taskName = null;
    }
    for (const plan of INITIAL_PLANS) {
      const node = state.nodes[plan.nodeId];
      node.status = 'executing';
      node.progress = 0;
      node.taskId = plan.taskId;
      node.taskName = plan.taskName;
      sendToNode(plan.nodeId, {
        type: 'command',
        commandId: plan.commandId,
        missionId,
        taskId: plan.taskId,
        target: plan.nodeId,
        action: plan.action,
        taskName: plan.taskName,
        zone: plan.zone,
        targetPosition: { ...plan.targetPosition },
        reason: plan.reason,
        timestamp: Date.now(),
      });
    }
    // drone_03 deliberately gets no initial command: it stays on standby.
    state.logs.push({
      level: 'info',
      source: 'rule',
      message: `接受灾难触发：${typeof msg.scenarioText === 'string' ? msg.scenarioText : ''}`,
      timestamp: Date.now(),
    });
    broadcastDashboard(makeSnapshot());
  }

  function handleRegister(client, msg) {
    const node = state.nodes[msg.nodeId];
    if (!node) {
      send(client.ws, {
        type: 'registered',
        success: false,
        nodeId: msg.nodeId,
        missionId: 'mission_idle',
        message: '未知节点',
        timestamp: Date.now(),
      });
      return;
    }
    client.kind = 'node';
    client.nodeId = msg.nodeId;
    node.online = true;
    node.ws = client.ws;
    send(client.ws, {
      type: 'registered',
      success: true,
      nodeId: msg.nodeId,
      missionId: state.missionId,
      message: '节点注册成功',
      timestamp: Date.now(),
    });
    broadcastDashboard(makeSnapshot());
  }

  function handleFireDetected(client, msg) {
    if (client.nodeId !== 'drone_02' || msg.missionId !== state.missionId) return;
    const position = normalizePosition(msg.position) || { x: 75, y: 68 };
    state.markers.fire = {
      zone: msg.zone || 'C',
      position,
      radius: typeof msg.radius === 'number' ? msg.radius : 14,
      severity: msg.severity || 'high',
      nodeId: 'drone_02',
      detectedAt: Date.now(),
    };
    const node = state.nodes.drone_02;
    node.status = 'executing';
    broadcastDashboard({
      type: 'node_update',
      node: nodeView(node),
      markers: { fire: state.markers.fire },
      timestamp: Date.now(),
    });
  }

  function handleRelayReady(client, msg) {
    if (client.nodeId !== 'drone_04' || msg.missionId !== state.missionId) return;
    const position = normalizePosition(msg.position) || { x: 58, y: 25 };
    state.markers.relay = {
      zone: msg.zone || 'B',
      position,
      radius: typeof msg.radius === 'number' ? msg.radius : 18,
      nodeId: 'drone_04',
      readyAt: Date.now(),
    };
    const node = state.nodes.drone_04;
    node.status = 'executing';
    broadcastDashboard(makeSnapshot());
  }

  function sendDeliver(position) {
    state.deliverSeq += 1;
    const taskId = state.deliverSeq === 1 ? 'task_003' : `task_003_dup_${state.deliverSeq}`;
    state.deliverTaskId = taskId;
    const node = state.nodes.drone_03;
    node.status = 'executing';
    node.taskId = taskId;
    node.taskName = '向被困人员投送急救物资';
    node.progress = 0;
    sendToNode('drone_03', {
      type: 'command',
      commandId: `cmd_deliver_${state.deliverSeq}`,
      missionId: state.missionId,
      taskId,
      target: 'drone_03',
      action: 'deliver',
      taskName: '向被困人员投送急救物资',
      zone: 'A',
      targetPosition: { ...position },
      reason: '规则调度：drone_01 发现被困人员，自动派遣 drone_03 投送',
      timestamp: Date.now(),
    });
  }

  function handlePersonFound(client, msg) {
    if (client.nodeId !== 'drone_01' || msg.missionId !== state.missionId) return;
    const position = normalizePosition(msg.position) || { x: 30, y: 45 };
    state.markers.person = {
      zone: msg.zone || 'A',
      position,
      peopleCount: typeof msg.peopleCount === 'number' ? msg.peopleCount : 1,
      confidence: typeof msg.confidence === 'number' ? msg.confidence : 0.91,
      nodeId: 'drone_01',
      foundAt: Date.now(),
    };
    const node = state.nodes.drone_01;
    node.status = 'executing';
    broadcastDashboard({
      type: 'node_update',
      node: nodeView(node),
      markers: { person: state.markers.person },
      timestamp: Date.now(),
    });

    if (!state.deliverDispatched) {
      state.deliverDispatched = true;
      sendDeliver(position);
    } else if (activeFault === 'duplicate-deliver') {
      // FAULT INJECTION: a buggy backend would dispatch the same deliver twice.
      sendDeliver(position);
    }
  }

  function handleTaskResult(client, msg) {
    if (client.nodeId !== 'drone_03' || msg.missionId !== state.missionId) return;
    if (msg.result !== 'completed') return;
    if (!state.deliverDispatched || msg.taskId !== state.deliverTaskId) return;
    const node = state.nodes.drone_03;
    node.status = 'completed';
    node.progress = 100;
    state.report = activeFault === 'empty-report'
      ? ''
      : '救援评估报告：A 区 1 名被困人员已获物资投送。drone_01 完成搜索、drone_02 确认 C 区火情、drone_04 建立 B 区中继、drone_03 完成投送、drone_05 完成协调，五机协同闭环完成。';
    state.logs.push({
      level: 'info',
      source: 'ai',
      message: state.report === '' ? '（自测故障注入：空报告）' : '救援评估报告已生成',
      timestamp: Date.now(),
    });
    broadcastDashboard(makeSnapshot());
  }

  function resetState() {
    state.missionId = 'mission_idle';
    state.disasterActive = false;
    state.markers = { person: null, fire: null, relay: null };
    state.report = null;
    state.logs = [];
    state.deliverDispatched = false;
    state.deliverTaskId = null;
    state.deliverSeq = 0;
    for (const node of Object.values(state.nodes)) {
      node.status = 'idle';
      node.progress = 0;
      node.position = { ...BASE };
      node.taskId = null;
      node.taskName = null;
      // online / ws are deliberately preserved: reset_demo must not drop sockets.
    }
  }

  function handleResetDemo() {
    resetState();
    if (activeFault !== 'drop-reset') {
      for (const def of NODE_DEFS) {
        sendToNode(def.nodeId, {
          type: 'reset',
          missionId: 'mission_idle',
          reason: '指挥中心重置演示',
          timestamp: Date.now(),
        });
      }
    }
    broadcastDashboard(makeSnapshot());
  }

  function handleMessage(client, msg) {
    switch (msg.type) {
      case 'dashboard_register':
        client.kind = 'dashboard';
        dashboards.add(client.ws);
        send(client.ws, makeSnapshot());
        break;
      case 'register':
        handleRegister(client, msg);
        break;
      case 'trigger_disaster':
        dispatchInitialMission(msg);
        break;
      case 'fire_detected':
        handleFireDetected(client, msg);
        break;
      case 'relay_ready':
        handleRelayReady(client, msg);
        break;
      case 'person_found':
        handlePersonFound(client, msg);
        break;
      case 'task_result':
        handleTaskResult(client, msg);
        break;
      case 'reset_demo':
        handleResetDemo();
        break;
      case 'status':
      default:
        break;
    }
  }

  wss.on('connection', (ws) => {
    const client = { ws, kind: null, nodeId: null };
    clients.add(client);
    log('client connected');

    ws.on('error', (err) => log(`client socket error: ${err && err.message ? err.message : err}`));
    ws.on('message', (data) => {
      let msg;
      try {
        msg = JSON.parse(typeof data === 'string' ? data : data.toString('utf8'));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
      handleMessage(client, msg);
    });
    ws.on('close', () => {
      clients.delete(client);
      dashboards.delete(ws);
      if (client.kind === 'node' && client.nodeId) {
        const node = state.nodes[client.nodeId];
        if (node && node.ws === ws) {
          node.ws = null;
          node.online = false;
          node.status = 'idle';
        }
      }
      log(`client closed (${client.nodeId || 'dashboard'})`);
    });
  });

  const address = wss.address();
  const actualPort = address && typeof address === 'object' ? address.port : port;
  let closePromise = null;
  function close() {
    if (closePromise) return closePromise;
    closePromise = new Promise((resolve) => {
      for (const client of clients) {
        try { client.ws.terminate(); } catch { /* ignore */ }
      }
      clients.clear();
      dashboards.clear();
      try {
        wss.close(() => resolve());
      } catch {
        resolve();
      }
    });
    return closePromise;
  }

  return {
    wss,
    host,
    port: actualPort,
    url: `ws://${host}:${actualPort}${WS_PATH}`,
    fault: activeFault,
    state,
    close,
  };
}

const CLI_HELP = [
  'SELF-TEST ONLY - DroneRescue protocol contract simulator (NOT the real backend).',
  '',
  'Usage:',
  '  node scripts/tests/e2e/mock_contract_server.js [--port <port>] [--fault <name>] [--help]',
  '',
  'Options:',
  `  --port <port>     TCP port on 127.0.0.1 (default: ${DEFAULT_PORT}; 0 = OS-assigned ephemeral port)`,
  `  --fault <name>    Fault injection: ${FAULTS.join(' | ')}`,
  '  -h, --help        Show this help and exit 0',
  '',
  'The server stays in the foreground until Ctrl+C. In another terminal run:',
  `  node scripts/verify_e2e.js --url ws://127.0.0.1:${DEFAULT_PORT}/ws`,
  '',
  'This mock only exercises the acceptance script. Real-backend acceptance is NOT',
  'performed by this tool.',
].join('\n');

function parseCli(argv) {
  const options = { port: DEFAULT_PORT, fault: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--port') {
      const raw = argv[(i += 1)];
      if (raw === undefined || !/^\d+$/.test(raw) || Number(raw) > 65535) {
        throw new Error('--port requires an integer between 0 and 65535');
      }
      options.port = Number(raw);
    } else if (arg.startsWith('--port=')) {
      const raw = arg.slice('--port='.length);
      if (!/^\d+$/.test(raw) || Number(raw) > 65535) throw new Error('--port requires an integer between 0 and 65535');
      options.port = Number(raw);
    } else if (arg === '--fault') {
      options.fault = argv[(i += 1)];
      if (!FAULTS.includes(options.fault)) throw new Error(`--fault must be one of: ${FAULTS.join(', ')}`);
    } else if (arg.startsWith('--fault=')) {
      options.fault = arg.slice('--fault='.length);
      if (!FAULTS.includes(options.fault)) throw new Error(`--fault must be one of: ${FAULTS.join(', ')}`);
    } else {
      throw new Error(`unknown argument ${JSON.stringify(arg)}`);
    }
  }
  return options;
}

async function cliMain() {
  let options;
  try {
    options = parseCli(process.argv.slice(2));
  } catch (err) {
    console.error(`Argument error: ${err.message}`);
    console.error(CLI_HELP);
    return 2;
  }
  if (options.help) {
    console.log(CLI_HELP);
    return 0;
  }

  let server;
  try {
    server = await createMockContractServer({ port: options.port, fault: options.fault, verbose: true });
  } catch (err) {
    console.error(`Cannot start contract mock: ${err && err.message ? err.message : err}`);
    return 1;
  }

  console.log('');
  console.log('[SELF-TEST MOCK ONLY] DroneRescue protocol contract simulator is listening.');
  console.log(`[SELF-TEST MOCK ONLY] URL: ${server.url}`);
  console.log('[SELF-TEST MOCK ONLY] This is NOT the real DroneRescue backend; it cannot satisfy real-backend acceptance.');
  console.log(`[SELF-TEST MOCK ONLY] Fault injection: ${server.fault || 'none'}`);
  console.log('Press Ctrl+C to stop.');

  await new Promise((resolve) => {
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      process.removeListener('SIGINT', stop);
      process.removeListener('SIGTERM', stop);
      server.close().then(() => resolve(), (err) => {
        console.error(err);
        process.exitCode = 1;
        resolve();
      });
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  });
  return 0;
}

if (require.main === module) {
  cliMain().then(
    (code) => { process.exitCode = code; },
    (err) => {
      console.error(err && err.stack ? err.stack : String(err));
      process.exitCode = 1;
    },
  );
}

module.exports = {
  FAULTS,
  createMockContractServer,
  DEFAULT_PORT,
};
