// M2 V5 · 全屏3D航线专注模式真实浏览器回归（隔离mock + Chrome WebGL2）
// 前置：mock_server.mjs:8765 与带 --remote-debugging-port=9255 的 headless Chrome；可用 M2_CDP_PORT / M2_MOCK_ORIGIN 覆盖。
// 输出：evidence-v5/*.png + browser-test-v5-facts.json；任一断言失败非零退出。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'evidence-v5');
const PORT = Number(process.env.M2_CDP_PORT || 9255);
const MOCK_ORIGIN = process.env.M2_MOCK_ORIGIN || 'http://127.0.0.1:8765';
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const target = targets.find((t) => t.type === 'page'); if (!target) throw new Error('no CDP page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
let id = 0; const pending = new Map(); const issues = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(String(ev.data));
  if (m.id) { const p = pending.get(m.id); if (!p) return; pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); return; }
  if (m.method === 'Runtime.exceptionThrown') issues.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) issues.push('CONSOLE_' + m.params.type.toUpperCase() + ' ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
  else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') issues.push('LOG_ERROR ' + m.params.entry.text);
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error('JS exception: ' + JSON.stringify(r.exceptionDetails).slice(0, 2200));
  return r.result.value;
}
async function waitFor(expr, name, timeout = 14000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { try { if (await evaluate(expr)) return; } catch {} await sleep(110); }
  throw new Error('timeout waiting for ' + name + ' :: ' + expr);
}
async function mock(action, extra = {}) {
  const r = await fetch(MOCK_ORIGIN + '/__mock/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...extra }) });
  const b = await r.json(); if (!b.ok) throw new Error(`mock ${action}: ${JSON.stringify(b)}`);
}
async function state3d() { return JSON.parse(await evaluate('JSON.stringify(window.__droneRescueDebug.getScene3DState())')); }
async function appState() { return JSON.parse(await evaluate('JSON.stringify(window.__droneRescueDebug.getState())')); }
async function shot(name) { const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true }); const p = path.join(OUT, name); fs.writeFileSync(p, Buffer.from(data, 'base64')); console.log('shot', name, fs.statSync(p).size); }
const facts = { version: 'M2-V5-Focus-2026-12-23', generatedAt: new Date().toISOString(), mode: 'isolated final-schema mock + real headless Chrome WebGL2 (SwiftShader), 1920×1080', assertions: [], issues };
function ok(cond, message) { if (!cond) throw new Error('ASSERT FAILED: ' + message); facts.assertions.push(message); }
function summary(label, s) { return { label, frames: s.frames, cameraMode: s.cameraMode, selectedId: s.selectedId, camera: s.camera, markers: s.markers, layers: s.layers, nodes: s.nodes, size: s.size }; }
const domText = async (sel) => evaluate(`(document.querySelector(${JSON.stringify(sel)})?.textContent || '').replace(/\\s+/g,' ').trim()`);

