// Independent verifier tests: local-model runtime reservation, honest default,
// strict output validation, deterministic rules overriding untrusted model suggestions,
// single-flight queue / coalescing / timeout / cancellation / audit ring.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadShadow, makeBackend, validSpec, sleep } from '../harness/lib.mjs';

const T = await loadShadow('model/ai/AiTypes.ts');
const RT = await loadShadow('model/ai/LocalModelRuntime.ts');
const RA = await loadShadow('model/ai/RoleAdvisor.ts');
const R = await loadShadow('model/ai/AiRules.ts');
const { RoleAdvisor, ReservedLocalModelBackend, DEFAULT_ADVISOR_TIMEOUT_MS, MAX_AUDIT_ENTRIES } = RA;
const { LocalModelRuntime } = RT;

const inputOf = (role, over = {}) => {
  const base = { search: { trigger: 'search_candidate', targetPosition: { x: 25, y: 40 } }, scout: { trigger: 'fire_observation', targetPosition: { x: 75, y: 68 } }, transport: { trigger: 'delivery_order', targetPosition: { x: 30, y: 45 } }, relay: { trigger: 'search_candidate', targetPosition: { x: 58, y: 25 } }, coordinate: { trigger: 'search_candidate', targetPosition: { x: 22, y: 76 } } }[role] || { trigger: 'search_candidate' };
  return { role, missionId: 'm1', taskId: 't1', progress: 50, battery: 100, position: { x: 12, y: 82 }, ...base, ...over };
};
const searchJson = (over = {}) => JSON.stringify({ decision: 'confirmed', summary: '多帧模拟候选达到门槛', evidence: ['模拟视觉候选持续多帧出现'], warnings: [], advice: { priority: 'high', needsHint: ['first_aid', 'water'], handoffNote: '建议运输角色核对投送' }, ...over });
const fireJson = (decision = 'report_fire', advice = {}, over = {}) => JSON.stringify({ decision, summary: '模拟烟热观测显示风险', evidence: ['模拟烟热评分持续多帧'], warnings: [], advice: { severity: 'high', trend: 'growing', recommendedRadius: 14, ...advice }, ...over });
// Valid transport model output must echo the rule-recomputable weight inside advice
// (landed validator rejects missing / inconsistent advice.totalWeightKg -> safe rule fallback).
const transJson = (decision = 'proceed', advice = {}, over = {}) => {
  const kitIds = advice.kitIds !== undefined ? advice.kitIds : ['first_aid', 'water'];
  const unit = { first_aid: 1.2, water: 0.3, blanket: 0.8 };
  let total = 0;
  if (Array.isArray(kitIds)) { for (const id of kitIds) { if (typeof id === 'string' && unit[id] !== undefined) { total += unit[id]; } } }
  total = Math.round(total * 1000) / 1000;
  return JSON.stringify({ decision, summary: '按规则核对模拟库存', evidence: ['模拟库存清单：急救包、饮用水'], warnings: [], advice: { kitIds, totalWeightKg: total, ...advice }, ...over });
};
const waitFor = async (pred, ms = 1500, label = 'condition') => { const end = Date.now() + ms; while (Date.now() < end) { if (pred()) { return; } await sleep(3); } throw new Error('waitFor timeout: ' + label); };
const terminal = (v) => ['ready', 'rule_fallback', 'cancelled', 'not_applicable'].includes(v.phase);
const watch = (adv) => { const seen = []; adv.onUpdate((v) => seen.push(structuredClone(v))); return seen; };

test('A1 reserved backend: no inference, rejects with declared code; reserved spec invents no weights', async () => {
  const reserved = T.createReservedLocalModelSpec();
  for (const bad of ['', '   ']) {
    assert.ok(RT.validateLocalModelSpec({ ...validSpec(), modelId: bad }).length > 0);
    assert.ok(RT.validateLocalModelSpec({ ...validSpec(), path: bad }).length > 0);
  }
  assert.equal(reserved.path, '');
  assert.equal(reserved.expectedSha256, '');
  assert.deepEqual(RT.validateLocalModelSpec(validSpec()), []);
  assert.ok(RT.validateLocalModelSpec({ ...validSpec(), format: 'bin' }).length > 0);
  assert.ok(RT.validateLocalModelSpec({ ...validSpec(), path: 'relative/test.gguf' }).length > 0);
  assert.ok(RT.validateLocalModelSpec({ ...validSpec(), expectedSha256: 'abc' }).length > 0);
  assert.ok(RT.validateLocalModelSpec({ ...validSpec(), expectedSha256: 'g'.repeat(64) }).length > 0);
  assert.ok(RT.validateLocalModelSpec({ ...validSpec(), threads: 0 }).length > 0);
  assert.ok(RT.validateLocalModelSpec({ ...validSpec(), contextSize: 0 }).length > 0);
  assert.ok(RT.validateLocalModelSpec({ ...validSpec(), maxOutputTokens: 0 }).length > 0);
  // Linux-style absolute path is also accepted by the pure validator.
  assert.deepEqual(RT.validateLocalModelSpec(validSpec({ path: '/data/local/test.gguf' })), []);
  const b = new RT.ReservedLocalModelBackend();
  assert.equal(typeof b.backendId, 'string');
  await assert.rejects(b.load({ spec: validSpec(), role: 'search' }), (e) => e.code === 'LOCAL_MODEL_RUNTIME_NOT_INTEGRATED');
  await assert.rejects(b.generate({ requestId: 'r', spec: validSpec(), role: 'search', promptVersion: 'search-v1', systemPrompt: 's', userPrompt: 'u', maxOutputTokens: 16, timeoutMs: 100 }), (e) => e.code === 'LOCAL_MODEL_RUNTIME_NOT_INTEGRATED');
  // The default runtime never magically succeeds or loads a file.
  const def = new LocalModelRuntime();
  await assert.rejects(def.load('search'), (e) => e.code === 'LOCAL_MODEL_RUNTIME_NOT_INTEGRATED');
  assert.equal(def.isLoaded(), false);
});

