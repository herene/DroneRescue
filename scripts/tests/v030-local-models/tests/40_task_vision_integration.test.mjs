// v0.3.0 TaskSimulator / DroneState vision integration: UI submits a base64 frame,
// state.visionObservation updates, role gate blocks 03/04/05, no protocol events or
// task state machine fields are written; stale results are discarded.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadShadow, sleep, deferred, fakeTransport, jsonResponse } from './helpers.mjs';

const TS = await loadShadow('service/TaskSimulator.ts');
const DS = await loadShadow('model/DroneState.ts');
const NC = await loadShadow('common/NodeConfig.ts');
const RA = await loadShadow('model/ai/RoleAdvisor.ts');
const VC = await loadShadow('model/vision/VisionClient.ts');
const VT = await loadShadow('model/vision/VisionTypes.ts');
  const { RoleAdvisor } = RA;
const { TaskSimulator } = TS;
const SocketCtor = globalThis.__rescueSockets[0].constructor;
const RelayCtor = globalThis.__fakeRelays[0].constructor;

const nodeOf = { search: 'drone_01', scout: 'drone_02', transport: 'drone_03', relay: 'drone_04', coordinate: 'drone_05' };
const yoloOk = {
  ok: true, provider: 'yolov5s-rknn', elapsed_ms: 12,
  detections: [{ label: 'person', score: 0.88, box_xyxy: [10, 20, 60, 90] }]
};
const dinoOk = {
  ok: true, width: 640, height: 360, elapsed_ms: 100, provider: 'ohos-xh2a-tcim-lite',
  prompt: 'fire. flames. smoke. person.',
  detections: [
    { query_id: 1, label: 'fire', score: 0.8, box_xyxy: [1, 1, 9, 9] },
    { query_id: 2, label: 'flames', score: 0.9, box_xyxy: [2, 2, 9, 9] },
    { query_id: 3, label: 'person', score: 0.31, box_xyxy: [3, 3, 9, 9] }
  ]
};
const sentProtocolCalls = (socket) => [
  'sendPersonFound', 'sendFireDetected', 'sendTaskResult', 'sendRelayReady', 'sendStatus', 'send'
].flatMap((m) => socket.sentBy(m).map((payload) => ({ m, payload })));

function makeSim(role, transport, timeoutMs = 5000) {
  const socket = new SocketCtor();
  const relay = new RelayCtor();
  const advisor = new RoleAdvisor();
  const vision = new VC.VisionClient(transport, { ...VC.createDefaultVisionClientConfig(), timeoutMs });
  const sim = new TaskSimulator(socket, relay, advisor, vision);
  if (role !== 'search') {
    sim.selectRole(nodeOf[role]);
  }
  return { sim, socket, relay, vision };
}

test('I0: DroneState carries role-specific read-only visionObservation and cloneState deep-copies it', () => {
  const cfg = NC.createDefaultConfig();
  assert.equal(cfg.role, 'search');
  const st = DS.createInitialState(cfg);
  assert.equal(st.visionObservation.role, 'search');
  assert.equal(st.visionObservation.source, 'yolo');
  assert.equal(st.visionObservation.applicable, true);
  assert.equal(st.visionObservation.status, 'idle');
  assert.equal(st.visionObservation.advisoryOnly, true);

  const clone = DS.cloneState(st);
  assert.notEqual(clone.visionObservation, st.visionObservation);
  clone.visionObservation.detections.push({
    source: 'yolo', label: 'person', score: 0.9, box: { x1: 1, y1: 1, x2: 2, y2: 2 }
  });
  clone.visionObservation.rawCount = 1;
  clone.visionObservation.status = 'ready';
  clone.visionObservation.detections[0].box.x1 = 999;
  assert.equal(st.visionObservation.detections.length, 0);
  assert.equal(st.visionObservation.rawCount, 0);
  assert.equal(st.visionObservation.status, 'idle');

  const scoutSt = DS.createInitialState({ ...cfg, role: 'scout' });
  assert.equal(scoutSt.visionObservation.role, 'scout');
  assert.equal(scoutSt.visionObservation.source, 'dino');
  assert.equal(scoutSt.visionObservation.prompt, 'fire. flames. smoke. person.');
  assert.equal(scoutSt.visionObservation.threshold, 0.30);
  for (const role of ['transport', 'relay', 'coordinate']) {
    const s = DS.createInitialState({ ...cfg, role });
    assert.equal(s.visionObservation.applicable, false, role);
    assert.equal(s.visionObservation.status, 'not_applicable', role);
  }
  // Production singleton starts as 01 search: it must still show the v0.2 Reserved model label,
  // i.e. no Qwen backend/spec was installed for search at construction time.
  assert.equal(TS.taskSimulator.getState().advisor.modelLabel, '本地模型未配置');
  assert.equal(TS.taskSimulator.getState().advisor.phase, 'idle');
});

