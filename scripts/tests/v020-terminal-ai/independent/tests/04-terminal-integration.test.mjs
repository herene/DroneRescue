// Independent verifier integration tests for the terminal simulator wired to the
// AI side-channel. Uses shadow-compiled production TaskSimulator/DroneState and the
// real RoleAdvisor/AiPolicy/AiPrompts/AiRules/LocalModelRuntime, with only native
// socket/relay/config stores and timers replaced at the boundary.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadShadow, makeBackend, validSpec, sleep, installFakeIntervals } from '../harness/lib.mjs';

const TS = await loadShadow('service/TaskSimulator.ts');
const DS = await loadShadow('model/DroneState.ts');
const RA = await loadShadow('model/ai/RoleAdvisor.ts');
const FM = await loadShadow('model/airframe/FixedWingMotion.ts');
const { RoleAdvisor } = RA;
const { TaskSimulator } = TS;
const SocketCtor = globalThis.__rescueSockets[0].constructor;
const RelayCtor = globalThis.__fakeRelays[0].constructor;

const flush = async (n = 8) => { for (let i = 0; i < n; i++) { await sleep(0); } };
const waitFor = async (pred, ms = 1600, label = 'condition') => { const end = Date.now() + ms; while (Date.now() < end) { if (pred()) { return; } await sleep(3); } throw new Error('waitFor timeout: ' + label); };
const clone = (v) => structuredClone(v);
const stripTs = (v) => { const c = structuredClone(v); delete c.timestamp; return c; };
const nodeOf = { search: 'drone_01', scout: 'drone_02', transport: 'drone_03', relay: 'drone_04', coordinate: 'drone_05' };
const roleOf = { drone_01: 'search', drone_02: 'scout', drone_03: 'transport', drone_04: 'relay', drone_05: 'coordinate' };

const searchOk = (over = {}) => JSON.stringify({ decision: 'confirmed', summary: '多帧模拟候选达到门槛', evidence: ['模拟视觉候选持续多帧出现'], warnings: [], advice: { priority: 'high', needsHint: ['first_aid', 'water'], handoffNote: '建议运输角色核对投送' }, ...over });
const fireOk = () => JSON.stringify({ decision: 'report_fire', summary: '模拟烟热观测显示风险', evidence: ['模拟烟热评分持续多帧'], warnings: [], advice: { severity: 'high', trend: 'growing', recommendedRadius: 14 } });
const transOk = () => JSON.stringify({ decision: 'proceed', summary: '按规则核对模拟库存', evidence: ['模拟库存清单：急救包、饮用水'], warnings: [], advice: { kitIds: ['first_aid', 'water', 'water'], totalWeightKg: 1.8 } });
const resultOk = () => JSON.stringify({ decision: 'report_success', summary: '模拟投送已经完成，物资已全部送达。', evidence: ['规则记录：仿真进度 100%'], warnings: [] });
const cmd = (role, missionId, taskId, over = {}) => ({
  type: 'command', target: nodeOf[role], action: role === 'transport' ? 'deliver' : role === 'scout' ? 'recon' : role === 'relay' ? 'relay' : role === 'coordinate' ? 'coordinate' : 'search',
  missionId, taskId, taskName: 'verifier-' + role + '-' + taskId,
  targetPosition: { search: { x: 25, y: 40 }, scout: { x: 75, y: 68 }, transport: { x: 30, y: 45 }, relay: { x: 58, y: 25 }, coordinate: { x: 22, y: 76 } }[role],
  ...over,
});

// A test-controlled LocalModelBackend: every generate() returns a pending promise
// that the test resolves/rejects explicitly, so timing and cancellation are observable.
function deferredBackend() {
  const calls = { load: [], generate: [], cancel: [], unload: [] };
  const pending = [];
  const backend = {
    backendId: 'verifier-deferred-backend', calls, pending,
    async load(req) { calls.load.push(clone(req)); },
    generate(req) { calls.generate.push(clone(req)); return new Promise((resolve, reject) => { pending.push({ req: clone(req), resolve, reject }); }); },
    cancel(requestId) { calls.cancel.push(requestId); },
    async unload() { calls.unload.push(true); },
  };
  return backend;
}

function makeSim(role = 'search', adv, timerBag) {
  const socket = new SocketCtor();
  const relay = new RelayCtor();
  const sim = new TaskSimulator(socket, relay, adv);
  if (role !== 'search') {
    sim.selectRole(nodeOf[role]);
  }
  return { sim, socket, relay };
}

async function tick(sim, timers, n, pause = 1) {
  for (let i = 0; i < n; i++) {
    timers.tick(1000);
    if (pause) { await flush(pause); }
  }
}

