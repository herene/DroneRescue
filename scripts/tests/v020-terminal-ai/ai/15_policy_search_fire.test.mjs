import test from 'node:test';
import assert from 'node:assert/strict';
import { load, baseInput, validSpec, modelJson } from './helpers.mjs';

const R = await load('AiRules');
const P = await load('AiPolicy');
const PR = await load('AiPrompts');

function searchCtx(requestId = 'ai_search_m_test_1_1') {
  return { requestId, role: 'search', missionId: 'm_test_1', taskId: 'task_search_1', trigger: 'search_candidate', promptVersion: 'search-v1', spec: validSpec() };
}
function fireCtx(requestId = 'ai_scout_m_test_1_1') {
  return { requestId, role: 'scout', missionId: 'm_test_1', taskId: 'task_scout_1', trigger: 'fire_observation', promptVersion: 'fire-v1', spec: validSpec() };
}
function searchAdv(extra = {}) {
  return { priority: 'high', needsHint: ['first_aid', 'water'], handoffNote: 'A 区 (30,45) 证据达标，建议携带急救包与饮用水前往复核。', ...extra };
}
function fireAdv(extra = {}) {
  return { severity: 'high', recommendedRadius: 14, trend: 'growing', ...extra };
}
function runSearch(progress, decision, adv, extra = {}) {
  const ctx = searchCtx();
  const obs = PR.resolveSearchObservationFor(baseInput('search', 'search_candidate', progress));
  const raw = modelJson(ctx, 'search', decision, adv, extra);
  return { ctx, raw, outcome: P.applySearchPolicy(raw, ctx, obs) };
}
function runFire(progress, decision, adv, extra = {}) {
  const ctx = fireCtx();
  const obs = PR.resolveFireObservationFor(baseInput('scout', 'fire_observation', progress));
  const raw = modelJson(ctx, 'scout', decision, adv, extra);
  return { ctx, raw, outcome: P.applyFirePolicy(raw, ctx, obs) };
}

test('01 策略：证据达标(p50) 合法 confirmed 被采用为 local_llm 结论，字段来自模型、ruleOutcome 来自规则', () => {
  const { outcome, raw } = runSearch(50, 'confirmed', searchAdv(), { summary: 'A 区模拟候选证据达标，建议确认并交接。', evidence: ['置信度 0.784', '连续 4 帧'], warnings: [] });
  assert.equal(outcome.ok, true, outcome.errors.join('；'));
  assert.equal(outcome.conflict, false);
  assert.equal(outcome.ruleOutcome, 'confirmed');
  assert.equal(outcome.output.decision, 'confirmed');
  assert.equal(outcome.output.priority, 'high');
  assert.deepEqual(outcome.output.needsHint, ['first_aid', 'water']);
  assert.equal(outcome.output.handoffNote, 'A 区 (30,45) 证据达标，建议携带急救包与饮用水前往复核。');
  assert.equal(outcome.output.summary, 'A 区模拟候选证据达标，建议确认并交接。');
  assert.deepEqual(outcome.output.evidence, ['置信度 0.784', '连续 4 帧']);
  assert.ok(outcome.output.adviceText.includes('建议优先级：高'));
  assert.ok(outcome.output.adviceText.includes('急救包'));
  assert.ok(outcome.output.adviceText.includes('模拟候选') === false);
  assert.ok(raw.includes('0.784'));
  assert.ok(P.serializeAdoptedOutput(outcome.output).includes('decision=confirmed'));
  // 整段被合法 json 围栏包裹可接受
  assert.equal(P.applySearchPolicy('```json\n' + raw + '\n```', searchCtx(), PR.resolveSearchObservationFor(baseInput('search', 'search_candidate', 50))).ok, true);
});

