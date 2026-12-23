// v0.3.0 LocalAdvisorBootstrap tests: real spec/hash, feature switch, strictly 03-only Qwen
// scope (01/02 never get a Qwen backend and never hit C 19092), prewarm, and the existing
// RoleAdvisor 2500ms/strict-policy/rule-fallback boundaries remain intact.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadShadow, sleep, deferred, waitFor, fakeTransport, jsonResponse, qwenSpec, healthOk, askOk
} from './helpers.mjs';

const B = await loadShadow('model/ai/LocalAdvisorBootstrap.ts');
const Q = await loadShadow('model/ai/QwenLocalModelBackend.ts');
const RT = await loadShadow('model/ai/LocalModelRuntime.ts');
const RA = await loadShadow('model/ai/RoleAdvisor.ts');
const { RoleAdvisor } = RA;

const searchInput = (over = {}) => ({
  role: 'search', missionId: 'm1', taskId: 't1', trigger: 'search_candidate',
  progress: 50, battery: 100, position: { x: 12, y: 82 }, targetPosition: { x: 25, y: 40 }, ...over
});
const scoutInput = (over = {}) => ({
  role: 'scout', missionId: 'm1', taskId: 't1', trigger: 'fire_observation',
  progress: 50, battery: 100, position: { x: 12, y: 82 }, targetPosition: { x: 75, y: 68 }, ...over
});
const transportInput = (over = {}) => ({
  role: 'transport', missionId: 'm1', taskId: 't1', trigger: 'delivery_order',
  progress: 50, battery: 100, position: { x: 12, y: 82 }, targetPosition: { x: 30, y: 45 }, ...over
});

function qwenTransport(askHandler) {
  return fakeTransport((req) => {
    if (req.method === 'GET' && req.url.endsWith('/health')) {
      return jsonResponse(healthOk(Q));
    }
    if (req.method === 'POST' && req.url.endsWith('/api/ask')) {
      return askHandler(req);
    }
    return jsonResponse({ ok: false, error: 'not found' }, 404);
  });
}

const isTerminal = (v) => ['ready', 'rule_fallback'].includes(v.phase);

test('B0: real Qwen spec is complete, valid for LocalModelRuntime, and freshly cloned each call', () => {
  const spec = B.createLocalQwenModelSpec();
  assert.equal(spec.format, 'gguf');
  assert.equal(spec.modelId, 'Qwen3-0.6B-Q8_0.gguf');
  assert.equal(spec.modelId, Q.QWEN_ANSWER_MODEL);
  assert.equal(spec.modelId, Q.QWEN_HEALTH_MODEL_FILE);
  assert.equal(spec.modelVersion, Q.QWEN_SPEC_MODEL_VERSION);
  assert.equal(spec.quantization, 'Q8_0');
  assert.equal(spec.path, '/data/local/tmp/llama_model/Qwen3-0.6B-Q8_0.gguf');
  assert.equal(spec.expectedSha256, '9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031');
  assert.equal(spec.expectedSha256.length, 64);
  assert.equal(spec.threads, 2);
  assert.equal(spec.contextSize, 4096, 'C server llama-completion -c 4096');
  assert.equal(spec.maxOutputTokens, 256);
  assert.equal(typeof spec.promptVersion, 'string');
  assert.deepEqual(RT.validateLocalModelSpec(spec), []);
  spec.threads = 99;
  assert.equal(B.createLocalQwenModelSpec().threads, 2);
  assert.equal(B.LOCAL_MODELS_ENABLED, true, 'feature switch default on; load still gates by role + /health');
  assert.equal(B.LOCAL_QWEN_CONTEXT_SIZE, 4096);
  assert.equal(B.LOCAL_QWEN_ALLOWED_ROLE, 'transport');
  assert.equal(B.isQwenAllowedRole('transport'), true);
  for (const role of ['search', 'scout', 'relay', 'coordinate']) {
    assert.equal(B.isQwenAllowedRole(role), false, role);
  }
  assert.equal(RA.DEFAULT_ADVISOR_TIMEOUT_MS, 2500, 'v0.2 2500ms timeout must not be raised');
});

test('B1: feature switch off / no transport leaves v0.2 Reserved backend + empty spec (honest rule fallback)', () => {
  const t = qwenTransport(() => jsonResponse(askOk(Q, 'x')));
  const adv = new RoleAdvisor();
  assert.equal(adv.getRuntime().isReservedBackend(), true);
  assert.equal(B.installLocalAdvisor(adv, 'transport', { enabled: false, transport: t }), false);
  assert.equal(adv.getRuntime().isReservedBackend(), true);
  assert.equal(adv.getRuntime().getSpec().modelId, '');
  assert.equal(B.installLocalAdvisor(adv, 'transport', { enabled: true }), false, 'missing transport -> not installed');
  assert.equal(adv.getRuntime().isReservedBackend(), true);
  assert.equal(B.installLocalAdvisor(adv, 'transport'), false);
  assert.equal(B.installLocalAdvisor(undefined, 'transport'), false);
  // Even with explicit enabled + transport, 01/02/04/05 are never injected.
  for (const role of ['search', 'scout', 'relay', 'coordinate']) {
    assert.equal(B.installLocalAdvisor(adv, role, { enabled: true, transport: t }), false, role);
    assert.equal(adv.getRuntime().isReservedBackend(), true, role);
  }
  assert.equal(t.calls.length, 0);
});

