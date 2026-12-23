// verifier-v020 independent tests: model/airframe/AirframeCatalog.ets
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsEts, etsText, loadShadow } from '../harness/lib.mjs';

let cat = null;
async function getCat() {
  if (!cat) { cat = await loadShadow('model/airframe/AirframeCatalog.ts'); }
  return cat;
}

test('AC-SRC: AirframeCatalog exists, is pure data/pure functions, does not touch native kits or IO', async () => {
  assert.equal(existsEts('model/airframe/AirframeCatalog.ets'), true, 'AirframeCatalog.ets missing');
  const text = etsText('model/airframe/AirframeCatalog.ets');
  assert.doesNotMatch(text, /from\s+['"]@(kit|ohos)\./, 'catalog must not import native kits');
  assert.doesNotMatch(text, /\b(import|require)\b[^\n]*(fs|http|socket|preferences|deviceInfo)/i, 'catalog must not do IO');
  assert.doesNotMatch(text, /\b(loadModel|llama|gguf|napi|NativeModule)\b/i, 'catalog must not load any real model');
});

test('AC-01: five roles map to correct nodeId, airframe, motion pattern and AI eligibility', async () => {
  const c = await getCat();
  const expected = [
    ['search', 'drone_01', 'rotary_wing', '旋翼', 'rotor', true],
    ['scout', 'drone_02', 'rotary_wing', '旋翼', 'rotor', true],
    ['transport', 'drone_03', 'rotary_wing', '旋翼', 'rotor', true],
    ['relay', 'drone_04', 'fixed_wing', '固定翼', 'orbit', false],
    ['coordinate', 'drone_05', 'fixed_wing', '固定翼', 'cruise', false]
  ];
  for (const [role, nodeId, kind, label, motion, ai] of expected) {
    const p = c.getAirframeProfile(role);
    assert.equal(p.role, role);
    assert.equal(p.nodeId, nodeId, role + ' nodeId');
    assert.equal(p.airframeKind, kind, role + ' airframeKind');
    assert.equal(p.airframeLabel, label, role + ' airframeLabel');
    assert.equal(p.motionPattern, motion, role + ' motionPattern');
    assert.equal(p.aiRuntimeEligible, ai, role + ' aiRuntimeEligible');
    assert.ok(typeof p.authorityNote === 'string' && p.authorityNote.length > 10, role + ' authorityNote');
    assert.ok(Array.isArray(p.baseCapabilities) && p.baseCapabilities.length > 0, role + ' baseCapabilities');
    assert.ok(Array.isArray(p.missionCapabilities) && p.missionCapabilities.length > 0, role + ' missionCapabilities');
  }
});

test('AC-02: 04/05 share the same fixed-wing base (FW-BASE-01..06) and it differs from rotary base', async () => {
  const c = await getCat();
  const p4 = c.getAirframeProfile('relay');
  const p5 = c.getAirframeProfile('coordinate');
  assert.deepEqual(p4.baseCapabilities, p5.baseCapabilities, '04/05 base capabilities must share identical data semantics');
  const ids = p4.baseCapabilities.map((x) => x.id);
  assert.deepEqual(ids, ['FW-BASE-01', 'FW-BASE-02', 'FW-BASE-03', 'FW-BASE-04', 'FW-BASE-05', 'FW-BASE-06']);
  const titles = Object.fromEntries(p4.baseCapabilities.map((x) => [x.id, x.title]));
  assert.equal(titles['FW-BASE-01'], '长航时巡航');
  assert.equal(titles['FW-BASE-02'], '较大载荷/供电');
  assert.equal(titles['FW-BASE-03'], '清洁大气测量');
  assert.equal(titles['FW-BASE-04'], '宽域链路');
  assert.equal(titles['FW-BASE-05'], '通用导航与稳定平台');
  assert.match(titles['FW-BASE-06'], /^同一\s?HAP\s?\/\s?同一协议$/);
  // high-precision navigation must not be a base capability of either fixed-wing role
  for (const p of [p4, p5]) {
    for (const cap of p.baseCapabilities) {
      assert.doesNotMatch(cap.title, /高精度导航/, 'high-precision nav must not be in base');
    }
  }
  const rotaryIds = c.getAirframeProfile('search').baseCapabilities.map((x) => x.id);
  assert.ok(rotaryIds.every((id) => !id.startsWith('FW-')), 'rotary roles must not get fixed-wing base items');
  assert.deepEqual(c.getAirframeProfile('search').baseCapabilities, c.getAirframeProfile('transport').baseCapabilities);
});

test('AC-03: UAV-04 mission bay is FW-04-01..04 with original titles and honest maturity', async () => {
  const c = await getCat();
  const p4 = c.getAirframeProfile('relay');
  assert.deepEqual(p4.missionCapabilities.map((x) => x.id), ['FW-04-01', 'FW-04-02', 'FW-04-03', 'FW-04-04']);
  const byId = Object.fromEntries(p4.missionCapabilities.map((x) => [x.id, x]));
  assert.equal(byId['FW-04-01'].title, '广域中继转发');
  assert.equal(byId['FW-04-02'].title, '链路扩展与多链路管理');
  assert.equal(byId['FW-04-03'].title, '轻量测距');
  assert.match(byId['FW-04-04'].title, /^轻量边缘缓存\/协议转换（建议）$/);
  // optional/future idea must never be shown as a delivered capability
  assert.notEqual(byId['FW-04-04'].status, 'simulated');
  assert.match(byId['FW-04-04'].ownerNote || '', /建议|未实现|未单独列为正式/);
  // lightweight ranging is not radar
  assert.match(byId['FW-04-03'].ownerNote || '', /不等于全功能雷达|不宣称真实毫米波雷达|不是.*雷达/);
  // FW-04 items never leak into 05's mission bay, and none are marked simulated as delivered hardware
  const p5 = c.getAirframeProfile('coordinate');
  assert.ok(p5.missionCapabilities.every((x) => !x.id.startsWith('FW-04-')));
  for (const cap of p4.missionCapabilities) {
    assert.notEqual(cap.status, 'simulated', cap.id + ' is a reserved/optional bay item, not simulated-as-done');
  }
});

test('AC-04: UAV-05 mission bay is FW-05-01..04, high-precision nav only as 05 payload, command is advice-only', async () => {
  const c = await getCat();
  const p5 = c.getAirframeProfile('coordinate');
  assert.deepEqual(p5.missionCapabilities.map((x) => x.id), ['FW-05-01', 'FW-05-02', 'FW-05-03', 'FW-05-04']);
  const byId = Object.fromEntries(p5.missionCapabilities.map((x) => [x.id, x]));
  assert.equal(byId['FW-05-01'].title, '多源信息融合');
  assert.equal(byId['FW-05-02'].title, '任务协调与指挥建议');
  assert.match(byId['FW-05-03'].title, /^高精度导航载荷/);
  assert.match(byId['FW-05-03'].title, /当前角色载荷/);
  assert.equal(byId['FW-05-04'].title, '机载指挥显示/决策支持');
  const nav5 = byId['FW-05-03'];
  assert.equal(nav5.status, 'unverified', 'high-precision nav has no real data, must be unverified');
  assert.match(nav5.ownerNote || '', /不是固定翼基础|不是.*基础/);
  assert.match(byId['FW-05-02'].ownerNote || '', /不派单|只做.*建议|建议/);
  const p4 = c.getAirframeProfile('relay');
  assert.ok(p4.missionCapabilities.every((x) => !/高精度导航/.test(x.title)), '04 must not carry 05 high-precision nav payload');
  for (const cap of p5.missionCapabilities) {
    assert.notEqual(cap.status, 'simulated', cap.id + ' is reserved/unverified, not simulated-as-done');
  }
});

test('AC-05: authority notes keep PC final authority, fixed-wing cannot hover/deliver, 04/05 do not load model', async () => {
  const c = await getCat();
  const p4 = c.getAirframeProfile('relay');
  const p5 = c.getAirframeProfile('coordinate');
  assert.match(p4.authorityNote, /固定翼/);
  assert.match(p4.authorityNote, /PC/);
  assert.match(p4.authorityNote, /不悬停/);
  assert.match(p4.authorityNote, /不加载本地模型/);
  assert.match(p5.authorityNote, /PC/);
  assert.match(p5.authorityNote, /不替代\s?PC|不接管|不替代/);
  assert.match(p5.authorityNote, /高精度导航.*任务载荷|任务载荷/);
  assert.match(p5.authorityNote, /不悬停/);
  assert.match(p5.authorityNote, /不加载本地模型/);
  // No weapon/fire-control claims as implemented; only negation is acceptable
  for (const p of [p4, p5]) {
    for (const cap of [...p.baseCapabilities, ...p.missionCapabilities]) {
      const all = cap.title + ' ' + cap.summary + ' ' + (cap.ownerNote || '');
      assert.doesNotMatch(cap.title, /火控|武器|发射|打击|开火/, cap.id + ' must not advertise weapons/fire control');
    }
  }
  // clean-atmosphere measurement cannot replace near-ground local wind
  const clean = p4.baseCapabilities.find((x) => x.id === 'FW-BASE-03');
  assert.match(clean.summary + ' ' + (clean.ownerNote || ''), /不能替代|不能取代/);
  assert.match(clean.summary + ' ' + (clean.ownerNote || ''), /近地/);
});

test('AC-06: no fabricated quantitative performance parameters in titles/summaries/notes', async () => {
  const c = await getCat();
  const roles = ['search', 'scout', 'transport', 'relay', 'coordinate'];
  const perf = /(\d+(?:\.\d+)?)\s*(km\/h|m\/s|公里|千米|海里|km\b|小时|分钟|ms\b|Gbps|Mbps|dBm|GHz|MHz|mAh|Wh\b|kg\b|km²|平方公里|米\b|马赫)/i;
  for (const role of roles) {
    const p = c.getAirframeProfile(role);
    for (const cap of [...p.baseCapabilities, ...p.missionCapabilities]) {
      for (const field of ['title', 'summary', 'ownerNote']) {
        const v = cap[field] || '';
        const m = v.match(perf);
        // Allow only the original fixed values explicitly quoted as v0.1 simulation constants (e.g. radius 14 / +10% / −1), never hardware performance.
        if (m) {
          const ctx = v.slice(Math.max(0, m.index - 18), m.index + m[0].length + 12);
          assert.fail(`${role}/${cap.id}.${field} looks like a quantitative performance claim: "${m[0]}" in "${ctx}"`);
        }
      }
    }
  }
});

test('AC-07: catalog integrity + returned copies are isolated from caller mutation', async () => {
  const c = await getCat();
  const roles = ['search', 'scout', 'transport', 'relay', 'coordinate'];
  const statuses = new Set(['simulated', 'interface_reserved', 'unverified']);
  for (const role of roles) {
    const p = c.getAirframeProfile(role);
    const ids = [...p.baseCapabilities, ...p.missionCapabilities].map((x) => x.id);
    assert.equal(new Set(ids).size, ids.length, role + ' duplicate capability ids');
    for (const cap of [...p.baseCapabilities, ...p.missionCapabilities]) {
      assert.ok(cap.id && cap.title && cap.summary, role + ' capability missing fields');
      assert.ok(statuses.has(cap.status), role + '/' + cap.id + ' bad status ' + cap.status);
    }
  }
  assert.equal(c.capabilityStatusLabel('simulated'), '模拟可用');
  assert.equal(c.capabilityStatusLabel('interface_reserved'), '接口预留');
  assert.ok(['待实测', '待验证', '待实测/待验证'].includes(c.capabilityStatusLabel('unverified')));
  assert.equal(c.airframeKindLabel('fixed_wing'), '固定翼');
  assert.equal(c.airframeKindLabel('rotary_wing'), '旋翼');

  // mutation isolation
  const a = c.getAirframeProfile('relay');
  a.baseCapabilities[0].title = 'HACKED';
  a.baseCapabilities.push({ id: 'XX', title: 'x', summary: 'x', status: 'simulated' });
  a.missionCapabilities[0].status = 'simulated';
  const b = c.getAirframeProfile('relay');
  const d = c.getAirframeProfile('coordinate');
  assert.notEqual(b.baseCapabilities[0].title, 'HACKED', 'caller mutation leaked into catalog');
  assert.equal(b.baseCapabilities.length, 6, 'caller push leaked into catalog');
  assert.notEqual(d.baseCapabilities[0].title, 'HACKED', 'mutation on 04 leaked into 05 shared base');
  assert.equal(b.missionCapabilities[0].status, 'interface_reserved', 'caller mutation leaked into mission capabilities');
  assert.notEqual(b, c.getAirframeProfile('relay'), 'each call should return a fresh copy');
});