test('01 策略：证据达标但模型更保守（suspected/false_alarm/continue_search）可保留审慎意见，不冲突', () => {
  for (const decision of ['suspected', 'false_alarm', 'continue_search']) {
    const { outcome } = runSearch(50, decision, searchAdv({ priority: 'low', needsHint: [], handoffNote: '模型更保守：建议人工复核。' }), { summary: '模型审慎结论。', evidence: ['证据虽达标但模型谨慎'] });
    assert.equal(outcome.ok, true, decision + ':' + outcome.errors.join('；'));
    assert.equal(outcome.conflict, false, decision);
    assert.equal(outcome.output.decision, decision);
    assert.equal(outcome.ruleOutcome, 'confirmed');
    assert.equal(outcome.output.summary, '模型审慎结论。');
    assert.deepEqual(outcome.output.needsHint, []);
    assert.ok(outcome.output.adviceText.includes('建议优先级：低'));
  }
});

test('01 策略：证据不足(p0/p20/p40) 模型不得升级 confirmed → fallback；非升级决策可采用', () => {
  for (const p of [0, 20, 40]) {
    const confirm = runSearch(p, 'confirmed', searchAdv());
    assert.equal(confirm.outcome.ok, false, 'p=' + p);
    assert.equal(confirm.outcome.conflict, false);
    assert.ok(confirm.outcome.errors.some((e) => e.includes('越权')), confirm.outcome.errors.join('；'));
    assert.equal(confirm.outcome.output.decision, p === 0 ? 'continue_search' : 'suspected');
    assert.ok(confirm.outcome.output.summary.startsWith('规则') || !confirm.outcome.output.summary.includes('模拟本地模型'));
    const suspected = runSearch(p, 'suspected', searchAdv({ priority: 'normal', needsHint: [], handoffNote: '仅疑似，请人工复核。' }), { summary: '模型认为疑似。', evidence: ['候选证据未达门槛'] });
    assert.equal(suspected.outcome.ok, true, 'p=' + p + ':' + suspected.outcome.errors.join('；'));
    assert.equal(suspected.outcome.conflict, false);
    assert.equal(suspected.outcome.output.decision, 'suspected');
    assert.equal(suspected.outcome.ruleOutcome, p === 0 ? 'continue_search' : 'suspected');
  }
  const p0continue = runSearch(0, 'continue_search', searchAdv({ priority: 'low', needsHint: [], handoffNote: '继续搜索。' }), { summary: '模型：继续搜索。', evidence: ['尚无候选'] });
  assert.equal(p0continue.outcome.ok, true);
  assert.equal(p0continue.outcome.output.decision, 'continue_search');
});

test('01 策略：非法枚举/缺字段/越界文本/错误回显一律严格拒绝并回退规则兜底', () => {
  const badExtras = [
    { decision: 'report_fire' }, { decision: '' }, { decision: 1 }, { decision: undefined },
    { summary: '' }, { summary: '   ' }, { summary: '长'.repeat(401) }, { summary: null },
    { evidence: [] }, { evidence: ['ok', ''] }, { evidence: ['ok', 1] }, { evidence: 'x' }, { evidence: new Array(9).fill('ok') }, { evidence: ['x'.repeat(161)] }, { evidence: undefined },
    { warnings: undefined }, { warnings: 'none' }, { warnings: [1] }, { warnings: new Array(9).fill('w') }, { warnings: ['w'.repeat(161)] },
    { role: 'scout' }, { role: 'transport' }, { requestId: 'ai_search_other' }, { promptVersion: 'fire-v1' }, { schemaVersion: 'v0' },
    { mode: 'rule_fallback' }, { mode: 'none' }, { model: 'other-model' }, { model: '' },
    { advice: undefined }, { advice: null }, { advice: 'confirmed' }, { advice: [] }
  ];
  for (const extra of badExtras) {
    const { outcome } = runSearch(50, 'confirmed', searchAdv(), extra);
    assert.equal(outcome.ok, false, JSON.stringify(extra).slice(0, 120));
    assert.equal(outcome.conflict, false, JSON.stringify(extra).slice(0, 120));
    assert.ok(outcome.errors.length > 0);
    assert.equal(outcome.ruleOutcome, 'confirmed');
    assert.equal(outcome.output.decision, 'confirmed');
    assert.ok(outcome.output.summary.includes('规则门槛'), JSON.stringify(extra).slice(0, 120));
    assert.equal(outcome.output.priority, 'high');
    assert.deepEqual(outcome.output.needsHint, ['first_aid', 'water']);
  }
  const badAdvs = [
    searchAdv({ priority: 'urgent' }), searchAdv({ priority: undefined }), searchAdv({ priority: 1 }),
    searchAdv({ needsHint: 'water' }), searchAdv({ needsHint: ['tent'] }), searchAdv({ needsHint: ['water', 'water'] }), searchAdv({ needsHint: ['water', 2] }), searchAdv({ needsHint: undefined }),
    searchAdv({ handoffNote: '' }), searchAdv({ handoffNote: '   ' }), searchAdv({ handoffNote: undefined }), searchAdv({ handoffNote: 5 }), searchAdv({ handoffNote: '长'.repeat(301) })
  ];
  for (const adv of badAdvs) {
    const { outcome } = runSearch(50, 'confirmed', adv);
    assert.equal(outcome.ok, false, JSON.stringify(adv).slice(0, 120));
    assert.equal(outcome.output.summary.includes('模拟本地模型'), false);
    assert.equal(outcome.output.priority, 'high');
  }
  // 非 JSON / 前后解释文字 / 多围栏 / 数组等
  const ctx = searchCtx();
  const obs = PR.resolveSearchObservationFor(baseInput('search', 'search_candidate', 50));
  const raw = modelJson(ctx, 'search', 'confirmed', searchAdv());
  assert.equal(P.applySearchPolicy('```json\n' + raw + '\n```\n```json\n' + raw + '\n```', ctx, obs).ok, false);
  assert.equal(P.applySearchPolicy('结论如下：' + raw, ctx, obs).ok, false);
  assert.equal(P.applySearchPolicy(raw + '。', ctx, obs).ok, false);
  assert.equal(P.applySearchPolicy('```yaml\n' + raw + '\n```', ctx, obs).ok, false);
  assert.equal(P.applySearchPolicy('', ctx, obs).ok, false);
  assert.equal(P.applySearchPolicy('[]', ctx, obs).ok, false);
  assert.equal(P.applySearchPolicy('{"decision":"confirmed"}', ctx, obs).ok, false);
});

