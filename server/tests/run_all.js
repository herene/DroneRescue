'use strict';

/**
 * DroneRescue PC 后端自测：协议/状态单元测试 + 调度与安全护栏单元测试 + 真实 WS/HTTP 集成测试。
 * 运行：node tests/run_all.js（不依赖外网，不调用真实 LLM；全部使用临时端口）。
 */

const assert = require('assert');
const WebSocket = require('ws');
const express = require('express');

const protocol = require('../protocol');
const { MSG, NODE_IDS, NODE_PRESETS } = protocol;
const stateModule = require('../state');
const scheduler = require('../scheduler');
const aiAgent = require('../aiAgent');
const { createAppServer } = require('../server');
const { MockDrone } = require('../mock_drones');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const results = [];
let currentSection = '';

function section(name) {
  currentSection = name;
  console.log(`\n== ${currentSection} ==`);
}

async function test(name, fn) {
  const started = Date.now();
  try {
    await fn();
    results.push({ section: currentSection, name, ok: true });
    console.log(`PASS [${currentSection}] ${name} (${Date.now() - started}ms)`);
  } catch (e) {
    results.push({ section: currentSection, name, ok: false, error: e && e.message ? e.message : String(e) });
    console.log(`FAIL [${currentSection}] ${name}: ${e && e.stack ? e.stack : e}`);
  }
}

async function waitUntil(fn, desc, timeout = 5000, interval = 25) {
  const start = Date.now();
  let lastErr = null;
  while (Date.now() - start < timeout) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) {
      lastErr = e;
    }
    await sleep(interval);
  }
  throw new Error(`waitUntil 超时（${timeout}ms）：${desc}${lastErr ? '；最后错误：' + lastErr.message : ''}`);
}

// ---------------------------------------------------------------------------
// 测试辅助：假 socket（单元测试）与真实 WS 客户端（集成测试）
// ---------------------------------------------------------------------------
function fakeWs(label) {
  return {
    label,
    readyState: 1,
    sent: [],
    terminated: false,
    send(text) {
      this.sent.push(JSON.parse(text));
    },
    terminate() {
      this.terminated = true;
      this.readyState = 3;
    },
  };
}

function makeUnitState() {
  const state = stateModule.createInitialState();
  const sockets = {};
  for (const id of NODE_IDS) {
    sockets[id] = fakeWs(id);
    stateModule.registerNode(state, { type: MSG.REGISTER, nodeId: id, role: NODE_PRESETS[id].role, displayName: NODE_PRESETS[id].displayName, deviceName: `test-${id}` }, { via: 'ws', ws: sockets[id] });
  }
  return { state, sockets };
}

function personMsg(missionId, nodeId = 'drone_01') {
  return { type: MSG.PERSON_FOUND, nodeId, missionId, zone: 'A', position: { x: 30, y: 45 }, peopleCount: 1, confidence: 0.95, timestamp: Date.now() };
}

function fireMsg(missionId, nodeId = 'drone_02') {
  return { type: MSG.FIRE_DETECTED, nodeId, missionId, zone: 'C', position: { x: 75, y: 68 }, radius: 14, severity: 'high', timestamp: Date.now() };
}

function relayMsg(missionId, nodeId = 'drone_04') {
  return { type: MSG.RELAY_READY, nodeId, missionId, zone: 'B', position: { x: 58, y: 25 }, radius: 18, timestamp: Date.now() };
}

class WsClient {
  constructor(url, label) {
    this.label = label;
    this.messages = [];
    this.waiters = new Set();
    this.closed = false;
    this.closeCode = null;
    this.opened = false;
    this.ws = new WebSocket(url, { perMessageDeflate: false });
    this.ws.on('message', (data) => {
      let msg;
      try {
        msg = JSON.parse(data.toString('utf8'));
      } catch (e) {
        msg = { type: '__invalid__' };
      }
      msg.__seq = this.messages.length;
      this.messages.push(msg);
      for (const w of Array.from(this.waiters)) w.check();
    });
    this.ws.on('close', (code) => {
      this.closed = true;
      this.closeCode = code;
      for (const w of Array.from(this.waiters)) w.fail(new Error(`${this.label} 连接关闭，等待「${w.desc}」失败（code=${code}）`));
    });
    this.ws.on('error', () => {});
  }

  open() {
    return new Promise((resolve, reject) => {
      if (this.ws.readyState === WebSocket.OPEN) return resolve();
      const timer = setTimeout(() => reject(new Error(`${this.label} 打开连接超时`)), 4000);
      this.ws.once('open', () => {
        clearTimeout(timer);
        this.opened = true;
        resolve();
      });
      this.ws.once('error', (e) => {
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error(String(e)));
      });
    });
  }

  send(obj) {
    return new Promise((resolve, reject) => {
      const text = typeof obj === 'string' ? obj : JSON.stringify(obj);
      this.ws.send(text, (err) => (err ? reject(err) : resolve()));
    });
  }

  waitFor(pred, desc, opts = {}) {
    const timeout = opts.timeout || 5000;
    const from = opts.from || 0;
    const hit = this.messages.slice(from).find(pred);
    if (hit) return Promise.resolve(hit);
    return new Promise((resolve, reject) => {
      const waiter = {
        desc,
        check: () => {
          const h = this.messages.slice(from).find(pred);
          if (h) {
            cleanup();
            resolve(h);
          }
        },
        fail: (err) => {
          cleanup();
          reject(err);
        },
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`${this.label} 等待「${desc}」超时（${timeout}ms），最近消息：${this.messages.slice(-5).map((m) => m.type + (m.nodeId ? ':' + m.nodeId : '') + (m.action ? '/' + m.action : '')).join(', ')}`));
      }, timeout);
      const cleanup = () => {
        clearTimeout(timer);
        this.waiters.delete(waiter);
      };
      this.waiters.add(waiter);
    });
  }

  async close() {
    if (this.ws.readyState === WebSocket.CLOSED) return;
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        try {
          this.ws.terminate();
        } catch (e) {
          /* ignore */
        }
        resolve();
      }, 500);
      this.ws.once('close', () => {
        clearTimeout(timer);
        resolve();
      });
      try {
        this.ws.close();
      } catch (e) {
        clearTimeout(timer);
        resolve();
      }
    });
  }
}

async function registerWsClient(url, nodeId, label) {
  const c = new WsClient(url, label || nodeId);
  await c.open();
  const preset = NODE_PRESETS[nodeId];
  await c.send({ type: MSG.REGISTER, nodeId, role: preset.role, displayName: preset.displayName, deviceName: 'test-' + nodeId, timestamp: Date.now() });
  const ack = await c.waitFor((m) => m.type === MSG.REGISTERED && m.nodeId === nodeId, `${nodeId} registered ack`);
  assert.strictEqual(ack.success, true, `${nodeId} 注册应成功：${JSON.stringify(ack)}`);
  return c;
}

async function startRuntime() {
  process.env.PORT = '0';
  delete process.env.LLM_API_KEY;
  delete process.env.LLM_API_URL;
  const runtime = createAppServer();
  const port = await runtime.start();
  return {
    runtime,
    port,
    base: `http://127.0.0.1:${port}`,
    wsUrl: `ws://127.0.0.1:${port}/ws`,
  };
}

async function stopRuntime(ctx, clients = []) {
  for (const c of clients) {
    try {
      await c.close();
    } catch (e) {
      /* ignore */
    }
  }
  if (ctx && ctx.runtime) await ctx.runtime.stop();
}

async function httpJson(base, method, urlPath, body, opts = {}) {
  const headers = {};
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = opts.raw ? body : JSON.stringify(body);
  }
  const res = await fetch(base + urlPath, { method, headers, body: payload });
  let data = null;
  const text = await res.text();
  try {
    data = JSON.parse(text);
  } catch (e) {
    data = { __raw: text };
  }
  return { status: res.status, data };
}

