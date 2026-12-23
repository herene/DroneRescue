import test from 'node:test';
import assert from 'node:assert/strict';
import { load, baseInput } from './helpers.mjs';

const R = await load('AiRules');
const PR = await load('AiPrompts');

function defaultObs() {
  return PR.resolveTransportObservationFor(baseInput('transport', 'delivery_order', 0));
}
function checkMap(rule) {
  const m = {};
  for (const c of rule.advice.checks) m[c.item] = c;
  return m;
}

test('03 库存与占位规格：模拟库存只存在于 AI 模块，默认订单 1 人 first_aid+water', () => {
  const obs = defaultObs();
  assert.equal(obs.simulated, true);
  assert.equal(obs.orderSource, 'person_found');
  assert.equal(obs.peopleCount, 1);
  assert.deepEqual(obs.targetPosition, { x: 30, y: 45 });
  assert.deepEqual(obs.needsHint, ['first_aid', 'water']);
  assert.deepEqual(obs.inventory, [
    { id: 'first_aid', name: '急救包', qty: 1, weightKg: 1.2 },
    { id: 'water', name: '饮用水', qty: 2, weightKg: 0.3 },
    { id: 'blanket', name: '保暖毯', qty: 1, weightKg: 0.8 }
  ]);
  assert.equal(obs.constraints.battery, 92);
  assert.equal(obs.constraints.minBattery, 25);
  assert.equal(obs.constraints.maxPayloadKg, 8);
  assert.equal(obs.constraints.duplicateDelivery, false);
  assert.deepEqual(obs.constraints.hazardZones, [{ center: { x: 75, y: 68 }, radius: 14 }]);
  // 调用方传入的 observations 对象没有被规则函数写坏
  const again = defaultObs();
  again.inventory[0].qty = 99;
  assert.equal(defaultObs().inventory[0].qty, 1);
});

test('03 重量核算：kitIds 每个元素计 1 件，重复 id 表多件，按出现次数×weightKg 求和', () => {
  const inv = R.createSimulatedInventory();
  const cases = [
    [[], 0, [], [], true],
    [['first_aid'], 1.2, [], [], true],
    [['water'], 0.3, [], [], true],
    [['first_aid', 'water'], 1.5, [], [], true],
    [['first_aid', 'water', 'water'], 1.8, [], [], true],
    [['water', 'first_aid', 'water'], 1.8, [], [], true],
    [['blanket', 'blanket'], 1.6, [], ['blanket'], false],
    [['water', 'water', 'water'], 0.9, [], ['water'], false],
    [['first_aid', 'water', 'water', 'blanket'], 2.6, [], [], true],
    [['first_aid', 'medicine'], 1.2, ['medicine'], [], false],
    [['first_aid', 'water', 'water', 'water', 'blanket'], 2.9, [], ['water'], false]
  ];
  for (const [kit, total, unknown, exceeded, valid] of cases) {
    const r = R.computeKitWeight(kit, inv);
    assert.equal(r.totalWeightKg, total, JSON.stringify(kit));
    assert.deepEqual(r.unknownIds, unknown, JSON.stringify(kit));
    assert.deepEqual(r.exceededIds, exceeded, JSON.stringify(kit));
    assert.equal(r.valid, valid, JSON.stringify(kit));
  }
});

test('03 规则默认订单 proceed：7 项逐项核查全部 pass，建议包 first_aid+water=1.5kg', () => {
  const obs = defaultObs();
  const rule = R.evaluateTransportRules(obs);
  assert.equal(rule.ruleOutcome, 'proceed');
  assert.deepEqual(rule.planKitIds, ['first_aid', 'water']);
  assert.deepEqual(rule.advice.kitIds, ['first_aid', 'water']);
  assert.equal(rule.advice.totalWeightKg, 1.5);
  assert.equal(rule.advice.checks.length, 7);
  assert.deepEqual(rule.advice.checks.map((c) => c.item), ['battery', 'payload', 'coordinates', 'hazard', 'duplicate', 'source', 'inventory']);
  for (const c of rule.advice.checks) {
    assert.equal(c.pass, true, c.item + ': ' + c.reason);
    assert.ok(typeof c.reason === 'string' && c.reason.length > 0);
  }
  const m = checkMap(rule);
  assert.ok(m.battery.reason.includes('92'));
  assert.ok(m.battery.reason.includes('25'));
  assert.ok(m.payload.reason.includes('规则按库存表核算载重 1.5kg'));
  assert.ok(m.payload.reason.includes('不超过 8kg 上限'));
  assert.ok(m.hazard.reason.includes('危险'));
  assert.equal(rule.warnings.length, 0);
  assert.ok(rule.summary.includes('急救包'));
  assert.ok(rule.summary.includes('饮用水'));
  assert.ok(rule.evidence.some((s) => s.includes('simulated')));
});

