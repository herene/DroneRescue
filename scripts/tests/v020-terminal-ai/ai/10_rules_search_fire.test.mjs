import test from 'node:test';
import assert from 'node:assert/strict';
import { load, baseInput } from './helpers.mjs';

const R = await load('AiRules');
const T = await load('AiTypes');
const PR = await load('AiPrompts');

test('01 搜索：仿真的 candidate 检测/置信度/覆盖度随进度变化，字段与原件同名', () => {
  const p0 = R.deriveSearchObservation(baseInput('search', 'search_candidate', 0));
  assert.equal(p0.simulated, true);
  assert.equal(p0.zone, 'A');
  assert.equal(p0.detectorSource, 'simulated_vision');
  assert.equal(p0.candidate.detected, false);
  assert.equal(p0.candidate.personCount, 0);
  assert.equal(p0.candidate.confidence, 0);
  assert.equal(p0.candidate.persistentFrames, 0);
  assert.equal(p0.candidate.insideSearchZone, true);
  assert.equal(p0.coverage.searchedCells, 0);
  assert.equal(p0.coverage.totalCells, 60);
  const p10 = R.deriveSearchObservation(baseInput('search', 'search_candidate', 10));
  assert.equal(p10.candidate.detected, false);
  assert.equal(p10.candidate.persistentFrames, 0);
  const p20 = R.deriveSearchObservation(baseInput('search', 'search_candidate', 20));
  assert.equal(p20.candidate.persistentFrames, 1);
  assert.equal(p20.candidate.detected, true);
  assert.equal(p20.candidate.personCount, 1);
  assert.equal(p20.candidate.confidence, 0.496);
  const p40 = R.deriveSearchObservation(baseInput('search', 'search_candidate', 40));
  assert.equal(p40.candidate.persistentFrames, 3);
  assert.equal(p40.candidate.confidence, 0.688);
  const p50 = R.deriveSearchObservation(baseInput('search', 'search_candidate', 50));
  assert.equal(p50.candidate.persistentFrames, 4);
  assert.equal(p50.candidate.confidence, 0.784);
  assert.equal(p50.coverage.searchedCells, 30);
  assert.equal(p50.candidate.position.x, 30);
  assert.equal(p50.candidate.position.y, 45);
  const p60 = R.deriveSearchObservation(baseInput('search', 'search_candidate', 60));
  assert.equal(p60.candidate.persistentFrames, 5);
  assert.equal(p60.candidate.confidence, 0.88);
  const p100 = R.deriveSearchObservation(baseInput('search', 'search_candidate', 100));
  assert.equal(p100.candidate.persistentFrames, 9);
  assert.equal(p100.candidate.confidence, 0.88);
  assert.equal(p100.coverage.searchedCells, 60);
});

test('01 搜索：规则兜底 p0 continue_search；p40 置信度不足只 suspected；p50/p60 confirmed 且高危', () => {
  const r0 = R.evaluateSearchRules(R.deriveSearchObservation(baseInput('search', 'search_candidate', 0)));
  assert.equal(r0.ruleOutcome, 'continue_search');
  assert.equal(r0.evidenceSufficient, false);
  assert.equal(r0.advice.priority, 'low');
  const r20 = R.evaluateSearchRules(R.deriveSearchObservation(baseInput('search', 'search_candidate', 20)));
  assert.equal(r20.ruleOutcome, 'suspected');
  assert.equal(r20.advice.priority, 'normal');
  assert.deepEqual(r20.advice.needsHint, []);
  const r40 = R.evaluateSearchRules(R.deriveSearchObservation(baseInput('search', 'search_candidate', 40)));
  assert.equal(r40.ruleOutcome, 'suspected');
  assert.equal(r40.evidenceSufficient, false);
  assert.ok(r40.warnings.some((s) => s.includes('0.688')));
  const r50 = R.evaluateSearchRules(R.deriveSearchObservation(baseInput('search', 'search_candidate', 50)));
  assert.equal(r50.ruleOutcome, 'confirmed');
  assert.equal(r50.evidenceSufficient, true);
  assert.equal(r50.advice.priority, 'high');
  assert.deepEqual(r50.advice.needsHint, ['first_aid', 'water']);
  assert.ok(r50.evidence.some((s) => s.includes('0.784')));
  assert.ok(r50.evidence.some((s) => s.includes('4 帧')));
  const r60 = R.evaluateSearchRules(R.deriveSearchObservation(baseInput('search', 'search_candidate', 60)));
  assert.equal(r60.ruleOutcome, 'confirmed');
});

