// Independent verifier tests: deterministic rules for 01 search / 02 fire / 03 transport.
// These run against the shadow copy of the landed ArkTS sources, with no device and no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadShadow } from '../harness/lib.mjs';

const R = await loadShadow('model/ai/AiRules.ts');

const baseInput = (over = {}) => ({
  role: 'search', missionId: 'm1', taskId: 't1', trigger: 'search_candidate',
  progress: 50, battery: 100, position: { x: 20, y: 60 }, targetPosition: { x: 25, y: 40 }, ...over
});
const fireInput = (over = {}) => baseInput({ role: 'scout', trigger: 'fire_observation', ...over });
const transInput = (over = {}) => baseInput({ role: 'transport', trigger: 'delivery_order', position: { x: 12, y: 82 }, targetPosition: { x: 30, y: 45 }, ...over });

test('R1 search: evidence ladder from progress is honest and threshold-driven', () => {
  const p0 = R.deriveSearchObservation(baseInput({ progress: 0 }));
  assert.equal(p0.simulated, true);
  assert.equal(p0.detectorSource, 'simulated_vision');
  assert.equal(p0.candidate.detected, false);
  assert.equal(R.evaluateSearchRules(p0).ruleOutcome, 'continue_search');
  const p30 = R.deriveSearchObservation(baseInput({ progress: 30 }));
  assert.equal(p30.candidate.persistentFrames, 2);
  assert.ok(p30.candidate.confidence < 0.70);
  assert.equal(R.evaluateSearchRules(p30).ruleOutcome, 'suspected');
  const p50 = R.deriveSearchObservation(baseInput({ progress: 50 }));
  assert.equal(p50.candidate.persistentFrames, 4);
  assert.ok(Math.abs(p50.candidate.confidence - 0.784) < 1e-9);
  const r50 = R.evaluateSearchRules(p50);
  assert.equal(r50.ruleOutcome, 'confirmed');
  assert.equal(r50.evidenceSufficient, true);
  assert.deepEqual(r50.advice.needsHint.slice().sort(), ['first_aid', 'water']);
  assert.equal(r50.advice.priority, 'high');
});

test('R2 search: each of the five confirmed gates is necessary (single-field perturbations)', () => {
  const good = R.deriveSearchObservation(baseInput({ progress: 50 }));
  assert.equal(R.evaluateSearchRules(good).ruleOutcome, 'confirmed');
  const mutate = (fn) => { const o = structuredClone(good); fn(o); return R.evaluateSearchRules(o).ruleOutcome; };
  assert.notEqual(mutate((o) => { o.candidate.detected = false; }), 'confirmed');
  assert.notEqual(mutate((o) => { o.candidate.personCount = 0; }), 'confirmed');
  assert.notEqual(mutate((o) => { o.candidate.confidence = 0.699; }), 'confirmed');
  assert.notEqual(mutate((o) => { o.candidate.persistentFrames = 2; }), 'confirmed');
  assert.notEqual(mutate((o) => { o.candidate.insideSearchZone = false; }), 'confirmed');
  // Exact boundary values pass.
  assert.equal(mutate((o) => { o.candidate.personCount = 1; o.candidate.confidence = 0.70; o.candidate.persistentFrames = 3; }), 'confirmed');
});

test('R3 fire: high only with smoke>=0.70 AND flame>=0.50 AND persistent frames>=3; rule pins high/14/growing', () => {
  const obs = (over = {}) => ({ simulated: true, zone: 'C', sensorSource: 'simulated_smoke_flame', smokeScore: 0.70, flameScore: 0.50, hotspotArea: 120, growthRatePctPerMin: 18, persistentFrames: 3, wind: { speed: 3.2, direction: '东南风' }, ...over });
  const hi = R.evaluateFireRules(obs());
  assert.equal(hi.ruleOutcome, 'report_fire');
  assert.equal(hi.highRisk, true);
  assert.deepEqual({ s: hi.advice.severity, r: hi.advice.recommendedRadius, t: hi.advice.trend }, { s: 'high', r: 14, t: 'growing' });
  for (const over of [{ smokeScore: 0.699 }, { flameScore: 0.499 }, { persistentFrames: 2 }, { persistentFrames: 0, smokeScore: 0.3, flameScore: 0.2 }]) {
    assert.notEqual(R.evaluateFireRules(obs(over)).ruleOutcome, 'report_fire', JSON.stringify(over));
  }
  const low = R.evaluateFireRules(obs({ smokeScore: 0.30, flameScore: 0.15, persistentFrames: 2 }));
  assert.equal(low.ruleOutcome, 'recheck');
  assert.equal(low.highRisk, false);
  assert.ok(low.advice.recommendedRadius >= 10 && low.advice.recommendedRadius <= 20);
  const none = R.evaluateFireRules(obs({ smokeScore: 0.10, flameScore: 0.05, persistentFrames: 1 }));
  assert.equal(none.ruleOutcome, 'continue_recon');
  assert.equal(none.advice.severity, 'low');
});

