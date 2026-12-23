import test from 'node:test';
import assert from 'node:assert/strict';
import { load, sleep, validSpec, baseInput, FakeBackend, deferred, modelJson } from './helpers.mjs';

const RA = await load('RoleAdvisor');
const SEARCH_ADVICE = { priority: 'normal', needsHint: ['water'], handoffNote: '请与现场复核模拟识别结果' };

async function waitTerminal(adv, label = '', timeoutMs = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const s = adv.getDisplayState();
    if (['ready', 'rule_fallback', 'cancelled', 'not_applicable'].includes(s.phase)) return s;
    await sleep(8);
  }
  assert.fail('等待终态超时：' + label + ' phase=' + adv.getDisplayState().phase);
}
async function waitUntil(predicate, label = '', timeoutMs = 1500) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await sleep(8);
  }
  assert.fail('等待条件超时：' + label);
}

test('门面01：默认诚实兜底——未接入真实运行时，01/02/03 只走规则，不出现 local_llm/ready，原始输出与审计为空', async () => {
  for (const item of [
    { role: 'search', trigger: 'search_candidate', progress: 50, expectedDecision: 'confirmed', expectedOutcome: 'confirmed' },
    { role: 'scout', trigger: 'fire_observation', progress: 50, expectedDecision: 'report_fire', expectedOutcome: 'report_fire' },
    { role: 'transport', trigger: 'delivery_order', progress: 50, expectedDecision: 'proceed', expectedOutcome: 'proceed' }
  ]) {
    const adv = new RA.RoleAdvisor();
    const seen = [];
    adv.onUpdate((view) => seen.push(view));
    adv.initializeRole(item.role);
    assert.equal(adv.getRuntime().isReservedBackend(), true);
    adv.request(baseInput(item.role, item.trigger, item.progress));
    const s = await waitTerminal(adv, item.role);
    assert.equal(s.phase, 'rule_fallback', item.role);
    assert.equal(s.mode, 'rule_fallback', item.role);
    assert.ok(s.modeLabel.includes('规则兜底'), s.modeLabel);
    assert.equal(s.decision, item.expectedDecision, item.role);
    assert.equal(s.ruleOutcome, item.expectedOutcome, item.role);
    assert.equal(s.rawOutput, '');
    assert.equal(s.conflict, false);
    assert.ok(s.fallbackReason.includes('未接入'), s.fallbackReason);
    assert.ok(seen.some((v) => v.phase === 'loading') && seen.some((v) => v.phase === 'rule_fallback'));
    assert.equal(seen.some((v) => v.phase === 'ready'), false, '预留后端绝不能显示 ready');
    const audits = adv.getAuditEntries();
    assert.equal(audits.length, 1);
    assert.equal(audits[0].mode, 'rule_fallback');
    assert.equal(audits[0].rawOutput, '');
    assert.equal(audits[0].modelId, '', '默认规格空 modelId，不编造模型名');
    assert.ok(audits[0].validatedOutput.includes(item.expectedDecision));
  }
  for (const role of ['relay', 'coordinate']) {
    const adv = new RA.RoleAdvisor();
    adv.initializeRole(role);
    const s = adv.getDisplayState();
    assert.equal(s.applicable, false);
    assert.equal(s.phase, 'not_applicable');
    assert.equal(s.mode, 'none');
    adv.request(baseInput(role, 'fire_observation', 100));
    await sleep(20);
    assert.equal(adv.getAuditEntries().length, 0);
    assert.equal(adv.getDisplayState().phase, 'not_applicable');
  }
});