test('01 搜索：人工观测 confirmed 四条件缺一不可，恰好达标才确认', () => {
  const obs = R.deriveSearchObservation(baseInput('search', 'search_candidate', 50));
  obs.simulated = false;
  const good = { detected: true, personCount: 1, confidence: 0.70, persistentFrames: 3, insideSearchZone: true, position: { x: 30, y: 45 } };
  obs.candidate = { ...good };
  assert.equal(R.evaluateSearchRules(obs).ruleOutcome, 'confirmed');
  const variants = [
    { detected: false, personCount: 1, confidence: 0.99, persistentFrames: 9, insideSearchZone: true },
    { detected: true, personCount: 0, confidence: 0.99, persistentFrames: 9, insideSearchZone: true },
    { detected: true, personCount: 1, confidence: 0.699, persistentFrames: 9, insideSearchZone: true },
    { detected: true, personCount: 1, confidence: 0.99, persistentFrames: 2, insideSearchZone: true },
    { detected: true, personCount: 1, confidence: 0.99, persistentFrames: 9, insideSearchZone: false },
    { detected: true, personCount: 1, confidence: NaN, persistentFrames: 9, insideSearchZone: true },
    { detected: true, personCount: 1, confidence: 0.99, persistentFrames: NaN, insideSearchZone: true }
  ];
  for (const v of variants) {
    obs.candidate = { ...good, ...v };
    assert.notEqual(R.evaluateSearchRules(obs).ruleOutcome, 'confirmed', JSON.stringify(v));
  }
  obs.candidate = { ...good, detected: false };
  assert.equal(R.evaluateSearchRules(obs).ruleOutcome, 'continue_search');
  obs.candidate = { ...good, insideSearchZone: false };
  assert.equal(R.evaluateSearchRules(obs).ruleOutcome, 'suspected');
});

test('01 搜索：输入自带 observation 优先于仿真，非法或他角色观测回退仿真', () => {
  const custom = {
    simulated: false, zone: 'B', detectorSource: 'test_detector',
    coverage: { searchedCells: 42, totalCells: 60 },
    candidate: { detected: true, personCount: 2, confidence: 0.91, persistentFrames: 5, position: { x: 55, y: 33 }, insideSearchZone: true }
  };
  const input = baseInput('search', 'search_candidate', 0, { observation: custom });
  const obs = R.resolveObservation(input, 'search');
  assert.equal(obs.zone, 'B');
  assert.equal(obs.detectorSource, 'test_detector');
  assert.equal(obs.candidate.confidence, 0.91);
  const r = R.evaluateSearchRules(obs);
  assert.equal(r.ruleOutcome, 'confirmed');
  assert.ok(r.advice.handoffNote.includes('55'));
  assert.equal(R.resolveObservation({ ...baseInput('search', 'search_candidate', 20), observation: { role: 'scout', smokeScore: 0.82, flameScore: 0.64, persistentFrames: 6 } }, 'search'), undefined);
  const fallback = PR.resolveSearchObservationFor({ ...baseInput('search', 'search_candidate', 20), observation: { role: 'scout', smokeScore: 0.82, flameScore: 0.64, persistentFrames: 6 } });
  assert.equal(fallback.simulated, true);
  assert.equal(fallback.candidate.confidence, 0.496);
  assert.equal(PR.resolveSearchObservationFor(baseInput('search', 'search_candidate', NaN)).candidate.detected, false);
});

test('02 火情：仿真 p<45 不报火（低进度复核/继续侦察），p45 起高危 report_fire/high/14/growing', () => {
  for (const p of [0, 10]) {
    const r = R.evaluateFireRules(R.deriveFireObservation(baseInput('scout', 'fire_observation', p)));
    assert.equal(r.ruleOutcome, 'continue_recon', 'p=' + p);
    assert.equal(r.highRisk, false);
    assert.equal(r.advice.severity, 'low');
    assert.equal(r.advice.recommendedRadius, 10);
    assert.equal(r.advice.trend, 'uncertain');
  }
  for (const p of [20, 30, 40]) {
    const r = R.evaluateFireRules(R.deriveFireObservation(baseInput('scout', 'fire_observation', p)));
    assert.equal(r.ruleOutcome, 'recheck', 'p=' + p);
    assert.equal(r.highRisk, false);
    assert.equal(r.advice.severity, 'low');
    assert.equal(r.advice.recommendedRadius, 10);
  }
  for (const p of [45, 50, 60, 100]) {
    const obs = R.deriveFireObservation(baseInput('scout', 'fire_observation', p));
    assert.ok(obs.smokeScore >= 0.82 - 1e-9, 'p=' + p + ' smoke=' + obs.smokeScore);
    assert.ok(obs.flameScore >= 0.64 - 1e-9, 'p=' + p);
    const r = R.evaluateFireRules(obs);
    assert.equal(r.ruleOutcome, 'report_fire', 'p=' + p);
    assert.equal(r.highRisk, true);
    assert.equal(r.advice.severity, 'high');
    assert.equal(r.advice.recommendedRadius, 14);
    assert.equal(r.advice.trend, 'growing');
    assert.ok(r.evidence.some((s) => s.includes('0.82')));
    assert.ok(r.evidence.some((s) => s.includes('0.64')));
    assert.ok(r.evidence.some((s) => s.includes('18')));
  }
  const p50 = R.deriveFireObservation(baseInput('scout', 'fire_observation', 50));
  assert.equal(p50.persistentFrames, 6);
  assert.equal(p50.hotspotArea, 120);
  assert.equal(p50.growthRatePctPerMin, 18);
  assert.equal(p50.zone, 'C');
  assert.equal(p50.wind.speed, 3.2);
  assert.equal(p50.wind.direction, '东南风');
  const p40 = R.deriveFireObservation(baseInput('scout', 'fire_observation', 40));
  assert.equal(p40.smokeScore, 0.267);
  assert.equal(p40.flameScore, 0.133);
  assert.equal(p40.persistentFrames, 4);
  assert.equal(p40.growthRatePctPerMin, 16);
});