test('I1: search submitVisionFrame → YOLO HTTP → state.visionObservation updated; no protocol events / task state writes', async () => {
  const t = fakeTransport((req) => jsonResponse(req.url === VT.VISION_YOLO_ENDPOINT ? yoloOk : { ok: false }, req.url === VT.VISION_YOLO_ENDPOINT ? 200 : 404));
  const { sim, socket } = makeSim('search', t);
  const before = sim.getState();
  assert.equal(before.visionObservation.status, 'idle');

  const obs = await sim.submitVisionFrame('QUJD');
  assert.equal(obs.status, 'ready', obs.error);
  assert.equal(obs.role, 'search');
  assert.equal(obs.source, 'yolo');
  assert.equal(obs.detections.length, 1);
  assert.equal(obs.detections[0].label, 'person');
  assert.equal(obs.rawDetections[0].accepted, true);
  assert.equal(obs.advisoryOnly, true);

  const after = sim.getState();
  assert.equal(after.visionObservation.status, 'ready');
  assert.equal(after.visionObservation.detections.length, 1);
  assert.equal(after.visionObservation.detections[0].score, 0.88);
  assert.equal(after.visionObservation.role, 'search');
  assert.equal(after.status, before.status, 'vision must not change task status');
  assert.equal(after.progress, before.progress);
  assert.equal(after.taskId, before.taskId);
  assert.equal(after.missionId, before.missionId);
  assert.equal(after.lastResultText, before.lastResultText);
  assert.equal(after.connected, before.connected);
  assert.deepEqual(after.logs, before.logs, 'vision observation does not alter task event logs');
  assert.equal(t.calls.length, 1);
  const req = t.calls[0].request;
  assert.equal(req.method, 'POST');
  assert.equal(req.url, VT.VISION_YOLO_ENDPOINT);
  assert.equal(JSON.parse(req.body).image_base64, 'QUJD');
  assert.equal(JSON.parse(req.body).threshold, 0.25);
  assert.deepEqual(sentProtocolCalls(socket), [], 'vision must never emit person_found/fire_detected/task_result');

  // Returned snapshots are clones; UI mutation cannot corrupt the simulator.
  obs.detections[0].score = 0;
  obs.detections.push({ source: 'yolo', label: 'person', score: 1, box: { x1: 0, y1: 0, x2: 1, y2: 1 } });
  assert.equal(sim.getState().visionObservation.detections.length, 1);
  assert.equal(sim.getState().visionObservation.detections[0].score, 0.88);
  const got = sim.getVisionObservation();
  got.rawCount = 99;
  assert.equal(sim.getVisionObservation().rawCount, 1);
});