test('B2: only 03 transport is injected+prewarmed; 01/02 use Reserved backend and send ZERO Qwen HTTP', async () => {
  {
    const t = qwenTransport(() => jsonResponse(askOk(Q, 'x')));
    const adv = new RoleAdvisor();
    assert.equal(B.installLocalAdvisor(adv, 'transport', { enabled: true, transport: t }), true);
    assert.equal(adv.getRuntime().isReservedBackend(), false);
    assert.equal(adv.getRuntime().getBackendId(), 'qwen3-0.6b-q8-cpu-http');
    assert.deepEqual(adv.getRuntime().getSpec(), B.createLocalQwenModelSpec());
    assert.equal(await B.prewarmLocalAdvisor(adv, 'transport'), true);
    assert.equal(adv.isModelLoaded(), true);
    assert.equal(t.calls.length, 1);
    assert.equal(t.calls[0].request.method, 'GET');
    assert.equal(t.calls[0].request.url, 'http://127.0.0.1:19092/health');
  }
  // Production fix: applyLocalAdvisorForRole('search'/'scout') restores Reserved before any request.
  for (const role of ['search', 'scout']) {
    const t = qwenTransport(() => jsonResponse(askOk(Q, 'SHOULD NOT')));
    const adv = new RoleAdvisor();
    assert.equal(B.applyLocalAdvisorForRole(adv, role, { enabled: true, transport: t }), false, role);
    assert.equal(adv.getRuntime().isReservedBackend(), true, role + ' must keep Reserved backend');
    assert.equal(adv.getRuntime().getSpec().modelId, '', role);
    assert.equal(await B.prewarmLocalAdvisor(adv, role), false, role + ' prewarm must be denied');
    adv.initializeRole(role);
    adv.request(role === 'search' ? searchInput() : scoutInput());
    await waitFor(() => adv.getDisplayState().phase === 'rule_fallback', 1200, role + ' rule fallback');
    assert.equal(adv.getDisplayState().mode, 'rule_fallback', role);
    assert.equal(t.calls.length, 0, role + ' must send ZERO Qwen HTTP (not even /health)');
  }
  // If prewarm failed (service down) for transport, load is not hijacked; later requests still fall back.
  const tDown = fakeTransport(() => jsonResponse({ ok: false, error: 'down' }, 500));
  const advDown = new RoleAdvisor();
  B.installLocalAdvisor(advDown, 'transport', { enabled: true, transport: tDown });
  assert.equal(await B.prewarmLocalAdvisor(advDown, 'transport'), false);
  assert.equal(advDown.isModelLoaded(), false);
  assert.equal(tDown.calls.length, 1);
});

test('B3: transport→search/scout switch restores Reserved; later requests never hit 19092; 04/05 always zero', async () => {
  const t = qwenTransport(() => jsonResponse(askOk(Q, 'SHOULD NOT')));
  const adv = new RoleAdvisor();
  assert.equal(B.applyLocalAdvisorForRole(adv, 'transport', { enabled: true, transport: t }), true);
  assert.equal(await B.prewarmLocalAdvisor(adv, 'transport'), true);
  assert.equal(adv.getRuntime().getBackendId(), 'qwen3-0.6b-q8-cpu-http');
  assert.equal(t.calls.length, 1);
  for (const role of ['search', 'scout']) {
    assert.equal(B.applyLocalAdvisorForRole(adv, role, { enabled: true, transport: t }), false, role);
    assert.equal(adv.getRuntime().isReservedBackend(), true, role + ' must restore Reserved backend');
    assert.equal(adv.getRuntime().getSpec().modelId, '', role);
    adv.initializeRole(role);
    adv.request(role === 'search' ? searchInput() : scoutInput());
    await waitFor(() => adv.getDisplayState().phase === 'rule_fallback', 1200, role + ' fallback');
    assert.equal(adv.getDisplayState().mode, 'rule_fallback', role);
    assert.equal(t.calls.length, 1, role + ' must not send Qwen HTTP after the transport switch');
  }
  // Re-enable transport and prove a stale transport-installed advisor still cannot call Qwen as 01/02:
  // the Qwen backend itself is also restricted to role==='transport'.
  assert.equal(B.applyLocalAdvisorForRole(adv, 'transport', { enabled: true, transport: t }), true);
  assert.equal(await B.prewarmLocalAdvisor(adv, 'transport'), true);
  assert.equal(t.calls.length, 2, 'health for the new transport backend');
  adv.initializeRole('search');
  adv.request(searchInput());
  await waitFor(() => isTerminal(adv.getDisplayState()), 1200, 'search with transport-installed backend');
  assert.equal(adv.getDisplayState().phase, 'rule_fallback', 'search must fall back; backend rejects role');
  assert.equal(adv.getDisplayState().mode, 'rule_fallback');
  assert.equal(t.calls.filter((c) => c.request.url.endsWith('/api/ask')).length, 0,
    'search must never POST /api/ask even if a transport-installed backend is present');

  for (const role of ['relay', 'coordinate']) {
    const t2 = qwenTransport(() => jsonResponse(askOk(Q, 'SHOULD NOT')));
    const adv2 = new RoleAdvisor();
    assert.equal(B.applyLocalAdvisorForRole(adv2, role, { enabled: true, transport: t2 }), false, role);
    assert.equal(adv2.getRuntime().isReservedBackend(), true, role);
    assert.equal(await B.prewarmLocalAdvisor(adv2, role), false, role);
    await assert.rejects(() => adv2.getRuntime().load(role), (e) => e.code === 'ROLE_NOT_AI_CAPABLE');
    adv2.initializeRole(role);
    adv2.request({ ...searchInput(), role, trigger: 'search_candidate' });
    await sleep(25);
    assert.equal(t2.calls.length, 0, role + ' must send ZERO Qwen HTTP');
    assert.equal(adv2.getDisplayState().applicable, false);
    assert.equal(adv2.getDisplayState().phase, 'not_applicable');
  }
});

