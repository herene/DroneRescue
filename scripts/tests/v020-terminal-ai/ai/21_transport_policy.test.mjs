import test from 'node:test';
import assert from 'node:assert/strict';
import { load, baseInput, validSpec, modelJson } from './helpers.mjs';

const R = await load('AiRules');
const P = await load('AiPolicy');
const PR = await load('AiPrompts');

function defaultObs() {
  return PR.resolveTransportObservationFor(baseInput('transport', 'delivery_order', 0));
}
function ctxFor(trigger = 'delivery_order', requestId = 'ai_transport_m_test_1_1') {
  return {
    requestId,
    role: 'transport',
    missionId: 'm_test_1',
    taskId: 'task_transport_1',
    trigger,
    promptVersion: 'delivery-v1',
    spec: validSpec()
  };
}
function advice(kitIds, total, checks = []) {
  return { kitIds, totalWeightKg: total, checks };
}
function runModel(decision, adv, obs = defaultObs(), extra = {}) {
  const ctx = ctxFor();
  const raw = modelJson(ctx, 'transport', decision, adv, extra);
  return { ctx, raw, outcome: P.applyTransportOrderPolicy(raw, ctx, obs) };
}

test('03 模型输出严格校验：合法包 proceed 被采用，checks 永远由规则重算（忽略模型伪造的 pass=false）', () => {
  const forged = [{ item: 'battery', pass: false, reason: '模型编造：电量不足' }, { item: 'payload', pass: false, reason: '编造' }];
  const { raw, outcome } = runModel('proceed', advice(['first_aid', 'water'], 1.5, forged));
  assert.equal(outcome.ok, true, outcome.errors.join('；'));
  assert.equal(outcome.conflict, false);
  assert.equal(outcome.ruleOutcome, 'proceed');
  assert.equal(outcome.output.decision, 'proceed');
  assert.equal(outcome.output.totalWeightKg, 1.5);
  assert.deepEqual(outcome.output.kitIds, ['first_aid', 'water']);
  assert.equal(outcome.output.checks.length, 7);
  for (const c of outcome.output.checks) assert.equal(c.pass, true, c.item);
  assert.ok(outcome.output.checks.find((c) => c.item === 'battery').reason.includes('92'));
  assert.equal(outcome.output.summary, '模拟本地模型给出的研判摘要');
  assert.ok(outcome.output.adviceText.includes('急救包×1'));
  assert.ok(outcome.output.adviceText.includes('饮用水×1'));
  assert.ok(outcome.output.adviceText.includes('1.5'));
  assert.ok(!outcome.output.adviceText.includes('模型编造'));
  assert.ok(P.serializeAdoptedOutput(outcome.output).includes('checks=battery:pass,payload:pass,coordinates:pass,hazard:pass,duplicate:pass,source:pass,inventory:pass'));
  assert.ok(raw.includes(forged[0].reason));
});

test('03 重复 id 表多件：first_aid+water+water 自报1.8kg 与规则一致则采用；两件之和不是1.8的误解不成立', () => {
  // ["first_aid","water"] 规则重算 1.5kg，模型自报原件示例的 1.8kg 必须被判不一致 → fallback
  const wrongTwo = runModel('proceed', advice(['first_aid', 'water'], 1.8));
  assert.equal(wrongTwo.outcome.ok, false);
  assert.equal(wrongTwo.outcome.conflict, false);
  assert.ok(wrongTwo.outcome.errors.some((e) => e.includes('自报 1.8kg') && e.includes('重算的 1.5kg 不一致')), wrongTwo.outcome.errors.join('；'));
  assert.equal(wrongTwo.outcome.output.decision, 'proceed');
  assert.deepEqual(wrongTwo.outcome.output.kitIds, ['first_aid', 'water']);
  assert.equal(wrongTwo.outcome.output.totalWeightKg, 1.5);
  assert.ok(wrongTwo.outcome.output.summary.startsWith('规则核查通过'));
  // 三件（含重复 water）规则重算 1.8kg
  const rightThree = runModel('proceed', advice(['first_aid', 'water', 'water'], 1.8));
  assert.equal(rightThree.outcome.ok, true, rightThree.outcome.errors.join('；'));
  assert.equal(rightThree.outcome.output.totalWeightKg, 1.8);
  assert.deepEqual(rightThree.outcome.output.kitIds, ['first_aid', 'water', 'water']);
  assert.ok(rightThree.outcome.output.adviceText.includes('急救包×1'));
  assert.ok(rightThree.outcome.output.adviceText.includes('饮用水×2'));
  // 容差 0.0005kg：差 0.0004 接受，差 0.0006 拒绝
  assert.equal(runModel('proceed', advice(['first_aid', 'water'], 1.5004)).outcome.ok, true);
  assert.equal(runModel('proceed', advice(['first_aid', 'water'], 1.5006)).outcome.ok, false);
  // 兼容三位小数四舍五入的表达（1.5000）
  assert.equal(runModel('proceed', advice(['water', 'water', 'first_aid'], 1.8)).outcome.ok, true);
});