test('I2: scout submitVisionFrame → DINO HTTP with fixed prompt/threshold 0.30; only allowed labels accepted', async () => {
  const t = fakeTransport((req) => jsonResponse(req.url === VT.VISION_DINO_ENDPOINT ? dinoOk : { ok: false }, req.url === VT.VISION_DINO_ENDPOINT ? 200 : 404));
  const { sim, socket } = makeSim('scout', t);
  const obs = await sim.submitVisionFrame('QUJD');
  assert.equal(obs.status, 'ready', obs.error);
  assert.equal(obs.role, 'scout');
  assert.equal(obs.source, 'dino');
  // DINO raw labels 'fire' and 'flames' both canonicalize to the allowed fire candidate; raw labels stay in rawDetections.
  assert.deepEqual(obs.detections.map((d) => d.label), ['fire', 'fire', 'person']);
  assert.equal(obs.rawDetections.length, 3);
  assert.equal(obs.rawDetections.find((r) => r.label === 'flames').accepted, true);
  assert.equal(obs.rawDetections.find((r) => r.label === 'flames').canonicalLabel, 'fire');
  assert.equal(obs.prompt, 'fire. flames. smoke. person.');
  assert.equal(t.calls.length, 1);
  const req = t.calls[0].request;
  assert.equal(req.url, VT.VISION_DINO_ENDPOINT);
  const body = JSON.parse(req.body);
  assert.equal(body.prompt, 'fire. flames. smoke. person.');
  assert.equal(body.threshold, 0.30);
  assert.equal(body.image_base64, 'QUJD');
  const state = sim.getState();
  assert.equal(state.config.role, 'scout');
  assert.equal(state.visionObservation.status, 'ready');
  assert.equal(state.visionObservation.source, 'dino');
  assert.equal(state.visionObservation.prompt, 'fire. flames. smoke. person.');
  assert.equal(state.lastResultText, '');
  assert.deepEqual(sentProtocolCalls(socket), []);
});

test('I3: transport / relay / coordinate submitVisionFrame is a zero-HTTP no-op; observation stays not_applicable', async () => {
  for (const role of ['transport', 'relay', 'coordinate']) {
    const t = fakeTransport(() => { throw new Error('must not send HTTP for ' + role); });
    const { sim, socket } = makeSim(role, t);
    assert.equal(sim.getState().config.role, role);
    assert.equal(sim.getState().visionObservation.applicable, false);
    assert.equal(sim.getState().visionObservation.status, 'not_applicable');
    const obs = await sim.submitVisionFrame('QUJD');
    assert.equal(obs.status, 'not_applicable', role);
    assert.equal(obs.applicable, false, role);
    assert.equal(obs.detections.length, 0, role);
    assert.equal(t.calls.length, 0, role + ' must send zero HTTP');
    assert.equal(sim.getState().visionObservation.detections.length, 0, role);
    assert.deepEqual(sentProtocolCalls(socket), [], role + ' must not emit protocol events');
    sim.dispose();
  }
});

test('I4: a newer frame supersedes/cancels the in-flight one; stale late result cannot overwrite newer observation', async () => {
  const ds = [deferred(), deferred()];
  let n = 0;
  const t = fakeTransport(() => {
    const i = n++;
    if (i === 0) { return { promise: ds[0].promise, abort() {} }; }
    return ds[1].promise;
  });
  const { sim } = makeSim('search', t);
  const p1 = sim.submitVisionFrame('OLD');
  assert.equal(sim.getVisionObservation().status, 'loading');
  const p2 = sim.submitVisionFrame('NEW');
  const o1 = await p1;
  assert.equal(o1.status, 'cancelled');
  assert.equal(t.calls[0].aborted, true, 'new frame aborts the old HTTP call');
  assert.equal(t.calls.length, 2);
  assert.equal(JSON.parse(t.calls[1].request.body).image_base64, 'NEW');
  ds[1].resolve(jsonResponse(yoloOk));
  const o2 = await p2;
  assert.equal(o2.status, 'ready');
  assert.equal(sim.getState().visionObservation.status, 'ready');
  // Old (stale) response now arrives: must be ignored.
  ds[0].resolve(jsonResponse({ ok: true, provider: 'yolov5s-rknn', elapsed_ms: 5, detections: [{ label: 'person', score: 0.1, box_xyxy: [1, 1, 2, 2] }] }));
  await sleep(10);
  const fin = sim.getState().visionObservation;
  assert.equal(fin.status, 'ready');
  assert.equal(fin.detections.length, 1);
  assert.equal(fin.detections[0].score, 0.88);
  assert.equal(fin.rawCount, 1);
});