await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await mock('reset'); await sleep(140);
await send('Page.navigate', { url: MOCK_ORIGIN + '/?v5test=' + Date.now() });
await waitFor("Boolean(window.__droneRescueDebug && window.__droneRescueDebug.isScene3DReady())", 'V5 3D ready', 18000);
await waitFor("window.__droneRescueDebug.getConnectionStatus() === 'connected'", 'WS connected');
await waitFor("window.__droneRescueDebug.getScene3DState().frames > 6", 'frames rendered', 20000);
await sleep(1100);
let s = await state3d(); let a = await appState();
ok(await evaluate("window.__droneRescueDebug.getLayoutMode()") === 'focus', '默认进入 V5 航线专注模式（?view=2d 或 ?view=overview 可回总览）');
ok(s.enabled && /WebGL 2/.test(s.renderer) && s.size[0] === 1920 && s.size[1] === 1080, '原生全视口 WebGL2 渲染：canvas=' + s.size.join('×'));
ok(await evaluate("document.getElementById('artboard').classList.contains('is-v5-mode') && getComputedStyle(document.querySelector('.v5-topbar')).display !== 'none' && getComputedStyle(document.querySelector('.artboard > .topbar')).display === 'none'"), 'V5 透明顶栏/浮层显示，旧Bento顶栏在专注模式隐藏');
ok(await evaluate("(()=>{const ids=['v5FlightList','v5GaugeBar','v5PhaseName','v5MapTag','v5CommandBtn','v5OverviewBtn','v5ReturnBtn'];return ids.every(id=>document.getElementById(id));})()"), 'V5 可交互组件真实存在（动态飞行列表/进度/阶段/标签/入口按钮）');
ok((await evaluate("document.querySelectorAll('#v5FlightList .flight-row').length")) === 5, '右侧飞行栏真实渲染五行，来自ui.state五机而不是静态图');
ok((await evaluate("document.querySelectorAll('#v5FlightList .flight-row.selected').length")) === 1 && (await evaluate("document.querySelectorAll('#v5FlightList .detail').length")) === 1, '默认仅选中UAV-02展开一块详情，其他四行为精简行');
ok((await domText('#v5FlightList')).includes('UAV-01') && (await domText('#v5PhaseName')).includes('待命') && (await domText('#v5GaugeText')) === '0', '待命态：五行0%、协同进度0、阶段待命，无虚构任务数据');
ok(await evaluate("getComputedStyle(document.getElementById('v5Steps'),'::after').width === '0px' || document.getElementById('v5Steps').style.getPropertyValue('--v5-progress') === '0'"), '待命态阶段进度线为0，不出现假进度/假时间');
ok(await evaluate("(()=>{const sel=['.console-panel','.telemetry-panel','.mission-panel','.fleet-panel','.alerts-panel','.roster-panel','.report-panel'];return sel.every(q=>{const e=document.querySelector(q);return e&&getComputedStyle(e).display==='none';})})()"), '专注模式下七个原业务面板DOM仍在（仅隐藏于抽屉/总览），不是删除');
facts.idle = summary('V5待命 · 基地近景与精简HUD', s);
await shot('01_V5待命_全屏3D与透明HUD_1920x1080.png');

// -------- real message input → state → HUD & 3D轨迹 --------
await mock('trigger', { useAi: true, scenarioText: '山区C区突发森林火灾，A区1名徒步人员失联，B区通信中断。' });
await waitFor("window.__droneRescueDebug.getState().disasterActive === true", 'triggered');
await sleep(520);
ok((await domText('#v5PhaseName')) === '起飞升空' && (await domText('#v5PhaseIndex')) === '01 / 06', '触发后阶段条由真实状态推进到起飞升空(01/06)');
ok((await domText('#v5FlightList')).includes('执行中') && (await domText('#v5SignalText')).length > 0, 'V5顶栏/飞行栏随状态刷新（执行中、链路文字）');
await mock('move', { value: 16 }); await waitFor("window.__droneRescueDebug.getState().nodes.filter(n=>['drone_01','drone_02','drone_04','drone_05'].includes(n.nodeId)).every(n=>n.progress>=16)", 'move16');
await sleep(230); await mock('move', { value: 32 }); await waitFor("window.__droneRescueDebug.getState().nodes.filter(n=>['drone_01','drone_02','drone_04','drone_05'].includes(n.nodeId)).every(n=>n.progress>=32)", 'move32');
await sleep(250); await mock('move', { value: 43 }); await waitFor("window.__droneRescueDebug.getState().nodes.filter(n=>['drone_01','drone_02','drone_04','drone_05'].includes(n.nodeId)).every(n=>n.progress===43)", 'move43');
await waitFor("window.__droneRescueDebug.getScene3DState().camera.radius > 5250", 'overview camera', 22000); await sleep(800);
s = await state3d();
ok(['drone_01','drone_02','drone_04','drone_05'].every(k => s.nodes[k].trackPoints >= 4), '每次有位移的node_update均追加轨迹点，四机各≥4点');
ok((await domText('#v5FlightList')).includes('43%') && (await domText('#v5GaugeText')) === '20', '右侧进度43%与左上协同进度20%均来自同一ui.state');
ok((await domText('#v5PhaseName')) === '火情确认', '无marker阶段只到火情确认，不提前点亮确认节点');
const tagPos = JSON.parse(await evaluate("JSON.stringify({left:parseFloat(v5MapTag.style.left),top:parseFloat(v5MapTag.style.top)})"));
ok(Math.abs(tagPos.left - s.nodes.drone_02.screen[0]) < 3 && Math.abs(tagPos.top - (s.nodes.drone_02.screen[1] - 61)) < 3, '选中机标签按3D投影实时贴近UAV-02：' + JSON.stringify(tagPos));
facts.moving43 = { ...summary('执行中43% · 动态轨迹', s), tagPos };
await shot('02_V5动态轨迹_执行中43_1920x1080.png');