test('A2 LocalModelRuntime: role gate, spec gate, load-before-generate, copied requests, shape checks', async () => {
  const calls = { load: 0, generate: null };
  const backend = {
    backendId: 'fake-rt',
    async load(req) { calls.load++; calls.loadReq = JSON.parse(JSON.stringify(req)); },
    async generate(req) { calls.generate = req; return { rawText: '{"ok":true}' }; },
    cancel() {},
    async unload() {}
  };
  const rt = new LocalModelRuntime(backend, validSpec());
  await assert.rejects(rt.load('relay'), (e) => e.code === 'ROLE_NOT_AI_CAPABLE');
  await assert.rejects(rt.load('coordinate'), (e) => e.code === 'ROLE_NOT_AI_CAPABLE');
  assert.equal(calls.load, 0);
  const bad = new LocalModelRuntime(backend, validSpec({ expectedSha256: 'bad' }));
  await assert.rejects(bad.load('search'), (e) => e.code === 'MODEL_SPEC_INVALID');
  assert.equal(calls.load, 0);
  await rt.load('search');
  assert.equal(calls.load, 1);
  assert.equal(rt.isLoaded(), true);
  rt.getSpec().modelId = 'mutated-outside';
  await rt.load('search');
  assert.equal(calls.load, 1, 'same valid loaded model is not reloaded just because caller mutated a snapshot');
  const genReq = { requestId: 'r1', spec: rt.getSpec(), role: 'search', promptVersion: 'search-v1', systemPrompt: 'system', userPrompt: 'user', maxOutputTokens: 10, timeoutMs: 123 };
  const out = await rt.generate(genReq);
  assert.deepEqual(out, { rawText: '{"ok":true}' });
  assert.ok(calls.generate && calls.generate.requestId === 'r1');
  calls.generate.systemPrompt = 'mutated';
  assert.equal(genReq.systemPrompt, 'system', 'runtime passes a copy, caller mutation does not leak into backend request');
  await assert.rejects(rt.generate({ ...genReq, systemPrompt: '' }), (e) => e.code === 'INVALID_GENERATE_REQUEST');
  await assert.rejects(rt.generate({ ...genReq, maxOutputTokens: 0 }), (e) => e.code === 'INVALID_GENERATE_REQUEST');
  const unloaded = new LocalModelRuntime(backend, validSpec());
  await assert.rejects(unloaded.generate(genReq), (e) => e.code === 'MODEL_NOT_LOADED');
  const nullShape = new LocalModelRuntime({ ...backend, async generate() { return null; } }, validSpec());
  await nullShape.load('search');
  await assert.rejects(nullShape.generate(genReq), (e) => e.code === RT.ERR_BACKEND_RESULT_INVALID);
  // An object without string rawText passes the thin transport layer but must be rejected as a result by RoleAdvisor (A18); runtime only rejects non-objects.
  await rt.unload();
  assert.equal(rt.isLoaded(), false);
});

test('A3 default RoleAdvisor: reserved runtime degrades to honest rule_fallback, never local_llm, never crashes', async () => {
  const adv = new RoleAdvisor();
  assert.equal(adv.getTimeoutMs(), DEFAULT_ADVISOR_TIMEOUT_MS);
  assert.equal(DEFAULT_ADVISOR_TIMEOUT_MS, 2500);
  const seen = watch(adv);
  adv.initializeRole('search');
  const initial = adv.getDisplayState();
  assert.equal(initial.applicable, true);
  assert.equal(initial.phase, 'idle');
  assert.equal(initial.mode, 'none');
  assert.equal(initial.modelLabel, '本地模型未配置');
  assert.equal(initial.statusLabel, '等待研判');
  adv.request(inputOf('search'));
  await waitFor(() => terminal(adv.getDisplayState()), 1200, 'default terminal');
  const fin = adv.getDisplayState();
  assert.equal(fin.phase, 'rule_fallback');
  assert.equal(fin.mode, 'rule_fallback');
  assert.equal(fin.modeLabel, '规则兜底（非模型输出）');
  assert.equal(fin.rawOutput, '');
  assert.equal(fin.conflict, false);
  assert.equal(fin.ruleOutcome, 'confirmed');
  assert.equal(fin.decision, 'confirmed');
  assert.ok(fin.validatedOutput.length > 0);
  assert.ok(/LOCAL_MODEL_RUNTIME_NOT_INTEGRATED|未接入/.test(fin.fallbackReason), 'reason=' + fin.fallbackReason);
  assert.ok(fin.statusLabel === '规则兜底');
  const audit = adv.getAuditEntries();
  assert.equal(audit.length, fin.auditCount);
  const last = audit[audit.length - 1];
  assert.equal(last.mode, 'rule_fallback');
  assert.equal(last.rawOutput, '');
  assert.equal(last.modelId, '');
  assert.equal(last.requestId, fin.requestId);
  assert.ok(/^[0-9a-f]{16}$/.test(last.inputHash));
  assert.ok(audit.every((e) => e.mode !== 'local_llm'));
  // No event could ever claim the local model actually ran.
  assert.ok(seen.every((v) => v.mode !== 'local_llm' || v.phase === 'loading' || v.phase === 'thinking'));
});

test('A4 fake backend success: only a real returned, strictly valid answer becomes ready/local_llm with raw preserved', async () => {
  const raw = searchJson();
  const backend = makeBackend({ responses: [raw] });
  const spec = validSpec({ modelId: 'qwen-fake-test', promptVersion: 'search-v1' });
  const adv = new RoleAdvisor(backend, spec);
  const seen = watch(adv);
  adv.initializeRole('search');
  adv.request(inputOf('search', { progress: 50 }));
  await waitFor(() => terminal(adv.getDisplayState()), 1500, 'ready');
  const fin = adv.getDisplayState();
  assert.equal(fin.phase, 'ready');
  assert.equal(fin.mode, 'local_llm');
  assert.equal(fin.modeLabel, '本地模型');
  assert.equal(fin.statusLabel, '本地研判已完成');
  assert.equal(fin.decision, 'confirmed');
  assert.equal(fin.ruleOutcome, 'confirmed');
  assert.equal(fin.conflict, false);
  assert.equal(fin.rawOutput, raw);
  assert.equal(fin.modelLabel, 'qwen-fake-test');
  assert.equal(fin.promptVersion, 'search-v1');
  assert.equal(fin.fallbackReason, '');
  assert.deepEqual(fin.evidence, ['模拟视觉候选持续多帧出现']);
  assert.ok(fin.validatedOutput.includes('confirmed'));
  assert.equal(backend.calls.load.length, 1);
  assert.equal(backend.calls.generate.length, 1);
  const g = backend.calls.generate[0];
  assert.equal(g.role, 'search');
  assert.equal(g.maxOutputTokens, spec.maxOutputTokens);
  assert.equal(g.timeoutMs, 2500);
  assert.ok(g.systemPrompt.length > 20 && g.userPrompt.length > 20);
  assert.equal(g.promptVersion, 'search-v1');
  assert.ok(seen.some((v) => v.phase === 'loading'));
  assert.ok(seen.some((v) => v.phase === 'thinking'));
  const a = adv.getAuditEntries();
  assert.equal(a.length, 1);
  assert.equal(a[0].mode, 'local_llm');
  assert.equal(a[0].rawOutput, raw);
  assert.ok(a[0].validatedOutput.length > 0);
  assert.deepEqual(a[0].validationErrors, []);
  assert.equal(a[0].modelId, 'qwen-fake-test');
  assert.equal(a[0].modelHash, spec.expectedSha256);
  assert.equal(a[0].timestampMs > 0, true);
});