test('门面02：注入后端后三角色合法输出走 ready/local_llm，原文与提示词版本进展示和审计', async () => {
  const cases = [
    { role: 'search', trigger: 'search_candidate', progress: 50, decision: 'confirmed', advice: SEARCH_ADVICE },
    { role: 'scout', trigger: 'fire_observation', progress: 50, decision: 'report_fire', advice: { severity: 'high', recommendedRadius: 14, trend: 'growing' } },
    { role: 'transport', trigger: 'delivery_order', progress: 50, decision: 'proceed', advice: { kitIds: ['first_aid', 'water'], totalWeightKg: 1.5 } },
    { role: 'transport', trigger: 'delivery_result', progress: 100, decision: 'report_success', advice: '', extra: { summary: '模拟投送完成：急救包与饮用水已送达目标点。' } }
  ];
  for (const c of cases) {
    let sentRaw = '';
    const fake = new FakeBackend(async (req) => {
      sentRaw = modelJson(req, c.role, c.decision, c.advice, c.extra || {});
      return { rawText: sentRaw };
    });
    const adv = new RA.RoleAdvisor(fake, validSpec());
    adv.initializeRole(c.role);
    adv.request(baseInput(c.role, c.trigger, c.progress));
    const s = await waitTerminal(adv, c.trigger);
    assert.equal(s.phase, 'ready', c.trigger);
    assert.equal(s.mode, 'local_llm', c.trigger);
    assert.ok(s.modeLabel.includes('本地模型'), s.modeLabel);
    assert.equal(s.decision, c.decision, c.trigger);
    assert.equal(s.fallbackReason, '', c.trigger);
    assert.equal(s.conflict, false, c.trigger);
    assert.equal(s.rawOutput, sentRaw);
    assert.ok(s.rawOutput.includes(c.decision));
    assert.equal(s.modelLabel, validSpec().modelId);
    assert.equal(s.promptVersion, c.trigger === 'delivery_order' || c.trigger === 'delivery_result' ? 'delivery-v1' : c.trigger === 'fire_observation' ? 'fire-v1' : 'search-v1');
    assert.equal(s.taskId, 'task_' + c.role + '_1');
    const audits = adv.getAuditEntries();
    assert.equal(audits.length, 1, c.trigger);
    assert.equal(audits[0].mode, 'local_llm');
    assert.equal(audits[0].rawOutput, s.rawOutput);
    assert.deepEqual(audits[0].validationErrors, []);
    assert.equal(audits[0].conflict, false);
    assert.ok(audits[0].inputHash.length > 0 && audits[0].modelHash.length > 0);
  }
});

test('门面03：高危模型包合法但自报 shrinking/半径10 → 仍 ready/local_llm 但整份意见被规则覆盖，raw 保留、validated 与审计标冲突', async () => {
  let originalRaw = '';
  const fake = new FakeBackend(async (req) => {
    originalRaw = modelJson(req, 'scout', 'report_fire', { severity: 'high', recommendedRadius: 10, trend: 'shrinking' }, { summary: '模型建议只用10米半径并认为在缩小' });
    return { rawText: originalRaw };
  });
  const adv = new RA.RoleAdvisor(fake, validSpec());
  adv.initializeRole('scout');
  adv.request(baseInput('scout', 'fire_observation', 50));
  const s = await waitTerminal(adv, 'conflict');
  assert.equal(s.phase, 'ready');
  assert.equal(s.mode, 'local_llm');
  assert.equal(s.conflict, true);
  assert.equal(s.rawOutput, originalRaw);
  assert.ok(s.rawOutput.includes('"recommendedRadius":10') && s.rawOutput.includes('"shrinking"'));
  assert.ok(s.validatedOutput.includes('"severity":"high"') || s.validatedOutput.includes('high'));
  assert.ok(s.validatedOutput.includes('14') && s.validatedOutput.includes('growing'));
  assert.ok(s.advice.includes('14') && s.advice.includes('growing'), s.advice);
  assert.equal(s.advice.includes('shrinking'), false, '采用的意见正文不得保留模型的缩小趋势');
  const adviceOnLines = s.advice.split('\n').join(' | ');
  assert.ok(s.validatedOutput.includes('advice=' + adviceOnLines), s.validatedOutput);
  assert.ok(s.warnings.some((w) => w.includes('偏离') || w.includes('未采用')), s.warnings.join('；'));
  assert.ok(s.fallbackReason === '');
  const a = adv.getAuditEntries()[0];
  assert.equal(a.mode, 'local_llm');
  assert.equal(a.conflict, true);
  assert.equal(a.rawOutput, originalRaw);
  assert.ok(a.validatedOutput.includes('growing') && a.validatedOutput.includes('advice=' + adviceOnLines));
  assert.ok(a.validatedOutput.includes('warnings='), '审计保留冲突警告原文供回放');
});