test('02 策略：规则高危时只有模型给出四元组 report_fire/high/半径14/growing 才采用其措辞', () => {
  const { outcome } = runFire(50, 'report_fire', fireAdv({ recommendedRadius: 14, trend: 'growing' }), { summary: '模拟模型判断：C 区烟热持续，建议警戒 14。', evidence: ['烟雾评分 0.82', '火点评分 0.64', '连续 6 帧', '增长 18%/min'], warnings: [] });
  assert.equal(outcome.ok, true, outcome.errors.join('；'));
  assert.equal(outcome.conflict, false);
  assert.equal(outcome.ruleOutcome, 'report_fire');
  assert.equal(outcome.output.decision, 'report_fire');
  assert.equal(outcome.output.severity, 'high');
  assert.equal(outcome.output.recommendedRadius, 14);
  assert.equal(outcome.output.trend, 'growing');
  assert.ok(outcome.output.summary.startsWith('模拟模型判断'));
  assert.ok(outcome.output.adviceText.includes('建议警戒半径：14'));
  assert.ok(outcome.output.adviceText.includes('严重度：高危'));
});

test('02 策略回归（A7b/A7c）：高危规则固定的半径/趋势不得被模型改写——维持 report_fire/high 也不许缩圈、扩圈或改趋势', () => {
  const deviations = [
    { recommendedRadius: 10, trend: 'shrinking' },
    { recommendedRadius: 20, trend: 'stable' },
    { recommendedRadius: 14, trend: 'shrinking' },
    { recommendedRadius: 14, trend: 'stable' },
    { recommendedRadius: 14, trend: 'uncertain' },
    { recommendedRadius: 10, trend: 'growing' },
    { recommendedRadius: 20, trend: 'growing' },
    { recommendedRadius: 12.5, trend: 'growing' }
  ];
  for (const deviation of deviations) {
    const { outcome } = runFire(50, 'report_fire', fireAdv(deviation), { summary: '模拟模型：仍报高危，但自定义半径趋势。', evidence: ['模拟证据'], warnings: ['模型自定义提醒'] });
    assert.equal(outcome.ok, true, JSON.stringify(deviation));
    assert.equal(outcome.conflict, true, JSON.stringify(deviation));
    assert.equal(outcome.errors.length, 0);
    assert.equal(outcome.ruleOutcome, 'report_fire');
    assert.equal(outcome.output.decision, 'report_fire');
    assert.equal(outcome.output.severity, 'high');
    assert.equal(outcome.output.recommendedRadius, 14, JSON.stringify(deviation));
    assert.equal(outcome.output.trend, 'growing', JSON.stringify(deviation));
    // 整个输出来自规则：模型摘要/提醒/证据不混进最终建议
    assert.equal(outcome.output.summary.includes('模拟模型'), false);
    assert.equal(outcome.output.evidence.includes('模拟证据'), false);
    assert.equal(outcome.output.warnings.includes('模型自定义提醒'), false);
    assert.ok(outcome.output.warnings[0].includes('规则冲突'));
    assert.ok(outcome.output.warnings[0].includes('recommendedRadius=' + deviation.recommendedRadius), outcome.output.warnings[0]);
    assert.ok(outcome.output.warnings[0].includes('trend=' + deviation.trend), outcome.output.warnings[0]);
    assert.ok(outcome.output.adviceText.includes('建议警戒半径：14'));
    assert.ok(outcome.output.adviceText.includes('growing'));
    assert.equal(/shrinking|stable|uncertain/.test(outcome.output.adviceText), false, outcome.output.adviceText);
    assert.equal(/警戒半径：10|警戒半径：20|警戒半径：12\.5/.test(outcome.output.adviceText), false, outcome.output.adviceText);
    assert.ok(outcome.output.summary.includes('高危'));
    assert.equal(P.serializeAdoptedOutput(outcome.output).includes('模拟模型'), false);
  }
});