test('03 自报重量缺失/类型错/NaN 均 fallback；不信任模型自算', () => {
  const bads = [
    advice(['first_aid', 'water'], undefined),
    advice(['first_aid', 'water'], '1.5'),
    advice(['first_aid', 'water'], null),
    advice(['first_aid', 'water'], NaN),
    advice(['first_aid', 'water'], Infinity),
    advice(['first_aid', 'water'], 1.49),
    advice(['first_aid', 'water'], 1.51)
  ];
  for (const adv of bads) {
    const { outcome } = runModel('proceed', adv);
    assert.equal(outcome.ok, false, JSON.stringify(adv));
    assert.ok(outcome.errors.length > 0);
    assert.equal(outcome.output.totalWeightKg, 1.5);
  }
});

test('03 白名单/库存上限/非字符串/空包/超长：模型建议包非法 → rule_fallback 规则包', () => {
  const badKits = [
    [],
    ['first_aid', 'water', 'medicine'],
    ['first_aid', 'water', 'water', 'water'],
    ['first_aid', 'water', 7],
    ['first_aid', null],
    new Array(25).fill('water')
  ];
  for (const kit of badKits) {
    const { outcome } = runModel('proceed', advice(kit, 1.5));
    assert.equal(outcome.ok, false, JSON.stringify(kit));
    assert.equal(outcome.conflict, false);
    assert.deepEqual(outcome.output.kitIds, ['first_aid', 'water']);
    assert.equal(outcome.output.totalWeightKg, 1.5);
    assert.ok(outcome.output.summary.startsWith('规则核查通过'));
  }
  // kitIds 非数组 / advice 缺失 / 非对象
  for (const adv of [{ kitIds: 'water', totalWeightKg: 0.3 }, 'first_aid', null, []]) {
    const { outcome } = runModel('proceed', adv);
    assert.equal(outcome.ok, false);
    assert.deepEqual(outcome.output.kitIds, ['first_aid', 'water']);
  }
  // proceed 必须覆盖 needsHint 每一项
  for (const [kit, total] of [[['water'], 0.3], [['first_aid'], 1.2], [['blanket'], 0.8], [['water', 'water'], 0.6]]) {
    const { outcome } = runModel('proceed', advice(kit, total));
    assert.equal(outcome.ok, false, JSON.stringify(kit));
    assert.ok(outcome.errors.some((e) => e.includes('未覆盖')));
  }
});

test('03 更保守的模型建议可保留：规则通过时 hold/reject（含仅 water 的 hold 包）被接受，无冲突', () => {
  for (const decision of ['hold_for_confirmation', 'reject']) {
    const { outcome } = runModel(decision, advice(['first_aid', 'water'], 1.5));
    assert.equal(outcome.ok, true, outcome.errors.join('；'));
    assert.equal(outcome.conflict, false);
    assert.equal(outcome.output.decision, decision);
    assert.equal(outcome.ruleOutcome, 'proceed');
    assert.equal(outcome.output.summary, '模拟本地模型给出的研判摘要');
  }
  const partialHold = runModel('hold_for_confirmation', advice(['water'], 0.3));
  assert.equal(partialHold.outcome.ok, true, partialHold.outcome.errors.join('；'));
  assert.equal(partialHold.outcome.output.decision, 'hold_for_confirmation');
  assert.equal(partialHold.outcome.output.totalWeightKg, 0.3);
});