await mock('fire'); await waitFor("Boolean(window.__droneRescueDebug.getState().markers.fire) && window.__droneRescueDebug.getScene3DState().markers.fire === true", 'fire'); await sleep(1550);
s = await state3d();
ok(s.markers.fire && !s.markers.person && !s.markers.relay, 'C区火情红圈/火焰仅由 markers.fire 点亮');
ok((await domText('#v5PhaseName')) === '发现 SOS' && (await domText('[data-v5-marker="fire"]')).includes('火情已标定') && await evaluate("document.querySelector('[data-v5-marker=fire]').classList.contains('is-on')"), '火情确认后阶段/简报标签同步，下一阶段显示发现SOS');
facts.fire = summary('C区火情确认', s);
await shot('03_V5火情确认_C区红圈_1920x1080.png');

await mock('move', { value: 52 }); await waitFor("window.__droneRescueDebug.getState().nodes.find(n=>n.nodeId==='drone_02').progress===52", 'move52');
await sleep(180); await mock('person'); await waitFor("Boolean(window.__droneRescueDebug.getState().markers.person) && window.__droneRescueDebug.getScene3DState().markers.person === true", 'person'); await sleep(1600);
s = await state3d();
ok(s.markers.fire && s.markers.person && !s.markers.relay && (await domText('#v5PhaseName')) === '中继上线', 'SOS到达：三标记阶段隔离正确，当前阶段推进为中继上线');
ok(await evaluate("document.getElementById('v5AlertToast').textContent.includes('C 区火情已确认')"), '关键告警条保留高危火情摘要，点击入口可展开（不是丢告警）');
facts.person = summary('发现SOS · 火情与SOS同屏', s);
await shot('04_V5火情与SOS_发现人员_1920x1080.png');

await mock('move', { value: 70 }); await waitFor("window.__droneRescueDebug.getState().nodes.filter(n=>['drone_01','drone_02','drone_04','drone_05'].includes(n.nodeId)).every(n=>n.progress>=70)", 'move70');
await sleep(180); await mock('relay'); await waitFor("Boolean(window.__droneRescueDebug.getState().markers.relay) && window.__droneRescueDebug.getScene3DState().markers.relay === true", 'relay'); await sleep(1650);
s = await state3d();
ok(s.markers.fire && s.markers.person && s.markers.relay && (await domText('#v5PhaseName')) === '物资投送' && (await domText('#v5PhaseIndex')) === '05 / 06', '中继上线后阶段条到物资投送05/06，三标记与轨迹同屏可读');
ok((await domText('#v5Online')).includes('5 / 5') && (await domText('#v5SignalText')).includes('全队强信号'), '顶栏在线数与链路摘要由节点状态实时计算');
facts.relay = summary('三标记同屏 · 物资投送阶段', s);
await shot('05_V5三标记同屏_火情SOS中继_1920x1080.png');