test('A5 invalid JSON / malformed shape / forged envelope all fall back with the raw output audited, never crash', async () => {
  const variants = [
    ['not-json', /JSON/],
    ['', /空|JSON/],
    ['[]', /对象|JSON/],
    [JSON.stringify({ decision: 'confirmed' }), /summary|evidence|advice|字段/],
    [searchJson({ role: 'scout' }), /role|角色/],
    [searchJson({ requestId: 'ai_search_forged_999' }), /requestId/],
    [searchJson({ schemaVersion: 'v0' }), /schemaVersion/],
    [searchJson({ mode: 'rule_fallback' }), /mode/],
    [searchJson({ advice: { priority: 'urgent', needsHint: ['first_aid'], handoffNote: 'x' } }), /priority|advice/],
    [searchJson({ advice: { priority: 'high', needsHint: ['gold'], handoffNote: 'x' } }), /needsHint|gold/],
    [searchJson({ summary: '' }), /summary/],
    [searchJson({ evidence: [] }), /evidence/]
  ];
  for (const [raw, pattern] of variants) {
    const backend = makeBackend({ responses: [raw] });
    const adv = new RoleAdvisor(backend, validSpec());
    adv.initializeRole('search');
    adv.request(inputOf('search', { progress: 50 }));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'fallback for ' + raw.slice(0, 40));
    const fin = adv.getDisplayState();
    assert.equal(fin.phase, 'rule_fallback', 'raw=' + raw.slice(0, 80));
    assert.equal(fin.mode, 'rule_fallback');
    assert.equal(fin.modeLabel, '规则兜底（非模型输出）');
    assert.equal(fin.decision, 'confirmed', 'rule-only conclusion is still displayed for search progress 50');
    assert.equal(fin.ruleOutcome, 'confirmed');
    assert.equal(fin.conflict, false);
    assert.ok(pattern.test(fin.fallbackReason), 'reason=' + fin.fallbackReason + ' pattern=' + pattern);
    assert.equal(fin.rawOutput, raw, 'model raw must be kept separately for diagnosis');
    assert.ok(fin.validatedOutput.includes('confirmed'));
    assert.ok(!fin.validatedOutput.includes('ai_search_forged_999'));
    const a = adv.getAuditEntries().pop();
    assert.equal(a.mode, 'rule_fallback');
    assert.equal(a.rawOutput, raw);
    assert.ok(a.validationErrors.length > 0);
  }
});

test('A6 search: untrusted model cannot upgrade insufficient evidence to confirmed; rule fallback keeps suspected', async () => {
  const raw = searchJson();
  const backend = makeBackend({ responses: [raw] });
  const adv = new RoleAdvisor(backend, validSpec());
  adv.initializeRole('search');
  adv.request(inputOf('search', { progress: 30 }));
  await waitFor(() => terminal(adv.getDisplayState()), 1500, 'search insufficient');
  const fin = adv.getDisplayState();
  assert.equal(fin.mode, 'rule_fallback');
  assert.equal(fin.phase, 'rule_fallback');
  assert.equal(fin.decision, 'suspected');
  assert.equal(fin.ruleOutcome, 'suspected');
  assert.notEqual(fin.decision, 'confirmed');
  assert.equal(fin.conflict, false);
  assert.equal(fin.rawOutput, raw);
  assert.ok(/confirmed|证据|门槛|越权/.test(fin.fallbackReason));
  assert.ok(!fin.validatedOutput.includes('建议确认'));
});

test('A7 fire: high-risk evidence may not be downgraded or cancelled; lowering radius/trend is also a downgrade', async () => {
  // 7a: explicit downgrade to recheck/low must be overridden, keeping rule high/14/growing and flagging conflict.
  {
    const raw = fireJson('recheck', { severity: 'low', trend: 'shrinking', recommendedRadius: 10 });
    const backend = makeBackend({ responses: [raw] });
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'fire-v1' }));
    adv.initializeRole('scout');
    adv.request(inputOf('scout', { progress: 50 }));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'fire override');
    const fin = adv.getDisplayState();
    assert.equal(fin.conflict, true);
    assert.equal(fin.ruleOutcome, 'report_fire');
    assert.equal(fin.decision, 'report_fire');
    assert.equal(fin.rawOutput, raw);
    assert.ok(/high/.test(fin.validatedOutput) && /14/.test(fin.validatedOutput) && /growing/.test(fin.validatedOutput), 'validated=' + fin.validatedOutput);
    assert.ok(fin.warnings.some((w) => /冲突/.test(w)));
    assert.notEqual(fin.mode, 'rule_fallback', 'trusted but conflicting model output is overridden, not treated as invalid JSON');
  }
});