async function main() {
  section('0. 依赖与模块装载');
  await test('express / ws 依赖可从 server/node_modules 正常 require', () => {
    assert.strictEqual(typeof express, 'function');
    assert.strictEqual(typeof WebSocket, 'function');
    assert.strictEqual(typeof express.json, 'function');
    assert.ok(WebSocket.OPEN === 1);
  });
  await test('七个后端文件全部可加载且关键导出齐全', () => {
    assert.strictEqual(typeof createAppServer, 'function');
    assert.strictEqual(typeof MockDrone, 'function');
    assert.strictEqual(typeof protocol.validateMessage, 'function');
    assert.strictEqual(typeof stateModule.registerNode, 'function');
    for (const fn of ['dispatchInitialMission', 'handleFireDetected', 'handleRelayReady', 'handlePersonFound', 'handleTaskResult', 'handleManualStep', 'resetDemo', 'resumeRoundForNode', 'buildFleetSummary', 'checkSafetyGuard', 'sendCommand']) {
      assert.strictEqual(typeof scheduler[fn], 'function', `scheduler.${fn} 缺失`);
    }
    for (const fn of ['planWithAi', 'generateRescueReport', 'parseJsonFromText', 'isLlmConfigured']) {
      assert.strictEqual(typeof aiAgent[fn], 'function', `aiAgent.${fn} 缺失`);
    }
  });

  // =========================================================================
  section('1. 协议校验（protocol.js）');
  await test('非法 JSON / 非对象 / 未知 type 被拒绝且带 error', () => {
    assert.strictEqual(protocol.validateMessage('{bad json').ok, false);
    assert.strictEqual(protocol.validateMessage('[1,2,3]').ok, false);
    assert.strictEqual(protocol.validateMessage(JSON.stringify({ type: 'not_a_type' })).ok, false);
    assert.strictEqual(protocol.validateMessage(JSON.stringify({ foo: 1 })).ok, false);
    assert.strictEqual(protocol.validateMessage(null).ok, false);
  });
  await test('register：节点/角色固定绑定，role 不符被拒', () => {
    assert.strictEqual(protocol.validateMessage({ type: 'register', nodeId: 'drone_01', role: 'search' }).ok, true);
    assert.strictEqual(protocol.validateMessage({ type: 'register', nodeId: 'drone_02', role: 'search' }).ok, false);
    assert.strictEqual(protocol.validateMessage({ type: 'register', nodeId: 'drone_09', role: 'search' }).ok, false);
    assert.strictEqual(protocol.validateMessage({ type: 'register', nodeId: 'drone_03', role: 'transport', displayName: '运输机', deviceName: 'RoboPi-03' }).ok, true);
  });
  await test('status：电量/进度/坐标/枚举越界被拒，合法消息自动补 timestamp', () => {
    const good = { type: 'status', nodeId: 'drone_01', missionId: 'mission_idle', status: 'idle', battery: 100, progress: 0, position: { x: 12, y: 82 } };
    const r = protocol.validateMessage(good);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(typeof r.message.timestamp, 'number');
    assert.strictEqual(r.message.taskId, '');
    assert.strictEqual(r.message.signalQuality, 'normal');
    assert.strictEqual(protocol.validateMessage(Object.assign({}, good, { battery: 101 })).ok, false);
    assert.strictEqual(protocol.validateMessage(Object.assign({}, good, { progress: -1 })).ok, false);
    assert.strictEqual(protocol.validateMessage(Object.assign({}, good, { status: 'flying' })).ok, false);
    assert.strictEqual(protocol.validateMessage(Object.assign({}, good, { position: { x: 101, y: 50 } })).ok, false);
    assert.strictEqual(protocol.validateMessage(Object.assign({}, good, { missionId: '' })).ok, false);
    assert.strictEqual(protocol.validateMessage(Object.assign({}, good, { signalQuality: 'bad' })).ok, false);
  });
  await test('command 由工厂生成后通过校验；越界目标被拒', () => {
    const cmd = protocol.makeCommand({ missionId: 'm1', taskId: 't1', target: 'drone_04', action: 'relay', taskName: '建立中继', zone: 'B', targetPosition: { x: 58, y: 25 }, reason: '测试' });
    assert.ok(cmd.commandId && cmd.commandId.length > 0);
    assert.strictEqual(protocol.validateMessage(cmd).ok, true);
    assert.strictEqual(protocol.validateMessage(Object.assign({}, cmd, { targetPosition: { x: -1, y: 20 } })).ok, false);
    assert.strictEqual(protocol.validateMessage(Object.assign({}, cmd, { action: 'attack' })).ok, false);
    assert.strictEqual(protocol.validateMessage(Object.assign({}, cmd, { target: 'drone_99' })).ok, false);
  });
  await test('注册回执/事件/重置/快照/节点更新/日志/fleet_summary 工厂产物全部合法', () => {
    const msgs = [
      protocol.makeRegistered('drone_01', { success: true, missionId: 'mission_idle' }),
      protocol.makeRegistered('drone_01', { success: false, missionId: 'mission_idle', message: '注册失败：role 不符' }),
      protocol.makeReset('mission_idle', '重置'),
      protocol.makeSnapshot({ missionId: 'mission_idle', disasterActive: false, aiMode: 'rule_fallback', nodes: [], markers: { person: null, fire: null, relay: null }, report: null, logs: [] }),
      protocol.makeNodeUpdate({ nodeId: 'drone_05', missionId: 'mission_idle' }, { person: null, fire: null, relay: null }, { missionId: 'mission_idle', disasterActive: false, onlineCount: 1 }),
      protocol.makeEventLog({ source: '设备', level: 'info', message: '测试日志' }),
      protocol.makeFleetSummary({ missionId: 'mission_idle', onlineCount: 5, executingCount: 0, completedCount: 0, personFound: false, fireDetected: false, relayActive: false, deliveryCompleted: false, aiSummary: '待命' }),
      { type: 'dashboard_register' },
      { type: 'fire_detected', nodeId: 'drone_02', missionId: 'm1', zone: 'C', position: { x: 75, y: 68 }, radius: 14, severity: 'high' },
      { type: 'relay_ready', nodeId: 'drone_04', missionId: 'm1', zone: 'B', position: { x: 58, y: 25 }, radius: 18 },
      personMsg('m1'),
      { type: 'task_result', nodeId: 'drone_03', missionId: 'm1', taskId: 't1', result: 'completed', message: '完成' },
      { type: 'trigger_disaster', scenarioText: '森林火灾', useAi: false },
      { type: 'reset_demo' },
      { type: 'manual_step', step: 'fire_detected' },
    ];
    for (const m of msgs) {
      const v = protocol.validateMessage(m);
      assert.strictEqual(v.ok, true, `${m.type} 应合法：${JSON.stringify(v)}`);
      assert.strictEqual(v.type, m.type);
    }
    assert.strictEqual(protocol.validateMessage({ type: 'fire_detected', nodeId: 'drone_02', missionId: 'm1', position: { x: 75, y: 68 }, radius: 0 }).ok, false);
    assert.strictEqual(protocol.validateMessage({ type: 'person_found', nodeId: 'drone_01', missionId: 'm1', position: { x: 30, y: 45 }, confidence: 1.5 }).ok, false);
    assert.strictEqual(protocol.validateMessage({ type: 'manual_step', step: 'delete_everything' }).ok, false);
    assert.strictEqual(protocol.validateMessage(protocol.makeFleetSummary({ missionId: 'mission_idle', onlineCount: -1, executingCount: 0, completedCount: 0, personFound: false, fireDetected: false, relayActive: false, deliveryCompleted: false, aiSummary: '' })).ok, false);
  });

  // =========================================================================
  section('2. 状态与心跳（state.js）');
  await test('初始状态：五节点离线 idle、电量 100、进度 0、位置基地 (12,82)，角色与槽位正确', () => {
    const s = stateModule.createInitialState();
    assert.strictEqual(s.missionId, 'mission_idle');
    assert.strictEqual(s.disasterActive, false);
    assert.strictEqual(s.nodes.drone_01.displayName, '人员搜索无人机');
    assert.strictEqual(s.nodes.drone_02.displayName, '火情侦察无人机');
    assert.strictEqual(s.nodes.drone_03.displayName, '物资运输无人机');
    assert.strictEqual(s.nodes.drone_04.displayName, '通信中继无人机');
    assert.strictEqual(s.nodes.drone_05.displayName, '综合协调无人机');
    for (const id of NODE_IDS) {
      const n = s.nodes[id];
      assert.strictEqual(n.online, false);
      assert.strictEqual(n.status, 'idle');
      assert.strictEqual(n.battery, 100);
      assert.strictEqual(n.progress, 0);
      assert.deepStrictEqual(n.position, { x: 12, y: 82 });
      assert.strictEqual(n.ws, null);
    }
    assert.strictEqual(stateModule.countOnline(s), 0);
    assert.strictEqual(stateModule.listPublicNodes(s).length, 5);
    assert.strictEqual('ws' in stateModule.listPublicNodes(s)[0], false, '公开节点视图不应泄漏 socket');
  });
  await test('bindNodeSocket 先 terminate 旧连接；旧连接延迟关闭不误清空新连接', () => {
    const s = stateModule.createInitialState();
    const oldWs = fakeWs('old');
    const newWs = fakeWs('new');
    s.nodes.drone_02.ws = oldWs;
    s.nodes.drone_02.online = true;
    stateModule.bindNodeSocket(s, 'drone_02', newWs);
    assert.strictEqual(oldWs.terminated, true, '旧连接应被 terminate');
    assert.strictEqual(s.nodes.drone_02.ws, newWs);
    stateModule.unbindNodeSocket(s, 'drone_02', oldWs);
    assert.strictEqual(s.nodes.drone_02.ws, newWs, '旧连接关闭不应清掉新连接');
    assert.strictEqual(s.nodes.drone_02.online, true, '旧连接关闭不应把新连接对应节点判离线');
    stateModule.unbindNodeSocket(s, 'drone_02', newWs);
    assert.strictEqual(s.nodes.drone_02.ws, null);
  });
  await test('registerNode 绑定 ws 并上线；status 刷心跳与遥测；错轮 status 仅保在线不改遥测', () => {
    const s = stateModule.createInitialState();
    const updates = [];
    stateModule.setHooks(s, { nodeUpdate: (u) => updates.push(u) });
    const ws = fakeWs('n1');
    const node = stateModule.registerNode(s, { type: 'register', nodeId: 'drone_01', role: 'search', displayName: '人员搜索无人机', deviceName: 'RoboPi-01' }, { via: 'ws', ws });
    assert.ok(node);
    assert.strictEqual(node.online, true);
    assert.strictEqual(node.ws, ws);
    assert.strictEqual(node.transport, 'ws');
    let r = stateModule.handleStatusMessage(s, { type: 'status', nodeId: 'drone_01', missionId: 'mission_idle', status: 'executing', battery: 88, progress: 33, position: { x: 20, y: 70 }, taskId: 't9', taskName: '搜索', signalQuality: 'strong' }, { via: 'ws' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.telemetryApplied, true);
    assert.strictEqual(node.status, 'executing');
    assert.strictEqual(node.battery, 88);
    assert.strictEqual(node.progress, 33);
    assert.deepStrictEqual(node.position, { x: 20, y: 70 });
    assert.strictEqual(node.taskId, 't9');
    assert.ok(node.startedAt);
    assert.ok(updates.length >= 2);
    const before = updates.length;
    r = stateModule.handleStatusMessage(s, { type: 'status', nodeId: 'drone_01', missionId: 'm_old', status: 'completed', battery: 1, progress: 100, position: { x: 99, y: 99 } }, { via: 'ws' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.telemetryApplied, false);
    assert.strictEqual(node.online, true);
    assert.strictEqual(node.status, 'executing', '错轮状态不得覆盖节点状态');
    assert.strictEqual(node.battery, 88);
    assert.strictEqual(node.progress, 33);
    assert.deepStrictEqual(node.position, { x: 20, y: 70 });
    assert.strictEqual(updates.length, before + 1);
    // 同一错轮不重复刷丢弃日志
    const logsBefore = s.logs.length;
    stateModule.handleStatusMessage(s, { type: 'status', nodeId: 'drone_01', missionId: 'm_old', status: 'completed', battery: 1, progress: 100, position: { x: 99, y: 99 } }, { via: 'ws' });
    assert.strictEqual(s.logs.length, logsBefore, '同一错轮重复 status 不应重复写丢弃日志');
  });
  await test('HTTP 心跳可让节点上线（transport=http），并在队列中取走待发命令', () => {
    const s = stateModule.createInitialState();
    const r = stateModule.registerNode(s, { type: 'register', nodeId: 'drone_05', role: 'coordinate', displayName: '综合协调无人机', deviceName: 'RoboPi-05' }, { via: 'http' });
    assert.ok(r);
    assert.strictEqual(r.online, true);
    assert.strictEqual(r.transport, 'http');
    const cmd = protocol.makeCommand({ missionId: 'm1', taskId: 't1', target: 'drone_05', action: 'coordinate', taskName: '巡航', zone: 'BASE', targetPosition: { x: 22, y: 76 }, reason: '测试' });
    stateModule.enqueuePending(s, 'drone_05', cmd);
    stateModule.enqueuePending(s, 'drone_05', protocol.makeFleetSummary({ missionId: 'm1', onlineCount: 1, executingCount: 0, completedCount: 0, personFound: false, fireDetected: false, relayActive: false, deliveryCompleted: false, aiSummary: 'x' }));
    const drained = stateModule.drainPendingCommands(s, 'drone_05');
    assert.strictEqual(drained.length, 2);
    assert.strictEqual(drained[0].type, 'command');
    assert.strictEqual(drained[1].type, 'fleet_summary');
    assert.deepStrictEqual(stateModule.drainPendingCommands(s, 'drone_05'), [], '队列取走一次后应清空');
  });
  await test('离线巡检：超过阈值未上报心跳置离线并广播 node_update；心跳恢复重新上线', async () => {
    const s = stateModule.createInitialState();
    const offlineIds = [];
    let offlineUpdates = 0;
    stateModule.setHooks(s, { nodeUpdate: (u) => { if (u.node.online === false) offlineUpdates += 1; } });
    stateModule.registerNode(s, { type: 'register', nodeId: 'drone_02', role: 'scout', displayName: '火情侦察无人机', deviceName: 'RoboPi-02' }, { via: 'ws', ws: fakeWs('x') });
    const timer = stateModule.startOfflineMonitor(s, { intervalMs: 20, timeoutMs: 70, onOffline: (id) => offlineIds.push(id) });
    try {
      await waitUntil(() => s.nodes.drone_02.online === false, 'drone_02 超时离线');
      assert.deepStrictEqual(offlineIds, ['drone_02']);
      assert.ok(offlineUpdates >= 1);
      const r = stateModule.handleStatusMessage(s, { type: 'status', nodeId: 'drone_02', missionId: 'mission_idle', status: 'idle', battery: 95, progress: 0, position: { x: 12, y: 82 } }, { via: 'ws' });
      assert.strictEqual(r.presenceRecovered, true);
      assert.strictEqual(s.nodes.drone_02.online, true);
    } finally {
      clearInterval(timer);
    }
  });
  await test('日志只保留最近 100 条；pending 队列单节点有上限且可被清空', () => {
    const s = stateModule.createInitialState();
    for (let i = 0; i < 130; i++) stateModule.addLog(s, { message: `日志 ${i}` });
    assert.strictEqual(s.logs.length, 100);
    assert.strictEqual(s.logs[0].message, '日志 30');
    assert.strictEqual(s.logs[99].message, '日志 129');
    for (let i = 0; i < 150; i++) stateModule.enqueuePending(s, 'drone_03', { type: 'x', n: i });
    assert.strictEqual(s.pendingHttpCommands.get('drone_03').length, 100);
  });

  // =========================================================================
  section('3. 调度与安全护栏（scheduler.js）');
  await test('dispatchInitialMission：01/02/04/05 各收正确指令且 missionId 一致；03 待命不派单', () => {
    const { state, sockets } = makeUnitState();
    const res = scheduler.dispatchInitialMission(state, { mode: 'rule_fallback', summary: '测试预案' });
    assert.ok(res.missionId && res.missionId !== 'mission_idle');
    assert.strictEqual(res.seq, 1);
    assert.strictEqual(res.aiMode, 'rule_fallback');
    assert.strictEqual(state.disasterActive, true);
    const plan = {
      drone_01: { action: 'search', target: [25, 40], zone: 'A' },
      drone_02: { action: 'scout', target: [75, 68], zone: 'C' },
      drone_04: { action: 'relay', target: [58, 25], zone: 'B' },
      drone_05: { action: 'coordinate', target: [22, 76], zone: 'BASE' },
    };
    for (const [id, exp] of Object.entries(plan)) {
      const cmds = sockets[id].sent.filter((m) => m.type === 'command');
      assert.strictEqual(cmds.length, 1, `${id} 应收到 1 条 command`);
      const c = cmds[0];
      assert.strictEqual(c.action, exp.action);
      assert.strictEqual(c.target, id);
      assert.strictEqual(c.zone, exp.zone);
      assert.deepStrictEqual(c.targetPosition, { x: exp.target[0], y: exp.target[1] });
      assert.strictEqual(c.missionId, res.missionId);
      assert.ok(c.commandId && c.taskId);
      assert.strictEqual(protocol.validateMessage(c).ok, true);
    }
    assert.strictEqual(sockets.drone_03.sent.filter((m) => m.type === 'command').length, 0, '03 在人员发现前不应收到投送指令');
    // 同轮防重：重复调用会开启新一轮，不会把旧轮交付标记带入
    const res2 = scheduler.dispatchInitialMission(state, { mode: 'llm', summary: '第二轮' });
    assert.notStrictEqual(res2.missionId, res.missionId);
    assert.strictEqual(res2.seq, 2);
    assert.strictEqual(state.report, null);
    assert.strictEqual(state.round.deliveryDispatched, false);
    assert.strictEqual(state.round.deliveryCompleted, false);
  });
  await test('checkSafetyGuard：离线 / 低电量 / 坐标越界 / 同轮重复投送 分别返回明确 code', () => {
    const node = { nodeId: 'drone_03', online: true, battery: 80 };
    assert.strictEqual(scheduler.checkSafetyGuard(node, { x: 30, y: 45 }).ok, true);
    assert.strictEqual(scheduler.checkSafetyGuard(Object.assign({}, node, { online: false }), { x: 30, y: 45 }).code, 'OFFLINE');
    assert.strictEqual(scheduler.checkSafetyGuard(Object.assign({}, node, { battery: 24 }), { x: 30, y: 45 }).code, 'LOW_BATTERY');
    assert.strictEqual(scheduler.checkSafetyGuard(node, { x: 30, y: 101 }).code, 'OUT_OF_BOUNDS');
    assert.strictEqual(scheduler.checkSafetyGuard(node, { x: NaN, y: 45 }).code, 'OUT_OF_BOUNDS');
    const { state } = makeUnitState();
    scheduler.dispatchInitialMission(state, { mode: 'rule_fallback' });
    assert.strictEqual(scheduler.checkSafetyGuard(Object.assign({}, node, { nodeId: 'drone_03' }), { x: 30, y: 45 }, { state, action: 'deliver' }).ok, true, '尚未派出前允许投送');
    state.round.deliveryDispatched = true;
    assert.strictEqual(scheduler.checkSafetyGuard(node, { x: 30, y: 45 }, { state, action: 'deliver' }).code, 'DUPLICATE_DELIVERY');
  });
  await test('火情/中继事件：只接受规定来源，写入 markers 与轮次事件，重复上报不重复记事件', () => {
    const { state } = makeUnitState();
    scheduler.dispatchInitialMission(state, { mode: 'rule_fallback' });
    const mid = state.missionId;
    const badFire = scheduler.handleFireDetected(state, fireMsg(mid, 'drone_01'));
    assert.strictEqual(badFire.ignored, true);
    assert.strictEqual(state.markers.fire, null);
    const fire = scheduler.handleFireDetected(state, fireMsg(mid));
    assert.strictEqual(fire.ok, true);
    assert.strictEqual(fire.duplicate, false);
    assert.strictEqual(state.markers.fire.zone, 'C');
    assert.deepStrictEqual(state.markers.fire.position, { x: 75, y: 68 });
    assert.strictEqual(state.markers.fire.radius, 14);
    const fireDup = scheduler.handleFireDetected(state, fireMsg(mid));
    assert.strictEqual(fireDup.duplicate, true);
    assert.strictEqual(state.round.events.filter((e) => e.type === 'fire_detected').length, 1);
    const badRelay = scheduler.handleRelayReady(state, relayMsg(mid, 'drone_02'));
    assert.strictEqual(badRelay.ignored, true);
    const relay = scheduler.handleRelayReady(state, relayMsg(mid));
    assert.strictEqual(relay.ok, true);
    assert.strictEqual(state.markers.relay.zone, 'B');
    assert.deepStrictEqual(state.markers.relay.position, { x: 58, y: 25 });
    assert.strictEqual(state.markers.relay.radius, 18);
    assert.strictEqual(state.round.relayReady, true);
    // 错轮事件被丢弃
    const stale = scheduler.handleFireDetected(state, fireMsg('m_stale'));
    assert.strictEqual(stale.ignored, true);
    assert.strictEqual(stale.reason, 'stale_mission');
  });
  await test('人员发现：仅 drone_01 合法；首报向 drone_03 自动派送 (30,45)，重复上报不重复派单', () => {
    const { state, sockets } = makeUnitState();
    scheduler.dispatchInitialMission(state, { mode: 'rule_fallback' });
    const mid = state.missionId;
    const bad = scheduler.handlePersonFound(state, personMsg(mid, 'drone_02'));
    assert.strictEqual(bad.ignored, true);
    assert.strictEqual(sockets.drone_03.sent.filter((m) => m.type === 'command').length, 0);
    const first = scheduler.handlePersonFound(state, personMsg(mid));
    assert.strictEqual(first.ok, true);
    assert.strictEqual(first.duplicate, false);
    assert.strictEqual(first.dispatched, true);
    assert.strictEqual(state.markers.person.peopleCount, 1);
    assert.deepStrictEqual(state.markers.person.position, { x: 30, y: 45 });
    const deliver = sockets.drone_03.sent.filter((m) => m.type === 'command');
    assert.strictEqual(deliver.length, 1);
    assert.strictEqual(deliver[0].action, 'deliver');
    assert.deepStrictEqual(deliver[0].targetPosition, { x: 30, y: 45 });
    assert.strictEqual(deliver[0].missionId, mid);
    assert.strictEqual(state.round.deliveryDispatched, true);
    assert.strictEqual(state.round.deliveryCommandId, deliver[0].commandId);
    const second = scheduler.handlePersonFound(state, personMsg(mid));
    assert.strictEqual(second.duplicate, true);
    assert.strictEqual(second.dispatched, false);
    assert.strictEqual(sockets.drone_03.sent.filter((m) => m.type === 'command' && m.action === 'deliver').length, 1, '重复 person_found 不得产生第二条 deliver');
    // 护栏：03 离线时首次发现被拦截，不标记为已派发；恢复上线后再次上报可派单
    const { state: s2, sockets: sock2 } = makeUnitState();
    scheduler.dispatchInitialMission(s2, { mode: 'rule_fallback' });
    s2.nodes.drone_03.online = false;
    const guardBlocked = scheduler.handlePersonFound(s2, personMsg(s2.missionId));
    assert.strictEqual(guardBlocked.dispatched, false);
    assert.strictEqual(guardBlocked.guard.code, 'OFFLINE');
    assert.strictEqual(s2.round.deliveryDispatched, false);
    assert.strictEqual(sock2.drone_03.sent.filter((m) => m.type === 'command').length, 0);
    s2.nodes.drone_03.online = true;
    const retry = scheduler.handlePersonFound(s2, personMsg(s2.missionId));
    assert.strictEqual(retry.dispatched, true);
    assert.strictEqual(sock2.drone_03.sent.filter((m) => m.type === 'command' && m.action === 'deliver').length, 1);
    // 护栏：低电量同样拦截
    const { state: s3, sockets: sock3 } = makeUnitState();
    scheduler.dispatchInitialMission(s3, { mode: 'rule_fallback' });
    s3.nodes.drone_03.battery = 20;
    const low = scheduler.handlePersonFound(s3, personMsg(s3.missionId));
    assert.strictEqual(low.dispatched, false);
    assert.strictEqual(low.guard.code, 'LOW_BATTERY');
    assert.strictEqual(sock3.drone_03.sent.filter((m) => m.type === 'command').length, 0);
  });
  await test('task_result：非 03 / 非 completed 只更新节点不生成报告；03 完成生成离线结构化报告，重复完成不再生成', async () => {
    assert.strictEqual(aiAgent.isLlmConfigured(), false, '测试环境不应配置 LLM_API_KEY');
    const { state, sockets } = makeUnitState();
    scheduler.dispatchInitialMission(state, { mode: 'rule_fallback', summary: '森林火灾协同预案' });
    const mid = state.missionId;
    scheduler.handleFireDetected(state, fireMsg(mid));
    scheduler.handleRelayReady(state, relayMsg(mid));
    const p = scheduler.handlePersonFound(state, personMsg(mid));
    const deliver = sockets.drone_03.sent.find((m) => m.type === 'command' && m.action === 'deliver');
    const r1 = await scheduler.handleTaskResult(state, { type: 'task_result', nodeId: 'drone_01', missionId: mid, taskId: p.command ? p.command.taskId : 'task_x', result: 'completed', message: '搜索完成' });
    assert.strictEqual(r1.reportGenerated, false);
    assert.strictEqual(state.report, null);
    const r2 = await scheduler.handleTaskResult(state, { type: 'task_result', nodeId: 'drone_03', missionId: mid, taskId: deliver.taskId, result: 'failed', message: '投送受阻' });
    assert.strictEqual(r2.reportGenerated, false);
    assert.strictEqual(state.report, null);
    const r3 = await scheduler.handleTaskResult(state, { type: 'task_result', nodeId: 'drone_03', missionId: mid, taskId: deliver.taskId, result: 'completed', message: '物资已送达' });
    assert.strictEqual(r3.ok, true);
    assert.strictEqual(r3.reportGenerated, true);
    assert.ok(state.report && typeof state.report === 'object');
    const rep = state.report;
    assert.strictEqual(rep.mode, 'rule_fallback');
    assert.ok(rep.reportId && rep.title);
    assert.strictEqual(rep.missionId, mid);
    assert.ok(typeof rep.summary === 'string' && rep.summary.length > 0);
    assert.ok(Array.isArray(rep.sections) && rep.sections.length >= 3, '报告应含结构化章节');
    assert.ok(Array.isArray(rep.workload) && rep.workload.length === 5, '报告应含五机工作量');
    assert.ok(Array.isArray(rep.timeline) && rep.timeline.length > 0);
    assert.ok(rep.safety && Array.isArray(rep.safety.rules) && rep.safety.rules.length === 4);
    assert.strictEqual(state.round.deliveryCompleted, true);
    assert.strictEqual(state.round.reportPending, false);
    assert.strictEqual(state.nodes.drone_03.status, 'completed');
    assert.strictEqual(state.nodes.drone_03.progress, 100);
    const r4 = await scheduler.handleTaskResult(state, { type: 'task_result', nodeId: 'drone_03', missionId: mid, taskId: deliver.taskId, result: 'completed', message: '重复完成' });
    assert.strictEqual(r4.duplicate, true);
    assert.strictEqual(state.round.taskResults.filter((t) => t.nodeId === 'drone_03' && t.result === 'completed').length, 1, '重复完成不得重复计入任务结果');
    // 报告快照可序列化（会进入 snapshot.report）
    assert.ok(JSON.stringify(rep).length > 200);
  });
  await test('报告生成期间重置演示：旧报告被丢弃，不污染新状态', async () => {
    const { state, sockets } = makeUnitState();
    scheduler.dispatchInitialMission(state, { mode: 'rule_fallback' });
    const mid = state.missionId;
    const p = scheduler.handlePersonFound(state, personMsg(mid));
    assert.strictEqual(p.dispatched, true);
    const deliver = sockets.drone_03.sent.find((m) => m.type === 'command' && m.action === 'deliver');
    const pending = scheduler.handleTaskResult(state, { type: 'task_result', nodeId: 'drone_03', missionId: mid, taskId: deliver.taskId, result: 'completed', message: '送达' });
    scheduler.resetDemo(state, '中途重置');
    const r = await pending;
    assert.strictEqual(r.discarded, true);
    assert.strictEqual(state.report, null);
    assert.strictEqual(state.missionId, 'mission_idle');
    assert.strictEqual(state.disasterActive, false);
  });
  await test('resetDemo：清空 markers/report/logs/pending、节点归位待命、epoch 递增，旧轮消息全部失效', async () => {
    const { state, sockets } = makeUnitState();
    scheduler.dispatchInitialMission(state, { mode: 'rule_fallback' });
    const oldMid = state.missionId;
    scheduler.handleFireDetected(state, fireMsg(oldMid));
    scheduler.handleRelayReady(state, relayMsg(oldMid));
    state.nodes.drone_01.battery = 42;
    state.nodes.drone_01.progress = 80;
    state.nodes.drone_01.position = { x: 66, y: 33 };
    state.nodes.drone_01.status = 'executing';
    state.nodes.drone_01.taskId = 'task_old';
    const epochBefore = state.control.epoch;
    const reset = scheduler.resetDemo(state, '测试重置');
    assert.strictEqual(reset.type, 'reset');
    assert.strictEqual(reset.missionId, 'mission_idle');
    assert.strictEqual(reset.reason, '测试重置');
    assert.strictEqual(protocol.validateMessage(reset).ok, true);
    assert.strictEqual(state.missionId, 'mission_idle');
    assert.strictEqual(state.disasterActive, false);
    assert.ok(state.control.epoch > epochBefore);
    assert.deepStrictEqual(state.markers, { person: null, fire: null, relay: null });
    assert.strictEqual(state.report, null);
    assert.strictEqual(state.pendingHttpCommands.size, 0);
    for (const id of NODE_IDS) {
      const n = state.nodes[id];
      assert.strictEqual(n.status, 'idle');
      assert.strictEqual(n.progress, 0);
      assert.strictEqual(n.battery, 100);
      assert.deepStrictEqual(n.position, { x: 12, y: 82 });
      assert.strictEqual(n.taskId, '');
      assert.strictEqual(n.online, true, '重置不应把在线节点判离线');
    }
    const r = scheduler.handleFireDetected(state, fireMsg(oldMid));
    assert.strictEqual(r.ignored, true);
    assert.strictEqual(state.markers.fire, null);
    const noMission = scheduler.handlePersonFound(state, { type: 'person_found', nodeId: 'drone_01', missionId: 'mission_idle', position: { x: 30, y: 45 } });
    assert.strictEqual(noMission.ignored, true);
    assert.strictEqual(sockets.drone_03.sent.filter((m) => m.type === 'command' && m.action === 'deliver').length, 0);
  });
  await test('手动兜底四步：无灾情轮次被忽略；有轮次可依次补齐标记、派送并生成报告', async () => {
    const { state, sockets } = makeUnitState();
    const idle = await scheduler.handleManualStep(state, 'fire_detected');
    assert.strictEqual(idle.ok, false);
    assert.strictEqual(idle.reason, 'no_active_mission');
    const invalid = await scheduler.handleManualStep(state, 'nope');
    assert.strictEqual(invalid.ok, false);
    assert.strictEqual(invalid.error, 'invalid_step');
    scheduler.dispatchInitialMission(state, { mode: 'rule_fallback' });
    const mid = state.missionId;
    assert.strictEqual((await scheduler.handleManualStep(state, 'fire_detected')).ok, true);
    assert.strictEqual(state.markers.fire.manual, true);
    assert.strictEqual((await scheduler.handleManualStep(state, 'relay_ready')).ok, true);
    assert.strictEqual(state.markers.relay.manual, true);
    const person = await scheduler.handleManualStep(state, 'person_found');
    assert.strictEqual(person.ok, true);
    assert.strictEqual(person.dispatched, true);
    assert.strictEqual(state.markers.person.manual, true);
    const deliver = sockets.drone_03.sent.find((m) => m.type === 'command' && m.action === 'deliver');
    assert.ok(deliver);
    const done = await scheduler.handleManualStep(state, 'delivery_done');
    assert.strictEqual(done.ok, true);
    assert.strictEqual(done.reportGenerated, true);
    assert.ok(state.report);
    assert.strictEqual(state.report.mode, 'rule_fallback');
    assert.strictEqual(state.round.deliveryTaskId, deliver.taskId);
    const again = await scheduler.handleManualStep(state, 'delivery_done');
    assert.strictEqual(again.duplicate, true);
  });
  await test('resumeRoundForNode：在线节点断线重连后重发同一 commandId/taskId，不重复派单；03 已完成不再重发', () => {
    const { state, sockets } = makeUnitState();
    scheduler.dispatchInitialMission(state, { mode: 'rule_fallback' });
    const mid = state.missionId;
    const firstCmd = sockets.drone_02.sent.find((m) => m.type === 'command');
    const resendWs = fakeWs('new-drone02');
    stateModule.registerNode(state, { type: 'register', nodeId: 'drone_02', role: 'scout', displayName: '火情侦察无人机', deviceName: 'RoboPi-02' }, { via: 'ws', ws: resendWs });
    const resent = scheduler.resumeRoundForNode(state, 'drone_02');
    assert.ok(resent);
    assert.strictEqual(resent.commandId, firstCmd.commandId);
    assert.strictEqual(resent.taskId, firstCmd.taskId);
    assert.strictEqual(resent.action, 'scout');
    assert.strictEqual(resendWs.sent.filter((m) => m.type === 'command').length, 1);
    assert.strictEqual(state.round.events.filter((e) => e.type === 'command' && e.nodeId === 'drone_02').length, 1, '重发不应产生新的派单记录');
    assert.ok(state.round.commands[firstCmd.commandId]);
    // 03 收到投送并完成后不再重发
    scheduler.handlePersonFound(state, personMsg(mid));
    assert.ok(state.round.deliveryTaskId);
    state.nodes.drone_03.status = 'completed';
    assert.strictEqual(scheduler.resumeRoundForNode(state, 'drone_03'), null);
  });
  await test('fleet_summary 由真实节点统计生成，随状态变化而非沿用上一轮', () => {
    const { state } = makeUnitState();
    scheduler.dispatchInitialMission(state, { mode: 'rule_fallback', summary: '测试摘要' });
    let sum = scheduler.buildFleetSummary(state);
    assert.strictEqual(sum.type, 'fleet_summary');
    assert.strictEqual(sum.missionId, state.missionId);
    assert.strictEqual(sum.onlineCount, 5);
    assert.strictEqual(sum.executingCount, 0);
    assert.strictEqual(sum.completedCount, 0);
    assert.strictEqual(sum.fireDetected, false);
    assert.strictEqual(sum.personFound, false);
    assert.strictEqual(sum.relayActive, false);
    assert.strictEqual(sum.deliveryCompleted, false);
    assert.ok(sum.aiSummary.includes('当前 5/5 架无人机在线'), 'aiSummary 应来自当前真实在线数');
    assert.ok(sum.aiSummary.includes('C 区火情侦察进行中'));
    assert.ok(sum.aiSummary.includes('B 区通信中继部署中'));
    assert.ok(sum.aiSummary.includes('A 区人员搜索进行中'));
    assert.strictEqual(protocol.validateMessage(sum).ok, true);
    state.nodes.drone_02.status = 'executing';
    state.nodes.drone_04.status = 'completed';
    state.nodes.drone_05.online = false;
    scheduler.handleFireDetected(state, fireMsg(state.missionId, 'drone_02'));
    scheduler.handleRelayReady(state, relayMsg(state.missionId, 'drone_04'));
    state.round.deliveryCompleted = true;
    sum = scheduler.buildFleetSummary(state);
    assert.strictEqual(sum.onlineCount, 4);
    assert.strictEqual(sum.executingCount, 1);
    assert.strictEqual(sum.completedCount, 1);
    assert.strictEqual(sum.fireDetected, true);
    assert.strictEqual(sum.relayActive, true);
    assert.strictEqual(sum.deliveryCompleted, true);
    assert.strictEqual(sum.personFound, false);
    assert.ok(sum.aiSummary.includes('当前 4/5 架无人机在线'));
    assert.ok(sum.aiSummary.includes('C 区火情已确认'));
    assert.ok(sum.aiSummary.includes('B 区通信中继已就绪'));
    assert.ok(sum.aiSummary.includes('已完成 A 区救援物资投送'));
  });

  // =========================================================================
  section('4. HTTP 降级链路（真实服务器，临时端口）');
  await test('health / 非法请求 400 / HTTP 注册心跳取队列 / HTTP 事件驱动完整救援并产出报告', async () => {
    const ctx = await startRuntime();
    const clients = [];
    try {
      let r = await httpJson(ctx.base, 'GET', '/api/health');
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.ok, true);
      assert.strictEqual(r.data.port, ctx.port);
      assert.strictEqual(r.data.version, '2.0.0');
      assert.strictEqual(r.data.onlineCount, 0);
      assert.ok(r.data.wsUrl.includes(String(ctx.port)));
      assert.ok(Array.isArray(r.data.ips));

      r = await httpJson(ctx.base, 'GET', '/api/does-not-exist');
      assert.strictEqual(r.status, 404);
      r = await httpJson(ctx.base, 'POST', '/api/node/heartbeat', { type: 'status', nodeId: 'drone_05' });
      assert.strictEqual(r.status, 400);
      assert.strictEqual(r.data.ok, false);
      assert.ok(r.data.error);
      r = await httpJson(ctx.base, 'POST', '/api/node/heartbeat', '{bad json', { raw: true });
      assert.strictEqual(r.status, 400);
      assert.strictEqual(r.data.ok, false);
      r = await httpJson(ctx.base, 'POST', '/api/node/heartbeat', { type: 'register', nodeId: 'drone_05', role: 'coordinate' });
      assert.strictEqual(r.status, 400, 'heartbeat 接口只接受 status');

      // HTTP 注册 drone_05
      const preset05 = NODE_PRESETS.drone_05;
      r = await httpJson(ctx.base, 'POST', '/api/node/event', { type: 'register', nodeId: 'drone_05', role: 'coordinate', displayName: preset05.displayName, deviceName: 'http-05' });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.ok, true);
      assert.strictEqual(r.data.success, true);
      assert.strictEqual(r.data.type, 'registered');
      assert.strictEqual(r.data.missionId, 'mission_idle');
      r = await httpJson(ctx.base, 'GET', '/api/health');
      assert.strictEqual(r.data.onlineCount, 1);
      assert.ok(r.data.onlineNodes.includes('drone_05'));
      // 心跳：合法 status；返回待发队列（可能含 fleet_summary）
      r = await httpJson(ctx.base, 'POST', '/api/node/heartbeat', { type: 'status', nodeId: 'drone_05', missionId: 'mission_idle', status: 'idle', battery: 96, progress: 0, position: { x: 12, y: 82 }, timestamp: Date.now() });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.ok, true);
      assert.ok(Array.isArray(r.data.commands));
      assert.strictEqual(r.data.commands.filter((c) => c.type === 'command').length, 0);
      // 队列取走即清空：紧接着再心跳，不应重复拿到同一条 fleet_summary
      const prevSummaries = r.data.commands.filter((c) => c.type === 'fleet_summary').length;
      if (prevSummaries > 0) {
        r = await httpJson(ctx.base, 'POST', '/api/node/heartbeat', { type: 'status', nodeId: 'drone_05', missionId: 'mission_idle', status: 'idle', battery: 95, progress: 0, position: { x: 12, y: 82 }, timestamp: Date.now() });
        assert.strictEqual(r.status, 200);
        const again = r.data.commands.filter((c) => c.type === 'fleet_summary').length;
        // 两次 HTTP 心跳之间 emitNodeUpdate hook 可能会重新入队一份新的最新摘要，所以只断言不会重复两份
        assert.ok(again <= 1, '同一次心跳响应内 fleet_summary 不应重复堆叠');
      }

      // 另两架设备也走 HTTP
      for (const id of ['drone_01', 'drone_03']) {
        const p = NODE_PRESETS[id];
        r = await httpJson(ctx.base, 'POST', '/api/node/event', { type: 'register', nodeId: id, role: p.role, displayName: p.displayName, deviceName: 'http-' + id });
        assert.strictEqual(r.status, 200);
        assert.strictEqual(r.data.success, true);
      }

      // 大屏通过真实 WS 触发与观察
      const dash = new WsClient(ctx.wsUrl, 'http-dashboard');
      clients.push(dash);
      await dash.open();
      await dash.send({ type: 'dashboard_register', timestamp: Date.now() });
      const snap0 = await dash.waitFor((m) => m.type === 'snapshot', '初始 snapshot');
      assert.strictEqual(snap0.nodes.find((n) => n.nodeId === 'drone_05').online, true);
      assert.strictEqual(ctx.runtime.state.nodes.drone_05.transport, 'http', '内部传输通道应记为 http');

      await dash.send({ type: 'trigger_disaster', scenarioText: '山区 C 区突发森林火灾，A 区疑似有徒步人员失联，B 区信号中断', useAi: false, timestamp: Date.now() });
      const snap1 = await dash.waitFor((m) => m.type === 'snapshot' && m.disasterActive === true && m.missionId !== 'mission_idle', '灾情触发后的 snapshot');
      const mid = snap1.missionId;
      assert.strictEqual(snap1.aiMode, 'rule_fallback');

      // drone_01 通过 HTTP 上报 person_found → 给 drone_03 的 deliver 进入 HTTP 待发队列
      r = await httpJson(ctx.base, 'POST', '/api/node/event', personMsg(mid, 'drone_01'));
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.ok, true);
      assert.strictEqual(r.data.accepted, true);
      assert.strictEqual(r.data.dispatched, true);
      r = await httpJson(ctx.base, 'POST', '/api/node/heartbeat', { type: 'status', nodeId: 'drone_03', missionId: mid, status: 'executing', battery: 93, progress: 10, position: { x: 12, y: 82 }, timestamp: Date.now() });
      assert.strictEqual(r.status, 200);
      const deliver = r.data.commands.find((c) => c.type === 'command' && c.action === 'deliver');
      assert.ok(deliver, 'HTTP 轮询应取到 deliver 命令');
      assert.strictEqual(deliver.target, 'drone_03');
      assert.strictEqual(deliver.missionId, mid);
      assert.deepStrictEqual(deliver.targetPosition, { x: 30, y: 45 });
      assert.strictEqual(protocol.validateMessage(deliver).ok, true);
      // 再次心跳不再重复拿到 deliver
      r = await httpJson(ctx.base, 'POST', '/api/node/heartbeat', { type: 'status', nodeId: 'drone_03', missionId: mid, status: 'executing', battery: 90, progress: 50, position: { x: 22, y: 62 }, timestamp: Date.now() });
      assert.strictEqual(r.data.commands.filter((c) => c.type === 'command').length, 0, 'HTTP 待发命令取走即出队，不应重复下发');
      // 重复 HTTP person_found 不重复派单
      r = await httpJson(ctx.base, 'POST', '/api/node/event', personMsg(mid, 'drone_01'));
      assert.strictEqual(r.data.accepted, true);
      assert.strictEqual(r.data.duplicate, true);
      assert.strictEqual(r.data.dispatched, false);

      // drone_03 通过 HTTP 上报 task_result completed → 生成报告并经 WS 推给大屏
      const fromIndex = dash.messages.length;
      r = await httpJson(ctx.base, 'POST', '/api/node/event', { type: 'task_result', nodeId: 'drone_03', missionId: mid, taskId: deliver.taskId, result: 'completed', message: '物资已送达被困人员点（HTTP 上报）', timestamp: Date.now() });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.data.ok, true);
      assert.strictEqual(r.data.accepted, true);
      assert.strictEqual(r.data.reportGenerated, true);
      const repSnap = await dash.waitFor((m) => m.type === 'snapshot' && m.report && m.report.reportId, '大屏收到含报告的 snapshot', { from: fromIndex });
      assert.strictEqual(repSnap.report.mode, 'rule_fallback');
      assert.strictEqual(repSnap.report.missionId, mid);
      assert.ok(repSnap.report.summary.length > 0);
      // 再取一次 health：3 架 HTTP 设备在线
      r = await httpJson(ctx.base, 'GET', '/api/health');
      assert.strictEqual(r.data.onlineCount, 3);
      assert.strictEqual(r.data.disasterActive, true);
    } finally {
      await stopRuntime(ctx, clients);
    }
  });

  // =========================================================================
  section('5. 真实 WebSocket 全链路（MockDrone 自动协同）');
  await test('五机真实 WS 注册→触发→各司其职→中继/人员/投送→fleet_summary→报告→reset 不断连', async () => {
    const ctx = await startRuntime();
    const clients = [];
    const drones = [];
    try {
      const events = [];
      const opts = {
        url: ctx.wsUrl,
        auto: true,
        log: false,
        heartbeatMs: 250,
        tickMs: 45,
        onEvent: (ev) => events.push(ev),
      };
      for (const id of NODE_IDS) {
        const d = new MockDrone(id, opts);
        drones.push(d);
        await d.connect();
      }
      const dash = new WsClient(ctx.wsUrl, 'full-dashboard');
      clients.push(dash);
      await dash.open();
      await dash.send({ type: 'dashboard_register', timestamp: Date.now() });
      const snap0 = await dash.waitFor((m) => m.type === 'snapshot', '初始 snapshot');
      assert.strictEqual(snap0.missionId, 'mission_idle');
      assert.strictEqual(snap0.nodes.length, 5);
      assert.ok(snap0.nodes.every((n) => n.online === true), '五机应全部在线');
      assert.strictEqual(snap0.onlineCount, 5);
      for (const d of drones) {
        assert.strictEqual(d.ws.readyState, WebSocket.OPEN);
      }
      // 契约：fleet_summary 只发给 drone_05；其余四架不应收到
      for (const d of drones.slice(0, 4)) {
        assert.strictEqual(d.lastFleetSummary, null, `${d.nodeId} 不应收到 fleet_summary`);
      }
      await waitUntil(() => drones[4].lastFleetSummary && drones[4].lastFleetSummary.type === 'fleet_summary', 'drone_05 收到 fleet_summary');
      await waitUntil(() => drones[4].lastFleetSummary.onlineCount === 5, 'drone_05 收到的 fleet_summary 在线数应为 5');

      await dash.send({ type: 'trigger_disaster', scenarioText: '山区 C 区突发森林火灾，A 区疑似有徒步人员失联，B 区信号中断', useAi: false, timestamp: Date.now() });
      const snap1 = await dash.waitFor((m) => m.type === 'snapshot' && m.disasterActive === true && m.missionId !== 'mission_idle', '触发后的 snapshot');
      const mid = snap1.missionId;
      assert.strictEqual(snap1.round.seq, 1);
      assert.strictEqual(snap1.aiMode, 'rule_fallback');

      await waitUntil(() => {
        const cmds = events.filter((e) => e.name === 'command');
        const ids = new Set(cmds.map((e) => e.nodeId));
        return ['drone_01', 'drone_02', 'drone_04', 'drone_05'].every((id) => ids.has(id));
      }, '01/02/04/05 通过真实 WS 收到 command');
      const cmdEvents = events.filter((e) => e.name === 'command');
      const byNode = {};
      for (const e of cmdEvents) byNode[e.nodeId] = e.payload;
      const expectPlan = {
        drone_01: { action: 'search', x: 25, y: 40 },
        drone_02: { action: 'scout', x: 75, y: 68 },
        drone_04: { action: 'relay', x: 58, y: 25 },
        drone_05: { action: 'coordinate', x: 22, y: 76 },
      };
      for (const [id, exp] of Object.entries(expectPlan)) {
        const c = byNode[id];
        assert.strictEqual(c.action, exp.action);
        assert.deepStrictEqual(c.targetPosition, { x: exp.x, y: exp.y });
        assert.strictEqual(c.missionId, mid);
        assert.strictEqual(c.target, id);
      }
      assert.ok(!cmdEvents.some((e) => e.nodeId === 'drone_03'), '人员尚未发现时 03 不应收到任何 command');

      // 自动链路：等待最终报告推送到大屏
      const fromIndex = dash.messages.length;
      const repSnap = await dash.waitFor((m) => m.type === 'snapshot' && m.report && m.report.reportId, '自动协同完成后大屏收到含报告 snapshot', { timeout: 6000, from: fromIndex });
      const report = repSnap.report;
      assert.strictEqual(report.mode, 'rule_fallback');
      assert.strictEqual(report.missionId, mid);
      assert.ok(report.summary.length > 0);
      assert.strictEqual(report.workload.length, 5);
      assert.ok(report.sections.length >= 3);
      assert.strictEqual(report.safety.rules.length, 4);
      assert.ok(repSnap.markers.fire && repSnap.markers.relay && repSnap.markers.person, 'snapshot 应包含三类标记');
      assert.strictEqual(repSnap.round.deliveryCompleted, true);
      assert.strictEqual(repSnap.round.reportPending, false);
      assert.strictEqual(repSnap.nodes.find((n) => n.nodeId === 'drone_03').status, 'completed');
      assert.deepStrictEqual(repSnap.nodes.find((n) => n.nodeId === 'drone_03').position, { x: 30, y: 45 });
      // 每条任务只派发一次
      const deliverCmds = events.filter((e) => e.name === 'command' && e.nodeId === 'drone_03' && e.payload.action === 'deliver');
      assert.strictEqual(deliverCmds.length, 1);
      assert.strictEqual(deliverCmds[0].payload.missionId, mid);
      assert.strictEqual(events.filter((e) => e.name === 'person_found').length, 1);
      assert.strictEqual(events.filter((e) => e.name === 'fire_detected').length, 1);
      assert.strictEqual(events.filter((e) => e.name === 'relay_ready').length, 1);

      // drone_05 最终收到的 fleet_summary 应反映真实完成态势
      await waitUntil(() => {
        const s = drones[4].lastFleetSummary;
        return s && s.deliveryCompleted === true && s.personFound === true && s.fireDetected === true && s.relayActive === true && s.completedCount >= 1;
      }, 'drone_05 收到反映实际完成态势的 fleet_summary');
      const fs = drones[4].lastFleetSummary;
      assert.strictEqual(fs.missionId, mid);
      assert.strictEqual(fs.onlineCount, 5);
      assert.strictEqual(protocol.validateMessage(fs).ok, true);

      // reset_demo：五机都收到 reset，连接不断，状态归零
      const beforeReset = events.length;
      await dash.send({ type: 'reset_demo', timestamp: Date.now() });
      await waitUntil(() => {
        const resets = events.slice(beforeReset).filter((e) => e.name === 'reset');
        return new Set(resets.map((e) => e.nodeId)).size === 5;
      }, '五架模拟机都收到 reset');
      const fresh = dash.messages.filter((m) => m.type === 'snapshot' && m.missionId === 'mission_idle').pop();
      assert.ok(fresh, 'reset 后大屏应收到 mission_idle 的 snapshot');
      assert.strictEqual(fresh.disasterActive, false);
      assert.strictEqual(fresh.report, null);
      assert.deepStrictEqual(fresh.markers, { person: null, fire: null, relay: null });
      for (const n of fresh.nodes) {
        assert.strictEqual(n.status, 'idle');
        assert.strictEqual(n.progress, 0);
        assert.deepStrictEqual(n.position, { x: 12, y: 82 });
      }
      for (const e of events.slice(beforeReset).filter((x) => x.name === 'reset')) {
        assert.strictEqual(e.payload.missionId, 'mission_idle');
      }
      await sleep(300);
      for (const d of drones) assert.strictEqual(d.ws.readyState, WebSocket.OPEN, `${d.nodeId} reset 后连接应仍 OPEN`);
      assert.strictEqual(dash.ws.readyState, WebSocket.OPEN);
      // 重置后仍可开启新的一轮，且旧报告不再出现
      const beforeRound2 = dash.messages.length;
      await dash.send({ type: 'trigger_disaster', scenarioText: '第二轮：高层建筑火情，楼内有人被困', useAi: false, timestamp: Date.now() });
      const snap2 = await dash.waitFor((m) => m.type === 'snapshot' && m.disasterActive === true && m.missionId !== 'mission_idle' && m.round && m.round.seq === 2, '第二轮灾情 snapshot', { from: beforeRound2 });
      assert.notStrictEqual(snap2.missionId, mid);
      assert.strictEqual(snap2.report, null);
      await waitUntil(() => events.slice(beforeReset).some((e) => e.name === 'command' && e.payload.missionId === snap2.missionId), '第二轮指令已通过 WS 到达');
    } finally {
      for (const d of drones) d.close();
      await stopRuntime(ctx, clients);
    }
  });

  // =========================================================================
  section('6. WebSocket 健壮性与轮次隔离（真实服务器）');
  await test('非法 JSON/未知 type 不致崩溃；role 不符回 registered(success=false)；重复注册新连接替换旧连接且旧连接关闭不误杀', async () => {
    const ctx = await startRuntime();
    const clients = [];
    try {
      const bad = new WsClient(ctx.wsUrl, 'bad-client');
      clients.push(bad);
      await bad.open();
      await bad.send('{not valid json');
      await bad.send(JSON.stringify({ type: 'totally_unknown', x: 1 }));
      await bad.send(JSON.stringify({ type: 'register', nodeId: 'drone_02', role: 'search' }));
      const reject = await bad.waitFor((m) => m.type === 'registered' && m.nodeId === 'drone_02', '非法 role 的注册失败回执');
      assert.strictEqual(reject.success, false);
      assert.ok(typeof reject.message === 'string' && reject.message.includes('注册失败'));
      assert.strictEqual(reject.missionId, 'mission_idle');
      let h = await httpJson(ctx.base, 'GET', '/api/health');
      assert.strictEqual(h.status, 200);
      assert.strictEqual(h.data.ok, true);
      assert.strictEqual(h.data.onlineCount, 0, '非法注册不应上线任何节点');

      const oldC = await registerWsClient(ctx.wsUrl, 'drone_01', 'old-drone01');
      clients.push(oldC);
      // 双重注册同一连接应保持正常（幂等）
      const p = NODE_PRESETS.drone_01;
      await oldC.send({ type: 'register', nodeId: 'drone_01', role: 'search', displayName: p.displayName, deviceName: 'RoboPi-01', timestamp: Date.now() });
      await oldC.waitFor((m) => m.type === 'registered' && m.nodeId === 'drone_01' && m.success === true, '同连接重复注册仍成功', { from: 1 });

      const newC = await registerWsClient(ctx.wsUrl, 'drone_01', 'new-drone01');
      clients.push(newC);
      await waitUntil(() => oldC.closed === true, '旧连接被服务端 terminate/关闭');
      assert.strictEqual(newC.closed, false, '新连接应保持打开');
      assert.strictEqual(ctx.runtime.state.nodes.drone_01.online, true);
      assert.strictEqual(ctx.runtime.state.nodes.drone_01.transport, 'ws');
      // 旧连接关闭后稍等，确认没有把新连接误判离线
      await sleep(150);
      assert.strictEqual(ctx.runtime.state.nodes.drone_01.online, true, '旧连接延迟关闭不得把新连接对应节点判离线');
      // 新连接心跳有效
      await newC.send({ type: 'status', nodeId: 'drone_01', missionId: 'mission_idle', status: 'executing', battery: 87, progress: 33, position: { x: 20, y: 70 }, taskId: 't1', taskName: '搜索', signalQuality: 'strong', timestamp: Date.now() });
      await waitUntil(() => ctx.runtime.state.nodes.drone_01.battery === 87 && ctx.runtime.state.nodes.drone_01.status === 'executing', '新连接 status 生效');
      assert.strictEqual(ctx.runtime.state.nodes.drone_01.progress, 33);
      h = await httpJson(ctx.base, 'GET', '/api/health');
      assert.strictEqual(h.data.onlineCount, 1);
    } finally {
      await stopRuntime(ctx, clients);
    }
  });
  await test('轮次隔离：旧轮事件被丢弃；新一轮清空标记；旧轮/错轮 status 不覆盖遥测但保在线；当前轮 status 实时更新', async () => {
    const ctx = await startRuntime();
    const clients = [];
    try {
      const dash = new WsClient(ctx.wsUrl, 'stale-dashboard');
      clients.push(dash);
      await dash.open();
      await dash.send({ type: 'dashboard_register', timestamp: Date.now() });
      await dash.waitFor((m) => m.type === 'snapshot', '初始 snapshot');
      const dev = {};
      for (const id of NODE_IDS) {
        dev[id] = await registerWsClient(ctx.wsUrl, id);
        clients.push(dev[id]);
      }
      await dash.send({ type: 'trigger_disaster', scenarioText: '第一轮灾情', useAi: false, timestamp: Date.now() });
      const snap1 = await dash.waitFor((m) => m.type === 'snapshot' && m.disasterActive === true && m.missionId !== 'mission_idle', '第一轮 snapshot');
      const m1 = snap1.missionId;
      // 等待各机收到第一轮指令
      for (const id of ['drone_01', 'drone_02', 'drone_04', 'drone_05']) {
        await dev[id].waitFor((m) => m.type === 'command' && m.missionId === m1, `${id} 收到第一轮 command`);
      }
      await sleep(80);
      assert.strictEqual(dev.drone_03.messages.filter((m) => m.type === 'command').length, 0, '第一轮 03 不应收到 command');
      // 错轮（mission_idle）火情被忽略
      await dev.drone_02.send(fireMsg('mission_idle'));
      await sleep(100);
      assert.strictEqual(ctx.runtime.state.markers.fire, null);
      assert.ok(ctx.runtime.state.logs.some((l) => l.message.includes('丢弃过期/错轮')), '应记录错轮丢弃日志');

      // 触发第二轮
      await dash.send({ type: 'trigger_disaster', scenarioText: '第二轮灾情', useAi: false, timestamp: Date.now() });
      const snap2 = await dash.waitFor((m) => m.type === 'snapshot' && m.disasterActive === true && m.round && m.round.seq === 2, '第二轮 snapshot');
      const m2 = snap2.missionId;
      assert.notStrictEqual(m2, m1);
      assert.deepStrictEqual(snap2.markers, { person: null, fire: null, relay: null }, '新一轮开始应清空旧标记');
      assert.strictEqual(snap2.report, null);
      for (const id of ['drone_01', 'drone_02', 'drone_04', 'drone_05']) {
        await dev[id].waitFor((m) => m.type === 'command' && m.missionId === m2, `${id} 收到第二轮 command`, { from: 1 });
      }
      // 第一轮迟到的火情/人员事件不得污染第二轮
      await dev.drone_02.send(fireMsg(m1));
      await dev.drone_01.send(personMsg(m1));
      await sleep(120);
      assert.strictEqual(ctx.runtime.state.markers.fire, null);
      assert.strictEqual(ctx.runtime.state.markers.person, null);
      assert.strictEqual(dev.drone_03.messages.filter((m) => m.type === 'command' && m.action === 'deliver').length, 0, '旧轮 person_found 不得触发本轮投送');
      // 第一轮迟到的 status：只保在线不改遥测
      await dev.drone_02.send({ type: 'status', nodeId: 'drone_02', missionId: m1, status: 'completed', battery: 3, progress: 100, position: { x: 99, y: 99 }, timestamp: Date.now() });
      await sleep(120);
      let n = ctx.runtime.state.nodes.drone_02;
      assert.strictEqual(n.online, true);
      assert.strictEqual(n.status, 'idle');
      assert.strictEqual(n.battery, 100);
      assert.strictEqual(n.progress, 0);
      assert.deepStrictEqual(n.position, { x: 12, y: 82 });
      // 本轮 status：正常更新并广播 node_update
      const fromIndex = dash.messages.length;
      await dev.drone_02.send({ type: 'status', nodeId: 'drone_02', missionId: m2, status: 'executing', battery: 77, progress: 42, position: { x: 40, y: 50 }, taskId: 'task_2_02', taskName: '侦察 C 区火情', signalQuality: 'strong', timestamp: Date.now() });
      const upd = await dash.waitFor((m) => m.type === 'node_update' && m.node && m.node.nodeId === 'drone_02' && m.node.battery === 77 && m.node.status === 'executing', '大屏收到 drone_02 本轮 node_update', { from: fromIndex });
      assert.strictEqual(upd.node.progress, 42);
      assert.deepStrictEqual(upd.node.position, { x: 40, y: 50 });
      assert.strictEqual(upd.node.taskId, 'task_2_02');
      n = ctx.runtime.state.nodes.drone_02;
      assert.strictEqual(n.progress, 42);
      assert.ok(n.startedAt);
      // 本轮火情正常生效
      await dev.drone_02.send(fireMsg(m2));
      await waitUntil(() => ctx.runtime.state.markers.fire !== null, '本轮 fire_detected 写入标记');
      // 重复 status 不会把 executing 改回 idle：状态以设备当前上报为准
      await dev.drone_02.send({ type: 'status', nodeId: 'drone_02', missionId: m2, status: 'completed', battery: 70, progress: 100, position: { x: 75, y: 68 }, timestamp: Date.now() });
      await waitUntil(() => ctx.runtime.state.nodes.drone_02.status === 'completed', '本轮 status 更新为 completed');
    } finally {
      await stopRuntime(ctx, clients);
    }
  });

  // =========================================================================
  console.log(`\n========== 自测汇总：共 ${results.length} 项，通过 ${results.filter((r) => r.ok).length} 项，失败 ${results.filter((r) => !r.ok).length} 项 ==========`);
  for (const f of results.filter((r) => !r.ok)) {
    console.log(`FAILED: [${f.section}] ${f.name}\n  ${f.error}`);
  }
  const failed = results.filter((r) => !r.ok).length;
  if (failed > 0) process.exitCode = 1;
  else console.log('ALL SELF-TESTS PASSED');
}

main().catch((e) => {
  console.error('测试运行器异常终止：', e && e.stack ? e.stack : e);
  process.exitCode = 1;
});