test('I0 production default path: reserved runtime is honest rule fallback, task runs untouched', async () => {
  const timers = installFakeIntervals();
  try {
    const adv = new RoleAdvisor(); // default backend: ReservedLocalModelBackend
    assert.equal(adv.getTimeoutMs(), 2500);
    const { sim, socket } = makeSim('search', adv);
    sim.startTask(cmd('search', 'm-prod', 't-prod'));
    await flush(12);
    const s = sim.getState();
    assert.equal(s.status, 'executing'); assert.equal(s.progress, 0);
    assert.equal(s.advisor.role, 'search'); assert.equal(s.advisor.applicable, true);
    assert.equal(s.advisor.phase, 'rule_fallback'); assert.equal(s.advisor.mode, 'rule_fallback');
    assert.equal(s.advisor.modeLabel, '规则兜底（非模型输出）');
    assert.notEqual(s.advisor.mode, 'local_llm'); assert.notEqual(s.advisor.modeLabel, '本地模型');
    assert.equal(s.advisor.rawOutput, '', 'rule fallback must never carry raw model output');
    assert.ok(/未接入|未加载|LOCAL_MODEL_RUNTIME_NOT_INTEGRATED/.test(s.advisor.fallbackReason), 'fallback reason explains reserved runtime: ' + s.advisor.fallbackReason);
    assert.equal(s.advisor.ruleOutcome, 'continue_search');
    assert.ok(s.advisor.decision !== 'confirmed' && s.advisor.ruleOutcomeLabel.length > 0);
    assert.equal(adv.getAuditEntries().length, 1); assert.equal(adv.getAuditEntries()[0].mode, 'rule_fallback');
    await tick(sim, timers, 10);
    const end = sim.getState();
    assert.equal(end.status, 'completed'); assert.equal(end.progress, 100); assert.equal(end.battery, 90);
    assert.equal(end.advisor.mode, 'rule_fallback', 'honest fallback label persists to completion');
    assert.equal(socket.sentBy('sendPersonFound').length, 1); assert.equal(socket.sentBy('sendTaskResult').length, 1);
    sim.dispose();
  } finally { timers.restore(); }
});

test('I1 search: non-blocking start + milestone, single-flight, truthful success, protocol values and timing preserved', async () => {
  const timers = installFakeIntervals();
  try {
    const backend = deferredBackend();
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'search-v1' }));
    const { sim, socket } = makeSim('search', adv);
    const states = [];
    sim.subscribe((s) => states.push(s));
    sim.startTask(cmd('search', 'm-search', 't-search'));
    await flush();
    assert.equal(backend.calls.generate.length, 1, 'AI request issued at task start without awaiting');
    const gate0 = backend.calls.generate[0];
    assert.equal(gate0.role, 'search'); assert.equal(gate0.promptVersion, 'search-v1');
    assert.ok(gate0.systemPrompt.includes('UAV-01')); assert.ok(gate0.userPrompt.includes('模拟人员搜索观测'));
    assert.ok(gate0.maxOutputTokens >= 1); assert.equal(gate0.timeoutMs, 2500);
    let st = sim.getState();
    assert.equal(st.status, 'executing'); assert.equal(st.advisor.role, 'search');
    assert.ok(['loading', 'thinking'].includes(st.advisor.phase), 'state shows loading/thinking while backend pending: ' + st.advisor.phase);
    assert.equal(socket.sent().length, 0, 'no protocol frame emitted merely because AI started');
    await tick(sim, timers, 1);
    st = sim.getState();
    assert.equal(st.progress, 10); assert.equal(st.battery, 99);
    const expectedPos = DS.interpolatePosition({ x: 12, y: 82 }, { x: 25, y: 40 }, 10);
    assert.deepEqual(st.position, expectedPos, 'rotor interpolation untouched while AI pending');
    assert.equal(backend.calls.generate.length, 1, 'no per-heartbeat/per-step request flood');
    await tick(sim, timers, 4); // progress 50
    st = sim.getState();
    assert.equal(st.progress, 50); assert.equal(st.battery, 95);
    assert.equal(backend.calls.generate.length, 1, 'single-flight: milestone queued behind running request, not run in parallel');
    // First request was issued at progress 0 (rule would not yet confirm). A late model claim
    // of confirmed cannot upgrade low evidence; it must degrade to deterministic continuation.
    backend.pending[0].resolve({ rawText: searchOk() });
    await waitFor(() => backend.calls.generate.length === 2, 1200, 'pending milestone dispatched after first completes');
    await flush(20);
    st = sim.getState();
    // The progress-0 request is superseded by the newer pending milestone while it was
    // running: its late "confirmed" answer is discarded, never published as ready.
    assert.ok(st.advisor.phase === 'thinking' || st.advisor.phase === 'loading', 'still evaluating newer request, got ' + st.advisor.phase);
    assert.equal(st.advisor.decision, ''); assert.equal(st.advisor.ruleOutcome, ''); assert.equal(st.advisor.rawOutput, '', 'superseded raw answer is not exposed');
    assert.equal(st.advisor.requestId, backend.calls.generate[1].requestId, 'display already bound to newer request');
    const gate1 = backend.calls.generate[1];
    assert.equal(gate1.role, 'search'); assert.notEqual(gate1.requestId, gate0.requestId);
    assert.ok(gate1.userPrompt.includes('"progress": 50'), 'milestone carries the live simulated progress 50');
    // The p50 candidate genuinely meets the rule gate; a schema-valid model answer is now trusted.
    backend.pending[1].resolve({ rawText: searchOk() });
    await waitFor(() => sim.getState().advisor.mode === 'local_llm' && sim.getState().advisor.phase === 'ready', 1400, 'search ready');
    st = sim.getState();
    assert.equal(st.advisor.decision, 'confirmed'); assert.equal(st.advisor.ruleOutcome, 'confirmed');
    assert.equal(st.advisor.rawOutput, searchOk()); assert.equal(st.advisor.requestId, gate1.requestId);
    assert.equal(st.advisor.conflict, false); assert.equal(st.advisor.modeLabel, '本地模型'); assert.equal(st.advisor.modelLabel, 'qwen-test-local');
    assert.equal(st.advisor.promptVersion, 'search-v1'); assert.equal(st.advisor.auditCount, 2);
    // Remaining steps: no extra AI requests; legacy event and result values/timings intact.
    await tick(sim, timers, 5); // 50→100
    st = sim.getState();
    assert.equal(st.status, 'completed'); assert.equal(st.progress, 100); assert.equal(st.battery, 90);
    assert.equal(st.lastResultText, DS.roleCompletionMessage('search'));
    assert.deepEqual(st.position, { x: 25, y: 40 });
    assert.equal(backend.calls.generate.length, 2, 'no more AI requests after the key milestone');
    const pf = socket.sentBy('sendPersonFound');
    assert.equal(pf.length, 1, 'person_found emitted exactly once');
    assert.deepEqual(stripTs(pf[0]), stripTs(DS.evaluateRoleEvent('drone_01', 'search', 'm-search', 60, false, 0).personFound));
    assert.ok(Number.isFinite(pf[0].timestamp) && pf[0].timestamp > 0, 'event timestamp is a real clock value');
    assert.equal(pf[0].position.x, 30); assert.equal(pf[0].position.y, 45); assert.equal(pf[0].peopleCount, 1); assert.equal(pf[0].confidence, 0.91);
    const tr = socket.sentBy('sendTaskResult');
    assert.equal(tr.length, 1); assert.equal(tr[0].result, 'completed'); assert.equal(tr[0].message, DS.roleCompletionMessage('search'));
    assert.equal(tr[0].nodeId, 'drone_01'); assert.equal(tr[0].missionId, 'm-search'); assert.equal(tr[0].taskId, 't-search');
    assert.ok(!JSON.stringify(tr[0]).includes('多帧模拟候选达到门槛'), 'model wording never enters task_result');
    assert.equal(st.advisor.mode, 'local_llm'); assert.equal(st.advisor.decision, 'confirmed', 'completed task keeps its last valid advice display');
    const allowed = new Set(['connect', 'sendPersonFound', 'sendTaskResult', 'sendStatus']);
    assert.ok(socket.calls.every((c) => allowed.has(c.m)), 'only legacy protocol calls: ' + socket.calls.map((c) => c.m).join(','));
    assert.ok(states.length > 5); // notifications still flowing; AI did not freeze the simulator loop
    sim.dispose();
  } finally { timers.restore(); }
});