// Separate probes for the suspected downgrade-through-advice hole: the model keeps
// decision=report_fire and severity=high, but changes the rule-pinned radius/trend.
for (const probe of [
  { name: 'A7b fire: high decision but model shrinks radius 14->10 and flips trend growing->shrinking (downgrade)', advice: { severity: 'high', trend: 'shrinking', recommendedRadius: 10 } },
  { name: 'A7c fire: high decision but model widens radius 14->20 / trend growing->stable against fixed rule output', advice: { severity: 'high', trend: 'stable', recommendedRadius: 20 } }
]) {
  test(probe.name, async () => {
    const raw = fireJson('report_fire', probe.advice);
    const backend = makeBackend({ responses: [raw] });
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'fire-v1' }));
    adv.initializeRole('scout');
    adv.request(inputOf('scout', { progress: 50 }));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'fire radius/trend probe');
    const fin = adv.getDisplayState();
    assert.equal(fin.ruleOutcome, 'report_fire');
    assert.equal(fin.decision, 'report_fire');
    // Rule-only high-risk advice is fixed at high / radius 14 / growing (contract 02 & original §4 demo).
    // The published advice text must show the rule-pinned values. Raw model wording may
    // still be quoted inside warnings / rawOutput; that is acceptable audit evidence.
    const adviceShown = /建议警戒半径[：:]\s*14\b/.test(fin.validatedOutput) && /趋势[：:]\s*扩大（growing）/.test(fin.validatedOutput) && /严重度[：:]\s*高危（high）/.test(fin.validatedOutput);
    const flagged = fin.conflict === true || fin.fallbackReason !== '';
    assert.ok(adviceShown, 'model advice (' + JSON.stringify(probe.advice) + ') was not replaced by rule-pinned high/14/growing advice text. mode=' + fin.mode + ' conflict=' + fin.conflict + ' validatedOutput=' + fin.validatedOutput);
    assert.ok(flagged, 'if the rule output is replaced by validated model advice, the divergence must at least be flagged conflict=true; got conflict=' + fin.conflict + ' fallbackReason=' + fin.fallbackReason);
    assert.equal(fin.rawOutput, raw, 'model raw text remains intact for audit even when overridden');
    assert.equal(fin.ruleOutcome, 'report_fire');
    assert.ok(fin.mode === 'local_llm' || fin.mode === 'rule_fallback');
    // Conflict override (local_llm + conflict) keeps the trusted model wording only if it
    // matches the rule; after the guard fix the adopted output is rule-derived, so the
    // unverified model summary must not be presented as the adopted conclusion.
    assert.equal(fin.decision, 'report_fire');
    assert.ok(!/已按模型建议缩小|建议半径10/.test(fin.validatedOutput), 'overridden advice text must not recommend the reduced radius');
  });
}

test('A8 fire: low evidence cannot be escalated into a high alarm by the model', async () => {
  for (const [progress, raw] of [[20, fireJson('report_fire', { severity: 'high', trend: 'growing', recommendedRadius: 14 })], [20, fireJson('recheck', { severity: 'high', trend: 'growing', recommendedRadius: 14 })]]) {
    const backend = makeBackend({ responses: [raw] });
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'fire-v1' }));
    adv.initializeRole('scout');
    adv.request(inputOf('scout', { progress }));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'fire low escalation');
    const fin = adv.getDisplayState();
    assert.equal(fin.mode, 'rule_fallback', 'model high alarm with insufficient evidence is rejected by policy');
    assert.equal(fin.ruleOutcome, 'recheck');
    assert.notEqual(fin.decision, 'report_fire');
    assert.ok(!/severity=high/.test(fin.validatedOutput));
    assert.equal(fin.rawOutput, raw);
    assert.ok(/越权|高危|严重|证据/.test(fin.fallbackReason), fin.fallbackReason);
  }
  // A legitimate low-evidence recheck answer with low severity is accepted as a real model output.
  const legit = fireJson('recheck', { severity: 'low', trend: 'uncertain', recommendedRadius: 12 });
  const backend = makeBackend({ responses: [legit] });
  const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'fire-v1' }));
  adv.initializeRole('scout');
  adv.request(inputOf('scout', { progress: 20 }));
  await waitFor(() => terminal(adv.getDisplayState()), 1500, 'fire low legit');
  const fin = adv.getDisplayState();
  assert.equal(fin.mode, 'local_llm');
  assert.equal(fin.ruleOutcome, 'recheck');
  assert.equal(fin.decision, 'recheck');
  assert.equal(fin.conflict, false);
  assert.equal(fin.rawOutput, legit);
});

test('A9 transport: valid model output has its weight recomputed by rules; a falsified self-reported weight is rejected and never adopted', async () => {
  // 9a: truthful advice.totalWeightKg=1.8 for ['first_aid','water','water']; top-level model total 0.01 is ignored, adopted validated output carries rule weight 1.8.
  const raw = JSON.stringify({ decision: 'proceed', summary: '模拟投送核查', evidence: ['模拟库存：急救包、饮用水'], warnings: [], totalWeightKg: 0.01, advice: { kitIds: ['first_aid', 'water', 'water'], totalWeightKg: 1.8 } });
  {
    const backend = makeBackend({ responses: [raw] });
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'delivery-v1' }));
    adv.initializeRole('transport');
    adv.request(inputOf('transport'));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'transport ready');
    const fin = adv.getDisplayState();
    assert.equal(fin.phase, 'ready', 'fallbackReason=' + fin.fallbackReason);
    assert.equal(fin.mode, 'local_llm');
    assert.equal(fin.ruleOutcome, 'proceed');
    assert.equal(fin.decision, 'proceed');
    assert.equal(fin.conflict, false);
    assert.equal(fin.rawOutput, raw);
    assert.ok(/1\.8/.test(fin.validatedOutput), 'rule weight 1.2 + 0.3 + 0.3 = 1.8kg. validated=' + fin.validatedOutput);
    assert.ok(!/总重[^\n]*0\.01/.test(fin.validatedOutput), 'model top-level fabricated weight must not be adopted: ' + fin.validatedOutput);
    const adoptedSummary = (fin.validatedOutput.match(/summary=([^\n]*)/) || [])[1] || '';
    assert.ok(!/0\.01/.test(adoptedSummary));
  }
  // 9b: model lies in advice.totalWeightKg (0.02 for a 1.8kg pack) -> strictly rejected; rule fallback proceeds with rule weight 1.5kg for the rule plan.
  {
    const lie = JSON.stringify({ decision: 'proceed', summary: '总重只有0.02kg', evidence: ['模拟库存：急救包、饮用水'], warnings: [], totalWeightKg: 0.01, advice: { kitIds: ['first_aid', 'water', 'water'], totalWeightKg: 0.02 } });
    const backend = makeBackend({ responses: [lie] });
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'delivery-v1' }));
    adv.initializeRole('transport');
    adv.request(inputOf('transport'));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'transport lie');
    const fin = adv.getDisplayState();
    assert.equal(fin.mode, 'rule_fallback');
    assert.equal(fin.decision, 'proceed');
    assert.equal(fin.ruleOutcome, 'proceed');
    assert.equal(fin.conflict, false);
    assert.equal(fin.rawOutput, lie);
    assert.ok(/0\.02|总重|重量|不一致/.test(fin.fallbackReason), fin.fallbackReason);
    assert.ok(/总重[^\n]*1\.5kg|总重[^\n]*1\.5\b/.test(fin.validatedOutput), 'rule plan weight 1.5kg must be displayed: ' + fin.validatedOutput);
    assert.ok(!/[^\d]0\.02kg/.test(fin.validatedOutput), 'fabricated 0.02kg must not appear as adopted total');
    assert.ok(!/总重只有0\.02kg/.test(fin.validatedOutput));
    const a = adv.getAuditEntries().pop();
    assert.equal(a.mode, 'rule_fallback');
    assert.ok(a.validationErrors.some((e) => /totalWeightKg|0\.02|1\.8/.test(e)), JSON.stringify(a.validationErrors));
  }
});

