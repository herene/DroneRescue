/**
 * DroneRescue v0.2.0 —— wing-core 纯逻辑自测（零依赖，Node 24 内置 node:test / node:assert）。
 *
 * 运行（仓库根或任意目录均可）：
 *   "C:\Users\hjy\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" --test scripts/tests/v020-terminal-ai/airframe/airframe.test.mjs
 *
 * 做法：把生产 .ets 原样复制到系统临时目录的 .mts 副本，由 Node 24 原生类型擦除后 import；
 * 不改生产文件、不装依赖、不写仓库。测试结束自动清掉临时副本。
 * 注意：这里验证的是纯逻辑与文案口径，不等替 hvigor/ArkTS 真编译；真编译由 m4-ohos 集成时执行。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..', '..', '..');
const SRC_DIR = path.join(REPO_ROOT, 'ohos-client', 'entry', 'src', 'main', 'ets', 'model', 'airframe');
const MODULE_NAMES = ['AirframeCatalog', 'FixedWingMotion'];
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'drone-rescue-wing-core-'));
for (const name of MODULE_NAMES) {
  fs.copyFileSync(path.join(SRC_DIR, name + '.ets'), path.join(TMP_DIR, name + '.mts'));
}
const cat = await import(pathToFileURL(path.join(TMP_DIR, 'AirframeCatalog.mts')).href);
const mot = await import(pathToFileURL(path.join(TMP_DIR, 'FixedWingMotion.mts')).href);
process.on('exit', () => {
  try {
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  } catch (err) {
    // 临时副本清理失败不影响测试结论，系统临时目录会自行回收
  }
});

// ------------------------------------------------------------------
// 共用夹具
// ------------------------------------------------------------------
const BASE = Object.freeze({ x: 12, y: 82 });
const TARGETS = { relay: { x: 58, y: 25 }, coordinate: { x: 22, y: 76 } };
const FIXED_ROLES = ['relay', 'coordinate'];
const ROTARY_ROLES = ['search', 'scout', 'transport'];
const ALL_STATUSES = ['idle', 'executing', 'completed', 'returning'];
const ALL_PROGRESS = Array.from({ length: 101 }, (_, i) => i);
const STEP10 = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

function describe(role, status, progress, position = BASE, targetPosition = TARGETS[role] ?? BASE, startPosition = BASE) {
  return mot.describeFlight(role, status, progress, position, targetPosition, startPosition);
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function assertFiniteInMap(point, context) {
  assert.equal(typeof point.x, 'number', context + ' x 应为数值');
  assert.equal(typeof point.y, 'number', context + ' y 应为数值');
  assert.ok(Number.isFinite(point.x), context + ' x 应有限，实际 ' + point.x);
  assert.ok(Number.isFinite(point.y), context + ' y 应有限，实际 ' + point.y);
  assert.ok(point.x >= 0 && point.x <= 100, context + ' x 越界：' + point.x);
  assert.ok(point.y >= 0 && point.y <= 100, context + ' y 越界：' + point.y);
}

function polygonSignedArea(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

// ------------------------------------------------------------------
// 一、AirframeCatalog：机体与角色映射
// ------------------------------------------------------------------

test('目录：五套档案角色、节点编号、机体种类、运动形态与 AI 资格正确', () => {
  const expected = [
    ['search', 'drone_01', 'rotary_wing', '旋翼', 'rotor', true],
    ['scout', 'drone_02', 'rotary_wing', '旋翼', 'rotor', true],
    ['transport', 'drone_03', 'rotary_wing', '旋翼', 'rotor', true],
    ['relay', 'drone_04', 'fixed_wing', '固定翼', 'orbit', false],
    ['coordinate', 'drone_05', 'fixed_wing', '固定翼', 'cruise', false]
  ];
  for (const row of expected) {
    const p = cat.getAirframeProfile(row[0]);
    assert.equal(p.role, row[0]);
    assert.equal(p.nodeId, row[1]);
    assert.equal(p.airframeKind, row[2]);
    assert.equal(p.airframeLabel, row[3]);
    assert.equal(p.motionPattern, row[4]);
    assert.equal(p.aiRuntimeEligible, row[5]);
    assert.ok(Array.isArray(p.baseCapabilities) && p.baseCapabilities.length > 0);
    assert.ok(Array.isArray(p.missionCapabilities) && p.missionCapabilities.length > 0);
    assert.ok(typeof p.authorityNote === 'string' && p.authorityNote.length > 20);
  }
  assert.equal(cat.AIRFRAME_PROFILES.length, 5);
  assert.equal(cat.airframeKindLabel('fixed_wing'), '固定翼');
  assert.equal(cat.airframeKindLabel('rotary_wing'), '旋翼');
});

test('目录：只有 01–03 可加载本地模型，04/05 恒为 false 且权威说明写明不加载', () => {
  for (const role of ROTARY_ROLES) {
    assert.equal(cat.getAirframeProfile(role).aiRuntimeEligible, true, role + ' 应可加载本地模型');
  }
  for (const role of FIXED_ROLES) {
    const p = cat.getAirframeProfile(role);
    assert.equal(p.aiRuntimeEligible, false, role + ' 不应加载本地模型');
    assert.match(p.authorityNote, /本角色不加载本地模型/);
  }
});

test('目录：04/05 同型不同舱——基础能力完全同语义，任务舱各自独立且互不重叠', () => {
  const p04 = cat.getAirframeProfile('relay');
  const p05 = cat.getAirframeProfile('coordinate');
  assert.deepEqual(p04.baseCapabilities, p05.baseCapabilities);
  assert.deepEqual(p04.baseCapabilities, cat.FIXED_WING_BASE);
  assert.notEqual(p04.baseCapabilities, p05.baseCapabilities, '两次调用应各得独立副本');
  const ids04 = p04.missionCapabilities.map((c) => c.id);
  const ids05 = p05.missionCapabilities.map((c) => c.id);
  assert.deepEqual(ids04, ['FW-04-01', 'FW-04-02', 'FW-04-03', 'FW-04-04']);
  assert.deepEqual(ids05, ['FW-05-01', 'FW-05-02', 'FW-05-03', 'FW-05-04']);
  for (const id of ids04) {
    assert.ok(!ids05.includes(id));
  }
  assert.notDeepEqual(p04.missionCapabilities, p05.missionCapabilities);
  assert.notEqual(p04.motionPattern, p05.motionPattern);
  assert.equal(p04.airframeKind, 'fixed_wing');
  assert.equal(p05.airframeKind, 'fixed_wing');
  // 主数据里 04/05 引用同一份基础能力定义，杜绝两处抄写走样
  const raw04 = cat.AIRFRAME_PROFILES.find((p) => p.role === 'relay');
  const raw05 = cat.AIRFRAME_PROFILES.find((p) => p.role === 'coordinate');
  assert.equal(raw04.baseCapabilities, raw05.baseCapabilities);
  assert.equal(raw04.baseCapabilities, cat.FIXED_WING_BASE);
});

test('目录：固定翼基础能力编号/标题/成熟度逐条对齐原件 FW-BASE-01~06', () => {
  const expected = [
    ['FW-BASE-01', '长航时巡航', 'simulated'],
    ['FW-BASE-02', '较大载荷/供电', 'unverified'],
    ['FW-BASE-03', '清洁大气测量', 'unverified'],
    ['FW-BASE-04', '宽域链路', 'unverified'],
    ['FW-BASE-05', '通用导航与稳定平台', 'unverified'],
    ['FW-BASE-06', '同一 HAP / 同一协议', 'simulated']
  ];
  for (const role of FIXED_ROLES) {
    const base = cat.getAirframeProfile(role).baseCapabilities;
    assert.equal(base.length, 6);
    assert.deepEqual(base.map((c) => [c.id, c.title, c.status]), expected, role);
  }
});

test('目录：04 通信中继舱能力编号/标题/成熟度逐条对齐原件 FW-04-01~04', () => {
  const mission = cat.getAirframeProfile('relay').missionCapabilities;
  assert.deepEqual(mission.map((c) => [c.id, c.title, c.status]), [
    ['FW-04-01', '广域中继转发', 'interface_reserved'],
    ['FW-04-02', '链路扩展与多链路管理', 'interface_reserved'],
    ['FW-04-03', '轻量测距', 'interface_reserved'],
    ['FW-04-04', '轻量边缘缓存/协议转换（建议）', 'unverified']
  ]);
  // 建议项不得写成已实现/模拟可用
  const optional = mission.find((c) => c.id === 'FW-04-04');
  assert.notEqual(optional.status, 'simulated');
  assert.match(optional.ownerNote, /建议/);
  assert.match(optional.ownerNote, /未实现|不写成本次已实现能力/);
});

test('目录：05 指挥舱能力编号/标题/成熟度逐条对齐原件 FW-05-01~04', () => {
  const mission = cat.getAirframeProfile('coordinate').missionCapabilities;
  assert.deepEqual(mission.map((c) => [c.id, c.title, c.status]), [
    ['FW-05-01', '多源信息融合', 'interface_reserved'],
    ['FW-05-02', '任务协调与指挥建议', 'interface_reserved'],
    ['FW-05-03', '高精度导航载荷（当前角色载荷）', 'unverified'],
    ['FW-05-04', '机载指挥显示/决策支持', 'interface_reserved']
  ]);
  // 高精度导航只能在 05 任务舱，不能出现在基础能力或 04 任务舱
  const base = cat.getAirframeProfile('coordinate').baseCapabilities;
  assert.ok(!base.some((c) => c.title.includes('高精度导航')));
  assert.ok(!cat.getAirframeProfile('relay').missionCapabilities.some((c) => c.title.includes('高精度导航')));
  const nav = mission.find((c) => c.id === 'FW-05-03');
  assert.match(nav.ownerNote, /不是固定翼基础配置/);
  assert.match(nav.ownerNote, /留待实测/);
});

test('目录：每条能力字段完整、编号唯一、状态合法、成熟度标签不夸大', () => {
  const allowed = ['simulated', 'interface_reserved', 'unverified'];
  const labelMap = {
    simulated: '模拟可用',
    interface_reserved: '接口预留',
    unverified: '待实测/待验证'
  };
  for (const status of allowed) {
    assert.equal(cat.capabilityStatusLabel(status), labelMap[status]);
  }
  for (const profile of cat.AIRFRAME_PROFILES) {
    const all = [...profile.baseCapabilities, ...profile.missionCapabilities];
    const seen = new Set();
    for (const item of all) {
      assert.ok(typeof item.id === 'string' && item.id.length > 0);
      assert.ok(!seen.has(item.id), '编号重复：' + item.id);
      seen.add(item.id);
      assert.ok(typeof item.title === 'string' && item.title.trim().length > 0, item.id + ' 缺标题');
      assert.ok(typeof item.summary === 'string' && item.summary.length >= 12, item.id + ' 缺说明');
      assert.ok(allowed.includes(item.status), item.id + ' 状态非法：' + item.status);
      assert.ok(typeof item.ownerNote === 'string' && item.ownerNote.length >= 12, item.id + ' 缺限定说明');
      // 状态文案必须是三者之一，不得出现“已实测/已接入/真实可用”之类越权说法
      const label = cat.capabilityStatusLabel(item.status);
      assert.ok(Object.values(labelMap).includes(label));
    }
  }
});

test('目录：角色能力边界写全（不悬停、不替代 PC、不派单、测距≠雷达、清洁大气≠3D测风≠代替02近地风测）', () => {
  const p04 = cat.getAirframeProfile('relay');
  const p05 = cat.getAirframeProfile('coordinate');
  // 04 通信骨干：不是指挥权威、不悬停、不末端投送、轻量测距不是雷达
  assert.match(p04.authorityNote, /通信中继机/);
  assert.match(p04.authorityNote, /不是现场指挥权威/);
  assert.match(p04.authorityNote, /任务派发仍归 PC/);
  assert.match(p04.authorityNote, /不悬停/);
  assert.match(p04.authorityNote, /不做末端投送/);
  assert.match(p04.authorityNote, /不产生完整态势结论/);
  const ranging = p04.missionCapabilities.find((c) => c.id === 'FW-04-03');
  assert.match(ranging.summary, /轻量测距/);
  assert.match(ranging.ownerNote, /不等于全功能雷达/);
  assert.match(ranging.ownerNote, /不宣称真实毫米波雷达硬件/);
  assert.match(p04.missionCapabilities.find((c) => c.id === 'FW-04-01').ownerNote, /不接真实中继载荷/);
  // 整机 PDF：清洁大气是基础；既不等同 3D 激光测风，也不能替代近地局部风测
  for (const p of [p04, p05]) {
    const air = p.baseCapabilities.find((c) => c.id === 'FW-BASE-03');
    assert.match(air.title, /清洁大气测量/);
    assert.match(air.ownerNote, /不等于 3D 激光测风/);
    assert.match(air.ownerNote, /不能替代 03 投送点的近地局部风测/);
    assert.match(air.ownerNote, /02/);
    const link = p.baseCapabilities.find((c) => c.id === 'FW-BASE-04');
    assert.match(link.ownerNote, /平台基础通信能力/);
    assert.match(link.ownerNote, /FW-04-01/);
  }
  // 05 指挥机：空中指挥/融合节点，不替代 PC、不派单、不直接投送、不接真实火控/飞控
  assert.match(p05.authorityNote, /固定翼指挥机/);
  assert.match(p05.authorityNote, /不替代 PC/);
  assert.match(p05.authorityNote, /不接管派单/);
  assert.match(p05.authorityNote, /不悬停/);
  assert.match(p05.authorityNote, /不做末端投送/);
  assert.match(p05.authorityNote, /高精度导航是 05 的任务载荷而非固定翼基础/);
  const fusion = p05.missionCapabilities.find((c) => c.id === 'FW-05-01');
  assert.match(fusion.ownerNote, /未实现真实多源融合/);
  assert.match(fusion.ownerNote, /不接真实火控、飞控或武器系统/);
  const coord = p05.missionCapabilities.find((c) => c.id === 'FW-05-02');
  assert.match(coord.ownerNote, /不派单/);
  assert.match(coord.ownerNote, /仍在 PC/);
  const display = p05.missionCapabilities.find((c) => c.id === 'FW-05-04');
  assert.match(display.ownerNote, /未实现完整五机融合态势/);
});

test('目录：旋翼 01–03 共用旋翼基础，但任务舱能力各不相同；05 不声称承担 01–03/04 的职责', () => {
  const bases = ROTARY_ROLES.map((r) => cat.getAirframeProfile(r).baseCapabilities);
  assert.deepEqual(bases[0], bases[1]);
  assert.deepEqual(bases[1], bases[2]);
  assert.deepEqual(bases[0], cat.ROTARY_BASE_CAPABILITIES);
  const missions = ROTARY_ROLES.map((r) => cat.getAirframeProfile(r).missionCapabilities.map((c) => c.id));
  assert.deepEqual(missions, [
    ['RW-01-01', 'RW-01-02', 'RW-01-03'],
    ['RW-02-01', 'RW-02-02', 'RW-02-03'],
    ['RW-03-01', 'RW-03-02', 'RW-03-03']
  ]);
  // 旋翼基础里不能混入固定翼基础编号
  for (const item of cat.ROTARY_BASE_CAPABILITIES) {
    assert.match(item.id, /^RW-/);
  }
  // 02 近地局部测风不得被标成模拟可用/已实测
  const localWind = cat.getAirframeProfile('scout').missionCapabilities.find((c) => c.id === 'RW-02-03');
  assert.equal(localWind.status, 'unverified');
  // 01–03 任务能力里不得声称模型已运行
  for (const role of ROTARY_ROLES) {
    for (const item of cat.getAirframeProfile(role).missionCapabilities) {
      assert.ok(!/模型已(运行|接入|加载)|已接入真实/.test(item.ownerNote), item.id + ' 口径越界');
    }
  }
});

test('目录：固定翼所有能力文案没有编造量化性能（航时/速度/半径/链路/导航精度等）', () => {
  // 允许出现的是原件既有编号、规则阈值和百分比进度；禁止带真实物理单位的性能数字
  const forbidden = [
    /\d+(\.\d+)?\s*(km\/h|m\/s|公里\/小时|公里每小时|米每秒|节\b|km\b|公里\b|米\b|分钟|小时|ms\b|Mbps|Mbps|Gbps|dBm|dB\b)/i,
    /(航时|续航|巡航速度|最小转弯半径|链路距离|覆盖半径|并发链路数|导航精度|更新率|刷新率|算力|吞吐|抗干扰能力)\s*(为|达|约|约等于|是|:|：)?\s*\d/,
    /\d+(\.\d+)?\s*(Wh|W\b|GB|MB|GHz|Hz|%以上)/
  ];
  const profiles = [cat.getAirframeProfile('relay'), cat.getAirframeProfile('coordinate')];
  for (const p of profiles) {
    for (const item of [...p.baseCapabilities, ...p.missionCapabilities]) {
      const text = [item.title, item.summary, item.ownerNote ?? ''].join(' ');
      for (const pattern of forbidden) {
        assert.ok(!pattern.test(text), item.id + ' 疑似编造量化性能，命中 ' + pattern + '：' + text);
      }
    }
  }
});

test('目录：getAirframeProfile 返回深拷贝，修改副本不污染主数据；未知角色安全兜底', () => {
  const before04 = clone(cat.AIRFRAME_PROFILES.find((p) => p.role === 'relay'));
  const beforeBase = clone(cat.FIXED_WING_BASE);
  const a = cat.getAirframeProfile('relay');
  a.baseCapabilities[0].title = '被调用方改坏';
  a.baseCapabilities[0].status = 'unverified';
  a.baseCapabilities.push({ id: 'FAKE', title: '假', summary: '假的能力说明文字', status: 'simulated' });
  a.missionCapabilities[0].ownerNote = '改坏';
  a.authorityNote = '改坏';
  a.aiRuntimeEligible = true;
  const b = cat.getAirframeProfile('relay');
  const c = cat.getAirframeProfile('coordinate');
  assert.deepEqual(JSON.parse(JSON.stringify(b)), before04);
  assert.deepEqual(c.baseCapabilities, beforeBase);
  assert.equal(b.aiRuntimeEligible, false);
  assert.ok(b !== a && b.baseCapabilities !== a.baseCapabilities && b.baseCapabilities[0] !== a.baseCapabilities[0]);
  // 未知角色：不抛异常、不误判成固定翼、不赋 AI 资格、不给任务舱能力
  for (const weird of ['', 'pilot', 'RELAY', 'relay ', 'unknown', 'drone_04']) {
    const p = cat.getAirframeProfile(weird);
    assert.equal(p.role, weird);
    assert.equal(p.airframeKind, 'rotary_wing');
    assert.equal(p.motionPattern, 'rotor');
    assert.equal(p.aiRuntimeEligible, false);
    assert.deepEqual(p.missionCapabilities, []);
    assert.equal(p.baseCapabilities.length, cat.ROTARY_BASE_CAPABILITIES.length);
    assert.match(p.authorityNote, /未识别的角色配置/);
  }
});

// ------------------------------------------------------------------
// 二、FixedWingMotion：01–03 旋翼不回归
// ------------------------------------------------------------------

test('旋翼：01–03 在所有状态、所有整数进度下始终 rotor，位置原样透传、标签沿用旧 statusLabel', () => {
  const oldLabels = { idle: '待命', executing: '执行中', completed: '已完成', returning: '返航中' };
  const oldPhase = { idle: 'rotor_standby', executing: 'rotor_flying', completed: 'rotor_completed', returning: 'rotor_returning' };
  for (const role of ROTARY_ROLES) {
    for (const status of ALL_STATUSES) {
      for (const progress of ALL_PROGRESS) {
        const position = { x: 23.4 + progress * 0.1, y: 55.6 - progress * 0.2 };
        const view = mot.describeFlight(role, status, progress, position, { x: 25, y: 40 });
        assert.equal(view.airframeKind, 'rotary_wing');
        assert.equal(view.airframeLabel, '旋翼');
        assert.equal(view.motionPattern, 'rotor');
        assert.equal(view.phase, oldPhase[status]);
        assert.equal(view.flightLabel, oldLabels[status]);
        assert.equal(view.orbitSimulated, false);
        assert.deepEqual(view.position, position, role + '/' + status + '/' + progress + ' 不应改写位置');
        assert.match(view.trackLabel, /沿用原位置与动作名/);
        assert.ok(!view.flightLabel.includes('巡航') && !view.flightLabel.includes('盘旋') && !view.flightLabel.includes('地面待命'));
      }
    }
  }
});

test('旋翼：未知 role 或多余 startPosition 也不改变透传行为；位置是独立副本', () => {
  for (const role of ['', 'pilot', 'RELAY', 'drone_04', 'rotor']) {
    const position = { x: 0.123456789, y: 99.987654321 };
    const view = mot.describeFlight(role, 'executing', 37, position, { x: 1, y: 2 }, { x: 3, y: 4 });
    assert.equal(view.airframeKind, 'rotary_wing');
    assert.equal(view.motionPattern, 'rotor');
    assert.equal(view.orbitSimulated, false);
    assert.deepEqual(view.position, position);
    assert.notEqual(view.position, position);
    view.position.x = -999;
    assert.equal(position.x, 0.123456789, '改返回值不应影响调用方入参');
  }
});

// ------------------------------------------------------------------
// 三、FixedWingMotion：04/05 全状态全进度标签、阶段、位置
// ------------------------------------------------------------------

test('固定翼 idle：04/05 一律地面待命、停在传入原位，不虚构起飞、不随进度移动', () => {
  for (const role of FIXED_ROLES) {
    for (const progress of ALL_PROGRESS) {
      const view = describe(role, 'idle', progress);
      assert.equal(view.airframeKind, 'fixed_wing');
      assert.equal(view.airframeLabel, '固定翼');
      assert.equal(view.motionPattern, role === 'relay' ? 'orbit' : 'cruise');
      assert.equal(view.phase, 'parked');
      assert.equal(view.flightLabel, '地面待命');
      assert.equal(view.trackLabel, '地面停放 · 未起飞（不虚构起飞动作）');
      assert.equal(view.orbitSimulated, false);
      assert.deepEqual(view.position, { x: 12, y: 82 });
    }
    // 非基地的传入位置也照原位返回（夹到地图内），不改写为轨道点、不改成基地
    assert.deepEqual(describe(role, 'idle', 50, { x: 33.3, y: 44.4 }, TARGETS[role]).position, { x: 33.3, y: 44.4 });
    assert.deepEqual(describe(role, 'idle', 50, { x: -20, y: 150 }, TARGETS[role]).position, { x: 0, y: 100 });
    assert.deepEqual(describe(role, 'idle', 50, { x: Number.NaN, y: 30 }, TARGETS[role]).position, { x: 12, y: 30 });
  }
});

test('固定翼 executing：04 仿真盘旋中（orbit_relay），05 仿真巡航中（cruise_coordinate），全进度标签稳定', () => {
  for (const progress of ALL_PROGRESS) {
    const v04 = describe('relay', 'executing', progress);
    assert.equal(v04.airframeKind, 'fixed_wing');
    assert.equal(v04.airframeLabel, '固定翼');
    assert.equal(v04.motionPattern, 'orbit');
    assert.equal(v04.phase, 'orbit_relay');
    assert.equal(v04.flightLabel, '仿真盘旋中');
    assert.equal(v04.trackLabel, '仿真椭圆盘旋轨道 · 轨道采样点（非真实飞行航迹）');
    assert.equal(v04.orbitSimulated, true);
    assertFiniteInMap(v04.position, 'relay executing ' + progress);

    const v05 = describe('coordinate', 'executing', progress);
    assert.equal(v05.airframeKind, 'fixed_wing');
    assert.equal(v05.airframeLabel, '固定翼');
    assert.equal(v05.motionPattern, 'cruise');
    assert.equal(v05.phase, 'cruise_coordinate');
    assert.equal(v05.flightLabel, '仿真巡航中');
    assert.equal(v05.trackLabel, '仿真跑道形巡航回路 · 回路采样点（非真实飞行航迹）');
    assert.equal(v05.orbitSimulated, true);
    assertFiniteInMap(v05.position, 'coordinate executing ' + progress);
  }
});

test('固定翼 completed：04 盘旋值守（hold_relay），05 巡航汇总（hold_coordinate），绝不叫悬停或待命', () => {
  for (const progress of ALL_PROGRESS) {
    const v04 = describe('relay', 'completed', progress);
    assert.equal(v04.airframeKind, 'fixed_wing');
    assert.equal(v04.airframeLabel, '固定翼');
    assert.equal(v04.motionPattern, 'orbit');
    assert.equal(v04.phase, 'hold_relay');
    assert.equal(v04.flightLabel, '盘旋值守');
    assert.equal(v04.trackLabel, '仿真盘旋值守轨道 · 轨道采样点（非真实飞行航迹）');
    assert.equal(v04.orbitSimulated, true);
    assertFiniteInMap(v04.position, 'relay completed ' + progress);
    assert.ok(!/悬停|待命|停在|静止/.test(v04.flightLabel + v04.trackLabel));

    const v05 = describe('coordinate', 'completed', progress);
    assert.equal(v05.airframeKind, 'fixed_wing');
    assert.equal(v05.airframeLabel, '固定翼');
    assert.equal(v05.motionPattern, 'cruise');
    assert.equal(v05.phase, 'hold_coordinate');
    assert.equal(v05.flightLabel, '巡航汇总');
    assert.equal(v05.trackLabel, '仿真巡航回路值守 · 回路采样点（非真实飞行航迹）');
    assert.equal(v05.orbitSimulated, true);
    assertFiniteInMap(v05.position, 'coordinate completed ' + progress);
    assert.ok(!/悬停|待命|停在|静止/.test(v05.flightLabel + v05.trackLabel));
  }
});

test('固定翼 completed 位置与同进度 executing 完全一致（在站轨道点，不是回目标点定点）', () => {
  for (const role of FIXED_ROLES) {
    for (const progress of ALL_PROGRESS) {
      const exec = describe(role, 'executing', progress);
      const done = describe(role, 'completed', progress);
      assert.deepEqual(done.position, exec.position, role + ' completed 位置应与同进度 executing 一致');
      assert.notDeepEqual(done.position, TARGETS[role], role + ' completed 不应回到目标点');
      assert.notDeepEqual(done.position, BASE);
    }
  }
});

test('固定翼 returning：仿真返航中，从在站轨道起点沿弧线回到回收锚点，全程有界、逐渐接近、不叫悬停', () => {
  for (const role of FIXED_ROLES) {
    let previousDist = Infinity;
    for (const progress of ALL_PROGRESS) {
      const view = describe(role, 'returning', progress);
      assert.equal(view.airframeKind, 'fixed_wing');
      assert.equal(view.airframeLabel, '固定翼');
      assert.equal(view.motionPattern, role === 'relay' ? 'orbit' : 'cruise');
      assert.equal(view.phase, 'returning');
      assert.equal(view.flightLabel, '仿真返航中');
      assert.equal(view.trackLabel, '仿真返航弧线 · 飞向回收点（非真实飞行航迹）');
      assert.equal(view.orbitSimulated, true);
      assertFiniteInMap(view.position, role + ' returning ' + progress);
      assert.ok(!/悬停/.test(view.flightLabel + view.trackLabel));
      // 距回收锚点单调不增（弧线越飞越近）
      const dx = view.position.x - BASE.x;
      const dy = view.position.y - BASE.y;
      const dist = Math.hypot(dx, dy);
      assert.ok(dist <= previousDist + 0.15, role + ' returning 距离应单调接近回收点 @' + progress);
      previousDist = dist;
    }
    assert.deepEqual(describe(role, 'returning', 0).position, describe(role, 'executing', 0).position);
    assert.deepEqual(describe(role, 'returning', 100).position, { x: 12, y: 82 });
    // 自定义回收锚点：进度 100 精确到达锚点，omitted 等于基地
    assert.deepEqual(describe(role, 'returning', 100, BASE, TARGETS[role], { x: 40, y: 50 }).position, { x: 40, y: 50 });
    // 返航段有自己的 0–100 航程：不跟随在站回路绕圈，出发点固定为在站轨道起点，与返航进度无关
    assert.deepEqual(describe(role, 'returning', 0).position, describe(role, 'executing', 0).position);
    assert.notDeepEqual(describe(role, 'returning', 30).position, describe(role, 'executing', 0).position);
    assert.deepEqual(describe(role, 'returning', 50, BASE, TARGETS[role], undefined).position,
      mot.describeFlight(role, 'returning', 50, BASE, TARGETS[role]).position);
  }
});

test('固定翼：缺省 startPosition 与显式基地 (12,82) 完全等价；未知状态按地面待命兜底', () => {
  for (const role of FIXED_ROLES) {
    for (const status of ALL_STATUSES) {
      for (const progress of STEP10) {
        const a = mot.describeFlight(role, status, progress, BASE, TARGETS[role]);
        const b = mot.describeFlight(role, status, progress, BASE, TARGETS[role], { x: 12, y: 82 });
        assert.deepEqual(a, b);
      }
    }
    for (const weird of ['', 'flying', 'IDLE', 'unknown']) {
      const v = describe(role, weird, 40);
      assert.equal(v.phase, 'parked');
      assert.equal(v.flightLabel, '地面待命');
      assert.equal(v.orbitSimulated, false);
      assert.deepEqual(v.position, BASE);
    }
  }
});

// ------------------------------------------------------------------
// 四、轨迹几何：可重复、非直线、非定点；边界与鲁棒性
// ------------------------------------------------------------------

const EXPECTED_RELAY_STEP10 = [
  [51.7, 30.4], [48.3, 26.8], [48.7, 22.5], [52.5, 19.1], [58.5, 18.0], [64.3, 19.6],
  [67.7, 23.2], [67.3, 27.5], [63.5, 30.9], [57.5, 32.0], [51.7, 30.4]
];
const EXPECTED_COORD_STEP10 = [
  [13.0, 83.0], [21.0, 83.0], [29.0, 83.0], [36.3, 80.6], [37.4, 73.1], [31.0, 69.0],
  [23.0, 69.0], [15.0, 69.0], [7.7, 71.4], [6.6, 78.9], [13.0, 83.0]
];

test('04 椭圆盘旋：按进度实算轨迹逐点匹配冻结基线（executing 与 completed 同位置）', () => {
  for (const status of ['executing', 'completed']) {
    const actual = STEP10.map((p) => {
      const pos = describe('relay', status, p).position;
      return [pos.x, pos.y];
    });
    assert.deepEqual(actual, EXPECTED_RELAY_STEP10, '04 ' + status);
  }
});

test('05 跑道形巡航：按进度实算轨迹逐点匹配冻结基线（executing 与 completed 同位置）', () => {
  for (const status of ['executing', 'completed']) {
    const actual = STEP10.map((p) => {
      const pos = describe('coordinate', status, p).position;
      return [pos.x, pos.y];
    });
    assert.deepEqual(actual, EXPECTED_COORD_STEP10, '05 ' + status);
  }
});

test('04 轨迹是可重复闭合椭圆：101 个采样点非静止、有面积、p0===p100，几何中心/半轴符合绘图常量', () => {
  const points = ALL_PROGRESS.map((p) => describe('relay', 'executing', p).position);
  const unique = new Set(points.map((p) => p.x + ',' + p.y));
  assert.ok(unique.size >= 90, '椭圆每 1% 进度应基本是新采样点，实际不同点 ' + unique.size);
  for (let i = 1; i < points.length; i++) {
    assert.notDeepEqual(points[i], points[i - 1], '相邻进度不应停在同一位置 @' + i);
  }
  assert.deepEqual(points[0], points[100], '一圈闭合：进度 0 与 100 位置相同');
  assert.notDeepEqual(points[0], points[50], '半圈应在椭圆对面而不是回到起点');
  // 有向面积远大于 0：围成真正的闭合回路而不是直线往返
  const area = Math.abs(polygonSignedArea(points.slice(0, 100)));
  const expectedArea = Math.PI * mot.RELAY_ORBIT_RADIUS_X * mot.RELAY_ORBIT_RADIUS_Y;
  assert.ok(Math.abs(area - expectedArea) / expectedArea < 0.01, '椭圆面积应≈πab=' + expectedArea + '，实际 ' + area);
  // 相对目标中心 (58,25)：所有点落在半轴 10×7 的椭圆上（容差含一位小数舍入）
  const cx = TARGETS.relay.x;
  const cy = TARGETS.relay.y;
  for (const p of points) {
    const norm = ((p.x - cx) / mot.RELAY_ORBIT_RADIUS_X) ** 2 + ((p.y - cy) / mot.RELAY_ORBIT_RADIUS_Y) ** 2;
    assert.ok(Math.abs(norm - 1) < 0.035, '点应在椭圆轨道上：' + JSON.stringify(p) + ' norm=' + norm);
  }
  // 不是“直线飞到目标后静止”：与目标点/基地都不重合，x、y 都在变化；首尾不落在目标上
  assert.notDeepEqual(points[100], TARGETS.relay);
  assert.ok(new Set(points.map((p) => p.y)).size > 30);
  assert.ok(Math.max(...points.map((p) => p.x)) - Math.min(...points.map((p) => p.x)) > 15);
  assert.ok(Math.max(...points.map((p) => p.y)) - Math.min(...points.map((p) => p.y)) > 10);
});

test('05 轨迹是可重复闭合跑道回路：101 个采样点非静止、有面积、p0===p100，尺寸符合绘图常量', () => {
  const points = ALL_PROGRESS.map((p) => describe('coordinate', 'executing', p).position);
  const unique = new Set(points.map((p) => p.x + ',' + p.y));
  assert.ok(unique.size >= 90, '跑道回路每 1% 进度应基本是新采样点，实际不同点 ' + unique.size);
  for (let i = 1; i < points.length; i++) {
    assert.notDeepEqual(points[i], points[i - 1], '相邻进度不应停在同一位置 @' + i);
  }
  assert.deepEqual(points[0], points[100], '一圈闭合：进度 0 与 100 位置相同');
  assert.notDeepEqual(points[0], points[50]);
  const area = Math.abs(polygonSignedArea(points.slice(0, 100)));
  const L = mot.COORD_CRUISE_STRAIGHT_HALF;
  const R = mot.COORD_CRUISE_CORNER_RADIUS;
  const expectedArea = 4 * L * R + Math.PI * R * R;
  assert.ok(Math.abs(area - expectedArea) / expectedArea < 0.015, '跑道面积应≈4LR+πR²=' + expectedArea + '，实际 ' + area);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  // 回路中心被夹在安全区：目标 (22,76) 在内部，中心即 (22,76)；x∈[22-16,22+16]，y∈[76-7,76+7]
  assert.ok(Math.abs(Math.min(...xs) - (TARGETS.coordinate.x - L - R)) < 0.2);
  assert.ok(Math.abs(Math.max(...xs) - (TARGETS.coordinate.x + L + R)) < 0.2);
  assert.ok(Math.abs(Math.min(...ys) - (TARGETS.coordinate.y - R)) < 0.2);
  assert.ok(Math.abs(Math.max(...ys) - (TARGETS.coordinate.y + R)) < 0.2);
  // 跑道形特征：下直边上有多点 y 相同且 x 递增；上直边 y 相同且 x 递减；不是单纯椭圆
  const bottom = points.filter((p) => p.y === points[0].y && p.x > TARGETS.coordinate.x - L - 1 && p.x < TARGETS.coordinate.x + L + 1);
  assert.ok(bottom.length >= 15, '应有连续的底部直边采样点，实际 ' + bottom.length);
  const topY = TARGETS.coordinate.y - R;
  const topCount = points.filter((p) => p.y === topY).length;
  assert.ok(topCount >= 15, '应有连续的上部直边采样点，实际 ' + topCount);
  assert.notDeepEqual(points[100], TARGETS.coordinate);
});

test('边界：04/05 全状态×全进度×极端目标/起动点/非法数值，位置始终有限且落在 [0,100]', () => {
  const weirdTargets = [
    { x: 0, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 100, y: 0 },
    { x: -50, y: 150 }, { x: 500, y: -500 }, { x: 99.99, y: 0.01 },
    { x: Number.NaN, y: 50 }, { x: 50, y: Number.POSITIVE_INFINITY },
    { x: Number.NaN, y: Number.NaN }, { x: -Infinity, y: -Infinity }
  ];
  const weirdStarts = [undefined, { x: 0, y: 0 }, { x: 100, y: 100 }, { x: -10, y: 120 }, { x: Number.NaN, y: Number.NaN }];
  for (const role of FIXED_ROLES) {
    for (const status of ALL_STATUSES) {
      for (const target of weirdTargets) {
        for (const start of weirdStarts) {
          for (const progress of [0, 1, 7.5, 13, 25, 33.33, 50, 66.67, 75, 90, 99.9, 100]) {
            const view = mot.describeFlight(role, status, progress, BASE, target, start);
            assertFiniteInMap(view.position, role + '/' + status + '/p' + progress + '/t=' + JSON.stringify(target) + '/s=' + JSON.stringify(start));
          }
        }
      }
    }
  }
});

test('边界：进度越界/非有限被规整——负数与 NaN 按 0，>100 按 100；completed 与同进度 executing 一致', () => {
  for (const role of FIXED_ROLES) {
    for (const status of ['executing', 'completed', 'returning']) {
      const at0 = describe(role, status, 0);
      const at100 = describe(role, status, 100);
      // 规整规则：非有限数（NaN、±Infinity）一律按 0；有限数夹到 [0,100]
      for (const weird of [-1, -0.0001, -1000, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        assert.deepEqual(describe(role, status, weird).position, at0.position, role + '/' + status + ' progress=' + weird + ' 应按 0');
      }
      for (const weird of [100.0001, 150, 1e9]) {
        assert.deepEqual(describe(role, status, weird).position, at100.position, role + '/' + status + ' progress=' + weird + ' 应按 100');
      }
    }
  }
});

test('确定性：同入参重复调用逐字段一致；不修改任何入参对象（冻结入参也不抛错）', () => {
  const position = Object.freeze({ x: 12, y: 82 });
  const target = Object.freeze({ x: 58, y: 25 });
  const start = Object.freeze({ x: 12, y: 82 });
  for (const role of ['search', 'scout', 'transport', 'relay', 'coordinate']) {
    for (const status of [...ALL_STATUSES, 'mystery']) {
      for (const progress of [0, 10, 33.3, 50, 99.9, 100]) {
        const first = mot.describeFlight(role, status, progress, position, target, start);
        const second = mot.describeFlight(role, status, progress, position, target, start);
        assert.deepEqual(first, second, '重复调用应完全一致');
        assert.notEqual(first, second);
        assert.notEqual(first.position, second.position);
        // 改返回值不影响下一次/入参
        const snapshot = { x: first.position.x, y: first.position.y };
        first.position.x = -12345;
        assert.deepEqual({ x: position.x, y: position.y }, { x: 12, y: 82 });
        assert.deepEqual(mot.describeFlight(role, status, progress, position, target, start).position, snapshot);
        assert.deepEqual(target, { x: 58, y: 25 });
        assert.deepEqual(start, { x: 12, y: 82 });
      }
    }
  }
});

test('相位与目标：04 的 startPosition 只对齐初始相位、不改变椭圆中心与半径；05 在站回路不依赖 startPosition', () => {
  const baseAligned = mot.describeFlight('relay', 'executing', 0, BASE, TARGETS.relay, BASE);
  const fromEast = mot.describeFlight('relay', 'executing', 0, BASE, TARGETS.relay, { x: 100, y: 25 });
  assert.notDeepEqual(baseAligned.position, fromEast.position, '换起始方向应改变相位');
  // 从目标正东起步：进度 0 在椭圆最右端 (cx+10, cy)
  assert.deepEqual(fromEast.position, { x: 68, y: 25 });
  // 两条同参数轨道只是相位差：所有采样点仍落在同一目标中心、同一组半轴上
  for (const start of [{ x: 100, y: 25 }, { x: 58, y: 0 }, { x: 0, y: 82 }, { x: 0, y: 0 }]) {
    for (const progress of [0, 13, 25, 50, 77, 100]) {
      const p = mot.describeFlight('relay', 'executing', progress, BASE, TARGETS.relay, start).position;
      const norm = ((p.x - 58) / 10) ** 2 + ((p.y - 25) / 7) ** 2;
      assert.ok(Math.abs(norm - 1) < 0.035, '同椭圆不同相位：' + JSON.stringify(p));
    }
  }
  // 05 在站回路不拿 startPosition 调相位：与“缺省”一致，只跟目标点走
  for (const progress of [0, 10, 40, 75, 100]) {
    const a = mot.describeFlight('coordinate', 'executing', progress, BASE, TARGETS.coordinate, { x: 100, y: 100 });
    const b = mot.describeFlight('coordinate', 'executing', progress, BASE, TARGETS.coordinate);
    assert.deepEqual(a.position, b.position);
  }
});

test('目标点：内部目标作轨道中心；靠边/越界目标自动内收，轨迹贴边也不出 [0,100]', () => {
  // 04 目标 (5,5) → 中心内收到 (10,7)，最左/最上可到 0（逐 1% 采样找边界极值）
  const relayEdge = ALL_PROGRESS.map((p) => mot.describeFlight('relay', 'executing', p, BASE, { x: 5, y: 5 }).position);
  for (const p of relayEdge) {
    assertFiniteInMap(p, 'relay target(5,5)');
    const norm = ((p.x - 10) / 10) ** 2 + ((p.y - 7) / 7) ** 2;
    assert.ok(Math.abs(norm - 1) < 0.035, '边缘目标仍应是完整椭圆（中心内收）：' + JSON.stringify(p));
  }
  assert.ok(Math.min(...relayEdge.map((p) => p.x)) <= 0.1, '内收后的椭圆应贴到地图左缘');
  assert.ok(Math.min(...relayEdge.map((p) => p.y)) <= 0.1, '内收后的椭圆应贴到地图上缘');
  assert.ok(Math.max(...relayEdge.map((p) => p.x)) <= 20.1 && Math.max(...relayEdge.map((p) => p.y)) <= 14.1);
  // 05 目标 (95,95) → 中心内收到 (84,93)，最右/最下可到 100
  const coordEdge = ALL_PROGRESS.map((p) => mot.describeFlight('coordinate', 'executing', p, BASE, { x: 95, y: 95 }).position);
  for (const p of coordEdge) {
    assertFiniteInMap(p, 'coordinate target(95,95)');
  }
  assert.ok(Math.max(...coordEdge.map((p) => p.x)) >= 99.8, '内收后的跑道回路应贴到地图右缘');
  assert.ok(Math.max(...coordEdge.map((p) => p.y)) >= 99.8, '内收后的跑道回路应贴到地图下缘');
  // 中部目标 (50,50) 中心不改：04 点在 50±10,50±7
  const relayMid = STEP10.map((p) => mot.describeFlight('relay', 'executing', p, BASE, { x: 50, y: 50 }).position);
  assert.ok(Math.max(...relayMid.map((p) => p.x)) > 59 && Math.min(...relayMid.map((p) => p.x)) < 41);
  assert.ok(Math.max(...relayMid.map((p) => p.y)) > 56 && Math.min(...relayMid.map((p) => p.y)) < 44);
});

test('轨迹常量口径：导出的常量标明为归一化地图绘图参数，不冒充真实飞行性能', () => {
  assert.equal(mot.SIM_RECOVERY_BASE_X, 12);
  assert.equal(mot.SIM_RECOVERY_BASE_Y, 82);
  assert.equal(mot.RELAY_ORBIT_RADIUS_X, 10);
  assert.equal(mot.RELAY_ORBIT_RADIUS_Y, 7);
  assert.equal(mot.RELAY_ORBIT_LAPS, 1);
  assert.equal(mot.COORD_CRUISE_CORNER_RADIUS, 7);
  assert.equal(mot.COORD_CRUISE_STRAIGHT_HALF, 9);
  assert.equal(mot.COORD_CRUISE_LAPS, 1);
  assert.ok(Math.abs(mot.COORD_CRUISE_PERIMETER - (4 * 9 + 2 * Math.PI * 7)) < 1e-9);
  assert.match(mot.SIMULATION_TRACK_NOTE, /归一化地图/);
  assert.match(mot.SIMULATION_TRACK_NOTE, /不是真实飞控、导航或性能数据/);
});

// ------------------------------------------------------------------
// 五、静态护栏：生产模块自包含、不接真实设备/网络、不依赖其他新模块
// ------------------------------------------------------------------

test('源码护栏：两模块自包含零外部 import，不碰 @kit/@ohos/网络/计时器/文件与随机数', () => {
  for (const name of MODULE_NAMES) {
    const source = fs.readFileSync(path.join(SRC_DIR, name + '.ets'), 'utf8');
    assert.ok(source.length > 1000);
    assert.ok(!/^\s*import\s/m.test(source), name + ' 不应有 import');
    assert.ok(!/@kit\.|@ohos\.|@system\./.test(source.replace(/\/\*[\s\S]*?\*\//g, '')), name + ' 不应引用系统 kit');
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const banned of ['setTimeout', 'setInterval', 'Date.now', 'Math.random', 'fetch(', 'http', 'WebSocket', 'console.log', 'process.', 'require(']) {
      assert.ok(!code.includes(banned), name + ' 纯逻辑模块不应出现 ' + banned);
    }
    assert.ok(!/\bany\b/.test(code), name + ' 不应使用 any');
    assert.ok(!/\.\.\.[A-Za-z_]/.test(code.replace(/\.\.\.\)/g, '')), name + ' 不应使用对象/数组展开');
    assert.ok(!/\bthis\./.test(code), name + ' 应为无状态纯函数/常量模块');
  }
});