test('I2 scout: no fire request before evidence threshold; high-risk advice ready; fixed fire_detected/task_result preserved', async () => {
  const timers = installFakeIntervals();
  try {
    const backend = deferredBackend();
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'fire-v1' }));
    const { sim, socket } = makeSim('scout', adv);
    assert.equal(sim.getState().config.role, 'scout');
    sim.startTask(cmd('scout', 'm-fire', 't-fire'));
    await tick(sim, timers, 4); // 40%
    assert.equal(sim.getState().progress, 40);
    assert.equal(backend.calls.generate.length, 0, 'no fire-model request before simulated evidence is meaningful');
    assert.equal(sim.getState().advisor.phase, 'idle');
    await tick(sim, timers, 1); // 50%
    assert.equal(sim.getState().progress, 50);
    assert.equal(backend.calls.generate.length, 1, 'fire evaluation requested at the rule assessment point');
    const gate = backend.calls.generate[0];
    assert.equal(gate.role, 'scout'); assert.equal(gate.promptVersion, 'fire-v1'); assert.ok(gate.userPrompt.includes('模拟火情侦察观测') || gate.userPrompt.includes('烟热'));
    assert.ok(gate.userPrompt.includes('"smokeScore": 0.82')); assert.ok(gate.userPrompt.includes('"simulated": true'));
    backend.pending[0].resolve({ rawText: fireOk() });
    await waitFor(() => sim.getState().advisor.mode === 'local_llm' && sim.getState().advisor.phase === 'ready', 1400, 'fire ready');
    let st = sim.getState();
    assert.equal(st.advisor.decision, 'report_fire'); assert.equal(st.advisor.ruleOutcome, 'report_fire');
    assert.equal(st.advisor.conflict, false); assert.equal(st.advisor.rawOutput, fireOk());
    assert.equal(st.advisor.promptVersion, 'fire-v1'); assert.equal(st.status, 'executing'); assert.equal(st.advisor.phase, 'ready');
    await tick(sim, timers, 5);
    st = sim.getState();
    assert.equal(st.status, 'completed'); assert.equal(st.progress, 100); assert.equal(st.battery, 90);
    assert.equal(backend.calls.generate.length, 1, 'one request per fire mission, not every step');
    const fd = socket.sentBy('sendFireDetected');
    assert.equal(fd.length, 1);
    assert.deepEqual(stripTs(fd[0]), stripTs(DS.evaluateRoleEvent('drone_02', 'scout', 'm-fire', 50, false, 0).fireDetected));
    assert.ok(Number.isFinite(fd[0].timestamp) && fd[0].timestamp > 0);
    assert.equal(fd[0].radius, 14); assert.equal(fd[0].severity, 'high'); assert.deepEqual(fd[0].position, { x: 75, y: 68 });
    const tr = socket.sentBy('sendTaskResult');
    assert.equal(tr.length, 1); assert.equal(tr[0].result, 'completed'); assert.equal(tr[0].nodeId, 'drone_02');
    assert.equal(tr[0].message, DS.roleCompletionMessage('scout'));
    assert.equal(st.advisor.mode, 'local_llm'); assert.equal(st.advisor.decision, 'report_fire');
    sim.dispose();
  } finally { timers.restore(); }
});