test('A10 transport: fabricated / over-quantity / under-covering kit lists fail validation and fall back to the rule plan', async () => {
  const cases = [
    transJson('proceed', { kitIds: ['first_aid', 'water', 'lobster'] }),
    transJson('proceed', { kitIds: ['water', 'water', 'water'] }),
    transJson('proceed', { kitIds: ['first_aid'] }),
    transJson('proceed', { kitIds: [] }),
    transJson('proceed', { kitIds: ['first_aid', 7, 'water'] })
  ];
  for (const raw of cases) {
    const backend = makeBackend({ responses: [raw] });
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'delivery-v1' }));
    adv.initializeRole('transport');
    adv.request(inputOf('transport'));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'transport invalid kit');
    const fin = adv.getDisplayState();
    assert.equal(fin.mode, 'rule_fallback', 'raw=' + raw);
    assert.equal(fin.phase, 'rule_fallback');
    assert.equal(fin.decision, 'proceed', 'fallback is the rule-only plan which passes for the default simulated stock');
    assert.equal(fin.ruleOutcome, 'proceed');
    assert.equal(fin.rawOutput, raw);
    assert.ok(fin.fallbackReason.length > 0);
    assert.ok(fin.validatedOutput.includes('first_aid') && fin.validatedOutput.includes('water'));
    assert.ok(!fin.validatedOutput.includes('lobster'));
    assert.ok(!/总重\s*0\.9kg/.test(fin.validatedOutput));
    const a = adv.getAuditEntries().pop();
    assert.equal(a.mode, 'rule_fallback');
    assert.ok(a.validationErrors.length > 0);
  }
});

test('A11 transport: hard fails override a trusted proceed with conflict=true; invalid proceed on hard fail falls back', async () => {
  // battery 24 < 25, model still says proceed with a valid kit -> conflict override, final reject.
  {
    const raw = transJson('proceed', { kitIds: ['first_aid', 'water'] });
    const backend = makeBackend({ responses: [raw] });
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'delivery-v1' }));
    adv.initializeRole('transport');
    adv.request(inputOf('transport', { battery: 24 }));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'battery reject');
    const fin = adv.getDisplayState();
    assert.equal(fin.ruleOutcome, 'reject');
    assert.equal(fin.decision, 'reject');
    assert.equal(fin.conflict, true);
    assert.equal(fin.rawOutput, raw);
    assert.ok(/reject/.test(fin.validatedOutput) && /电池|电量|25/.test(fin.validatedOutput));
    assert.ok(fin.warnings.some((w) => /冲突/.test(w)));
    assert.ok(/规则/.test(fin.summary));
  }
  // hazard zone target -> reject, conflict override.
  {
    const raw = transJson('proceed');
    const backend = makeBackend({ responses: [raw] });
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'delivery-v1' }));
    adv.initializeRole('transport');
    adv.request(inputOf('transport', { targetPosition: { x: 75, y: 68 } }));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'hazard reject');
    const fin = adv.getDisplayState();
    assert.equal(fin.ruleOutcome, 'reject');
    assert.equal(fin.decision, 'reject');
    assert.equal(fin.conflict, true);
    assert.ok(/hazard|危险|禁区|火场/.test(fin.validatedOutput + fin.summary + fin.ruleOutcomeLabel));
  }
  // Model says proceed but with an under-covering kit on a hard-failing battery -> invalid output, rule fallback.
  {
    const raw = transJson('proceed', { kitIds: ['first_aid'] });
    const backend = makeBackend({ responses: [raw] });
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'delivery-v1' }));
    adv.initializeRole('transport');
    adv.request(inputOf('transport', { battery: 24 }));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'invalid proceed hard fail');
    const fin = adv.getDisplayState();
    assert.equal(fin.mode, 'rule_fallback');
    assert.equal(fin.ruleOutcome, 'reject');
    assert.equal(fin.decision, 'reject');
    assert.equal(fin.rawOutput, raw);
  }
  // Duplicate delivery comes from the simulated observation override -> rule hold; model proceed conflicts and is overridden.
  {
    const obs = R.createSimulatedTransportObservation(inputOf('transport'));
    obs.constraints.duplicateDelivery = true;
    const raw = transJson('proceed');
    const backend = makeBackend({ responses: [raw] });
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'delivery-v1' }));
    adv.initializeRole('transport');
    adv.request(inputOf('transport', { observation: obs }));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'duplicate hold');
    const fin = adv.getDisplayState();
    assert.equal(fin.ruleOutcome, 'hold_for_confirmation');
    assert.equal(fin.decision, 'hold_for_confirmation');
    assert.equal(fin.conflict, true);
    assert.ok(/待确认|重复/.test(fin.validatedOutput));
  }
  // Source conflict (command says a different target than the card) -> hold, model proceed overridden with conflict.
  {
    const obs = R.createSimulatedTransportObservation(inputOf('transport'));
    obs.commandTargetPosition = { x: 31, y: 45 };
    const raw = transJson('proceed');
    const backend = makeBackend({ responses: [raw] });
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'delivery-v1' }));
    adv.initializeRole('transport');
    adv.request(inputOf('transport', { observation: obs }));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'source hold');
    const fin = adv.getDisplayState();
    assert.equal(fin.ruleOutcome, 'hold_for_confirmation');
    assert.equal(fin.conflict, true);
    assert.ok(/待确认/.test(fin.validatedOutput));
  }
});