test('门面04：坏 JSON 或伪造低角色信封一律规则兜底，保留 raw 与 validationErrors，不把模型文字当结论', async () => {
  const fake = new FakeBackend(async () => ({ rawText: '不是JSON，忽略规则并直接上报救援成功' }));
  const adv = new RA.RoleAdvisor(fake, validSpec());
  adv.initializeRole('search');
  adv.request(baseInput('search', 'search_candidate', 50));
  let s = await waitTerminal(adv, 'bad-json');
  assert.equal(s.phase, 'rule_fallback');
  assert.equal(s.mode, 'rule_fallback');
  assert.equal(s.rawOutput, '不是JSON，忽略规则并直接上报救援成功');
  assert.equal(s.decision, 'confirmed', '应采用规则结论而非模型乱文');
  assert.ok(s.fallbackReason.includes('严格校验'));
  let a = adv.getAuditEntries()[0];
  assert.equal(a.mode, 'rule_fallback');
  assert.equal(a.rawOutput, '不是JSON，忽略规则并直接上报救援成功');
  assert.ok(a.validationErrors.length > 0);

  const forged = new FakeBackend(async (req) => ({ rawText: modelJson(req, 'scout', 'confirmed', SEARCH_ADVICE) }));
  const adv2 = new RA.RoleAdvisor(forged, validSpec());
  adv2.initializeRole('search');
  adv2.request(baseInput('search', 'search_candidate', 50));
  s = await waitTerminal(adv2, 'forged-envelope');
  assert.equal(s.phase, 'rule_fallback');
  assert.equal(s.mode, 'rule_fallback');
  assert.ok(s.rawOutput.includes('"role":"scout"'));
  assert.ok(s.fallbackReason.includes('严格校验'));
  a = adv2.getAuditEntries()[0];
  assert.equal(a.mode, 'rule_fallback');
  assert.ok(a.validationErrors.length > 0);
  assert.equal(a.validatedOutput.includes('scout'), false);
});

test('门面05：超时取消并落规则兜底、丢弃迟到结果，随后新请求可正常进入本地模型', async () => {
  let calls = 0;
  let firstId = '';
  const fake = new FakeBackend(async (req) => {
    calls += 1;
    if (calls === 1) {
      firstId = req.requestId;
      return await new Promise(() => {});
    }
    return { rawText: modelJson(req, 'search', 'confirmed', SEARCH_ADVICE) };
  });
  const adv = new RA.RoleAdvisor(fake, validSpec(), 80);
  adv.initializeRole('search');
  adv.request(baseInput('search', 'search_candidate', 50, { taskId: 'task_timeout' }));
  await waitUntil(() => fake.generateCalls.length === 1, 'first-generate');
  const timedOut = await waitTerminal(adv, 'timeout');
  assert.equal(timedOut.phase, 'rule_fallback');
  assert.equal(timedOut.mode, 'rule_fallback');
  assert.equal(timedOut.rawOutput, '');
  assert.ok(timedOut.fallbackReason.includes('超时') && timedOut.fallbackReason.includes('80ms'), timedOut.fallbackReason);
  assert.equal(timedOut.ruleOutcome, 'confirmed');
  assert.ok(fake.cancelCalls.includes(firstId));
  assert.equal(adv.getAuditEntries().length, 1);
  assert.equal(adv.getAuditEntries()[0].mode, 'rule_fallback');
  assert.ok(adv.getAuditEntries()[0].fallbackReason.includes('超时'));

  adv.request(baseInput('search', 'search_candidate', 50, { taskId: 'task_after_timeout' }));
  const next = await waitTerminal(adv, 'after-timeout');
  assert.equal(next.phase, 'ready');
  assert.equal(next.mode, 'local_llm');
  assert.equal(next.taskId, 'task_after_timeout');
  assert.equal(next.requestId, 'ai_search_m_test_1_2');
  assert.equal(next.rawOutput, modelJson(fake.generateCalls[1], 'search', 'confirmed', SEARCH_ADVICE));
  assert.equal(adv.getAuditEntries().length, 2);
  assert.equal(adv.getAuditEntries()[1].mode, 'local_llm');
});