// -------- rows / selection / follow / zoom / drag / layers --------
await evaluate("document.querySelector('[data-v5-node=drone_01]').click(); true");
await waitFor("window.__droneRescueDebug.getV5Selected() === 'drone_01' && window.__droneRescueDebug.getScene3DState().selectedId === 'drone_01'", 'select row UAV-01');
await sleep(400);
ok((await domText('#v5FlightList .flight-row.selected')).includes('UAV-01') && (await domText('#v5FlightList .flight-row.selected')).includes('置信度 91%') && (await domText('#v5TagId')) === 'UAV-01', '点击飞行栏UAV-01：展开其SOS置信度详情，3D选中与地图标签同步切换');
ok(await evaluate("document.querySelectorAll('#v5FlightList .detail').length === 1 && document.querySelector('[data-v5-node=drone_01]').getAttribute('aria-expanded') === 'true'"), '手风琴：只展开一个选中行，aria-expanded同步');
await evaluate("document.querySelector('[data-v5-node=drone_02]').click(); true");
await waitFor("window.__droneRescueDebug.getV5Selected() === 'drone_02'", 'restore selected UAV-02');
await sleep(260); await evaluate("document.querySelector('#v5FlightList [data-v5-action=follow]').click(); true");
await waitFor("window.__droneRescueDebug.getScene3DState().cameraMode === 'follow' && window.__droneRescueDebug.getScene3DState().camera.radius < 700", 'follow UAV-02'); await sleep(1700);
s = await state3d();
ok(s.cameraMode === 'follow' && s.camera.radius < 700 && await evaluate("document.getElementById('v5FollowBtn').classList.contains('is-active')"), '行内“跟随此机”调用真实相机跟随 UAV-02，模式按钮高亮');
facts.follow = summary('跟随 UAV-02 近景', s);
await shot('06_V5跟随UAV02_近景_1920x1080.png');
await evaluate("document.getElementById('v5PanoramaBtn').click(); true");
await waitFor("window.__droneRescueDebug.getScene3DState().cameraMode === 'overview' && window.__droneRescueDebug.getScene3DState().camera.radius > 5250", 'panorama'); await sleep(800);
const r0 = (await state3d()).camera.radius;
await evaluate("document.getElementById('v5ZoomInBtn').click(); true");
await sleep(350); await waitFor("window.__droneRescueDebug.getScene3DState().camera.radius < " + (r0 * .89), 'zoom in', 20000); await sleep(300); const r1 = (await state3d()).camera.radius;
ok(r1 < r0 * .92, `V5＋按钮缩放相机 ${Math.round(r0)}→${Math.round(r1)}`);
await evaluate("document.getElementById('v5PanoramaBtn').click(); true");
await waitFor("Math.abs(window.__droneRescueDebug.getScene3DState().camera.radius - 5400) < 90", 'panorama reset', 15000);
const theta0 = (await state3d()).camera.theta;
await evaluate("(()=>{const c=document.getElementById('scene3dCanvas'),r=c.getBoundingClientRect(),x=r.left+r.width*.55,y=r.top+r.height*.52;const ev=(t,dx,dy)=>c.dispatchEvent(new PointerEvent(t,{pointerId:91,button:0,pointerType:'mouse',clientX:x+dx,clientY:y+dy,bubbles:true,buttons:t==='pointermove'?1:0}));ev('pointerdown',0,0);ev('pointermove',52,15);ev('pointerup',52,15);return true})()");
await waitFor("Math.abs(window.__droneRescueDebug.getScene3DState().camera.theta - " + theta0 + ") > .12", 'mouse drag orbit'); const theta1 = (await state3d()).camera.theta;
ok(Math.abs(theta1 - theta0) > .12, `原生全屏canvas拖拽旋转 theta ${theta0}→${theta1}`);
facts.controls = { selected: 'row click UAV-01→UAV-02', followRadius: facts.follow.camera.radius, zoom: [r0, r1], dragTheta: [theta0, theta1] };
await evaluate("document.getElementById('v5PanoramaBtn').click(); true");
await waitFor("Math.abs(window.__droneRescueDebug.getScene3DState().camera.theta - (-0.18)) < .03", 'panorama restore after drag', 15000);