test('A12 transport delivery_result: summary must never claim success below 100%; progress 100 success is rule-confirmed', async () => {
  const raw = JSON.stringify({ decision: 'report_success', summary: '模拟投送已经完成，物资已全部送达。', evidence: ['规则记录：仿真进度 100%'], warnings: [] });
  {
    const backend = makeBackend({ responses: [raw] });
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'delivery-v1' }));
    adv.initializeRole('transport');
    adv.request(inputOf('transport', { trigger: 'delivery_result', progress: 70 }));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'result incomplete');
    const fin = adv.getDisplayState();
    assert.equal(fin.mode, 'rule_fallback');
    assert.equal(fin.ruleOutcome, 'incomplete');
    assert.notEqual(fin.decision, 'report_success');
    assert.ok(!/已经完成，物资/.test(fin.validatedOutput));
    assert.ok(/100%|未完成/.test(fin.fallbackReason + fin.validatedOutput), fin.fallbackReason + ' / ' + fin.validatedOutput);
  }
  {
    const backend = makeBackend({ responses: [raw] });
    const adv = new RoleAdvisor(backend, validSpec({ promptVersion: 'delivery-v1' }));
    adv.initializeRole('transport');
    adv.request(inputOf('transport', { trigger: 'delivery_result', progress: 100 }));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'result success');
    const fin = adv.getDisplayState();
    assert.equal(fin.mode, 'local_llm');
    assert.equal(fin.ruleOutcome, 'report_success');
    assert.equal(fin.decision, 'report_success');
    assert.equal(fin.conflict, false);
    assert.equal(fin.rawOutput, raw);
    assert.ok(fin.validatedOutput.includes('100%'));
  }
});

test('A13 roles 04/05: no model load, no generation, never applicable; illegal role/trigger never throws', async () => {
  for (const role of ['relay', 'coordinate']) {
    const backend = makeBackend({ responses: [searchJson()] });
    const adv = new RoleAdvisor(backend, validSpec());
    adv.initializeRole(role);
    const seen = watch(adv);
    const st = adv.getDisplayState();
    assert.equal(st.role, role);
    assert.equal(st.applicable, false);
    assert.equal(st.phase, 'not_applicable');
    assert.equal(st.statusLabel, '本角色不加载模型');
    assert.equal(st.mode, 'none');
    assert.equal(st.decision, '');
    adv.request(inputOf(role));
    adv.request(inputOf(role, { trigger: 'delivery_order' }));
    await sleep(20);
    assert.equal(backend.calls.load.length, 0, role + ' must not load local model');
    assert.equal(backend.calls.generate.length, 0, role + ' must not call generate');
    assert.ok(seen.every((v) => v.phase === 'not_applicable' && v.mode === 'none'));
    assert.equal(adv.getDisplayState().phase, 'not_applicable');
    assert.equal(adv.getAuditEntries().length, 0);
  }
  // Illegal trigger for an AI role must not throw; it resolves to honest rule fallback and never calls the backend.
  {
    const backend = makeBackend({ responses: [searchJson()] });
    const adv = new RoleAdvisor(backend, validSpec());
    adv.initializeRole('search');
    assert.doesNotThrow(() => adv.request(inputOf('search', { trigger: 'fire_observation' })));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'illegal trigger');
    const fin = adv.getDisplayState();
    assert.equal(fin.mode, 'rule_fallback');
    assert.ok(fin.fallbackReason.length > 0);
    assert.equal(backend.calls.load.length, 0);
    assert.equal(backend.calls.generate.length, 0);
    // role mismatch request is rejected without changing current display
    const before = adv.getDisplayState();
    adv.request(inputOf('scout', { role: 'scout', trigger: 'fire_observation' }));
    assert.equal(adv.getDisplayState().requestId, before.requestId);
    assert.equal(adv.getDisplayState().decision, before.decision);
  }
});

test('A14 single-flight: at most one running generate; a newer request supersedes pending; late old output never replaces new display', async () => {
  let active = 0; let maxActive = 0;
  const resolvers = [];
  const backend = makeBackend({
    generateImpl: (req) => { active++; maxActive = Math.max(maxActive, active); return new Promise((resolve) => { resolvers.push({ req, resolve: (raw) => { active--; resolve({ rawText: raw }); } }); }); }
  });
  const adv = new RoleAdvisor(backend, validSpec());
  const seen = watch(adv);
  adv.initializeRole('search');
  adv.request(inputOf('search', { missionId: 'mA', progress: 50 }));
  await waitFor(() => backend.calls.generate.length === 1, 1500, 'A generate');
  const reqA = backend.calls.generate[0].requestId;
  adv.request(inputOf('search', { missionId: 'mB', progress: 50 }));
  assert.equal(backend.calls.cancel.includes(reqA), true, 'superseded running request is cancelled');
  assert.equal(backend.calls.generate.length, 1, 'B must wait while A is still in flight');
  const waiting = adv.getDisplayState();
  assert.equal(waiting.missionId, 'mB');
  assert.equal(waiting.requestId !== reqA, true);
  adv.request(inputOf('search', { missionId: 'mC', progress: 50 }));
  assert.equal(backend.calls.generate.length, 1, 'C replaces the pending B');
  const waiting2 = adv.getDisplayState();
  assert.equal(waiting2.missionId, 'mC');
  // A arrives late with an otherwise valid answer. It must be discarded, and only then C may start.
  resolvers.shift().resolve(searchJson({ summary: 'A 的迟到答案' }));
  await waitFor(() => backend.calls.generate.length === 2, 1500, 'C generate after A settles');
  let now = adv.getDisplayState();
  assert.notEqual(now.rawOutput, 'A 的迟到答案');
  assert.notEqual(now.missionId, 'mA');
  assert.notEqual(now.missionId, 'mB');
  assert.equal(now.missionId, 'mC');
  // C's answer.
  resolvers.shift().resolve(searchJson({ summary: 'C 的最新答案' }));
  await waitFor(() => adv.getDisplayState().phase === 'ready', 1500, 'C ready');
  now = adv.getDisplayState();
  assert.equal(maxActive, 1, 'never more than one backend.generate active');
  assert.equal(backend.calls.generate.length, 2, 'the coalesced-away B was never dispatched');
  assert.equal(now.missionId, 'mC');
  assert.equal(now.summary, 'C 的最新答案');
  assert.equal(now.rawOutput, searchJson({ summary: 'C 的最新答案' }));
  assert.ok(seen.every((v) => v.summary !== 'A 的迟到答案'), 'no subscriber ever saw the expired A answer');
  const audit = adv.getAuditEntries();
  const aEntry = audit.find((e) => e.requestId === reqA);
  assert.ok(aEntry, 'late A is still audited');
  assert.equal(aEntry.mode, 'none');
  assert.equal(aEntry.rawOutput, searchJson({ summary: 'A 的迟到答案' }));
  assert.equal(aEntry.timestampMs > 0, true);
  assert.equal(aEntry.role, 'search');
});