test('03 硬约束不通过时模型 proceed/hold 一律无效：规则覆盖 reject，记 conflict=true 并保留规则 checks', () => {
  for (const [label, mutate] of [
    ['低电量', (o) => { o.constraints.battery = 20; }],
    ['目标在危险圈内', (o) => { o.targetPosition = { x: 75, y: 68 }; }],
    ['目标越界', (o) => { o.targetPosition = { x: 120, y: 45 }; }]
  ]) {
    for (const decision of ['proceed', 'hold_for_confirmation']) {
      const obs = defaultObs();
      mutate(obs);
      const { outcome } = runModel(decision, advice(['first_aid', 'water', 'water'], 1.8), obs);
      assert.equal(outcome.ok, true, label + ':' + outcome.errors.join('；'));
      assert.equal(outcome.conflict, true, label + '/' + decision);
      assert.equal(outcome.ruleOutcome, 'reject', label + '/' + decision);
      assert.equal(outcome.output.decision, 'reject', label + '/' + decision);
      assert.ok(outcome.output.summary.startsWith('规则结论：拒绝投送'), label);
      assert.ok(outcome.output.warnings[0].includes('规则冲突'), label);
      assert.deepEqual(outcome.output.kitIds, ['first_aid', 'water', 'water']);
      assert.equal(outcome.output.totalWeightKg, 1.8);
      assert.ok(outcome.output.checks.some((c) => !c.pass));
      assert.ok(!outcome.output.summary.includes('模拟本地模型'));
    }
  }
  // 模型自己已经 reject 且合法：保留其措辞，但结论仍是规则 reject，不算被覆盖
  const obs = defaultObs();
  obs.constraints.battery = 20;
  const rejected = runModel('reject', advice(['first_aid', 'water'], 1.5), obs);
  assert.equal(rejected.outcome.ok, true, rejected.outcome.errors.join('；'));
  assert.equal(rejected.outcome.output.decision, 'reject');
  assert.equal(rejected.outcome.ruleOutcome, 'reject');
  assert.equal(rejected.outcome.conflict, false);
  assert.equal(rejected.outcome.output.summary, '模拟本地模型给出的研判摘要');
});

test('03 模型建议包自身超载：校验合法但与载重硬约束冲突 → 规则改判 reject 记 conflict，重量取规则重算值', () => {
  const obs = defaultObs();
  obs.constraints.maxPayloadKg = 2.0; // 规则最小包 1.5kg 仍通过
  const baseRule = R.evaluateTransportRules(obs);
  assert.equal(baseRule.ruleOutcome, 'proceed');
  // 模型四件包（急救包1+饮用水2+保暖毯1）=1.2+0.6+0.8=2.6kg > 2.0kg，自报与规则重算相符
  const { outcome } = runModel('proceed', advice(['first_aid', 'water', 'water', 'blanket'], 2.6), obs);
  assert.equal(outcome.ok, true, outcome.errors.join('；'));
  assert.equal(outcome.conflict, true);
  assert.equal(outcome.ruleOutcome, 'reject');
  assert.equal(outcome.output.decision, 'reject');
  assert.equal(outcome.output.totalWeightKg, 2.6);
  assert.deepEqual(outcome.output.kitIds, ['first_aid', 'water', 'water', 'blanket']);
  const payload = outcome.output.checks.find((c) => c.item === 'payload');
  assert.equal(payload.pass, false);
  assert.ok(payload.reason.includes('2.6kg') && payload.reason.includes('超过 2kg'), payload.reason);
  assert.ok(outcome.output.summary.includes('拒绝投送'));
  // 同样订单模型更小的包 first_aid(1.2) 说 hold：规则不强制 reject（因为它没要求起飞）
  const smaller = runModel('hold_for_confirmation', advice(['first_aid'], 1.2), obs);
  assert.equal(smaller.outcome.ok, true, smaller.outcome.errors.join('；'));
  assert.equal(smaller.outcome.output.decision, 'hold_for_confirmation');
  assert.equal(smaller.outcome.output.checks.find((c) => c.item === 'payload').pass, true);
  // 自报 2.0kg 但实际 2.6kg：先被重量一致性校验拦下 → fallback 到规则包
  const lied = runModel('proceed', advice(['first_aid', 'water', 'water', 'blanket'], 2.0), obs);
  assert.equal(lied.outcome.ok, false);
  assert.equal(lied.outcome.conflict, false);
  assert.ok(lied.outcome.errors.some((e) => e.includes('不一致')), lied.outcome.errors.join('；'));
  assert.equal(lied.outcome.output.totalWeightKg, 1.5);
});