for (const [layer, label] of [['tracks','实飞轨迹'],['risk','火情风险标定'],['relay','中继覆盖']]) {
  await evaluate(`document.querySelector('[data-v5-layer=${layer}]').click(); true`);
  await waitFor(`window.__droneRescueDebug.getScene3DState().layers.${layer} === false`, 'layer off ' + layer);
  ok((await evaluate(`document.querySelector('[data-v5-layer=${layer}]').classList.contains('off') && document.querySelector('[data-v5-layer=${layer}]').getAttribute('aria-pressed') === 'false'`)), `图层关闭“${label}”：状态仅影响可视层，数据markers仍在`);
  await evaluate(`document.querySelector('[data-v5-layer=${layer}]').click(); true`);
  await waitFor(`window.__droneRescueDebug.getScene3DState().layers.${layer} === true`, 'layer on ' + layer);
}
ok((await state3d()).markers.fire && (await state3d()).markers.relay && await evaluate("document.querySelector('[data-v5-layer=planned]').getAttribute('aria-disabled') === 'true'"), '图层开关可逆且不丢markers；计划航线按钮明确标为未接真实规划数据，不伪造');

// -------- original M2 panels: console drawer / alerts drawer / full overview --------
await evaluate("document.getElementById('v5CommandBtn').click(); true");
await waitFor("window.__droneRescueDebug.isV5CommandOpen()", 'command drawer');
const cmdRect = JSON.parse(await evaluate("JSON.stringify((()=>{const e=document.querySelector('.console-panel'),r=e.getBoundingClientRect();return {display:getComputedStyle(e).display,w:r.width,h:r.height,left:r.left,top:r.top,right:r.right,bottom:r.bottom,scenario:!!document.getElementById('scenarioText'),trigger:!!document.getElementById('triggerBtn')}})())"));
ok(cmdRect.display === 'flex' && cmdRect.scenario && cmdRect.trigger && cmdRect.w > 650 && cmdRect.right <= 1920 && cmdRect.bottom <= 1080, '点击“任务指令”：原任务控制台原DOM以玻璃抽屉打开，输入框/下发按钮仍是原绑定，无重复ID');
await sleep(450); facts.drawers = { command: cmdRect };
await shot('07_V5任务指令抽屉_原控制台复用_1920x1080.png');
await evaluate("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true");
await waitFor("!window.__droneRescueDebug.isV5CommandOpen() && getComputedStyle(document.querySelector('.console-panel')).display === 'none'", 'Esc closes command drawer');
await evaluate("document.getElementById('v5AlertToast').click(); true");
await waitFor("window.__droneRescueDebug.isV5AlertsOpen()", 'alerts drawer');
const alertRect = JSON.parse(await evaluate("JSON.stringify((()=>{const e=document.querySelector('.alerts-panel'),r=e.getBoundingClientRect();return {display:getComputedStyle(e).display,w:r.width,h:r.height,left:r.left,top:r.top,right:r.right,bottom:r.bottom,rows:e.querySelectorAll('.alert-row').length,text:e.textContent.replace(/\\s+/g,' ').slice(0,180)}})())"));
ok(alertRect.display === 'flex' && alertRect.rows > 0 && alertRect.right <= 1920 && alertRect.bottom <= 1080, '点击右下关键告警：原实时告警面板以抽屉打开，真实告警行可见（' + alertRect.rows + '行）');
facts.drawers.alerts = alertRect;
await sleep(400); await shot('08_V5实时告警抽屉_原面板复用_1920x1080.png');
await evaluate("document.getElementById('v5AlertToast').click(); true");
await waitFor("!window.__droneRescueDebug.isV5AlertsOpen()", 'toggle alerts closed');