test('I5: selecting another role cancels in-flight vision and resets visionObservation to the new role', async () => {
  const d = deferred();
  const t = fakeTransport(() => ({ promise: d.promise, abort() {} }));
  const { sim } = makeSim('search', t);
  const p = sim.submitVisionFrame('QUJD');
  assert.equal(t.calls.length, 1);
  sim.selectRole('drone_02');
  assert.equal(t.calls[0].aborted, true);
  const obs = await p;
  assert.equal(obs.status, 'cancelled');
  assert.equal(sim.getState().config.role, 'scout');
  assert.equal(sim.getState().visionObservation.role, 'scout');
  assert.equal(sim.getState().visionObservation.source, 'dino');
  assert.equal(sim.getState().visionObservation.status, 'idle');
  d.resolve(jsonResponse(yoloOk));
  await sleep(10);
  assert.equal(sim.getState().visionObservation.status, 'idle');
  assert.equal(sim.getState().visionObservation.detections.length, 0);
});

test('I6: static boundaries — pure modules stay kit-free, TaskSimulator gates vision before detect, timeout stays 2500', () => {
  const repo = process.env.V030_REPO;
  const ets = (rel) => fs.readFileSync(path.join(repo, 'ohos-client', 'entry', 'src', 'main', 'ets', rel), 'utf8');
  const simSrc = ets('service/TaskSimulator.ets');
  const qSrc = ets('model/ai/QwenLocalModelBackend.ets');
  const clipSrc = ets('model/vision/VisionClient.ets');
  const vtSrc = ets('model/vision/VisionTypes.ets');

  // Pure logic modules must not touch native kits directly (HTTP is injected).
  for (const src of [qSrc, clipSrc, vtSrc]) {
    assert.equal(/^\s*import[\s\S]*?from\s+['"]@(?:kit|ohos)\./m.test(src), false,
      'pure model code must not import @kit/@ohos');
    assert.equal(/http\.createHttp/.test(src), false);
  }
  assert.ok(simSrc.includes('async submitVisionFrame('));
  assert.ok(simSrc.includes('getVisionObservation('));
  assert.ok(simSrc.includes('isVisionApplicableRole(role)'));
  assert.ok(simSrc.includes('applyLocalAdvisorForRole(this.advisor'));
  assert.ok(simSrc.includes('prewarmLocalAdvisor(this.advisor'));
  assert.equal(simSrc.includes('this.visionClient.detectForRole('), true);
  assert.ok(simSrc.includes("role !== 'transport'"), 'prewarm must be restricted to 03 transport');
  assert.ok(simSrc.includes("applyLocalAdvisorForRole(this.advisor,\n          this.state.config.role as NodeRole"),
    'constructor must apply Qwen by current role (default search stays Reserved)');
  const bootstrapSrc = ets('model/ai/LocalAdvisorBootstrap.ets');
  assert.ok(bootstrapSrc.includes("return role === 'transport'"));
  assert.ok(bootstrapSrc.includes('export function applyLocalAdvisorForRole('));

  const start = simSrc.indexOf('async submitVisionFrame(');
  const end = simSrc.indexOf('getPeers():', start);
  assert.ok(start > 0 && end > start);
  const method = simSrc.slice(start, end);
  assert.ok(method.indexOf('isVisionApplicableRole(role)') >= 0);
  assert.ok(method.indexOf('isVisionApplicableRole(role)') < method.indexOf('this.visionClient.detectForRole('),
    'role gate must precede any HTTP/client detect call');
  for (const forbidden of ['sendPersonFound(', 'sendFireDetected(', 'sendTaskResult(', 'sendRelayReady(', 'sendStatus(']) {
    assert.equal(method.includes(forbidden), false, 'submitVisionFrame must not call ' + forbidden);
  }
  assert.equal(method.includes('lastResultText'), false, 'vision must not set task result text');
  const dsSrc = ets('model/DroneState.ets');
  assert.ok(dsSrc.includes('visionObservation: VisionObservation'));
  assert.ok(dsSrc.includes('cloneVisionObservation(state.visionObservation)'));
  // v0.2 safety constants untouched.
  const raSrc = ets('model/ai/RoleAdvisor.ets');
  assert.ok(raSrc.includes('DEFAULT_ADVISOR_TIMEOUT_MS: number = 2500'));
});