test('02 火情：smokeScore≥0.70、flameScore≥0.50、persistentFrames≥3 同时成立才算高危；规则固定 high/14/growing', () => {
  const base = R.deriveFireObservation(baseInput('scout', 'fire_observation', 50));
  base.simulated = false;
  base.smokeScore = 0.70;
  base.flameScore = 0.50;
  base.persistentFrames = 3;
  assert.equal(R.evaluateFireRules(base).ruleOutcome, 'report_fire');
  const variants = [
    { smokeScore: 0.699, flameScore: 0.50, persistentFrames: 3 },
    { smokeScore: 0.70, flameScore: 0.499, persistentFrames: 3 },
    { smokeScore: 0.70, flameScore: 0.50, persistentFrames: 2 },
    { smokeScore: NaN, flameScore: 0.50, persistentFrames: 3 },
    { smokeScore: 0.70, flameScore: NaN, persistentFrames: 3 },
    { smokeScore: 0.70, flameScore: 0.50, persistentFrames: NaN }
  ];
  for (const v of variants) {
    const obs = { ...base, ...v };
    assert.notEqual(R.evaluateFireRules(obs).ruleOutcome, 'report_fire', JSON.stringify(v));
  }
  const negative = { ...base, growthRatePctPerMin: -5 };
  const r = R.evaluateFireRules(negative);
  assert.equal(r.ruleOutcome, 'report_fire');
  assert.equal(r.advice.trend, 'growing');
  assert.equal(r.advice.severity, 'high');
  assert.equal(r.advice.recommendedRadius, 14);
});

test('02 火情：smokeScore≥0.25 或 flameScore≥0.12 或 persistentFrames≥2 为 suspected 需复核；更弱继续侦察', () => {
  const base = R.deriveFireObservation(baseInput('scout', 'fire_observation', 0));
  const evalOne = (patch) => R.evaluateFireRules({ ...base, ...patch }).ruleOutcome;
  assert.equal(evalOne({ smokeScore: 0.25, flameScore: 0, persistentFrames: 0 }), 'recheck');
  assert.equal(evalOne({ smokeScore: 0, flameScore: 0.12, persistentFrames: 0 }), 'recheck');
  assert.equal(evalOne({ smokeScore: 0.01, flameScore: 0.01, persistentFrames: 2 }), 'recheck');
  assert.equal(evalOne({ smokeScore: 0.01, flameScore: 0.01, persistentFrames: 1 }), 'continue_recon');
  assert.equal(evalOne({ smokeScore: 0.249, flameScore: 0.119, persistentFrames: 1 }), 'continue_recon');
  assert.equal(evalOne({ smokeScore: 0.25, flameScore: 0, persistentFrames: NaN }), 'recheck');
});

test('AiTypes：角色/触发匹配与初始状态标签（空串而非 null）', () => {
  assert.equal(T.isAiCapableRole('search'), true);
  assert.equal(T.isAiCapableRole('scout'), true);
  assert.equal(T.isAiCapableRole('transport'), true);
  assert.equal(T.isAiCapableRole('relay'), false);
  assert.equal(T.isAiCapableRole('coordinate'), false);
  assert.equal(T.isValidNodeRole('other'), false);
  assert.equal(T.isTriggerAllowedForRole('search', 'search_candidate'), true);
  assert.equal(T.isTriggerAllowedForRole('search', 'delivery_order'), false);
  assert.equal(T.isTriggerAllowedForRole('scout', 'fire_observation'), true);
  assert.equal(T.isTriggerAllowedForRole('scout', 'search_candidate'), false);
  assert.equal(T.isTriggerAllowedForRole('transport', 'delivery_order'), true);
  assert.equal(T.isTriggerAllowedForRole('transport', 'delivery_result'), true);
  assert.equal(T.isTriggerAllowedForRole('relay', 'delivery_result'), false);
  assert.equal(T.isValidTrigger('delivery_done'), false);
  const s = T.createInitialAdvisorState('search');
  assert.equal(s.phase, 'idle');
  assert.equal(s.mode, 'none');
  assert.equal(s.applicable, true);
  assert.equal(s.statusLabel, '等待研判');
  assert.equal(s.modeLabel, '未运行模型');
  assert.equal(s.promptVersion, 'search-v1');
  assert.equal(s.decision, '');
  assert.equal(s.advice, '');
  assert.deepEqual(s.evidence, []);
  const relay = T.createInitialAdvisorState('relay');
  assert.equal(relay.applicable, false);
  assert.equal(relay.phase, 'not_applicable');
  assert.equal(relay.modeLabel, '不适用');
  assert.equal(relay.statusLabel, '本角色不加载模型');
  assert.equal(relay.promptVersion, '');
});