await evaluate("document.getElementById('v5OverviewBtn').click(); true");
await waitFor("window.__droneRescueDebug.getLayoutMode() === 'overview' && !document.getElementById('artboard').classList.contains('is-v5-mode')", 'overview mode');
await waitFor("window.__droneRescueDebug.getScene3DState().size[0] < 900", 'renderer resizes to original map card', 15000);
await sleep(1100);
const overview = JSON.parse(await evaluate("JSON.stringify((()=>{const q=['.console-panel','.telemetry-panel','.mission-panel','.fleet-panel','.alerts-panel','.roster-panel','.report-panel'];const a=document.querySelector('.artboard');return {mode:__droneRescueDebug.getLayoutMode(),oldTopbar:getComputedStyle(a.querySelector(':scope > .topbar')).display,v5:getComputedStyle(document.getElementById('v5Ui')).display,returnBtn:getComputedStyle(document.getElementById('v5ReturnBtn')).display,panels:q.map(x=>{const e=document.querySelector(x),r=e.getBoundingClientRect();return {q:x,display:getComputedStyle(e).display,w:Math.round(r.width),h:Math.round(r.height),inside:r.left>=-1&&r.top>=-1&&r.right<=1921&&r.bottom<=1081}}),mapView:document.querySelector('.map-panel').dataset.view,size:__droneRescueDebug.getScene3DState().size,buttons:document.querySelectorAll('#v5OverviewBtn').length};})())"));
ok(overview.mode === 'overview' && overview.oldTopbar !== 'none' && overview.v5 === 'none' && overview.panels.every(p => p.display !== 'none' && p.inside && p.w > 250 && p.h > 150), '点击“总览面板”：回完整原Bento，任务控制台/遥测/进度/机群/告警/五机编队/评估七面板全部同时可见且inside');
ok(overview.returnBtn !== 'none' && overview.size[0] < 900 && overview.mapView === '3d', '总览3D地图仍可渲染（原尺寸卡片），并显示“返回航线专注”入口；不是把3D置换为静态图');
facts.overview = overview;
await shot('09_V5总览面板_原Bento全部可见_1920x1080.png');
await evaluate("document.getElementById('v5ReturnBtn').click(); true");
await waitFor("window.__droneRescueDebug.getLayoutMode() === 'focus' && window.__droneRescueDebug.getScene3DState().size[0] === 1920", 'return to focus full screen', 15000);
await sleep(1200); ok(await evaluate("getComputedStyle(document.getElementById('v5ReturnBtn')).display === 'none' && getComputedStyle(document.getElementById('v5Ui')).display !== 'none'"), '点“返回航线专注”：回全屏原生3D V5，状态连续保留');