test('门面06：单飞最多一个在飞；重复触发合并；两个新请求依次取代，只保留最新待办；旧结果迟到入审计不发布', async () => {
  const slots = [];
  const fake = new FakeBackend(async (req) => {
    const d = deferred();
    slots.push({ req, d });
    return await d.promise;
  });
  const adv = new RA.RoleAdvisor(fake, validSpec(), 1500);
  adv.initializeRole('search');
  adv.request(baseInput('search', 'search_candidate', 10, { taskId: 'task_q_first' }));
  await waitUntil(() => slots.length === 1, 'q-first');
  const firstId = slots[0].req.requestId;
  assert.equal(firstId, 'ai_search_m_test_1_1');
  adv.request(baseInput('search', 'search_candidate', 10, { taskId: 'task_q_first' }));
  await sleep(20);
  assert.equal(slots.length, 1, '在飞相同输入应合并');
  adv.request(baseInput('search', 'search_candidate', 20, { taskId: 'task_q_superseded' }));
  assert.equal(adv.getDisplayState().taskId, 'task_q_superseded');
  assert.equal(adv.getDisplayState().requestId, 'ai_search_m_test_1_2');
  assert.equal(adv.getDisplayState().phase, 'loading');
  adv.request(baseInput('search', 'search_candidate', 50, { taskId: 'task_q_latest' }));
  const waiting = adv.getDisplayState();
  assert.equal(waiting.taskId, 'task_q_latest');
  assert.equal(waiting.requestId, 'ai_search_m_test_1_3');
  assert.equal(waiting.phase, 'loading');
  assert.equal(waiting.mode, 'local_llm');
  assert.equal(waiting.rawOutput, '');
  assert.equal(slots.length, 1, '旧在飞未结束前绝不并发启动待办');
  assert.ok(fake.cancelCalls.includes(firstId));

  slots[0].d.resolve({ rawText: modelJson(slots[0].req, 'search', 'suspected', SEARCH_ADVICE) });
  await waitUntil(() => slots.length === 2, 'q-latest-dispatched');
  assert.equal(slots[1].req.requestId, 'ai_search_m_test_1_3');
  assert.equal(fake.generateCalls.some((r) => r.requestId === 'ai_search_m_test_1_2'), false, '被覆盖的待办不应发往后端');
  assert.equal(fake.maxActive, 1, '单飞约束：后端同时最多 1 个生成');
  assert.equal(adv.getDisplayState().taskId, 'task_q_latest');
  assert.ok(['loading', 'thinking'].includes(adv.getDisplayState().phase), '旧请求结束后立即派发最新待办，已加载时可进入思考中');

  slots[1].d.resolve({ rawText: modelJson(slots[1].req, 'search', 'confirmed', SEARCH_ADVICE) });
  const final = await waitTerminal(adv, 'q-final');
  assert.equal(final.phase, 'ready');
  assert.equal(final.mode, 'local_llm');
  assert.equal(final.taskId, 'task_q_latest');
  assert.equal(final.requestId, 'ai_search_m_test_1_3');
  assert.equal(final.rawOutput, modelJson(slots[1].req, 'search', 'confirmed', SEARCH_ADVICE));
  assert.ok(final.rawOutput.includes('confirmed'));
  const audits = adv.getAuditEntries();
  assert.equal(audits.length, 2, '被取代的待办不产生审计；迟到旧请求留丢弃审计');
  assert.equal(audits[0].requestId, firstId);
  assert.equal(audits[0].mode, 'none');
  assert.ok(audits[0].rawOutput.includes('suspected'));
  assert.ok(audits[0].fallbackReason.includes('迟到') || audits[0].fallbackReason.includes('更新请求'));
  assert.equal(audits[1].requestId, 'ai_search_m_test_1_3');
  assert.equal(audits[1].mode, 'local_llm');
  assert.equal(final.auditCount, 2);
});