test('03 电量硬约束：<25% reject，=25% 恰好通过，NaN 失败关闭', () => {
  for (const [battery, expect] of [[24.999, 'reject'], [25, 'proceed'], [24, 'reject'], [NaN, 'reject'], [Infinity, 'reject']]) {
    const obs = defaultObs();
    obs.constraints.battery = battery;
    const rule = R.evaluateTransportRules(obs);
    assert.equal(rule.ruleOutcome, expect, 'battery=' + battery);
    assert.equal(checkMap(rule).battery.pass, expect === 'proceed');
  }
});

test('03 载重硬约束：规则包 first_aid+water=1.5kg，上限 8kg 通过、低于 1.5kg 拒绝；超库存/未知需求待确认', () => {
  for (const [limit, expect] of [[8, 'proceed'], [1.5, 'proceed'], [1.499, 'reject'], [0, 'reject'], [NaN, 'reject']]) {
    const obs = defaultObs();
    obs.constraints.maxPayloadKg = limit;
    const rule = R.evaluateTransportRules(obs);
    assert.equal(rule.ruleOutcome, expect, 'maxPayloadKg=' + limit);
    assert.equal(checkMap(rule).payload.pass, expect === 'proceed');
  }
  // 需求超出库存可用量：inventory 不通过 → hold_for_confirmation（不是直接 reject）
  const short = defaultObs();
  short.inventory[1].qty = 0;
  const shortRule = R.evaluateTransportRules(short);
  assert.equal(shortRule.ruleOutcome, 'hold_for_confirmation');
  assert.equal(checkMap(shortRule).inventory.pass, false);
  // 需求枚举不认识：需求不明，暂缓
  const unknown = defaultObs();
  unknown.needsHint = ['first_aid', 'medicine'];
  const unknownRule = R.evaluateTransportRules(unknown);
  assert.equal(unknownRule.ruleOutcome, 'hold_for_confirmation');
  assert.ok(checkMap(unknownRule).inventory.reason.includes('medicine'));
  assert.deepEqual(unknownRule.advice.kitIds, []);
  assert.equal(unknownRule.advice.totalWeightKg, 0);
  // 空需求不明
  const empty = defaultObs();
  empty.needsHint = [];
  assert.equal(R.evaluateTransportRules(empty).ruleOutcome, 'hold_for_confirmation');
});

test('03 坐标与危险圈：越界/NaN 拒绝；圆内与边界(距离≤14)拒绝，圆外通过', () => {
  const cases = [
    [{ x: -0.01, y: 45 }, 'reject'],
    [{ x: 100.01, y: 45 }, 'reject'],
    [{ x: 30, y: -1 }, 'reject'],
    [{ x: 30, y: 101 }, 'reject'],
    [{ x: NaN, y: 45 }, 'reject'],
    [{ x: 75, y: 68 }, 'reject'],
    [{ x: 89, y: 68 }, 'reject'],
    [{ x: 61, y: 68 }, 'reject'],
    [{ x: 75, y: 82 }, 'reject'],
    [{ x: 89.01, y: 68 }, 'proceed'],
    [{ x: 30, y: 45 }, 'proceed'],
    [{ x: 100, y: 100 }, 'proceed']
  ];
  for (const [target, expect] of cases) {
    const obs = defaultObs();
    obs.targetPosition = target;
    const rule = R.evaluateTransportRules(obs);
    assert.equal(rule.ruleOutcome, expect, JSON.stringify(target));
    const m = checkMap(rule);
    if (expect === 'proceed') {
      assert.equal(m.coordinates.pass, true);
      assert.equal(m.hazard.pass, true);
    } else {
      assert.equal(m.hazard.pass, false);
      if (Number.isFinite(target.x) && Number.isFinite(target.y) && target.x >= 0 && target.x <= 100 && target.y >= 0 && target.y <= 100) {
        assert.equal(m.coordinates.pass, true, JSON.stringify(target));
        assert.ok(m.hazard.reason.includes('危险圈内'), JSON.stringify(target));
      } else {
        assert.equal(m.coordinates.pass, false, JSON.stringify(target));
      }
    }
  }
});