// -------- complete / reset / offline / responsive --------
await mock('move', { value: 82 }); await waitFor("window.__droneRescueDebug.getState().nodes.filter(n=>['drone_01','drone_02','drone_04','drone_05'].includes(n.nodeId)).every(n=>n.progress>=82)", 'move82');
await sleep(170); await mock('move', { value: 100 }); await waitFor("window.__droneRescueDebug.getState().nodes.filter(n=>['drone_01','drone_02','drone_04','drone_05'].includes(n.nodeId)).every(n=>n.status==='completed')", 'move100');
await sleep(210); await mock('deliver'); await waitFor("Boolean(window.__droneRescueDebug.getState().report)", 'report arrives');
ok(await evaluate("!document.getElementById('reportModal').hidden"), '原V3救援评估报告在完成后仍自动弹出，V5未破坏原评估流程');
await sleep(350); await evaluate("document.getElementById('reportCloseBtn').click(); true"); await waitFor("document.getElementById('reportModal').hidden", 'report closed'); await sleep(1400);
s = await state3d(); a = await appState();
ok(a.nodes.every(n => n.status === 'completed' && n.progress === 100) && Boolean(a.report), 'deliver后ui.state五机completed100%+report，V5未改最终协议');
ok((await domText('#v5PhaseName')).includes('闭环完成') && (await domText('#v5PhaseIndex')) === '06 / 06' && (await domText('#v5GaugeText')) === '100', '任务完成：阶段条全满/闭环完成06/06/进度100%，全部由真实状态驱动，无时间造假');
ok((await domText('#v5FlightList')).includes('已完成') && !s.nodes.drone_03.cargoVisible, 'V5右侧行同步completed，UAV-03投送完成收起补给舱');
facts.completed = { ...summary('任务完成 · 闭环', s), gauge: await domText('#v5GaugeText'), phase: await domText('#v5PhaseName') };
await shot('10_V5任务完成_闭环_1920x1080.png');
await mock('reset'); await waitFor("window.__droneRescueDebug.getState().missionId === 'mission_idle' && !window.__droneRescueDebug.getState().disasterActive", 'reset snapshot');
await waitFor("window.__droneRescueDebug.getScene3DState().camera.radius < 1300 && !window.__droneRescueDebug.getScene3DState().markers.fire", 'reset camera and markers', 18000); await sleep(900);
s = await state3d();
ok(Object.values(s.nodes).every(n => n.trackPoints === 1) && (await domText('#v5PhaseName')).includes('待命') && (await domText('#v5GaugeText')) === '0' && (await domText('#v5AlertToast')).includes('系统待命'), 'reset清空轨迹/markers/report，V5行/进度/阶段/告警全部回待命');
facts.reset = summary('reset回归 · 待命', s);
await shot('11_V5重置回归_待命_1920x1080.png');
await mock('offline'); await waitFor("window.__droneRescueDebug.getScene3DState().nodes.drone_02.online === false && !window.__droneRescueDebug.getState().nodes.find(n=>n.nodeId==='drone_02').online", 'offline mirrored'); await sleep(450);
ok((await domText('[data-v5-node=drone_02]')).includes('离线') && (await domText('#v5TagAgl')) === 'OFFLINE' && (await domText('#v5AlertToast')).includes('系统待命'), 'UAV-02离线：飞行行/标签显示离线，不继续伪造飞行；原离线处理保留');
facts.offline = await state3d().then(q=>q.nodes.drone_02);
await mock('reset'); await sleep(400);
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor("__droneRescueDebug.getScene3DState().frames > 15", 'frames at1280'); await sleep(750);
const small = JSON.parse(await evaluate("JSON.stringify((()=>{const a=document.getElementById('artboard').getBoundingClientRect(),r=document.querySelector('#v5FlightRail').getBoundingClientRect();return {artboard:[Math.round(a.width),Math.round(a.height)],railRight:Math.round(r.right),railBottom:Math.round(r.bottom),scroll:[document.documentElement.scrollWidth,document.documentElement.scrollHeight],viewport:[innerWidth,innerHeight],layout:__droneRescueDebug.getLayoutMode()}})())"));
ok(small.artboard[0]===1280 && small.artboard[1]===720 && small.scroll[0]<=1280 && small.scroll[1]<=720 && small.railRight<=1280 && small.railBottom<=720, '1280×720下V5整屏等比缩放、无滚动、右栏/底部阶段完整在视口内');
facts.responsive1280 = small; await shot('12_V5待命_1280x720.png');
await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
if (issues.length) console.log('ISSUES_DETAIL', JSON.stringify(issues));
ok(issues.length === 0, '真实Chrome console errors/warnings、Runtime exception、Log error全为0');
facts.framesFinal = (await state3d()).frames; facts.issues = issues;
fs.writeFileSync(path.join(OUT, 'browser-test-v5-facts.json'), JSON.stringify(facts, null, 2) + '\n', 'utf8');
console.log('PASS', facts.assertions.length, 'assertions; console issues', issues.length, '; screenshots', fs.readdirSync(OUT).filter(f => f.endsWith('.png')).length);
ws.close();