test('03 重复投送/来源人数目标不一致/库存不明：proceed 被覆盖为 hold；模型 hold 且包合法时本地化采用', () => {
  for (const [label, mutate] of [
    ['重复投送', (o) => { o.constraints.duplicateDelivery = true; }],
    ['来源冲突', (o) => { o.commandSource = 'manual_order'; }],
    ['人数变化', (o) => { o.commandPeopleCount = 2; }],
    ['目标变化', (o) => { o.commandTargetPosition = { x: 31, y: 45 }; }],
    ['需求超出库存', (o) => { o.inventory[1].qty = 0; }]
  ]) {
    const obs = defaultObs();
    mutate(obs);
    const proced = runModel('proceed', advice(['first_aid', 'water'], 1.5), obs);
    const held = runModel('hold_for_confirmation', advice(['first_aid', 'water'], 1.5), obs);
    if (label === '需求超出库存') {
      // water qty=0：模型要拿 water 已超库存上限，proceed/hold 的模型包都校验失败 → 规则兜底 hold、空包
      assert.equal(proced.outcome.ok, false, label + ' proceed');
      assert.equal(proced.outcome.conflict, false, label + ' proceed');
      assert.equal(proced.outcome.ruleOutcome, 'hold_for_confirmation', label + ' proceed');
      assert.equal(proced.outcome.output.decision, 'hold_for_confirmation', label + ' proceed');
      assert.deepEqual(proced.outcome.output.kitIds, [], label + ' proceed');
      assert.equal(proced.outcome.output.checks.find((c) => c.item === 'inventory').pass, false, label);
      assert.ok(proced.outcome.errors.some((e) => e.includes('超过库存 qty')), proced.outcome.errors.join('；'));
    } else {
      assert.equal(proced.outcome.ok, true, label + ':' + proced.outcome.errors.join('；'));
      assert.equal(proced.outcome.conflict, true, label);
      assert.equal(proced.outcome.ruleOutcome, 'hold_for_confirmation', label);
      assert.equal(proced.outcome.output.decision, 'hold_for_confirmation', label);
      assert.ok(proced.outcome.output.warnings.some((w) => w.includes('规则冲突')), label);
      assert.ok(proced.outcome.output.summary.includes('暂缓') || proced.outcome.output.summary.includes('人工确认'), label);
    }
    if (label === '需求超出库存') {
      // water qty=0：模型要拿 water 已超库存上限，校验失败回退规则兜底（规则保留 hold 且不给空库存包）
      assert.equal(held.outcome.ok, false, label);
      assert.equal(held.outcome.output.decision, 'hold_for_confirmation');
      assert.deepEqual(held.outcome.output.kitIds, []);
    } else {
      assert.equal(held.outcome.ok, true, label + ':' + held.outcome.errors.join('；'));
      assert.equal(held.outcome.conflict, false, label);
      assert.equal(held.outcome.ruleOutcome, 'hold_for_confirmation', label);
      assert.equal(held.outcome.output.decision, 'hold_for_confirmation', label);
    }
  }
  // 库存可用但重复投送：模型 hold 合法，checks 仍为规则核算（duplicate=false）
  const obs = defaultObs();
  obs.constraints.duplicateDelivery = true;
  const held = runModel('hold_for_confirmation', advice(['first_aid', 'water'], 1.5), obs);
  assert.equal(held.outcome.ok, true, held.outcome.errors.join('；'));
  assert.equal(held.outcome.conflict, false);
  assert.equal(held.outcome.ruleOutcome, 'hold_for_confirmation');
  assert.equal(held.outcome.output.decision, 'hold_for_confirmation');
  assert.equal(held.outcome.output.checks.find((c) => c.item === 'duplicate').pass, false);
  assert.equal(held.outcome.output.checks.find((c) => c.item === 'inventory').pass, true);
  // 模型 reject 时即使规则 hold 也一致拒绝，不记冲突
  const rejected = runModel('reject', advice(['first_aid', 'water'], 1.5), obs);
  assert.equal(rejected.outcome.ok, true, rejected.outcome.errors.join('；'));
  assert.equal(rejected.outcome.output.decision, 'reject');
  assert.equal(rejected.outcome.ruleOutcome, 'hold_for_confirmation');
  assert.equal(rejected.outcome.conflict, false);
});