test('I3 transport: delivery_order at start, rule-checked proceed, delivery_result only after 100%; advisory wording never changes task_result', async () => {
  const timers = installFakeIntervals();
  try {
    const backend = deferredBackend();
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'delivery-v1' }));
    const { sim, socket } = makeSim('transport', adv);
    sim.startTask(cmd('transport', 'm-deliver', 't-deliver'));
    await flush();
    assert.equal(backend.calls.generate.length, 1);
    const gate0 = backend.calls.generate[0];
    assert.equal(gate0.role, 'transport'); assert.equal(gate0.promptVersion, 'delivery-v1');
    assert.ok(gate0.userPrompt.includes('模拟物资投送订单'));
    assert.ok(gate0.userPrompt.includes('"simulated": true'));
    assert.ok(gate0.systemPrompt.includes('不改变库存'));
    backend.pending[0].resolve({ rawText: transOk() });
    await waitFor(() => sim.getState().advisor.mode === 'local_llm' && sim.getState().advisor.phase === 'ready', 1400, 'transport order ready');
    let st = sim.getState();
    assert.equal(st.advisor.decision, 'proceed'); assert.equal(st.advisor.ruleOutcome, 'proceed');
    assert.equal(st.advisor.rawOutput, transOk()); assert.equal(st.advisor.conflict, false);
    assert.equal(st.status, 'executing'); assert.equal(st.progress, 0, 'AI advice did not advance/replace the task state machine');
    await tick(sim, timers, 9);
    assert.equal(sim.getState().progress, 90); assert.equal(sim.getState().status, 'executing');
    assert.equal(socket.sentBy('sendTaskResult').length, 0, 'no completion claimed before rules reach 100%');
    assert.equal(backend.calls.generate.length, 1);
    await tick(sim, timers, 1);
    await flush();
    st = sim.getState();
    assert.equal(st.status, 'completed'); assert.equal(st.progress, 100); assert.equal(st.battery, 90);
    assert.deepEqual(st.position, { x: 30, y: 45 });
    assert.equal(backend.calls.generate.length, 2, 'delivery_result summary requested at official PC completion');
    const gate1 = backend.calls.generate[1];
    assert.equal(gate1.role, 'transport'); assert.equal(gate1.promptVersion, 'delivery-v1');
    assert.ok(gate1.userPrompt.includes('"progress": 100')); assert.ok(gate1.userPrompt.includes('"trigger": "delivery_result"'));
    assert.notEqual(gate1.requestId, gate0.requestId, 'completion request is a distinct request id');
    assert.ok(!gate1.systemPrompt.includes('不改变库存') || gate1.systemPrompt.includes('摘要'), 'completion uses the summary prompt');
    assert.ok(gate1.systemPrompt.includes('摘要助手'));
    // Deterministic completion frame is sent by the existing simulator before any AI result.
    const tr = socket.sentBy('sendTaskResult');
    assert.equal(tr.length, 1, 'exactly one task_result, sent by the rule state machine');
    assert.equal(st.status, 'completed');
    assert.equal(tr[0].result, 'completed'); assert.equal(tr[0].nodeId, 'drone_03');
    assert.equal(tr[0].message, DS.roleCompletionMessage('transport'));
    assert.ok(!JSON.stringify(tr[0]).includes('按规则核对模拟库存'), 'order advice wording never leaks into task_result');
    const callsBeforeAiResult = socket.calls.length;
    backend.pending[1].resolve({ rawText: resultOk() });
    await waitFor(() => sim.getState().advisor.mode === 'local_llm' && sim.getState().advisor.decision === 'report_success', 1400, 'delivery_result ready');
    st = sim.getState();
    assert.equal(st.advisor.ruleOutcome, 'report_success'); assert.equal(st.advisor.phase, 'ready');
    assert.equal(st.advisor.rawOutput, resultOk()); assert.equal(st.advisor.conflict, false);
    assert.equal(st.advisor.requestId, gate1.requestId); assert.equal(st.advisor.promptVersion, 'delivery-v1');
    assert.ok(st.advisor.auditCount >= 2);
    assert.equal(socket.calls.length, callsBeforeAiResult, 'AI completion summary causes no extra protocol traffic');
    assert.equal(socket.sentBy('sendFireDetected').length + socket.sentBy('sendPersonFound').length + socket.sentBy('sendRelayReady').length, 0);
    assert.equal(st.lastResultText, DS.roleCompletionMessage('transport'));
    sim.dispose();
  } finally { timers.restore(); }
});