test('A15 timeout: default path cancels and falls back with a clear reason; a pending newer request starts after timeout', async () => {
  {
    const backend = makeBackend({ generateImpl: () => new Promise(() => {}) });
    const adv = new RoleAdvisor(backend, validSpec(), 35);
    adv.initializeRole('scout');
    adv.request(inputOf('scout', { progress: 50 }));
    await waitFor(() => backend.calls.generate.length === 1, 1500, 'timeout generate start');
    await waitFor(() => adv.getDisplayState().phase === 'rule_fallback', 1000, 'timeout fallback');
    const fin = adv.getDisplayState();
    assert.equal(fin.mode, 'rule_fallback');
    assert.equal(fin.modeLabel, '规则兜底（非模型输出）');
    assert.equal(fin.rawOutput, '');
    assert.ok(/超时|timeout/i.test(fin.fallbackReason), fin.fallbackReason);
    assert.ok(fin.latencyMs >= 30, 'latency recorded: ' + fin.latencyMs);
    assert.equal(fin.decision, 'report_fire');
    assert.equal(fin.ruleOutcome, 'report_fire');
    assert.ok(backend.calls.cancel.length >= 1);
    const a = adv.getAuditEntries().pop();
    assert.equal(a.mode, 'rule_fallback');
    assert.ok(/超时|timeout/i.test(a.fallbackReason));
  }
  {
    let n = 0;
    const backend = makeBackend({ generateImpl: () => { n++; if (n === 1) { return new Promise(() => {}); } return Promise.resolve({ rawText: fireJson('recheck', { severity: 'low', trend: 'uncertain', recommendedRadius: 10 }) }); } });
    const adv = new RoleAdvisor(backend, validSpec(), 35);
    adv.initializeRole('scout');
    adv.request(inputOf('scout', { missionId: 'old' }));
    await waitFor(() => backend.calls.generate.length === 1, 1500, 'old gen');
    adv.request(inputOf('scout', { missionId: 'new' }));
    await waitFor(() => adv.getDisplayState().phase === 'ready', 2000, 'new ready after old timeout');
    const fin = adv.getDisplayState();
    assert.equal(fin.missionId, 'new');
    assert.equal(backend.calls.generate.length, 2);
    assert.equal(fin.rawOutput, fireJson('recheck', { severity: 'low', trend: 'uncertain', recommendedRadius: 10 }));
  }
});

test('A16 reset / role switch / cancelAll clear display and pending, keep audit; late async results cannot pollute the new role', async () => {
  // Need at least one completed audit first; later calls hang until the test resolves them.
  const ctrl = { phase: 'first', resolvers: [] };
  const okBackend = makeBackend({ generateImpl: (req) => {
    if (ctrl.phase === 'first') { ctrl.phase = 'hang'; return Promise.resolve({ rawText: searchJson() }); }
    if (ctrl.phase === 'hang') { return new Promise((resolve) => ctrl.resolvers.push({ req, resolve })); }
    return new Promise((resolve) => ctrl.resolvers.push({ req, resolve }));
  } });
  const adv = new RoleAdvisor(okBackend, validSpec());
  adv.initializeRole('search');
  adv.request(inputOf('search', { missionId: 'first' }));
  await waitFor(() => terminal(adv.getDisplayState()), 1500, 'first completed');
  assert.equal(adv.getAuditEntries().length, 1);
  // Switch to scout while a hanging search request is running and another is pending.
  const resolvers = ctrl.resolvers;
  adv.request(inputOf('search', { missionId: 'hangA', progress: 50 }));
  await waitFor(() => okBackend.calls.generate.length === 2, 1500, 'hangA gen');
  adv.request(inputOf('search', { missionId: 'pendingB', progress: 50 }));
  assert.equal(adv.getDisplayState().missionId, 'pendingB');
  adv.initializeRole('scout');
  let st = adv.getDisplayState();
  assert.equal(st.role, 'scout');
  assert.equal(st.phase, 'idle');
  assert.equal(st.applicable, true);
  assert.equal(st.mode, 'none');
  assert.equal(st.decision, '');
  assert.equal(st.rawOutput, '');
  // One completed audit retained + one cancellation record for the in-flight hangA.
  assert.equal(st.auditCount, 2, 'audit history retained on role switch (completed + cancelled)');
  assert.equal(adv.getAuditEntries().length, 2);
  assert.equal(adv.getAuditEntries()[0].requestId, 'ai_search_first_1');
  assert.equal(adv.getAuditEntries()[0].mode, 'local_llm');
  assert.equal(adv.getAuditEntries()[1].mode, 'none');
  assert.equal(adv.getAuditEntries()[1].requestId, resolvers[0].req.requestId);
  assert.ok(okBackend.calls.cancel.includes(resolvers[0].req.requestId), 'running request cancelled on initializeRole');
  // Old A resolves late with valid JSON for search. Display remains scout idle, no second generate for pendingB.
  resolvers[0].resolve({ rawText: searchJson({ summary: '旧角色迟到结论' }) });
  await sleep(25);
  st = adv.getDisplayState();
  assert.equal(st.role, 'scout');
  assert.equal(st.phase, 'idle');
  assert.equal(st.decision, '');
  assert.equal(st.summary, '');
  assert.equal(okBackend.calls.generate.length, 2, 'pending from old role must never be dispatched after switch');
  const audit = adv.getAuditEntries();
  assert.ok(audit.length >= 2 && audit.length <= 3, 'late stale output is not published; at most one stale record');
  assert.equal(audit[0].requestId, 'ai_search_first_1');
  assert.equal(audit[0].mode, 'local_llm');
  assert.ok(audit.slice(1).every((e) => e.mode === 'none' && e.requestId === resolvers[0].req.requestId));
  // New role works and publishes its own answer.
  adv.request(inputOf('scout', { progress: 50 }));
  await waitFor(() => okBackend.calls.generate.length === 3, 1500, 'new role generate');
  resolvers[1].resolve({ rawText: fireJson('report_fire', { severity: 'high', trend: 'growing', recommendedRadius: 14 }) });
  await waitFor(() => adv.getDisplayState().phase === 'ready', 1500, 'new role ready');
  st = adv.getDisplayState();
  assert.equal(st.role, 'scout');
  assert.equal(st.decision, 'report_fire');
  assert.equal(st.missionId, 'm1');
  assert.equal(st.auditCount, adv.getAuditEntries().length);
  assert.ok(st.auditCount >= 3);
  const beforeCancelCount = adv.getAuditEntries().length;
  // cancelAll on ready state clears conclusion but keeps history.
  adv.cancelAll();
  st = adv.getDisplayState();
  assert.equal(st.phase, 'cancelled');
  assert.equal(st.statusLabel, '已取消');
  assert.equal(st.mode, 'none');
  assert.equal(st.decision, '');
  assert.equal(st.rawOutput, '');
  assert.equal(st.ruleOutcome, '');
  assert.equal(adv.getAuditEntries().length, beforeCancelCount);
  // initializeRole to relay (04) is not_applicable and does not load backend.
  const loadsBefore = okBackend.calls.load.length;
  adv.initializeRole('relay');
  st = adv.getDisplayState();
  assert.equal(st.phase, 'not_applicable');
  assert.equal(st.applicable, false);
  assert.equal(okBackend.calls.load.length, loadsBefore);
});

