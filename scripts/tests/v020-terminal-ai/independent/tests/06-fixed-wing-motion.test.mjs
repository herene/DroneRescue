// verifier-v020 independent tests: model/airframe/FixedWingMotion.ets
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsEts, etsText, loadShadow } from '../harness/lib.mjs';

let fw = null;
async function getFw() {
  if (!fw) { fw = await loadShadow('model/airframe/FixedWingMotion.ts'); }
  return fw;
}
const BASE = { x: 12, y: 82 };
const pos = (x, y) => ({ x, y });
function inMap(p) {
  return Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100;
}
function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

test('FM-SRC: FixedWingMotion is pure, no native kits/timers/IO', async () => {
  assert.equal(existsEts('model/airframe/FixedWingMotion.ets'), true);
  const text = etsText('model/airframe/FixedWingMotion.ets');
  assert.doesNotMatch(text, /from\s+['"]@(kit|ohos)\./);
  assert.doesNotMatch(text, /\b(setInterval|setTimeout|require|fetch)\s*\(/);
});

test('FM-01: rotary roles 01-03 always pass through position and v0.1 labels for every status', async () => {
  const m = await getFw();
  const statuses = ['idle', 'executing', 'completed', 'returning'];
  const expected = {
    idle: ['rotor_standby', '待命'],
    executing: ['rotor_flying', '执行中'],
    completed: ['rotor_completed', '已完成'],
    returning: ['rotor_returning', '返航中']
  };
  for (const role of ['search', 'scout', 'transport']) {
    for (const status of statuses) {
      for (const p of [{ x: 12, y: 82 }, { x: 37.5, y: 44.2 }, { x: 75, y: 68 }]) {
        const out = m.describeFlight(role, status, 40, p, pos(25, 40));
        assert.equal(out.airframeKind, 'rotary_wing', role + '/' + status);
        assert.equal(out.airframeLabel, '旋翼');
        assert.equal(out.motionPattern, 'rotor');
        assert.equal(out.orbitSimulated, false, 'rotor must never claim simulated orbit position');
        assert.deepEqual(out.position, p, 'rotor position must pass through untouched');
        assert.equal(out.phase, expected[status][0], role + '/' + status + ' phase');
        assert.equal(out.flightLabel, expected[status][1], role + '/' + status + ' label');
      }
    }
  }
});

test('FM-02: fixed-wing 04/05 labels and phases for idle/executing/completed', async () => {
  const m = await getFw();
  const cases = [
    ['relay', 'orbit', 'idle', 'parked', '地面待命', false],
    ['relay', 'orbit', 'executing', 'orbit_relay', '仿真盘旋中', true],
    ['relay', 'orbit', 'completed', 'hold_relay', '盘旋值守', true],
    ['coordinate', 'cruise', 'idle', 'parked', '地面待命', false],
    ['coordinate', 'cruise', 'executing', 'cruise_coordinate', '仿真巡航中', true],
    ['coordinate', 'cruise', 'completed', 'hold_coordinate', '巡航汇总', true]
  ];
  for (const [role, pattern, status, phase, label, orbitSim] of cases) {
    const out = m.describeFlight(role, status, 50, BASE, pos(58, 25), BASE);
    assert.equal(out.airframeKind, 'fixed_wing', role + '/' + status);
    assert.equal(out.airframeLabel, '固定翼');
    assert.equal(out.motionPattern, pattern, role + ' motionPattern');
    assert.equal(out.phase, phase, role + '/' + status + ' phase');
    assert.equal(out.flightLabel, label, role + '/' + status + ' label');
    assert.equal(out.orbitSimulated, orbitSim, role + '/' + status + ' orbitSimulated');
    assert.ok(typeof out.trackLabel === 'string' && out.trackLabel.length > 0);
    if (orbitSim) { assert.match(out.trackLabel, /仿真|非真实/); }
  }
  // Executing/completed labels must not read as idle or hover
  for (const role of ['relay', 'coordinate']) {
    for (const status of ['executing', 'completed']) {
      const out = m.describeFlight(role, status, 70, BASE, pos(58, 25), BASE);
      assert.doesNotMatch(out.flightLabel, /待命|悬停|待机|停机/, `${role}/${status} label reads as hover/idle: ${out.flightLabel}`);
    }
  }
});

test('FM-03: fixed-wing idle stays parked at given position (does not invent takeoff)', async () => {
  const m = await getFw();
  for (const role of ['relay', 'coordinate']) {
    for (const p of [BASE, { x: 58, y: 25 }, { x: 0, y: 0 }, { x: 33.3, y: 66.6 }]) {
      for (const progress of [0, 10, 60, 100]) {
        const out = m.describeFlight(role, 'idle', progress, p, pos(58, 25), BASE);
        assert.equal(out.orbitSimulated, false, role + ' idle must not claim orbit simulated');
        assert.equal(out.phase, 'parked');
        assert.deepEqual(out.position, p, role + ' idle position should stay at given position');
      }
    }
  }
});

test('FM-04: 04 orbit is a repeatable closed loop, not straight-then-hover, within [0,100]', async () => {
  const m = await getFw();
  const target = pos(58, 25);
  for (const status of ['executing', 'completed']) {
    const pts = [];
    for (let p = 0; p <= 100; p += 1) {
      const out = m.describeFlight('relay', status, p, BASE, target, BASE);
      assert.ok(inMap(out.position), `relay ${status} p=${p} out of map: ${JSON.stringify(out.position)}`);
      pts.push(out.position);
    }
    // Closed: progress 0 and 100 coincide
    assert.ok(dist(pts[0], pts[100]) <= 0.25, `relay ${status} orbit not closed: ${JSON.stringify(pts[0])} vs ${JSON.stringify(pts[100])}`);
    // Not static: many distinct points
    const uniq = new Set(pts.map((q) => q.x + ',' + q.y));
    assert.ok(uniq.size >= 40, `relay ${status} has too few distinct positions (${uniq.size})`);
    // Continuity: consecutive 1% samples stay close (no jumps)
    let maxStep = 0;
    for (let i = 1; i < pts.length; i++) { maxStep = Math.max(maxStep, dist(pts[i - 1], pts[i])); }
    assert.ok(maxStep < 3, `relay ${status} orbit jumps: max step ${maxStep}`);
    // Not a straight line: at least one sample is far off the chord from p0 to p50
    const a = pts[0], b = pts[50];
    const ab = Math.hypot(b.x - a.x, b.y - a.y);
    assert.ok(ab > 1, 'relay orbit chord too short');
    let maxOff = 0;
    for (const q of pts) {
      const off = Math.abs((b.x - a.x) * (a.y - q.y) - (a.x - q.x) * (b.y - a.y)) / ab;
      maxOff = Math.max(maxOff, off);
    }
    assert.ok(maxOff > 2, `relay ${status} path looks straight (max off ${maxOff})`);
    // Completed is not hover at target
    assert.ok(dist(pts[100], target) > 3, 'relay completed must not hover at target');
    // Completed and executing at same progress agree (on-station)
    assert.deepEqual(m.describeFlight('relay', 'completed', 70, BASE, target, BASE).position, m.describeFlight('relay', 'executing', 70, BASE, target, BASE).position);
    // Vary startPosition phase does not break bounds
    const alt = m.describeFlight('relay', status, 33, BASE, target, { x: 90, y: 10 });
    assert.ok(inMap(alt.position));
  }
});

test('FM-05: 05 racetrack cruise is a repeatable closed non-degenerate loop, not straight-then-hover, within [0,100]', async () => {
  const m = await getFw();
  const target = pos(22, 76);
  for (const status of ['executing', 'completed']) {
    const pts = [];
    for (let p = 0; p <= 100; p += 1) {
      const out = m.describeFlight('coordinate', status, p, BASE, target, BASE);
      assert.ok(inMap(out.position), `coordinate ${status} p=${p} out of map: ${JSON.stringify(out.position)}`);
      pts.push(out.position);
    }
    assert.ok(dist(pts[0], pts[100]) <= 0.25, `coordinate ${status} loop not closed: ${JSON.stringify(pts[0])} vs ${JSON.stringify(pts[100])}`);
    const uniq = new Set(pts.map((q) => q.x + ',' + q.y));
    assert.ok(uniq.size >= 40, `coordinate ${status} has too few distinct positions (${uniq.size})`);
    let maxStep = 0;
    for (let i = 1; i < pts.length; i++) { maxStep = Math.max(maxStep, dist(pts[i - 1], pts[i])); }
    assert.ok(maxStep < 3, `coordinate ${status} loop jumps: max step ${maxStep}`);
    // Not collinear: offsets from the overall best-fit chord p0..p50; and x must reverse direction (racetrack turns back)
    const a = pts[0], b = pts[50];
    const ab = Math.hypot(b.x - a.x, b.y - a.y);
    assert.ok(ab > 1, 'coordinate chord too short');
    let maxOff = 0;
    for (const q of pts) {
      const off = Math.abs((b.x - a.x) * (a.y - q.y) - (a.x - q.x) * (b.y - a.y)) / ab;
      maxOff = Math.max(maxOff, off);
    }
    assert.ok(maxOff > 2, `coordinate ${status} path looks straight (max off ${maxOff})`);
    // x reverses along the path (goes right then left) -> not a straight outbound line
    const xs = pts.map((q) => q.x);
    let wentRight = false, wentLeft = false;
    for (let i = 1; i < xs.length; i++) {
      if (xs[i] - xs[i - 1] > 0.2) { wentRight = true; }
      if (xs[i] - xs[i - 1] < -0.2) { wentLeft = true; }
    }
    assert.ok(wentRight && wentLeft, 'coordinate loop should travel both directions (racetrack), not a straight line');
    // Completed is not hover at target or base
    assert.ok(dist(pts[100], target) > 2, 'coordinate completed must not hover at target');
    // completed stays on the moving loop (not frozen at one point): several later progress values still move
    assert.ok(dist(pts[100], pts[70]) > 1, 'coordinate completed must follow the on-station loop, not freeze');
    assert.deepEqual(m.describeFlight('coordinate', 'completed', 70, BASE, target, BASE).position, m.describeFlight('coordinate', 'executing', 70, BASE, target, BASE).position);
  }
});

test('FM-06: boundary targets clamp the whole orbit/cruise loop inside [0,100] for every progress', async () => {
  const m = await getFw();
  const targets = [pos(0, 0), pos(100, 100), pos(0, 100), pos(100, 0), pos(2, 98), pos(58, 25), pos(22, 76), pos(-50, 150), pos(999, -999), pos(NaN, 50)];
  for (const role of ['relay', 'coordinate']) {
    for (const target of targets) {
      for (const status of ['executing', 'completed']) {
        for (let p = 0; p <= 100; p += 2.5) {
          const out = m.describeFlight(role, status, p, BASE, target, BASE);
          assert.ok(inMap(out.position), `${role} ${status} target=${JSON.stringify(target)} p=${p} out=${JSON.stringify(out.position)}`);
        }
      }
    }
  }
});

test('FM-07: determinism, input immutability, awkward progress values stay finite and bounded', async () => {
  const m = await getFw();
  for (const role of ['relay', 'coordinate']) {
    const inputPos = pos(12, 82);
    const inputTarget = pos(58, 25);
    const inputStart = pos(12, 82);
    const snapshot = JSON.stringify([inputPos, inputTarget, inputStart]);
    const a = m.describeFlight(role, 'executing', 66.6, inputPos, inputTarget, inputStart);
    const b = m.describeFlight(role, 'executing', 66.6, pos(12, 82), pos(58, 25), pos(12, 82));
    assert.deepEqual(a, b, role + ' not deterministic');
    assert.equal(JSON.stringify([inputPos, inputTarget, inputStart]), snapshot, role + ' mutated caller inputs');
    for (const p of [-100, -0.1, 100.1, 250, NaN, Infinity, -Infinity]) {
      for (const status of ['idle', 'executing', 'completed', 'returning']) {
        const out = m.describeFlight(role, status, p, inputPos, inputTarget, inputStart);
        assert.ok(inMap(out.position), `${role} ${status} p=${p} out=${JSON.stringify(out.position)}`);
      }
    }
    // unknown status should not fabricate flying
    const unknown = m.describeFlight(role, 'weird_status', 80, inputPos, inputTarget, inputStart);
    assert.equal(unknown.phase, 'parked');
    assert.equal(unknown.orbitSimulated, false);
  }
});

test('FM-08: returning arc is bounded, ends at recovery anchor, and is marked simulated for fixed-wing only', async () => {
  const m = await getFw();
  for (const role of ['relay', 'coordinate']) {
    for (let p = 0; p <= 100; p += 5) {
      const out = m.describeFlight(role, 'returning', p, BASE, pos(58, 25), BASE);
      assert.equal(out.orbitSimulated, true);
      assert.equal(out.phase, 'returning');
      assert.match(out.flightLabel, /返航/);
      assert.ok(inMap(out.position), `${role} returning p=${p} out of map`);
    }
    const end = m.describeFlight(role, 'returning', 100, BASE, pos(58, 25), BASE);
    assert.ok(dist(end.position, BASE) <= 0.2, `${role} returning should end at recovery anchor, got ${JSON.stringify(end.position)}`);
  }
  const rotorRet = m.describeFlight('search', 'returning', 50, BASE, pos(25, 40), BASE);
  assert.equal(rotorRet.orbitSimulated, false);
  assert.deepEqual(rotorRet.position, BASE);
});