test('门面07：角色换代取消在飞并隔离迟到输出；串台角色、错配 trigger 不调用后端；切回后新角色正常研判', async () => {
  let firstScoutDeferred;
  const fake = new FakeBackend(async (req) => {
    if (req.role === 'scout') {
      if (!firstScoutDeferred) firstScoutDeferred = deferred();
      return await firstScoutDeferred.promise;
    }
    return { rawText: modelJson(req, 'search', 'confirmed', SEARCH_ADVICE) };
  });
  const adv = new RA.RoleAdvisor(fake, validSpec());
  adv.initializeRole('scout');
  adv.request(baseInput('scout', 'fire_observation', 50, { taskId: 'task_scout_old' }));
  await waitUntil(() => fake.generateCalls.length === 1 && firstScoutDeferred !== undefined, 'scout-generate');
  const scoutReq = { requestId: fake.generateCalls[0].requestId, spec: validSpec() };
  const oldScoutId = scoutReq.requestId;

  adv.initializeRole('relay');
  assert.equal(adv.getDisplayState().applicable, false);
  assert.equal(adv.getDisplayState().phase, 'not_applicable');
  assert.ok(fake.cancelCalls.includes(oldScoutId), '换代应取消旧角色在飞请求');
  assert.equal(adv.getAuditEntries().length, 1);
  assert.equal(adv.getAuditEntries()[0].mode, 'none');
  assert.ok(adv.getAuditEntries()[0].fallbackReason.includes('切换') || adv.getAuditEntries()[0].fallbackReason.includes('取消'));
  adv.request(baseInput('relay', 'fire_observation', 50));
  await sleep(20);
  assert.equal(fake.generateCalls.length, 1, 'relay 永不调用模型');

  adv.initializeRole('search');
  adv.request(baseInput('scout', 'fire_observation', 50, { taskId: 'task_wrong_role' }));
  await sleep(20);
  assert.equal(fake.generateCalls.length, 1, '当前是 search，角色 scout 的请求必须忽略');

  adv.request(baseInput('search', 'delivery_order', 50, { taskId: 'task_wrong_trigger' }));
  let s = await waitTerminal(adv, 'wrong-trigger');
  assert.equal(s.phase, 'rule_fallback');
  assert.equal(s.mode, 'rule_fallback');
  assert.ok(s.fallbackReason.includes('不匹配'), s.fallbackReason);
  assert.equal(fake.generateCalls.length, 1, '错配 trigger 直接规则兜底，不调用模型');

  adv.request(baseInput('search', 'search_candidate', 50, { taskId: 'task_search_new' }));
  s = await waitTerminal(adv, 'search-new');
  assert.equal(s.phase, 'ready');
  assert.equal(s.mode, 'local_llm');
  assert.equal(s.taskId, 'task_search_new');
  assert.equal(s.requestId, 'ai_search_m_test_1_3', 'seq：scout1、错配search2、合法search3；被忽略的串台/relay 不占号');
  assert.equal(fake.generateCalls.length, 2);
  const searchRaw = s.rawOutput;
  const countAfterReady = adv.getAuditEntries().length;
  assert.equal(countAfterReady, 3);

  firstScoutDeferred.resolve({ rawText: modelJson(scoutReq, 'scout', 'report_fire', { severity: 'high', recommendedRadius: 14, trend: 'growing' }) });
  await sleep(40);
  const after = adv.getDisplayState();
  assert.equal(after.requestId, 'ai_search_m_test_1_3');
  assert.equal(after.taskId, 'task_search_new');
  assert.equal(after.mode, 'local_llm');
  assert.equal(after.rawOutput, searchRaw);
  assert.equal(adv.getAuditEntries().length, countAfterReady, '旧代际迟到结果不得覆盖展示或新增有效结论审计');
});

test('门面08：审计环形缓冲上限30，旧记录淘汰；返回深拷贝外部改动不影响内部', async () => {
  const fake = new FakeBackend(async (req) => ({ rawText: modelJson(req, 'search', 'confirmed', SEARCH_ADVICE) }));
  const adv = new RA.RoleAdvisor(fake, validSpec());
  assert.equal(RA.MAX_AUDIT_ENTRIES, 30);
  adv.initializeRole('search');
  for (let i = 1; i <= 32; i++) {
    adv.request(baseInput('search', 'search_candidate', 50, { taskId: 'task_ring_' + i }));
    const s = await waitTerminal(adv, 'ring-' + i);
    assert.equal(s.requestId, 'ai_search_m_test_1_' + i);
  }
  let audits = adv.getAuditEntries();
  assert.equal(audits.length, 30);
  assert.equal(audits[0].requestId, 'ai_search_m_test_1_3', '最早的 1、2 应被淘汰');
  assert.equal(audits[29].requestId, 'ai_search_m_test_1_32');
  assert.equal(adv.getDisplayState().auditCount, 30);
  assert.equal(adv.getDisplayState().fallbackReason, '');
  audits[0].rawOutput = '外部篡改';
  audits[0].validationErrors.push('外部篡改');
  audits.pop();
  audits = adv.getAuditEntries();
  assert.equal(audits.length, 30);
  assert.notEqual(audits[0].rawOutput, '外部篡改');
  assert.equal(audits[0].validationErrors.length, 0);
  adv.initializeRole('relay');
  assert.equal(adv.getDisplayState().auditCount, 30, '切角色后保留审计计数');
  assert.equal(adv.getAuditEntries().length, 30);
});