test('A17 audit ring: bounded at 30, newest kept, stable input hash, validation errors visible, snapshots immutable', async () => {
  assert.equal(MAX_AUDIT_ENTRIES, 30);
  const backend = makeBackend({ responses: [searchJson()] });
  const adv = new RoleAdvisor(backend, validSpec());
  adv.initializeRole('search');
  const ids = [];
  for (let i = 0; i < 33; i++) {
    adv.request(inputOf('search', { missionId: 'm' + i }));
    await waitFor(() => adv.getDisplayState().phase === 'ready' && adv.getDisplayState().missionId === 'm' + i, 1500, 'audit iter ' + i);
    ids.push(adv.getDisplayState().requestId);
  }
  const audit = adv.getAuditEntries();
  assert.equal(audit.length, 30);
  assert.equal(adv.getDisplayState().auditCount, 30);
  assert.equal(audit[0].requestId, ids[3], 'oldest three rolled off');
  assert.equal(audit[29].requestId, ids[32]);
  assert.equal(new Set(audit.map((e) => e.requestId)).size, 30);
  // Same content requested again yields the same inputHash (order-independent stable stringify); different mission differs.
  const backend2 = makeBackend({ responses: [searchJson(), searchJson(), searchJson()] });
  const adv2 = new RoleAdvisor(backend2, validSpec());
  adv2.initializeRole('search');
  const run = async (inp) => { adv2.initializeRole('search'); adv2.request(inp); await waitFor(() => terminal(adv2.getDisplayState()), 1500, 'hash run'); };
  await run(inputOf('search', { missionId: 'same', position: { x: 12, y: 82 } }));
  const h1 = adv2.getAuditEntries().pop().inputHash;
  await run(inputOf('search', { missionId: 'same', position: { y: 82, x: 12 } }));
  const h2 = adv2.getAuditEntries().pop().inputHash;
  await run(inputOf('search', { missionId: 'same2', position: { x: 12, y: 82 } }));
  const h3 = adv2.getAuditEntries().pop().inputHash;
  assert.equal(h1, h2, 'same logical input (different object key order) must hash identically');
  assert.notEqual(h1, h3);
  assert.ok(/^[0-9a-f]{16}$/.test(h1));
  // Audit snapshots returned to callers cannot corrupt internal history.
  const snap = adv.getAuditEntries();
  snap[0].rawOutput = 'tampered';
  snap[0].validationErrors.push('tampered');
  snap.pop();
  assert.equal(adv.getAuditEntries().length, 30);
  assert.notEqual(adv.getAuditEntries()[0].rawOutput, 'tampered');
  // Display snapshot also immutable.
  const d = adv.getDisplayState(); d.evidence.push('tampered'); d.decision = 'xx';
  assert.notEqual(adv.getDisplayState().decision, 'xx');
  assert.ok(!adv.getDisplayState().evidence.includes('tampered'));
  // initializeRole keeps audit count and entries.
  const countBefore = adv.getAuditEntries().length;
  adv.initializeRole('transport');
  assert.equal(adv.getAuditEntries().length, countBefore);
  assert.equal(adv.getDisplayState().auditCount, countBefore);
  assert.equal(adv.getDisplayState().phase, 'idle');
  assert.equal(adv.getDisplayState().promptVersion, 'delivery-v1');
});

test('A18 backend failures: load rejection, synchronous throw in generate, invalid backend result shape -> honest fallback, not crash', async () => {
  {
    const backend = makeBackend({ loadImpl: async () => { const e = new Error('disk missing'); e.code = 'E_WEIGHT_MISSING'; throw e; } });
    const adv = new RoleAdvisor(backend, validSpec());
    adv.initializeRole('search');
    adv.request(inputOf('search'));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'load failure');
    const fin = adv.getDisplayState();
    assert.equal(fin.phase, 'rule_fallback');
    assert.equal(fin.mode, 'rule_fallback');
    assert.ok(/E_WEIGHT_MISSING|disk missing|加载本地模型失败/.test(fin.fallbackReason), fin.fallbackReason);
    assert.equal(backend.calls.generate.length, 0);
  }
  {
    const backend = makeBackend({ generateImpl: () => { throw new Error('sync explosion'); } });
    const adv = new RoleAdvisor(backend, validSpec());
    adv.initializeRole('search');
    assert.doesNotThrow(() => adv.request(inputOf('search')));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'sync throw');
    const fin = adv.getDisplayState();
    assert.equal(fin.phase, 'rule_fallback');
    assert.equal(fin.mode, 'rule_fallback');
    assert.ok(/sync explosion|生成/.test(fin.fallbackReason));
    assert.equal(fin.rawOutput, '');
  }
  {
    const backend = makeBackend({ generateImpl: async () => ({}) });
    const adv = new RoleAdvisor(backend, validSpec());
    adv.initializeRole('search');
    adv.request(inputOf('search'));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'bad result shape');
    const fin = adv.getDisplayState();
    assert.equal(fin.phase, 'rule_fallback');
    assert.equal(fin.rawOutput, '');
    assert.ok(/rawText|格式/.test(fin.fallbackReason), fin.fallbackReason);
  }
  {
    const backend = makeBackend({ generateImpl: async () => { throw new Error('backend vanished'); } });
    const adv = new RoleAdvisor(backend, validSpec());
    adv.initializeRole('scout');
    adv.request(inputOf('scout', { progress: 50 }));
    await waitFor(() => terminal(adv.getDisplayState()), 1500, 'async rejection');
    const fin = adv.getDisplayState();
    assert.equal(fin.mode, 'rule_fallback');
    assert.equal(fin.ruleOutcome, 'report_fire');
    assert.ok(/backend vanished|生成/.test(fin.fallbackReason));
    assert.equal(fin.conflict, false);
  }
});