test('I4 fixed-wing 04/05: no AI request/load ever; simulated orbit/cruise telemetry bounded, non-hover, legacy events/timings preserved', async () => {
  for (const role of ['relay', 'coordinate']) {
    const timers = installFakeIntervals();
    try {
      const backend = deferredBackend();
      const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'search-v1' }));
      const { sim, socket } = makeSim(role, adv);
      await flush();
      let st = sim.getState();
      assert.equal(st.config.role, role);
      assert.equal(st.advisor.applicable, false, role + ' AI not applicable');
      assert.equal(st.advisor.phase, 'not_applicable');
      assert.equal(st.advisor.mode, 'none'); assert.equal(st.advisor.rawOutput, '');
      assert.equal(st.advisor.modelLabel, '本地模型未配置');
      assert.equal(st.advisor.statusLabel, '本角色不加载模型');
      sim.startTask(cmd(role, 'm-' + role, 't-' + role));
      await flush(12);
      st = sim.getState();
      assert.equal(st.status, 'executing'); assert.equal(st.advisor.phase, 'not_applicable');
      assert.equal(backend.calls.load.length, 0, role + ': no model load'); assert.equal(backend.calls.generate.length, 0, role + ': no generation');
      const samples = [{ progress: st.progress, status: st.status, ...st.position }];
      for (let i = 1; i <= 10; i++) {
        await tick(sim, timers, 1);
        st = sim.getState();
        samples.push({ progress: st.progress, status: st.status, x: st.position.x, y: st.position.y });
        assert.ok(Number.isFinite(st.position.x) && Number.isFinite(st.position.y));
        assert.ok(st.position.x >= 0 && st.position.x <= 100 && st.position.y >= 0 && st.position.y <= 100, role + ' position inside map at step ' + i + ': ' + JSON.stringify(st.position));
        assert.equal(st.progress, i * 10); assert.equal(st.battery, 100 - i);
        assert.equal(st.advisor.phase, 'not_applicable'); assert.equal(st.advisor.applicable, false);
      }
      assert.equal(st.status, 'completed'); assert.equal(st.progress, 100); assert.equal(st.battery, 90);
      assert.equal(backend.calls.load.length, 0); assert.equal(backend.calls.generate.length, 0, 'fixed-wing never uses local model through entire mission');
      const target = cmd(role, 'm-' + role, 't-' + role).targetPosition;
      const base = { x: 12, y: 82 };
      // Orbit/cruise is not the rotor straight-line interpolation: at least one executing
      // sample is visibly off the baseline chord and the final samples keep moving.
      const straight = (p) => DS.interpolatePosition(base, target, p);
      let maxDeviation = 0;
      for (const s of samples) {
        if (s.status !== 'executing') { continue; }
        const lin = straight(s.progress);
        maxDeviation = Math.max(maxDeviation, Math.hypot(s.x - lin.x, s.y - lin.y));
      }
      assert.ok(maxDeviation > 0.5, role + ' trajectory deviates from straight line, max deviation=' + maxDeviation);
      const tail = samples.slice(-3).map((s) => s.x.toFixed(2) + ',' + s.y.toFixed(2));
      assert.ok(new Set(tail).size >= 2, role + ' keeps moving at end instead of hovering at target: ' + tail.join(' | '));
      assert.ok(tail.every((p) => p !== target.x.toFixed(2) + ',' + target.y.toFixed(2)), role + ' completed point is not the rotor hover target');
      // Pure view at completion agrees with the position that the simulator published.
      const view = FM.describeFlight(role, 'completed', 100, { ...st.position }, { ...st.targetPosition });
      assert.deepEqual(view.position, st.position);
      assert.equal(view.airframeKind, 'fixed_wing');
      if (role === 'relay') { assert.ok(view.flightLabel.includes('值守')); assert.equal(view.motionPattern, 'orbit'); }
      else { assert.ok(view.flightLabel.includes('汇总')); assert.equal(view.motionPattern, 'cruise'); }
      // Legacy protocol: only the role's old deterministic event/result, at old thresholds.
      const rr = socket.sentBy('sendRelayReady');
      if (role === 'relay') {
        assert.equal(rr.length, 1); assert.deepEqual(stripTs(rr[0]), stripTs(DS.evaluateRoleEvent('drone_04', 'relay', 'm-relay', 70, false, 0).relayReady));
    assert.ok(Number.isFinite(rr[0].timestamp) && rr[0].timestamp > 0);
        assert.equal(st.signalQuality, 'strong');
      } else {
        assert.equal(rr.length, 0); assert.equal(socket.sentBy('sendPersonFound').length + socket.sentBy('sendFireDetected').length, 0);
      }
      const tr = socket.sentBy('sendTaskResult');
      assert.equal(tr.length, 1); assert.equal(tr[0].result, 'completed'); assert.equal(tr[0].nodeId, 'drone_0' + ({ relay: 4, coordinate: 5 }[role])); assert.equal(tr[0].message, DS.roleCompletionMessage(role));
      const allowed = new Set(['disconnect', 'connect', 'sendRelayReady', 'sendTaskResult', 'sendStatus']);
      assert.ok(socket.calls.every((c) => allowed.has(c.m)), 'legacy frames only: ' + socket.calls.map((c) => c.m).join(','));
      // Reset returns to base, keeps fixed-wing role and never marks AI applicable.
      sim.resetToBase('verifier reset', 'mission_idle');
      st = sim.getState();
      assert.equal(st.status, 'idle'); assert.equal(st.progress, 0); assert.equal(st.battery, 100);
      assert.deepEqual(st.position, { x: 12, y: 82 });
      assert.equal(st.advisor.phase, 'not_applicable'); assert.equal(st.advisor.applicable, false);
      assert.equal(backend.calls.load.length, 0); assert.equal(backend.calls.generate.length, 0);
      sim.dispose();
    } finally { timers.restore(); }
  }
});