test('03 信封与格式严格校验：角色/请求/提示词版本/mode/model 回显不符或夹带解释文字均 fallback', () => {
  const adv = advice(['first_aid', 'water'], 1.5);
  const badExtras = [
    { role: 'search' }, { role: 'scout' },
    { requestId: 'other_req' },
    { promptVersion: 'search-v1' },
    { schemaVersion: 'ai-advisor-v0' },
    { mode: 'rule_fallback' },
    { model: 'other-model' },
    { decision: 'launch_now' },
    { decision: 1 },
    { summary: '' },
    { summary: 'x'.repeat(401) },
    { summary: 123 },
    { evidence: [] },
    { evidence: ['ok', ''] },
    { evidence: 'not-array' },
    { evidence: new Array(9).fill('ok') },
    { warnings: new Array(9).fill('warn') },
    { warnings: [123] },
    { extraUnknownField: 'harmless-but-ignored' }
  ];
  for (const extra of badExtras) {
    const { outcome } = runModel('proceed', adv, defaultObs(), extra);
    if (extra.extraUnknownField) {
      assert.equal(outcome.ok, true, '额外未知字段不应影响合法输出');
    } else {
      assert.equal(outcome.ok, false, JSON.stringify(extra));
      assert.equal(outcome.conflict, false);
      assert.equal(outcome.output.decision, 'proceed');
      assert.deepEqual(outcome.output.kitIds, ['first_aid', 'water']);
      assert.ok(outcome.output.summary.startsWith('规则核查通过'), JSON.stringify(extra));
    }
  }
  // 缺失信封字段不强制，但存在则必须一致；合法整段 ```json 围栏可接受，前后夹带文字/非 JSON 拒绝
  const ctx = ctxFor();
  const raw = modelJson(ctx, 'transport', 'proceed', adv);
  assert.equal(P.applyTransportOrderPolicy('```json\n' + raw + '\n```', ctx, defaultObs()).ok, true);
  assert.equal(P.applyTransportOrderPolicy('```\n' + raw + '\n```', ctx, defaultObs()).ok, true);
  assert.equal(P.applyTransportOrderPolicy('这是结果：' + raw, ctx, defaultObs()).ok, false);
  assert.equal(P.applyTransportOrderPolicy(raw + ' 谢谢', ctx, defaultObs()).ok, false);
  assert.equal(P.applyTransportOrderPolicy('```json\n' + raw + '\n```\n```json\n' + raw + '\n```', ctx, defaultObs()).ok, false);
  assert.equal(P.applyTransportOrderPolicy('not json at all', ctx, defaultObs()).ok, false);
  assert.equal(P.applyTransportOrderPolicy('[]', ctx, defaultObs()).ok, false);
  assert.equal(P.applyTransportOrderPolicy('null', ctx, defaultObs()).ok, false);
  assert.equal(P.parseRawJsonRecord('').ok, false);
});

test('03 完成摘要策略：100% 且合法 report_success 采用模型摘要；未完成时模型声称成功越权 fallback incomplete', () => {
  const ctx = ctxFor('delivery_result');
  const obs = defaultObs();
  const goodRaw = modelJson(ctx, 'transport', 'report_success', '', { summary: '模拟投送完成：急救包与饮用水已送达目标点。' });
  const complete = P.applyTransportResultPolicy(goodRaw, ctx, obs, 100);
  assert.equal(complete.ok, true, complete.errors.join('；'));
  assert.equal(complete.conflict, false);
  assert.equal(complete.ruleOutcome, 'report_success');
  assert.equal(complete.output.decision, 'report_success');
  assert.equal(complete.output.summary, '模拟投送完成：急救包与饮用水已送达目标点。');
  assert.ok(complete.output.evidence.some((e) => e.includes('100%')));
  // 99% 模型谎称成功：校验失败（越权）→ incomplete 规则摘要，绝不报成功
  for (const p of [0, 50, 99.9, NaN]) {
    const early = P.applyTransportResultPolicy(goodRaw, ctx, obs, p);
    assert.equal(early.ok, false, 'p=' + p);
    assert.equal(early.conflict, false);
    assert.equal(early.ruleOutcome, 'incomplete');
    assert.equal(early.output.decision, 'incomplete');
    assert.ok(early.output.summary.includes('不能生成成功结论'));
    assert.ok(early.errors.some((e) => e.includes('越权')));
  }
  // 100% 时模型给别的 decision / 坏 JSON 也 fallback，但规则摘要本身是 report_success
  const wrongDecision = modelJson(ctx, 'transport', 'incomplete', '', { summary: '尚未完成' });
  const bad = P.applyTransportResultPolicy(wrongDecision, ctx, obs, 100);
  assert.equal(bad.ok, false);
  assert.equal(bad.ruleOutcome, 'report_success');
  assert.equal(bad.output.decision, 'report_success');
  assert.ok(bad.output.summary.includes('规则'));
  const nonjson = P.applyTransportResultPolicy('not json', ctx, obs, 100);
  assert.equal(nonjson.ok, false);
  assert.equal(nonjson.output.decision, 'report_success');
  // 模型摘要缺失/超长 fallback
  const emptySummary = modelJson(ctx, 'transport', 'report_success', '', { summary: '' });
  assert.equal(P.applyTransportResultPolicy(emptySummary, ctx, obs, 100).ok, false);
  const longSummary = modelJson(ctx, 'transport', 'report_success', '', { summary: '长'.repeat(401) });
  assert.equal(P.applyTransportResultPolicy(longSummary, ctx, obs, 100).ok, false);
});