test('B4: transport Qwen success flows through RoleAdvisor/AiPolicy unchanged into ready/local_llm', async () => {
  const askBodies = [];
  const t = qwenTransport((req) => {
    const body = JSON.parse(req.body);
    askBodies.push(body);
    const m = /"requestId":\s*"([^"]+)"/.exec(body.question);
    const rid = m ? m[1] : '';
    const raw = JSON.stringify({
      role: 'transport', mode: 'local_llm', requestId: rid, promptVersion: 'delivery-v1',
      schemaVersion: 'ai-advisor-v1', decision: 'proceed',
      summary: '本地Qwen顾问核对模拟投送清单', evidence: ['模拟库存：急救包、饮用水'], warnings: [],
      advice: { kitIds: ['first_aid', 'water', 'water'], totalWeightKg: 1.8 }
    });
    return jsonResponse(askOk(Q, raw));
  });
  const adv = new RoleAdvisor(undefined, undefined, 800);
  assert.equal(B.installLocalAdvisor(adv, 'transport', { enabled: true, transport: t }), true);
  assert.equal(await B.prewarmLocalAdvisor(adv, 'transport'), true);
  const seen = [];
  adv.onUpdate((v) => seen.push(v));
  adv.initializeRole('transport');
  adv.request(transportInput());
  await waitFor(() => isTerminal(adv.getDisplayState()), 1500, 'transport advisor terminal');
  const fin = adv.getDisplayState();
  assert.equal(askBodies.length, 1);
  assert.ok(askBodies[0].question.includes('"trigger": "delivery_order"') ||
    askBodies[0].question.includes('delivery_order'));
  assert.ok(askBodies[0].question.includes('requestId'));
  assert.ok(!askBodies[0].question.includes('<|im_start|>'));
  assert.equal(fin.mode, 'local_llm', 'fallbackReason=' + fin.fallbackReason);
  assert.equal(fin.phase, 'ready');
  assert.equal(fin.decision, 'proceed');
  assert.equal(fin.rawOutput.includes('"decision":"proceed"'), true);
  assert.equal(fin.modelLabel, 'Qwen3-0.6B-Q8_0.gguf');
  assert.equal(fin.conflict, false);
  const audit = adv.getAuditEntries();
  const last = audit[audit.length - 1];
  assert.equal(last.mode, 'local_llm');
  assert.equal(last.modelId, 'Qwen3-0.6B-Q8_0.gguf');
  assert.equal(last.modelHash, Q.QWEN_SPEC_SHA256);
  assert.equal(last.promptVersion, 'delivery-v1');
  assert.ok(seen.some((v) => v.phase === 'thinking'));
  assert.ok(seen.some((v) => v.phase === 'ready'));
});

test('B5: Qwen timeout/never-resolving HTTP still yields rule_fallback (no local_llm, no hang, abort called)', async () => {
  let aborted = false;
  const d = deferred();
  const t = qwenTransport(() => ({ promise: d.promise, abort() { aborted = true; } }));
  const adv = new RoleAdvisor(undefined, undefined, 80);
  assert.equal(B.installLocalAdvisor(adv, 'transport', { enabled: true, transport: t }), true);
  assert.equal(await B.prewarmLocalAdvisor(adv, 'transport'), true);
  adv.initializeRole('transport');
  adv.request(transportInput());
  await waitFor(() => ['rule_fallback', 'ready'].includes(adv.getDisplayState().phase), 1500, 'timeout terminal');
  const fin = adv.getDisplayState();
  assert.equal(fin.phase, 'rule_fallback');
  assert.equal(fin.mode, 'rule_fallback');
  assert.equal(fin.rawOutput, '');
  assert.ok(fin.fallbackReason.length > 0);
  assert.equal(aborted, true, 'backend/client timeout must abort the HTTP call');
  const last = adv.getAuditEntries().slice(-1)[0];
  assert.equal(last.mode, 'rule_fallback');
  assert.ok(t.calls.some((c) => c.request.method === 'POST'), 'the Qwen backend was actually asked');
});