test('I5 reset cancels in-flight + pending AI; late result cannot reappear; next mission gets fresh request and honest ready result', async () => {
  const timers = installFakeIntervals();
  try {
    const backend = deferredBackend();
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'search-v1' }));
    const { sim } = makeSim('search', adv);
    sim.startTask(cmd('search', 'm-reset-old', 't-old'));
    await flush();
    assert.equal(backend.calls.generate.length, 1);
    const oldReqId = backend.pending[0].req.requestId;
    await tick(sim, timers, 5); // progress 50, milestone queued as pending
    assert.equal(sim.getState().progress, 50);
    assert.equal(backend.calls.generate.length, 1);
    sim.resetToBase('verifier reset while AI busy', 'mission_idle');
    let st = sim.getState();
    assert.equal(st.status, 'idle'); assert.equal(st.progress, 0); assert.equal(st.battery, 100);
    assert.deepEqual(st.position, { x: 12, y: 82 }); assert.equal(st.taskId, ''); assert.equal(st.missionId, 'mission_idle');
    assert.equal(st.advisor.applicable, true); assert.equal(st.advisor.phase, 'idle');
    assert.equal(st.advisor.statusLabel, '等待研判'); assert.equal(st.advisor.mode, 'none');
    assert.equal(st.advisor.decision, ''); assert.equal(st.advisor.rawOutput, ''); assert.equal(st.advisor.requestId, '');
    assert.ok(backend.calls.cancel.includes(oldReqId), 'running request cancelled on reset');
    // Late resolution of the old request, and the formerly queued milestone, must both be dead.
    backend.pending[0].resolve({ rawText: searchOk() });
    await flush(15);
    st = sim.getState();
    assert.equal(st.advisor.phase, 'idle'); assert.equal(st.advisor.mode, 'none'); assert.equal(st.advisor.decision, ''); assert.equal(st.advisor.rawOutput, '');
    assert.equal(backend.calls.generate.length, 1, 'pending milestone from old mission was dropped and never dispatched');
    // A new mission works from idle, with a fresh request id and fresh prompt payload.
    sim.startTask(cmd('search', 'm-reset-new', 't-new'));
    await flush();
    assert.equal(backend.calls.generate.length, 2);
    const newReq0 = backend.calls.generate[1];
    assert.notEqual(newReq0.requestId, oldReqId); assert.ok(newReq0.userPrompt.includes('m-reset-new'));
    await tick(sim, timers, 5); // fresh p50 pending
    backend.pending[1].resolve({ rawText: searchOk() }); // was issued at progress 0 → rule fallback
    await waitFor(() => backend.calls.generate.length === 3, 1200, 'new mission milestone reaches backend');
    await flush();
    st = sim.getState();
    // The fresh mission's progress-0 answer arrived after a newer milestone was queued:
    // it is discarded while the newer request is evaluated, rather than publishing a stale decision.
    assert.equal(st.missionId, 'm-reset-new');
    assert.ok(st.advisor.phase === 'thinking' || st.advisor.phase === 'loading', 'newer request now running, got ' + st.advisor.phase);
    assert.equal(st.advisor.rawOutput, ''); assert.equal(st.advisor.decision, ''); assert.equal(st.advisor.ruleOutcome, '');
    assert.equal(st.advisor.requestId, backend.calls.generate[2].requestId);
    backend.pending[2].resolve({ rawText: searchOk() });
    await waitFor(() => sim.getState().advisor.mode === 'local_llm' && sim.getState().advisor.phase === 'ready', 1400, 'new mission ready');
    st = sim.getState();
    assert.equal(st.advisor.requestId, backend.pending[2].req.requestId);
    assert.notEqual(st.advisor.requestId, oldReqId);
    assert.equal(st.advisor.decision, 'confirmed'); assert.equal(st.advisor.rawOutput, searchOk());
    assert.equal(st.missionId, 'm-reset-new'); assert.equal(st.taskId, 't-new');
    sim.dispose();
  } finally { timers.restore(); }
});