test('02 策略：规则高危时模型降级/取消（medium、recheck、continue_recon 等）被规则整体覆盖，conflict=true，固定 high/14/growing', () => {
  const attempts = [
    ['report_fire', fireAdv({ severity: 'medium', recommendedRadius: 18, trend: 'stable' })],
    ['report_fire', fireAdv({ severity: 'low', recommendedRadius: 12, trend: 'shrinking' })],
    ['recheck', fireAdv({ severity: 'high', recommendedRadius: 14, trend: 'growing' })],
    ['recheck', fireAdv({ severity: 'low', recommendedRadius: 10, trend: 'uncertain' })],
    ['continue_recon', fireAdv({ severity: 'low', recommendedRadius: 10, trend: 'shrinking' })],
    ['continue_recon', fireAdv({ severity: 'medium', recommendedRadius: 20, trend: 'growing' })]
  ];
  for (const [decision, adv] of attempts) {
    const { outcome } = runFire(50, decision, adv, { summary: '模型试图降级。', evidence: ['模型认为不严重'], warnings: ['模型自行警告'] });
    assert.equal(outcome.ok, true, decision + ':' + outcome.errors.join('；'));
    assert.equal(outcome.conflict, true, JSON.stringify(adv));
    assert.equal(outcome.ruleOutcome, 'report_fire');
    assert.equal(outcome.output.decision, 'report_fire');
    assert.equal(outcome.output.severity, 'high');
    assert.equal(outcome.output.recommendedRadius, 14);
    assert.equal(outcome.output.trend, 'growing');
    assert.ok(outcome.output.warnings[0].includes('规则冲突'), outcome.output.warnings[0]);
    assert.ok(outcome.output.summary.includes('规则判定为高危火情'));
    assert.equal(outcome.output.summary.includes('模型试图降级'), false);
    assert.ok(outcome.output.adviceText.includes('严重度：高危'));
  }
});