test('03 重复投送与来源/人数/目标不一致 → hold_for_confirmation；规则不把 hold 升级成 proceed', () => {
  const cases = [
    (o) => { o.constraints.duplicateDelivery = true; },
    (o) => { o.commandSource = 'manual_order'; },
    (o) => { o.commandPeopleCount = 2; },
    (o) => { o.commandTargetPosition = { x: 30.5, y: 45 }; },
    (o) => { o.orderSource = ''; },
    (o) => { o.commandTargetPosition = { x: NaN, y: 45 }; }
  ];
  for (const mutate of cases) {
    const obs = defaultObs();
    mutate(obs);
    const rule = R.evaluateTransportRules(obs);
    assert.equal(rule.ruleOutcome, 'hold_for_confirmation', mutate.toString());
    assert.equal(checkMap(rule).source.pass && checkMap(rule).duplicate.pass, false);
    assert.ok(rule.warnings.length >= 1);
    assert.ok(rule.summary.includes('暂缓'));
  }
  // 一致的 PC 指令信息不触发待确认
  const ok = defaultObs();
  ok.commandSource = 'person_found';
  ok.commandPeopleCount = 1;
  ok.commandTargetPosition = { x: 30, y: 45 };
  assert.equal(R.evaluateTransportRules(ok).ruleOutcome, 'proceed');
  // 多个硬约束同时失败：reject 优先于 hold
  const mixed = defaultObs();
  mixed.constraints.battery = 10;
  mixed.constraints.duplicateDelivery = true;
  const r = R.evaluateTransportRules(mixed);
  assert.equal(r.ruleOutcome, 'reject');
  assert.ok(r.warnings.length >= 2);
});

test('03 完成摘要规则：仅 progress>=100 且有限才 report_success，否则 incomplete', () => {
  const obs = defaultObs();
  const ok = R.evaluateDeliveryResultRules(obs, 100);
  assert.equal(ok.ruleOutcome, 'report_success');
  assert.equal(ok.decision, 'report_success');
  assert.ok(ok.summary.includes('规则'));
  assert.ok(R.evaluateDeliveryResultRules(obs, 150).ruleOutcome === 'report_success');
  for (const p of [0, 50, 99, 99.999, NaN, -10]) {
    const r = R.evaluateDeliveryResultRules(obs, p);
    assert.equal(r.ruleOutcome, 'incomplete', 'p=' + p);
    assert.equal(r.decision, 'incomplete');
    assert.ok(r.warnings.some((s) => s.includes('不得报告成功')));
  }
});

test('03 规则兜底入口：默认订单 proceed/1.5kg，不信任模型且 ok=false', async () => {
  const P = await load('AiPolicy');
  const outcome = P.transportOrderRuleOnlyOutcome(defaultObs());
  assert.equal(outcome.ok, false);
  assert.equal(outcome.ruleOutcome, 'proceed');
  assert.equal(outcome.output.decision, 'proceed');
  assert.deepEqual(outcome.output.kitIds, ['first_aid', 'water']);
  assert.equal(outcome.output.totalWeightKg, 1.5);
  assert.ok(outcome.output.adviceText.includes('1.5'));
  const incomplete = P.transportResultRuleOnlyOutcome(defaultObs(), 99);
  assert.equal(incomplete.output.decision, 'incomplete');
  const complete = P.transportResultRuleOnlyOutcome(defaultObs(), 100);
  assert.equal(complete.output.decision, 'report_success');
});