test('R4 fire: derived simulated observation reaches high only at the declared progress and never before', () => {
  const before = R.evaluateFireRules(R.deriveFireObservation(fireInput({ progress: 44 })));
  assert.notEqual(before.ruleOutcome, 'report_fire');
  assert.equal(before.highRisk, false);
  for (const p of [45, 50, 75, 100]) {
    const r = R.evaluateFireRules(R.deriveFireObservation(fireInput({ progress: p })));
    assert.equal(r.ruleOutcome, 'report_fire', 'p=' + p);
    assert.equal(r.advice.severity, 'high');
    assert.equal(r.advice.recommendedRadius, 14);
    assert.equal(r.advice.trend, 'growing');
  }
  const obs = R.deriveFireObservation(fireInput({ progress: 50 }));
  assert.equal(obs.simulated, true);
  assert.equal(obs.zone, 'C');
  assert.equal(obs.persistentFrames, 6);
});

test('R5 transport: simulated inventory is fixed, rule-only plan is one item per needed id, weight computed by rule', () => {
  const inv = R.createSimulatedInventory();
  assert.deepEqual(inv.map((i) => [i.id, i.qty, i.weightKg]), [['first_aid', 1, 1.2], ['water', 2, 0.3], ['blanket', 1, 0.8]]);
  assert.deepEqual(R.KNOWN_KIT_IDS.slice().sort(), ['blanket', 'first_aid', 'water']);
  const obs = R.createSimulatedTransportObservation(transInput());
  assert.equal(obs.simulated, true);
  assert.equal(obs.constraints.minBattery, 25);
  assert.equal(obs.constraints.maxPayloadKg, 8);
  const r = R.evaluateTransportRules(obs);
  assert.equal(r.ruleOutcome, 'proceed');
  assert.deepEqual(r.planKitIds, ['first_aid', 'water']);
  assert.ok(Math.abs(r.advice.totalWeightKg - 1.5) < 1e-9);
  assert.equal(R.transportCheckPassed(r.advice, 'battery'), true);
});

test('R6 transport: kit weights use rule inventory arithmetic and reject unknown / over-quantity packs', () => {
  const inv = R.createSimulatedInventory();
  assert.ok(Math.abs(R.computeKitWeight(['first_aid', 'water', 'water', 'blanket'], inv).totalWeightKg - 2.6) < 1e-9);
  const over = R.computeKitWeight(['water', 'water', 'water'], inv);
  assert.equal(over.valid, false);
  assert.ok(over.exceededIds.includes('water'));
  assert.ok(Math.abs(over.totalWeightKg - 0.9) < 1e-9);
  const unknown = R.computeKitWeight(['first_aid', 'gold_bar'], inv);
  assert.equal(unknown.valid, false);
  assert.ok(unknown.unknownIds.includes('gold_bar'));
  const empty = R.computeKitWeight([], inv);
  assert.equal(empty.totalWeightKg, 0);
  assert.equal(empty.valid, true);
  assert.deepEqual(empty.unknownIds, []);
});