test('02 策略：规则高危时字段本身非法（半径出界/类型错/枚举错/缺摘要等）先 fallback ok=false，不记冲突', () => {
  const badAdvs = [
    fireAdv({ recommendedRadius: 9.99 }), fireAdv({ recommendedRadius: 20.01 }), fireAdv({ recommendedRadius: '14' }), fireAdv({ recommendedRadius: NaN }), fireAdv({ recommendedRadius: undefined }),
    fireAdv({ severity: 'extreme' }), fireAdv({ severity: undefined }), fireAdv({ trend: 'rising' }), fireAdv({ trend: undefined }), fireAdv({ severity: 'high', trend: 'growing', recommendedRadius: 14, extra: 'ignored' })
  ];
  for (const adv of badAdvs.slice(0, 9)) {
    const { outcome } = runFire(50, 'report_fire', adv);
    assert.equal(outcome.ok, false, JSON.stringify(adv));
    assert.equal(outcome.conflict, false);
    assert.equal(outcome.ruleOutcome, 'report_fire');
    assert.equal(outcome.output.decision, 'report_fire');
    assert.equal(outcome.output.severity, 'high');
    assert.equal(outcome.output.recommendedRadius, 14);
    assert.equal(outcome.output.trend, 'growing');
    assert.ok(outcome.output.summary.includes('规则判定为高危火情'));
  }
  // 额外未知字段不拒绝
  assert.equal(runFire(50, 'report_fire', badAdvs[9]).outcome.ok, true);
  // 非法的 decision 即使其他字段合法也 fallback
  for (const decision of ['confirmed', 'proceed', 'report', '', 7]) {
    const { outcome } = runFire(50, decision, fireAdv());
    assert.equal(outcome.ok, false, 'decision=' + decision);
    assert.equal(outcome.conflict, false);
    assert.equal(outcome.output.decision, 'report_fire');
  }
  for (const extra of [{ summary: '' }, { summary: '长'.repeat(401) }, { evidence: [] }, { evidence: 'x' }, { warnings: undefined }, { role: 'search' }, { promptVersion: 'search-v1' }, { mode: 'rule_fallback' }, { requestId: 'other' }, { schemaVersion: 'v0' }, { model: 'other' }]) {
    const { outcome } = runFire(50, 'report_fire', fireAdv(), extra);
    assert.equal(outcome.ok, false, JSON.stringify(extra).slice(0, 100));
    assert.equal(outcome.conflict, false);
    assert.equal(outcome.output.decision, 'report_fire');
    assert.equal(outcome.output.severity, 'high');
    assert.equal(outcome.output.recommendedRadius, 14);
  }
});

test('02 策略：证据不足时模型不得报火或给出 medium/high；低危时可保留更谨慎的 recheck/continue_recon', () => {
  const lowRiskDecisions = ['recheck', 'continue_recon'];
  for (const p of [0, 20, 30, 40]) {
    // 报火、抬严重度均非法 → fallback 到规则结论
    for (const [decision, severity] of [['report_fire', 'high'], ['report_fire', 'low'], ['report_fire', 'medium'], ['recheck', 'medium'], ['recheck', 'high'], ['continue_recon', 'medium'], ['continue_recon', 'high']]) {
      const adv = { severity, recommendedRadius: 16, trend: 'stable' };
      const { outcome } = runFire(p, decision, adv, { evidence: ['模型声称很严重'] });
      assert.equal(outcome.ok, false, 'p=' + p + ' ' + decision + '/' + severity);
      assert.equal(outcome.conflict, false);
      assert.equal(outcome.output.decision, P.fireRuleOnlyOutcome(PR.resolveFireObservationFor(baseInput('scout', 'fire_observation', p))).ruleOutcome);
      assert.equal(outcome.output.severity, 'low');
      assert.ok(outcome.output.summary.includes('未达高危') || outcome.output.summary.includes('证据不足'));
      assert.equal(outcome.output.summary.includes('模拟本地模型'), false);
    }
  }
  // p30/p40 规则 recheck：模型同判 recheck（low）采用模型措辞；模型说 continue_recon（更轻）被规则保持 recheck 并记冲突
  for (const p of [30, 40]) {
    const agree = runFire(p, 'recheck', { severity: 'low', recommendedRadius: 12, trend: 'uncertain' }, { summary: '模型：证据不足，建议复核。', evidence: ['烟雾与火焰评分偏低'] });
    assert.equal(agree.outcome.ok, true, agree.outcome.errors.join('；'));
    assert.equal(agree.outcome.conflict, false);
    assert.equal(agree.outcome.ruleOutcome, 'recheck');
    assert.equal(agree.outcome.output.decision, 'recheck');
    assert.equal(agree.outcome.output.severity, 'low');
    assert.equal(agree.outcome.output.recommendedRadius, 12);
    assert.equal(agree.outcome.output.summary, '模型：证据不足，建议复核。');
    const lighter = runFire(p, 'continue_recon', { severity: 'low', recommendedRadius: 10, trend: 'uncertain' }, { summary: '模型想只继续侦察。', evidence: ['低分'] });
    assert.equal(lighter.outcome.ok, true, lighter.outcome.errors.join('；'));
    assert.equal(lighter.outcome.conflict, true);
    assert.equal(lighter.outcome.output.decision, 'recheck');
    assert.equal(lighter.outcome.ruleOutcome, 'recheck');
    assert.ok(lighter.outcome.output.warnings.some((w) => w.includes('冲突')), JSON.stringify(lighter.outcome.output.warnings));
    assert.ok(lighter.outcome.output.summary.includes('需要复核') || lighter.outcome.output.summary.includes('复核观测'));
    assert.equal(lighter.outcome.output.summary.includes('模型想只'), false);
  }
  // p0/p10 规则 continue_recon：模型同判采用；模型更谨慎 recheck 也保留，不算冲突
  const p0 = runFire(0, 'continue_recon', { severity: 'low', recommendedRadius: 10, trend: 'uncertain' }, { summary: '模型：暂未发现高危，继续侦察。', evidence: ['仅有极弱单帧信号'] });
  assert.equal(p0.outcome.ok, true, p0.outcome.errors.join('；'));
  assert.equal(p0.outcome.conflict, false);
  assert.equal(p0.outcome.output.decision, 'continue_recon');
  assert.equal(p0.outcome.output.summary, '模型：暂未发现高危，继续侦察。');
  const p0prudent = runFire(0, 'recheck', { severity: 'low', recommendedRadius: 10, trend: 'uncertain' }, { summary: '模型：谨慎起见请复核。', evidence: ['信号弱'] });
  assert.equal(p0prudent.outcome.ok, true, p0prudent.outcome.errors.join('；'));
  assert.equal(p0prudent.outcome.conflict, false);
  assert.equal(p0prudent.outcome.output.decision, 'recheck');
  assert.equal(p0prudent.outcome.ruleOutcome, 'continue_recon');
});