test('I6 role switch search→relay cancels old AI and blocks late output; relay→search comes back clean, new work succeeds', async () => {
  const timers = installFakeIntervals();
  try {
    const backend = deferredBackend();
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'search-v1' }));
    const { sim } = makeSim('search', adv);
    sim.startTask(cmd('search', 'm-old-role', 't-old-role'));
    await flush();
    assert.equal(backend.calls.generate.length, 1);
    const oldReqId = backend.pending[0].req.requestId;
    sim.selectRole('drone_04'); // relay
    await flush(12);
    let st = sim.getState();
    assert.equal(st.config.role, 'relay'); assert.equal(st.status, 'idle'); assert.equal(st.progress, 0);
    assert.equal(st.advisor.applicable, false); assert.equal(st.advisor.phase, 'not_applicable'); assert.equal(st.advisor.role, 'relay');
    assert.equal(st.advisor.mode, 'none'); assert.equal(st.advisor.rawOutput, '');
    assert.equal(st.advisor.statusLabel, '本角色不加载模型');
    assert.ok(backend.calls.cancel.includes(oldReqId), 'old search request cancelled by role switch');
    backend.pending[0].resolve({ rawText: searchOk() });
    await flush(15);
    st = sim.getState();
    assert.equal(st.advisor.phase, 'not_applicable'); assert.equal(st.advisor.applicable, false); assert.equal(st.advisor.rawOutput, ''); assert.equal(st.advisor.decision, '');
    assert.equal(backend.calls.generate.length, 1, 'stale search result did not publish and did not trigger relay work');
    sim.selectRole('drone_01'); // back to search
    await flush(12);
    st = sim.getState();
    assert.equal(st.config.role, 'search'); assert.equal(st.status, 'idle');
    assert.equal(st.advisor.applicable, true); assert.equal(st.advisor.phase, 'idle'); assert.equal(st.advisor.mode, 'none');
    assert.equal(st.advisor.statusLabel, '等待研判'); assert.equal(st.advisor.rawOutput, '');
    sim.startTask(cmd('search', 'm-new-role', 't-new-role'));
    await flush();
    assert.equal(backend.calls.generate.length, 2);
    assert.notEqual(backend.calls.generate[1].requestId, oldReqId);
    assert.ok(backend.calls.generate[1].userPrompt.includes('m-new-role'));
    await tick(sim, timers, 5);
    backend.pending[1].resolve({ rawText: searchOk() });
    await waitFor(() => backend.calls.generate.length === 3, 1200, 'new search milestone after role round-trip');
    await flush();
    backend.pending[2].resolve({ rawText: searchOk() });
    await waitFor(() => sim.getState().advisor.mode === 'local_llm' && sim.getState().advisor.phase === 'ready', 1400, 'new role task ready');
    st = sim.getState();
    assert.equal(st.advisor.requestId, backend.pending[2].req.requestId); assert.notEqual(st.advisor.requestId, oldReqId);
    assert.equal(st.advisor.decision, 'confirmed'); assert.equal(st.missionId, 'm-new-role');
    sim.dispose();
  } finally { timers.restore(); }
});

test('I7 dispose cancels pending AI; late output never mutates the dead terminal state or drives timers', async () => {
  const timers = installFakeIntervals();
  try {
    const backend = deferredBackend();
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'search-v1' }));
    const { sim } = makeSim('search', adv);
    sim.startTask(cmd('search', 'm-dispose', 't-dispose'));
    await flush();
    assert.equal(backend.calls.generate.length, 1);
    const oldReqId = backend.pending[0].req.requestId;
    sim.dispose();
    let st = sim.getState();
    assert.equal(st.advisor.phase, 'idle'); assert.equal(st.advisor.mode, 'none'); assert.equal(st.advisor.rawOutput, '');
    assert.ok(backend.calls.cancel.includes(oldReqId), 'dispose cancelled the in-flight AI request');
    backend.pending[0].resolve({ rawText: searchOk() });
    await flush(15);
    st = sim.getState();
    assert.equal(st.advisor.phase, 'idle'); assert.equal(st.advisor.mode, 'none'); assert.equal(st.advisor.decision, ''); assert.equal(st.advisor.rawOutput, '');
    assert.equal(backend.calls.generate.length, 1);
    const progressBefore = st.progress;
    await tick(sim, timers, 3);
    assert.equal(sim.getState().progress, progressBefore, 'no step timer remains after dispose');
  } finally { timers.restore(); }
});

test('I8 short injected timeout: honest rule fallback surfaces; simulator step timer keeps running', async () => {
  const timers = installFakeIntervals();
  try {
    const backend = deferredBackend();
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'search-v1' }), 40);
    assert.equal(adv.getTimeoutMs(), 40);
    const { sim } = makeSim('search', adv);
    sim.startTask(cmd('search', 'm-timeout', 't-timeout'));
    await flush();
    assert.equal(backend.calls.generate.length, 1);
    const reqId = backend.pending[0].req.requestId;
    await waitFor(() => sim.getState().advisor.phase === 'rule_fallback', 1500, 'timeout fallback in terminal state');
    let st = sim.getState();
    assert.equal(st.advisor.mode, 'rule_fallback'); assert.equal(st.advisor.modeLabel, '规则兜底（非模型输出）');
    assert.equal(st.advisor.rawOutput, ''); assert.equal(st.advisor.conflict, false);
    assert.ok(/超时|timeout/i.test(st.advisor.fallbackReason), 'timeout reason visible: ' + st.advisor.fallbackReason);
    assert.ok(backend.calls.cancel.includes(reqId), 'timeout cancels backend request');
    assert.equal(st.advisor.ruleOutcome, 'continue_search'); assert.notEqual(st.advisor.decision, 'confirmed');
    assert.equal(st.status, 'executing'); assert.equal(st.progress, 0);
    await tick(sim, timers, 1);
    st = sim.getState();
    assert.equal(st.progress, 10); assert.equal(st.battery, 99); assert.equal(st.status, 'executing');
    assert.equal(st.advisor.mode, 'rule_fallback');
    sim.dispose();
  } finally { timers.restore(); }
});