test('R7 transport: hard constraints battery<25, payload>8kg, out-of-range coords, hazard zone all reject', () => {
  const obs = R.createSimulatedTransportObservation(transInput());
  const withObs = (fn) => { const o = structuredClone(obs); fn(o); return R.evaluateTransportRules(o); };
  const b24 = withObs((o) => { o.constraints.battery = 24.9; });
  assert.equal(b24.ruleOutcome, 'reject');
  assert.equal(R.transportCheckPassed(b24.advice, 'battery'), false);
  const b25 = withObs((o) => { o.constraints.battery = 25; });
  assert.equal(b25.ruleOutcome, 'proceed');
  const heavy = withObs((o) => { o.inventory.find((i) => i.id === 'first_aid').weightKg = 9.0; });
  assert.equal(heavy.ruleOutcome, 'reject');
  assert.equal(R.transportCheckPassed(heavy.advice, 'payload'), false);
  // 8kg is not over the limit: weight exactly 8 passes.
  const exact8 = withObs((o) => { o.inventory.find((i) => i.id === 'first_aid').weightKg = 7.7; });
  assert.equal(exact8.ruleOutcome, 'proceed');
  for (const pos of [{ x: -0.1, y: 45 }, { x: 100.1, y: 45 }, { x: 30, y: NaN }]) {
    const r = withObs((o) => { o.targetPosition = pos; });
    assert.equal(r.ruleOutcome, 'reject', JSON.stringify(pos));
    assert.equal(R.transportCheckPassed(r.advice, 'coordinates'), false);
  }
  // Hazard zone: centered at (75,68) radius 14. Boundary is inside; just outside by 0.01 is allowed.
  // Keep the other constraints satisfiable: use a lighter inventory so payload still passes.
  const hz = withObs((o) => { o.inventory.forEach((i) => { i.weightKg = 0.1; }); o.targetPosition = { x: 75, y: 68 }; });
  assert.equal(hz.ruleOutcome, 'reject');
  assert.equal(R.transportCheckPassed(hz.advice, 'hazard'), false);
  const hzEdge = withObs((o) => { o.inventory.forEach((i) => { i.weightKg = 0.1; }); o.targetPosition = { x: 89, y: 68 }; });
  assert.equal(hzEdge.ruleOutcome, 'reject');
  const hzOut = withObs((o) => { o.inventory.forEach((i) => { i.weightKg = 0.1; }); o.targetPosition = { x: 89.01, y: 68 }; });
  assert.equal(hzOut.ruleOutcome, 'proceed');
});

test('R8 transport: duplicate delivery and command/card source conflict require confirmation (hold)', () => {
  const obs = R.createSimulatedTransportObservation(transInput());
  const dup = structuredClone(obs); dup.constraints.duplicateDelivery = true;
  const rDup = R.evaluateTransportRules(dup);
  assert.equal(rDup.ruleOutcome, 'hold_for_confirmation');
  assert.equal(R.transportCheckPassed(rDup.advice, 'duplicate'), false);
  const variants = [
    { commandSource: 'fire_detected' },
    { commandSource: 'relay_ready' },
    { commandPeopleCount: 2 },
    { commandTargetPosition: { x: 31, y: 45 } }
  ];
  for (const v of variants) {
    const o = structuredClone(obs); Object.assign(o, v);
    const r = R.evaluateTransportRules(o);
    assert.equal(r.ruleOutcome, 'hold_for_confirmation', JSON.stringify(v));
    assert.equal(R.transportCheckPassed(r.advice, 'source'), false);
  }
  const matching = structuredClone(obs); matching.commandSource = 'person_found'; matching.commandPeopleCount = 1; matching.commandTargetPosition = { x: 30, y: 45 };
  assert.equal(R.evaluateTransportRules(matching).ruleOutcome, 'proceed');
});

test('R9 transport: unknown needs or empty needs fail safely (never proceed on a fabricated plan)', () => {
  const obs = R.createSimulatedTransportObservation(transInput());
  const unknownNeed = structuredClone(obs); unknownNeed.needsHint = ['first_aid', 'plasma'];
  const r1 = R.evaluateTransportRules(unknownNeed);
  assert.notEqual(r1.ruleOutcome, 'proceed');
  const empty = structuredClone(obs); empty.needsHint = [];
  const r2 = R.evaluateTransportRules(empty);
  assert.notEqual(r2.ruleOutcome, 'proceed');
});

test('R10 delivery result: incomplete below 100%; success summary only at 100% per rules', () => {
  const obs = R.createSimulatedTransportObservation(transInput());
  assert.equal(R.evaluateDeliveryResultRules(obs, 70).ruleOutcome, 'incomplete');
  assert.equal(R.evaluateDeliveryResultRules(obs, 99).ruleOutcome, 'incomplete');
  assert.equal(R.evaluateDeliveryResultRules(obs, 100).ruleOutcome, 'report_success');
  const info = R.evaluateDeliveryResultRules(obs, 100);
  assert.ok(info.summary.includes('规则'));
  assert.ok(info.evidence.some((e) => e.includes('规则')));
});

test('R11 observation override is only accepted for its matching role and shape; non-AI roles get none', () => {
  const searchObs = R.deriveSearchObservation(baseInput({ progress: 50 }));
  assert.ok(R.resolveObservation(baseInput({ observation: searchObs }), 'search'));
  assert.equal(R.resolveObservation(baseInput({ observation: searchObs }), 'scout'), undefined);
  assert.equal(R.resolveObservation(baseInput({ observation: searchObs }), 'transport'), undefined);
  assert.equal(R.resolveObservation(fireInput({ observation: searchObs }), 'relay'), undefined);
  assert.equal(R.resolveObservation(fireInput({ observation: searchObs }), 'coordinate'), undefined);
  assert.equal(R.resolveObservation(baseInput({ observation: { nonsense: true } }), 'search'), undefined);
});