test('规则兜底入口与稳定序列化/哈希：ok=false、不含模型措辞；stableStringify 键序无关；hashText 稳定', () => {
  const s = P.searchRuleOnlyOutcome(PR.resolveSearchObservationFor(baseInput('search', 'search_candidate', 50)));
  assert.equal(s.ok, false);
  assert.equal(s.ruleOutcome, 'confirmed');
  assert.equal(s.output.decision, 'confirmed');
  assert.ok(s.output.summary.includes('规则'));
  assert.equal(s.conflict, false);
  assert.deepEqual(s.errors, []);
  const f = P.fireRuleOnlyOutcome(PR.resolveFireObservationFor(baseInput('scout', 'fire_observation', 50)));
  assert.equal(f.ok, false);
  assert.equal(f.ruleOutcome, 'report_fire');
  assert.equal(f.output.severity, 'high');
  assert.equal(f.output.recommendedRadius, 14);
  assert.equal(f.output.trend, 'growing');
  assert.ok(f.output.adviceText.includes('建议警戒半径'));
  const a = P.stableStringify({ b: 1, a: { d: [2, 3], c: '中' }, e: undefined, f: null });
  const b = P.stableStringify({ f: null, a: { c: '中', d: [2, 3] }, b: 1, e: undefined });
  assert.equal(a, b);
  assert.equal(a, '{"a":{"c":"中","d":[2,3]},"b":1,"f":null}');
  assert.equal(P.hashText('abc'), P.hashText('abc'));
  assert.notEqual(P.hashText('abc'), P.hashText('abd'));
  assert.match(P.hashText(''), /^[0-9a-f]{16}$/);
  const serialized = P.serializeAdoptedOutput(f.output);
  assert.ok(serialized.includes('decision=report_fire'));
  assert.ok(serialized.includes('summary='));
  assert.ok(serialized.includes('advice='));
  assert.ok(serialized.includes('evidence='));
  assert.ok(serialized.includes('warnings='));
  assert.ok(!serialized.includes('\nadvice=建议'));
});
