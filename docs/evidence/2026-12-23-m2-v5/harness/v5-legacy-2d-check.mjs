// M2 V5 · 旧版 ?view=2d 兼容 / 2D↔3D / 总览 / 报告 / reset 真实 Chrome 补充验证。
// 依赖隔离 mock（M2_MOCK_ORIGIN，默认 http://127.0.0.1:8765）与已开启 CDP 的 headless Chrome（M2_CDP_PORT，默认 9255）。
// 输出：M2_OUT（默认本目录上一级）下的 legacy-2d-check-facts.json 与 13~16_legacy-*.png。
// 说明：本脚本是合并证据的补充夹具，不参与正式前端运行，也不修改 public/ 或 server/。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(process.env.M2_OUT || path.join(HERE, '..'));
fs.mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.M2_CDP_PORT || 9255);
const ORIGIN = process.env.M2_MOCK_ORIGIN || 'http://127.0.0.1:8765';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const target = targets.find((t) => t.type === 'page');
if (!target) throw new Error('no CDP page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
let id = 0;
const pending = new Map();
const issues = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(String(ev.data));
  if (m.id) { const p = pending.get(m.id); if (!p) return; pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); return; }
  if (m.method === 'Runtime.exceptionThrown') issues.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) issues.push('CONSOLE_' + m.params.type.toUpperCase() + ' ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
  else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') issues.push('LOG_ERROR ' + m.params.entry.text + (m.params.entry.url ? ' [' + m.params.entry.url + ']' : ''));
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error('JS exception: ' + JSON.stringify(r.exceptionDetails).slice(0, 2200));
  return r.result.value;
}
async function json(expression) { return JSON.parse(await evaluate('JSON.stringify(' + expression + ')')); }
async function waitFor(expr, name, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { try { if (await evaluate(expr)) return; } catch {} await sleep(110); }
  throw new Error('timeout waiting for ' + name + ' :: ' + expr);
}
async function mock(action, extra = {}) {
  const r = await fetch(ORIGIN + '/__mock/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...extra }) });
  const b = await r.json();
  if (!b.ok) throw new Error(`mock ${action}: ${JSON.stringify(b)}`);
}
async function state3d() { return json('window.__droneRescueDebug.getScene3DState()'); }
async function appState() { return json('window.__droneRescueDebug.getState()'); }
async function shot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const p = path.join(OUT, name);
  fs.writeFileSync(p, Buffer.from(data, 'base64'));
  console.log('shot', name, fs.statSync(p).size);
}
const facts = {
  name: 'M2 V5 legacy ?view=2d compatibility (supplementary)',
  generatedAt: new Date().toISOString(),
  mode: 'isolated final-schema mock + real headless Chrome (CDP), 1920x1080, DPR1',
  assertions: [],
  issues,
};
function ok(cond, message) { if (!cond) throw new Error('ASSERT FAILED: ' + message); facts.assertions.push(message); }
const count = async (sel) => evaluate(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
const domText = async (sel) => evaluate(`(document.querySelector(${JSON.stringify(sel)})?.textContent || '').replace(/\\s+/g,' ').trim()`);

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await mock('reset');
await sleep(140);
await send('Page.navigate', { url: ORIGIN + '/?view=2d&legacycheck=' + Date.now() });
await waitFor('Boolean(window.__droneRescueDebug)', 'debug api');
await waitFor('window.__droneRescueDebug.getScene3DState().available === true', '3D module initialized but idle');
await waitFor("window.__droneRescueDebug.getConnectionStatus() === 'connected'", 'ws connected');
await waitFor("window.__droneRescueDebug.getMapView() === '2d' && window.__droneRescueDebug.getScene3DState().enabled === false", 'forced 2d state');
await sleep(900);

facts.env = {
  userAgent: await evaluate('navigator.userAgent'),
  glRenderer: await evaluate(`(() => { try { const gl = document.getElementById('scene3dCanvas').getContext('webgl2'); if (!gl) return null; const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch (err) { return String(err); } })()`),
  viewport: await json('[innerWidth, innerHeight]'),
};

const initialSelectors = `(() => {
  const q = (s) => document.querySelector(s);
  const a = document.getElementById('artboard');
  const panels = ['.console-panel','.telemetry-panel','.mission-panel','.fleet-panel','.alerts-panel','.roster-panel','.report-panel'];
  return {
    layout: __droneRescueDebug.getLayoutMode(), mapView: __droneRescueDebug.getMapView(),
    sceneEnabled: __droneRescueDebug.getScene3DState().enabled, sceneVisibility: getComputedStyle(document.getElementById('scene3dLayer')).visibility,
    frames: __droneRescueDebug.getScene3DState().frames, sceneSize: __droneRescueDebug.getScene3DState().size,
    v5Mode: a.classList.contains('is-v5-mode'), v5Overview: a.classList.contains('is-v5-overview'), v5UiDisplay: getComputedStyle(document.getElementById('v5Ui')).display,
    oldTopbarDisplay: getComputedStyle(a.querySelector(':scope > .topbar')).display,
    mapPhotoDisplay: getComputedStyle(q('.map-photo')).display, tacticalDisplay: getComputedStyle(q('.tactical-layer')).display,
    mapPhotoSrc: q('.map-photo').getAttribute('src'),
    panels: panels.map((s) => { const e = q(s); const r = e.getBoundingClientRect(); return { s, display: getComputedStyle(e).display, w: Math.round(r.width), h: Math.round(r.height), inside: r.left >= -1 && r.top >= -1 && r.right <= 1921 && r.bottom <= 1081 }; }),
    view2DActive: document.getElementById('view2DBtn').classList.contains('is-active'),
    view3DActive: document.getElementById('view3DBtn').classList.contains('is-active'),
    nodes: document.querySelectorAll('#dynamicMapLayer .drone-node').length,
    gauge: document.getElementById('gaugeValue').textContent.trim(),
    headline: document.getElementById('reportHeadline').textContent.trim(),
    triggerDisabled: document.getElementById('triggerBtn').disabled,
    triggerLabel: document.getElementById('triggerBtnText').textContent.trim(),
    scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
    drone04Transform: q('#dynamicMapLayer .drone-node[data-node="drone_04"]').getAttribute('transform'),
    v5ReturnDisplay: getComputedStyle(document.getElementById('v5ReturnBtn')).display,
  };
})()`;
const initial = await json(initialSelectors);
facts.initial = initial;
ok(initial.layout === 'overview' && initial.mapView === '2d' && initial.sceneEnabled === false, '?view=2d 强制进入旧版总览 + 2D，3D 渲染保持暂停');
ok(initial.v5Mode === false && initial.v5UiDisplay === 'none' && initial.oldTopbarDisplay !== 'none' && initial.sceneVisibility === 'hidden', 'V5 专注层与全屏3D隐藏，旧 Bento 顶栏恢复，不是把 V5 直接盖在旧版上');
ok(initial.mapPhotoDisplay !== 'none' && initial.tacticalDisplay !== 'none' && initial.mapPhotoSrc === 'assets/tactical-terrain.jpg', '旧 2D 卫星底图 + 动态 SVG 标绘层真实可见（本地 tactical-terrain.jpg）');
ok(initial.panels.every((p) => p.display !== 'none' && p.inside && p.w > 250 && p.h > 150), '旧版七业务面板全部可见且在 1920×1080 视口内');
ok(initial.nodes === 5 && initial.gauge === '0' && initial.headline === '系统待命就绪' && initial.triggerDisabled === false && initial.triggerLabel === '下发协同救援指令', '2D 待命态：五机节点、协同进度0、待命文案、下发按钮可用');
ok(initial.view2DActive && !initial.view3DActive && initial.scroll[0] <= 1920 && initial.scroll[1] <= 1080, '2D 开关高亮、无页面滚动');
const frames0 = initial.frames;
await sleep(1000);
const frames1 = (await state3d()).frames;
ok(frames1 === frames0, `2D 下 3D 渲染帧数冻结（${frames0} → ${frames1}）`);
await shot('13_legacy-2d-待命_原Bento_1920x1080.png');

// ---------- 旧 2D 完整流程（同一隔离 mock 的最终字段） ----------
await mock('trigger', { useAi: true, scenarioText: '山区C区突发森林火灾，A区1名徒步人员失联，B区通信中断。' });
await waitFor('window.__droneRescueDebug.getState().disasterActive === true', 'triggered');
await waitFor("document.getElementById('gaugeValue').textContent === '20'", 'gauge20');
await sleep(450);
const triggered = await json(`(() => ({
  gauge: document.getElementById('gaugeValue').textContent.trim(),
  headline: document.getElementById('reportHeadline').textContent.trim(),
  alertRows: document.querySelectorAll('#alertList .alert-row').length,
  triggerDisabled: document.getElementById('triggerBtn').disabled,
  triggerLabel: document.getElementById('triggerBtnText').textContent.trim(),
  routeDisplay: getComputedStyle(document.querySelector('.route-layer')).display,
}))()`);
facts.triggered = triggered;
ok(triggered.gauge === '20' && triggered.headline === '协同救援进行中' && triggered.alertRows >= 2 && triggered.triggerDisabled && triggered.triggerLabel === '协同救援执行中' && triggered.routeDisplay === 'inline', '2D 触发：gauge20 / 协同救援进行中 / 真实告警行 / 按钮锁定 / 原航线层显示');

await mock('move', { value: 30 });
await waitFor("window.__droneRescueDebug.getState().nodes.find((n) => n.nodeId === 'drone_04').progress >= 30", 'move30');
await waitFor("document.querySelector('.uav-card[data-node=\\\"drone_04\\\"] .uav-progress-num').textContent.trim() === '30'", 'drone04 card 30');
await sleep(450);
const moved = await json(`(() => ({
  cardProgress: document.querySelector('.uav-card[data-node="drone_04"] .uav-progress-num').textContent.trim(),
  cardTask: document.querySelector('.uav-card[data-node="drone_04"] .uav-task').textContent.trim(),
  mapTransform: document.querySelector('#dynamicMapLayer .drone-node[data-node="drone_04"]').getAttribute('transform'),
  mapClass: document.querySelector('#dynamicMapLayer .drone-node[data-node="drone_04"]').getAttribute('class'),
  mapNodeCount: document.querySelectorAll('#dynamicMapLayer .drone-node').length,
}))()`);
facts.moved = moved;
ok(moved.cardProgress === '30' && moved.cardTask.includes('中继') && moved.mapTransform !== initial.drone04Transform && moved.mapClass.includes('is-executing') && moved.mapNodeCount === 5, '2D 动态遥测：UAV-04 卡片 30%、任务名来自协议，SVG 节点位置/状态同步更新且仍 5 节点');

await mock('fire');
await waitFor("Boolean(window.__droneRescueDebug.getState().markers.fire) && getComputedStyle(document.querySelector('.zone-fire')).display !== 'none'", 'fire visible');
await waitFor("document.getElementById('gaugeValue').textContent === '40'", 'gauge40');
await sleep(450);
const fire = await json(`(() => ({
  markers: window.__droneRescueDebug.getState().markers,
  zoneDisplay: getComputedStyle(document.querySelector('.zone-fire')).display,
  caption: document.querySelector('[data-map-caption="fire"]').textContent.replace(/\\s+/g,' ').trim(),
  alertDanger: document.querySelectorAll('#alertList .alert-row--danger').length,
  gauge: document.getElementById('gaugeValue').textContent.trim(),
  headline: document.getElementById('reportHeadline').textContent.trim(),
}))()`);
facts.fire = fire;
ok(Boolean(fire.markers.fire) && !fire.markers.person && !fire.markers.relay && fire.zoneDisplay === 'inline' && fire.caption.includes('C 区火情') && fire.alertDanger >= 1 && fire.gauge === '40' && fire.headline === '多机协同进行中', '2D 火情：仅 markers.fire 点亮 C 区红圈/标题，告警出现高危行，gauge40');

await mock('move', { value: 52 });
await waitFor("window.__droneRescueDebug.getState().nodes.find((n) => n.nodeId === 'drone_02').progress === 52", 'move52');
await sleep(150);
await mock('person');
await waitFor("Boolean(window.__droneRescueDebug.getState().markers.person) && getComputedStyle(document.querySelector('.sos')).display !== 'none'", 'person visible');
await waitFor("document.getElementById('gaugeValue').textContent === '60'", 'gauge60');
await sleep(450);
const person = await json(`(() => ({
  markers: window.__droneRescueDebug.getState().markers,
  sosDisplay: getComputedStyle(document.querySelector('.sos')).display,
  sosCaption: document.querySelector('[data-person-caption]')?.textContent.replace(/\\s+/g,' ').trim() || '',
  deliveryDisplay: getComputedStyle(document.querySelector('.route-delivery')).display,
  transportStatus: document.querySelector('.uav-card[data-node="drone_03"] .uav-state').textContent.trim(),
  gauge: document.getElementById('gaugeValue').textContent.trim(),
  headline: document.getElementById('reportHeadline').textContent.trim(),
}))()`);
facts.person = person;
ok(person.markers.fire && person.markers.person && !person.markers.relay && person.sosDisplay === 'inline' && person.deliveryDisplay === 'inline' && person.transportStatus === '投送中' && person.gauge === '60' && person.headline.includes('投送闭环进行中'), '2D 人员：SOS/投送路径出现、UAV-03 切投送中、gauge60 与投送闭环文案');

await mock('move', { value: 70 });
await waitFor("window.__droneRescueDebug.getState().nodes.filter((n) => ['drone_01','drone_02','drone_04','drone_05'].includes(n.nodeId)).every((n) => n.progress >= 70)", 'move70');
await sleep(150);
await mock('relay');
await waitFor("Boolean(window.__droneRescueDebug.getState().markers.relay) && getComputedStyle(document.querySelector('.zone-relay')).display !== 'none'", 'relay visible');
await waitFor("document.getElementById('gaugeValue').textContent === '80'", 'gauge80');
await sleep(450);
const relay = await json(`(() => ({
  markers: window.__droneRescueDebug.getState().markers,
  relayDisplay: getComputedStyle(document.querySelector('.zone-relay')).display,
  gauge: document.getElementById('gaugeValue').textContent.trim(),
  headline: document.getElementById('reportHeadline').textContent.trim(),
  link: document.getElementById('connectionText').textContent.trim(),
}))()`);
facts.relay = relay;
ok(relay.markers.fire && relay.markers.person && relay.markers.relay && relay.relayDisplay === 'inline' && relay.gauge === '80', '2D 中继：三 markers 全亮，中继层真实显示，gauge80');

await mock('deliver');
await waitFor('Boolean(window.__droneRescueDebug.getState().report)', 'report arrives');
await waitFor("!document.getElementById('reportModal').hidden", 'report modal visible');
await sleep(350);
const delivered = await json(`(() => ({
  modalVisible: !document.getElementById('reportModal').hidden,
  title: document.getElementById('reportTitle').textContent.trim(),
  origin: document.getElementById('reportOrigin').textContent.trim(),
  rows: document.querySelectorAll('#reportBody .report-table tbody tr').length,
  events: document.querySelectorAll('#reportBody .report-event').length,
  gauge: document.getElementById('gaugeValue').textContent.trim(),
  headline: document.getElementById('reportHeadline').textContent.trim(),
  safetyTag: document.getElementById('safetyTag').textContent.trim(),
  state: (() => { const s = window.__droneRescueDebug.getState(); return { nodes: s.nodes.map((n) => [n.nodeId, n.status, n.progress]), report: Boolean(s.report) }; })(),
}))()`);
facts.delivered = delivered;
ok(delivered.modalVisible && delivered.title.includes('评估报告') && delivered.rows === 5 && delivered.events === 6, '2D 完成：原 V3 救援评估报告自动弹出，含 5 机表格与 6 条关键事件');
ok(delivered.gauge === '100' && delivered.headline === '救援闭环已完成' && delivered.safetyTag.includes('5 / 5') && delivered.state.nodes.every((n) => n[1] === 'completed' && n[2] === 100) && delivered.state.report, '2D 完成：gauge100/闭环文案/安全护栏 5/5，五机 completed 100% + report');
await evaluate("document.getElementById('reportCloseBtn').click(); true");
await waitFor("document.getElementById('reportModal').hidden", 'report closed');
await sleep(500);
await shot('14_legacy-2d-任务完成_报告关闭_1920x1080.png');

// ---------- 2D → 3D（总览卡片内）→ 返回 V5 全屏专注 ----------
const fBefore3d = (await state3d()).frames;
await evaluate("document.getElementById('view3DBtn').click(); true");
await waitFor("window.__droneRescueDebug.getMapView() === '3d' && window.__droneRescueDebug.getScene3DState().enabled === true", 'switch 3d in overview');
await waitFor(`window.__droneRescueDebug.getScene3DState().frames > ${fBefore3d + 4}`, '3d frames resumed', 25000);
await sleep(700);
const overview3d = await json(`(() => {
  const a = document.getElementById('artboard');
  const s = window.__droneRescueDebug.getScene3DState();
  return {
    layout: window.__droneRescueDebug.getLayoutMode(), mapView: window.__droneRescueDebug.getMapView(), sceneEnabled: s.enabled, frames: s.frames, sceneSize: s.size,
    oldTopbarDisplay: getComputedStyle(a.querySelector(':scope > .topbar')).display,
    mapPhotoDisplay: getComputedStyle(document.querySelector('.map-photo')).display, tacticalDisplay: getComputedStyle(document.querySelector('.tactical-layer')).display,
    v5UiDisplay: getComputedStyle(document.getElementById('v5Ui')).display, v5ReturnDisplay: getComputedStyle(document.getElementById('v5ReturnBtn')).display,
    view3DActive: document.getElementById('view3DBtn').classList.contains('is-active'),
    markers: s.markers, reportPresent: s.reportPresent,
    gauge: document.getElementById('gaugeValue').textContent.trim(),
    headline: document.getElementById('reportHeadline').textContent.trim(),
  };
})()`);
facts.overview3d = overview3d;
ok(overview3d.layout === 'overview' && overview3d.mapView === '3d' && overview3d.sceneEnabled && overview3d.sceneSize[0] < 900 && overview3d.oldTopbarDisplay !== 'none' && overview3d.mapPhotoDisplay === 'none' && overview3d.tacticalDisplay === 'none' && overview3d.v5UiDisplay === 'none', '总览中从旧 2D 切 3D：旧卫星/SVG 隐藏，3D 在原地图卡渲染（<900px 宽），V5 层仍隐藏');
ok(overview3d.v5ReturnDisplay !== 'none' && overview3d.view3DActive && overview3d.markers.fire && overview3d.markers.person && overview3d.markers.relay && overview3d.reportPresent && overview3d.gauge === '100', '总览 3D 显示“返回航线专注”，完成态 markers/report 在切换后连续保留');
await shot('15_legacy-2d_切3D总览_1920x1080.png');

const fBeforeFocus = (await state3d()).frames;
await evaluate("document.getElementById('v5ReturnBtn').click(); true");
await waitFor("window.__droneRescueDebug.getLayoutMode() === 'focus' && window.__droneRescueDebug.getScene3DState().size[0] === 1920 && window.__droneRescueDebug.getMapView() === '3d'", 'return to V5 focus');
await waitFor(`window.__droneRescueDebug.getScene3DState().frames > ${fBeforeFocus + 4}`, 'focus frames running', 25000);
await sleep(700);
const focus = await json(`(() => {
  const a = document.getElementById('artboard');
  const s = window.__droneRescueDebug.getScene3DState();
  return {
    layout: window.__droneRescueDebug.getLayoutMode(), mapView: window.__droneRescueDebug.getMapView(), sceneEnabled: s.enabled, frames: s.frames, sceneSize: s.size,
    v5Mode: a.classList.contains('is-v5-mode'), v5UiDisplay: getComputedStyle(document.getElementById('v5Ui')).display,
    oldTopbarDisplay: getComputedStyle(a.querySelector(':scope > .topbar')).display,
    markers: s.markers, reportPresent: s.reportPresent,
    gauge: document.getElementById('gaugeValue').textContent.trim(), v5Gauge: document.getElementById('v5GaugeText').textContent.trim(),
    phase: document.getElementById('v5PhaseName').textContent.trim(),
    state: (() => { const st = window.__droneRescueDebug.getState(); return { markers: st.markers, report: Boolean(st.report), nodes: st.nodes.map((n) => [n.nodeId, n.status, n.progress]) }; })(),
  };
})()`);
facts.returnedFocus = focus;
ok(focus.layout === 'focus' && focus.mapView === '3d' && focus.sceneEnabled && focus.sceneSize[0] === 1920 && focus.v5Mode && focus.v5UiDisplay !== 'none' && focus.oldTopbarDisplay === 'none', '从总览 3D 点“返回航线专注”：回全屏 1920 原生 3D 与 V5 HUD，旧顶栏再次隐藏');
ok(focus.markers.fire && focus.markers.person && focus.markers.relay && focus.reportPresent && focus.state.report && focus.state.nodes.every((n) => n[1] === 'completed' && n[2] === 100) && focus.gauge === '100' && focus.v5Gauge === '100' && focus.phase.includes('闭环完成'), '切换链路完成后状态连续：三 markers/report/五机 completed100 未丢，旧 gauge 与 V5 HUD 均 100%');
await shot('16_legacy_返回V5专注_完成态保留_1920x1080.png');

// ---------- 完成态下再走 总览 → 2D → 3D → 返回专注，确认可逆 ----------
await evaluate("document.getElementById('v5OverviewBtn').click(); true");
await waitFor("window.__droneRescueDebug.getLayoutMode() === 'overview' && window.__droneRescueDebug.getScene3DState().size[0] < 900", 'back to overview');
await evaluate("document.getElementById('view2DBtn').click(); true");
await waitFor("window.__droneRescueDebug.getMapView() === '2d' && window.__droneRescueDebug.getScene3DState().enabled === false", 'overview 2d again');
await sleep(400);
const roundtrip = await json(`(() => ({
  layout: window.__droneRescueDebug.getLayoutMode(), mapView: window.__droneRescueDebug.getMapView(),
  sceneEnabled: window.__droneRescueDebug.getScene3DState().enabled,
  mapPhotoDisplay: getComputedStyle(document.querySelector('.map-photo')).display,
  tacticalDisplay: getComputedStyle(document.querySelector('.tactical-layer')).display,
  sceneVisibility: getComputedStyle(document.getElementById('scene3dLayer')).visibility,
  markers: window.__droneRescueDebug.getState().markers,
  report: Boolean(window.__droneRescueDebug.getState().report),
  gauge: document.getElementById('gaugeValue').textContent.trim(),
}))()`);
facts.roundtrip = roundtrip;
ok(roundtrip.layout === 'overview' && roundtrip.mapView === '2d' && !roundtrip.sceneEnabled && roundtrip.mapPhotoDisplay !== 'none' && roundtrip.tacticalDisplay !== 'none' && roundtrip.sceneVisibility === 'hidden', '完成态 总览→2D 可逆：旧 2D 层恢复、3D 暂停');
ok(roundtrip.markers.fire && roundtrip.markers.person && roundtrip.markers.relay && roundtrip.report && roundtrip.gauge === '100', '切回 2D 不改业务状态：三 markers/report/gauge100 保留');
await evaluate("document.getElementById('view3DBtn').click(); true");
await waitFor("window.__droneRescueDebug.getMapView() === '3d' && window.__droneRescueDebug.getScene3DState().enabled === true", 'overview 3d again');
await sleep(350);
await evaluate("document.getElementById('v5ReturnBtn').click(); true");
await waitFor("window.__droneRescueDebug.getLayoutMode() === 'focus' && window.__droneRescueDebug.getScene3DState().size[0] === 1920 && window.__droneRescueDebug.getMapView() === '3d'", 'focus again');
await sleep(450);
const reFocus = await json(`(() => ({ layout: window.__droneRescueDebug.getLayoutMode(), mapView: window.__droneRescueDebug.getMapView(), v5Gauge: document.getElementById('v5GaugeText').textContent.trim(), phase: document.getElementById('v5PhaseName').textContent.trim(), report: Boolean(window.__droneRescueDebug.getState().report), markers: window.__droneRescueDebug.getState().markers }))()`);
facts.refocus = reFocus;
ok(reFocus.layout === 'focus' && reFocus.mapView === '3d' && reFocus.v5Gauge === '100' && reFocus.phase.includes('闭环完成') && reFocus.report && reFocus.markers.relay, '2D→3D→返回专注循环可逆，完成态 100%/三标记/report 仍连续');

// ---------- reset：旧面板与 V5 同步回待命 ----------
await mock('reset');
await waitFor("window.__droneRescueDebug.getState().missionId === 'mission_idle' && window.__droneRescueDebug.getState().disasterActive === false && !window.__droneRescueDebug.getState().report", 'reset state');
await waitFor("document.getElementById('gaugeValue').textContent === '0' && document.getElementById('reportHeadline').textContent === '系统待命就绪'", 'legacy reset render');
await waitFor("document.getElementById('v5GaugeText').textContent === '0' && document.getElementById('v5PhaseName').textContent.includes('待命')", 'v5 reset render');
await sleep(600);
const reset = await json(`(() => ({
  layout: window.__droneRescueDebug.getLayoutMode(), mapView: window.__droneRescueDebug.getMapView(),
  gauge: document.getElementById('gaugeValue').textContent.trim(), headline: document.getElementById('reportHeadline').textContent.trim(),
  v5Gauge: document.getElementById('v5GaugeText').textContent.trim(), phase: document.getElementById('v5PhaseName').textContent.trim(),
  markers: window.__droneRescueDebug.getState().markers, report: Boolean(window.__droneRescueDebug.getState().report),
  rosterStates: [...document.querySelectorAll('.uav-card .uav-state')].map((e) => e.textContent.trim()),
  v5Alert: document.getElementById('v5AlertToast').textContent.replace(/\\s+/g,' ').trim(),
}))()`);
facts.reset = reset;
ok(reset.layout === 'focus' && reset.mapView === '3d' && reset.gauge === '0' && reset.headline === '系统待命就绪' && reset.v5Gauge === '0' && reset.phase.includes('待命') && !reset.markers.fire && !reset.markers.person && !reset.markers.relay && !reset.report && reset.rosterStates.every((s) => s === '待命'), 'reset 后旧 2D 面板与 V5 HUD 同步回待命：0%、无 markers/report、五机待命');

if (issues.length) console.log('ISSUES_DETAIL', JSON.stringify(issues));
ok(issues.length === 0, '补充验证真实 Chrome console errors/warnings、Runtime exception、Log error 全为 0');
facts.issues = issues;
facts.framesFinal = (await state3d()).frames;
fs.writeFileSync(path.join(OUT, 'legacy-2d-check-facts.json'), JSON.stringify(facts, null, 2) + '\n', 'utf8');
console.log('PASS', facts.assertions.length, 'assertions; console issues', issues.length);
ws.close();