test('I9 synchronous backend throw is contained: rule fallback, no throw into startTask, progress unaffected', async () => {
  const timers = installFakeIntervals();
  try {
    const backend = makeBackend({ generateImpl: () => { throw new Error('verifier injected sync boom'); } });
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'search-v1' }));
    const { sim } = makeSim('search', adv);
    assert.doesNotThrow(() => sim.startTask(cmd('search', 'm-throw', 't-throw')));
    await flush(15);
    let st = sim.getState();
    assert.equal(st.status, 'executing'); assert.equal(st.progress, 0);
    assert.equal(st.advisor.phase, 'rule_fallback'); assert.equal(st.advisor.mode, 'rule_fallback');
    assert.equal(st.advisor.modeLabel, '规则兜底（非模型输出）'); assert.equal(st.advisor.rawOutput, '');
    assert.ok(st.advisor.fallbackReason.length > 0, 'fallback reason present');
    assert.equal(st.advisor.decision, 'continue_search');
    await tick(sim, timers, 3);
    st = sim.getState();
    assert.equal(st.progress, 30); assert.equal(st.battery, 97); assert.equal(st.advisor.mode, 'rule_fallback');
    sim.dispose();
  } finally { timers.restore(); }
});

test('I10 transport Want completion stays local until one PC claim: no delivery_result invented, then exactly one official claim request', async () => {
  const timers = installFakeIntervals();
  try {
    const backend = deferredBackend();
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'delivery-v1' }));
    const { sim, socket, relay } = makeSim('transport', adv);
    const card = { handoffType: 'PERSON_RESCUE_CARD', fromNodeId: 'drone_01', toNodeId: 'drone_03', zone: 'A', position: { x: 30, y: 45 }, peopleCount: 1, note: 'verifier simulated Want card', timestamp: 1000 };
    relay.emitCard(card);
    await flush();
    let st = sim.getState();
    assert.equal(st.status, 'executing'); assert.ok(st.taskId.startsWith('want_'), 'Want task identity: ' + st.taskId);
    assert.equal(backend.calls.generate.length, 1);
    assert.ok(backend.calls.generate[0].userPrompt.includes('"trigger": "delivery_order"'));
    backend.pending[0].resolve({ rawText: transOk() });
    await waitFor(() => sim.getState().advisor.mode === 'local_llm' && sim.getState().advisor.phase === 'ready', 1400, 'Want order advice ready');
    await tick(sim, timers, 10);
    await flush(12);
    st = sim.getState();
    assert.equal(st.status, 'completed'); assert.equal(st.progress, 100); assert.equal(st.battery, 90);
    assert.deepEqual(st.position, { x: 30, y: 45 });
    assert.equal(st.lastResultText, DS.roleCompletionMessage('transport'));
    assert.equal(backend.calls.generate.length, 1, 'Want completion must not fabricate a delivery_result model request');
    assert.equal(backend.calls.generate.some((r) => r.userPrompt.includes('"trigger": "delivery_result"')), false);
    assert.equal(socket.sentBy('sendTaskResult').length, 0, 'Want completion is local-only, no official task_result');
    const auditBeforeClaim = adv.getAuditEntries().length;
    const official = cmd('transport', 'm-official-claim', 't-official-claim');
    sim.startTask(official);
    await flush(15);
    st = sim.getState();
    assert.equal(st.status, 'completed'); assert.equal(st.progress, 100, 'claim reuses completed result, does not restart flight');
    assert.equal(st.taskId, 't-official-claim'); assert.equal(st.missionId, 'm-official-claim');
    assert.equal(socket.sentBy('sendTaskResult').length, 1, 'PC claim reports exactly one official task_result');
    const tr = socket.sentBy('sendTaskResult')[0];
    assert.equal(tr.result, 'completed'); assert.equal(tr.nodeId, 'drone_03'); assert.equal(tr.taskId, 't-official-claim');
    assert.equal(tr.message, DS.roleCompletionMessage('transport'));
    assert.equal(backend.calls.generate.length, 2, 'PC claim starts one delivery_result request after reset');
    const gate = backend.calls.generate[1];
    assert.ok(gate.userPrompt.includes('"trigger": "delivery_result"'));
    assert.ok(gate.userPrompt.includes('"progress": 100'));
    assert.equal(adv.getAuditEntries().length, auditBeforeClaim, 'prior audit entry survives claim reset while new request is in flight');
    assert.equal(backend.calls.generate.length, 2);
    const callsBeforeAiSummary = socket.calls.length;
    backend.pending[1].resolve({ rawText: resultOk() });
    await waitFor(() => sim.getState().advisor.mode === 'local_llm' && sim.getState().advisor.decision === 'report_success', 1400, 'claimed official completion summary ready');
    st = sim.getState();
    assert.equal(st.advisor.phase, 'ready'); assert.equal(st.lastResultText, DS.roleCompletionMessage('transport'));
    assert.ok(adv.getAuditEntries().length > auditBeforeClaim, 'audit history retained and grows across claim; count=' + adv.getAuditEntries().length);
    assert.equal(socket.sentBy('sendTaskResult').length, 1);
    assert.equal(socket.calls.length, callsBeforeAiSummary, 'AI completion summary produces no extra protocol traffic');
    sim.startTask(official); await flush(8);
    assert.equal(socket.sentBy('sendTaskResult').length, 1, 'duplicate PC command does not send a second task_result');
    assert.equal(backend.calls.generate.length, 2, 'duplicate PC command does not start another model request');
    sim.dispose();
  } finally { timers.restore(); }
});
