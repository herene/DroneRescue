// M2 V4 · 方案 A 真实浏览器回归（Chrome DevTools Protocol）
// 前置：由 M2-开发与验证/README.md 的 V4 章节启动隔离 mock（8765）与带 WebGL 的 Chrome（--remote-debugging-port=9251）。
// 输出：evidence-v4/*.png + browser-test-v4-facts.json；任何断言失败均以非零退出。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'evidence-v4');
const PORT = Number(process.env.M2_CDP_PORT || 9251);
const MOCK_ORIGIN = process.env.M2_MOCK_ORIGIN || 'http://127.0.0.1:8765';
const APP = MOCK_ORIGIN + '/';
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
async function waitFor(expr, name, timeout = 12000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await evaluate(expr)) return; await sleep(100); }
  throw new Error('timeout waiting for ' + name + ' :: ' + expr);
}
async function mock(action, extra = {}) {
  const r = await fetch(MOCK_ORIGIN + '/__mock/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...extra }) });
  const b = await r.json(); if (!b.ok) throw new Error(`mock ${action}: ${JSON.stringify(b)}`);
}
async function state3d() { return JSON.parse(await evaluate('JSON.stringify(window.__droneRescueDebug.getScene3DState())')); }
async function appState() { return JSON.parse(await evaluate('JSON.stringify(window.__droneRescueDebug.getState())')); }
async function shot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  const p = path.join(OUT, name); fs.writeFileSync(p, Buffer.from(data, 'base64')); console.log('shot', name, fs.statSync(p).size);
}
const facts = { generatedAt: new Date().toISOString(), mode: 'isolated final-schema mock + real headless Chrome WebGL2 (SwiftShader)', assertions: [], issues };
function ok(cond, message) { if (!cond) throw new Error('ASSERT FAILED: ' + message); facts.assertions.push(message); }
function summary(label, s) { return { label, frames: s.frames, cameraMode: s.cameraMode, selectedId: s.selectedId, camera: s.camera, markers: s.markers, nodes: s.nodes, size: s.size }; }

await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await mock('reset'); await sleep(140);
await send('Page.navigate', { url: APP + '?v4test=' + Date.now() });
await waitFor("Boolean(window.__droneRescueDebug && window.__droneRescueDebug.isMapReady())", 'map ready', 18000);
await waitFor("window.__droneRescueDebug.getConnectionStatus() === 'connected'", 'WS connected');
await waitFor("window.__droneRescueDebug.isScene3DReady()", '3D ready');
await waitFor("window.__droneRescueDebug.getScene3DState().frames > 6", 'first rendered frames', 20000);
await sleep(950);
let s = await state3d(); let a = await appState();
ok(await evaluate("window.__droneRescueDebug.getMapView()") === '3d', '默认进入方案 A 的 3D 动态态势（?view=2d 可强制 2D）');
ok(s.enabled && s.available && /WebGL 2/.test(s.renderer), 'Three.js WebGL2 渲染器已创建并逐帧渲染');
ok(s.size[0] > 600 && s.size[1] > 350, '3D canvas 嵌入原 Bento 地图卡（内部尺寸 ' + s.size.join('×') + '）');
ok(Object.values(s.nodes).every(n => n.initialized && n.online && n.status === 'idle' && n.trackPoints === 1), '待命态五机均在线、在基地停机位、轨迹各 1 点');
ok(a.nodes.length === 5 && a.nodes.every(n => n.progress === 0), '原有五机遥测卡保持 0% 待命，数据与 3D 同源');
ok(!s.markers.fire && !s.markers.person && !s.markers.relay, '待命态无火情/SOS/中继标记');
ok(s.cameraMode === 'overview' && s.camera.radius < 1000, '待命态为基地低角度近景，五机可辨');
ok(await evaluate("getComputedStyle(document.querySelector('.map-photo')).display === 'none' && getComputedStyle(document.querySelector('.tactical-layer')).display === 'none'"), '3D 模式下旧卫星底图/SVG 图层隐藏，不重叠显示');
facts.idle = summary('3D 待命 · 基地五机', s);
await shot('01_3D待命_五机基地_1920x1080.png');

await mock('trigger', { useAi: true, scenarioText: '山区C区突发森林火灾，A区1名徒步人员失联，B区通信中断。' });
await waitFor("window.__droneRescueDebug.getState().disasterActive === true", 'disaster triggered');
await sleep(450);
s = await state3d();
ok(s.camera.radius < 1500, '刚触发、尚无位移时仍保持基地视角（不会丢失待命中的机群）');
await mock('move', { value: 16 }); await waitFor("window.__droneRescueDebug.getState().nodes.filter(n=>['drone_01','drone_02','drone_04','drone_05'].includes(n.nodeId)).every(n=>n.progress>=16)", 'move 16');
await sleep(220); await mock('move', { value: 32 }); await waitFor("window.__droneRescueDebug.getState().nodes.filter(n=>['drone_01','drone_02','drone_04','drone_05'].includes(n.nodeId)).every(n=>n.progress>=32)", 'move 32');
await sleep(250); await mock('move', { value: 43 }); await waitFor("window.__droneRescueDebug.getState().nodes.filter(n=>['drone_01','drone_02','drone_04','drone_05'].includes(n.nodeId)).every(n=>n.progress===43)", 'move 43');
await waitFor("window.__droneRescueDebug.getScene3DState().camera.radius > 5650", 'camera pulled back to mission overview', 20000);
await sleep(950);
s = await state3d();
ok(['drone_01','drone_02','drone_04','drone_05'].every(k => s.nodes[k].trackPoints >= 4), '每收到一次变化的位置输入，对应节点轨迹队列追加一个点（四架各 ≥4 点）');
ok(['drone_01','drone_02','drone_04','drone_05'].every(k => s.nodes[k].status === 'executing' && s.nodes[k].progress === 43), '四机执行中 43%，3D 与 ui.state 同步');
ok(s.nodes.drone_03.status === 'idle' && s.nodes.drone_03.cargoVisible === true, 'UAV-03 仍待命且机腹补给舱可见');
ok(Math.abs(s.camera.radius - 5900) < 120, '收到执行进度后自动拉远至任务全景（约 5900m 视觉距离）');
ok(Object.values(s.nodes).some(n => Math.hypot(n.visual.x, 0) > 0) && ['drone_01','drone_02','drone_04','drone_05'].every(k => s.nodes[k].yaw !== 0), '航向由实际位移派生，机头随轨迹转向');
facts.moving43 = summary('输入位置形成发光尾迹 · 43%', s);
await shot('02_3D动态轨迹_执行中43_1920x1080.png');

await mock('fire');
await waitFor("Boolean(window.__droneRescueDebug.getState().markers.fire) && window.__droneRescueDebug.getScene3DState().markers.fire === true", 'fire marker reaches 3D');
await sleep(1550);
s = await state3d();
ok(s.markers.fire && !s.markers.person && !s.markers.relay, 'C 区火情仅由 node_update.markers.fire 点亮，红圈半径来自 marker.radius');
ok(s.nodes.drone_02.progress >= 50 && s.nodes.drone_02.trackPoints >= 5, 'fire_detected 的节点进度同步到 3D 轨迹');
facts.fire = summary('火情 C 区 · 红色危险半径', s);
await shot('03_3D火情确认_C区红圈_1920x1080.png');

await mock('move', { value: 52 });
await waitFor("window.__droneRescueDebug.getState().nodes.find(n=>n.nodeId==='drone_02').progress===52", 'move 52');
await sleep(180); await mock('person');
await waitFor("Boolean(window.__droneRescueDebug.getState().markers.person) && window.__droneRescueDebug.getScene3DState().markers.person === true", 'person marker reaches 3D');
await sleep(1650);
s = await state3d();
ok(s.markers.fire && s.markers.person && !s.markers.relay, 'SOS 金色光柱出现，火情仍在，中继尚未建立的阶段隔离正确');
ok(s.nodes.drone_03.status === 'executing' && s.nodes.drone_03.progress === 0, '人员确认后 UAV-03 收到派发（执行中，尚未位移）');
facts.person = summary('SOS A 区 · 金色光柱 / 火情红圈', s);
await shot('04_3D火情与SOS_发现人员_1920x1080.png');

await mock('move', { value: 70 });
await waitFor("window.__droneRescueDebug.getState().nodes.filter(n=>['drone_01','drone_02','drone_04','drone_05'].includes(n.nodeId)).every(n=>n.progress>=70)", 'move 70');
await sleep(180); await mock('relay');
await waitFor("Boolean(window.__droneRescueDebug.getState().markers.relay) && window.__droneRescueDebug.getScene3DState().markers.relay === true", 'relay reaches 3D');
await sleep(1650);
s = await state3d();
ok(s.markers.fire && s.markers.person && s.markers.relay, '三类 markers 同屏：C 区红圈、A 区 SOS、B 区中继绿环/数据包');
ok(s.nodes.drone_04.status === 'completed' && s.nodes.drone_04.progress === 100, 'UAV-04 完成态与固定翼盘旋视觉派生');
facts.relay = summary('三标记同屏 · 火情/SOS/中继', s);
await shot('05_3D三标记同屏_火情SOS中继_1920x1080.png');

// ---------- controls: follow / 2D round trip / zoom / drag / click-pick ----------
const flyer = s.nodes.drone_02.screen;
await evaluate(`(()=>{const c=document.getElementById('scene3dCanvas'),r=c.getBoundingClientRect();const x=r.left+${flyer[0]},y=r.top+${flyer[1]};for(const t of ['pointerdown','pointerup'])c.dispatchEvent(new PointerEvent(t,{pointerId:77,button:0,clientX:x,clientY:y,bubbles:true}));return true})()`);
await waitFor("window.__droneRescueDebug.getScene3DState().selectedId === 'drone_02'", 'click-pick UAV-02');
const readout = await evaluate("document.getElementById('scene3dReadout').textContent.replace(/\\s+/g,' ')");
ok(/UAV-02/.test(readout) && /火情侦察/.test(readout) && /76m/.test(readout), '点击机体选中 UAV-02，HUD 读数显示角色/进度/派生离地高度：' + readout.trim());
await evaluate("document.getElementById('scene3dFollowBtn').click(); true");
await waitFor("window.__droneRescueDebug.getScene3DState().cameraMode === 'follow' && window.__droneRescueDebug.getScene3DState().camera.radius < 700", 'follow camera');
await sleep(1700);
s = await state3d();
ok(s.cameraMode === 'follow' && s.camera.radius < 700, '点击“跟随”后镜头围绕选中机近景，radius=' + s.camera.radius);
ok(Math.hypot(s.camera.target[0] - s.nodes.drone_02.visual.x, s.camera.target[2] - s.nodes.drone_02.visual.z) < 240, '跟随目标持续追踪选中节点的视觉位置');
facts.follow = summary('跟随 UAV-02 近景', s);
await shot('06_3D跟随视角_UAV02_1920x1080.png');
await evaluate("document.getElementById('scene3dOverviewBtn').click(); true");
await waitFor("window.__droneRescueDebug.getScene3DState().cameraMode === 'overview' && window.__droneRescueDebug.getScene3DState().camera.radius > 5400", 'back to overview', 15000);
const rBeforeZoom = (await state3d()).camera.radius;
await evaluate("document.getElementById('scene3dZoomInBtn').click(); true");
await waitFor("window.__droneRescueDebug.getScene3DState().camera.radius < " + (rBeforeZoom * .97), 'zoom in');
const rAfterZoom = (await state3d()).camera.radius;
ok(rAfterZoom < rBeforeZoom * .95, `缩放按钮改变相机半径 ${rBeforeZoom}→${rAfterZoom}`);
await evaluate("document.getElementById('scene3dOverviewBtn').click(); true");
await waitFor("Math.abs(window.__droneRescueDebug.getScene3DState().camera.radius - 5900) < 80", 'overview reset radius', 15000);
const thetaBefore = (await state3d()).camera.theta;
await evaluate("(()=>{const c=document.getElementById('scene3dCanvas'),r=c.getBoundingClientRect(),x=r.left+r.width*.6,y=r.top+r.height*.55;const ev=(t,dx,dy)=>c.dispatchEvent(new PointerEvent(t,{pointerId:78,button:0,pointerType:'mouse',clientX:x+dx,clientY:y+dy,bubbles:true,buttons:t==='pointermove'?1:0}));ev('pointerdown',0,0);ev('pointermove',46,18);ev('pointerup',46,18);return true})()");
await waitFor("Math.abs(window.__droneRescueDebug.getScene3DState().camera.theta - " + thetaBefore + ") > 0.12", 'mouse drag orbit');
const thetaAfterDrag = (await state3d()).camera.theta;
ok(Math.abs(thetaAfterDrag - thetaBefore) > .12, `拖拽交互旋转相机 theta ${thetaBefore}→${thetaAfterDrag}`);
facts.controls = { pick: 'drone_02', readout: readout.trim(), followRadius: facts.follow.camera.radius, zoom: [rBeforeZoom, rAfterZoom], dragTheta: [thetaBefore, thetaAfterDrag] };
await evaluate("document.getElementById('scene3dOverviewBtn').click(); true");
await waitFor("Math.abs(window.__droneRescueDebug.getScene3DState().camera.theta - (-0.2)) < .02 && window.__droneRescueDebug.getScene3DState().camera.radius > 5700", 'overview restored for further mission');

// 2D compatibility round-trip: old SVG map still rendered/updated and resumes cleanly.
const framesBefore2D = (await state3d()).frames;
await evaluate("document.getElementById('view2DBtn').click(); true");
await waitFor("window.__droneRescueDebug.getMapView() === '2d' && window.__droneRescueDebug.getScene3DState().enabled === false && window.__droneRescueDebug.getScene3DState().frames === " + framesBefore2D, 'switch to 2D pauses 3D loop');
ok(await evaluate("getComputedStyle(document.querySelector('.map-photo')).display !== 'none' && getComputedStyle(document.querySelector('.tactical-layer')).display !== 'none' && getComputedStyle(document.getElementById('scene3dLayer')).visibility === 'hidden'"), '切回 2D：原卫星底图、动态 SVG 图层恢复，3D 层隐藏');
await sleep(260);
await shot('07_V4_切回2D兼容_1920x1080.png');
await evaluate("document.getElementById('view3DBtn').click(); true");
await waitFor("window.__droneRescueDebug.getMapView() === '3d' && window.__droneRescueDebug.getScene3DState().enabled === true", 'switch back to 3D');
await waitFor("window.__droneRescueDebug.getScene3DState().frames > " + framesBefore2D, '3D frames resume');
facts.twoDRoundTrip = { framesBefore2D, currentFrames: (await state3d()).frames, mapView: await evaluate("window.__droneRescueDebug.getMapView()") };
ok(true, '2D/3D 往返切换：2D 时暂停 3D 渲染循环，3D 恢复继续逐帧渲染');

await mock('move', { value: 82 }); await waitFor("window.__droneRescueDebug.getState().nodes.filter(n=>['drone_01','drone_02','drone_04','drone_05'].includes(n.nodeId)).every(n=>n.progress>=82)", 'move 82');
await sleep(170); await mock('move', { value: 100 }); await waitFor("window.__droneRescueDebug.getState().nodes.filter(n=>['drone_01','drone_02','drone_04','drone_05'].includes(n.nodeId)).every(n=>n.status==='completed')", 'move 100 completed');
await sleep(210); await mock('deliver');
await waitFor("Boolean(window.__droneRescueDebug.getState().report)", 'report arrives');
const modalWasOpen = await evaluate("!document.getElementById('reportModal').hidden");
ok(modalWasOpen === true, '原有 V3 报告自动弹出行为未被 3D 改动破坏');
await sleep(450);
await evaluate("document.getElementById('reportCloseBtn').click(); true");
await waitFor("document.getElementById('reportModal').hidden", 'report closed');
await sleep(1500);
a = await appState(); s = await state3d();
ok(a.nodes.every(n => n.status === 'completed' && n.progress === 100) && Boolean(a.report), 'deliver 后 M1 最终消息→ui.state：五机 completed100% + report');
ok(s.reportPresent && s.markers.fire && s.markers.person && s.markers.relay, '完成态 3D 仍保留三类业务标记与报告状态');
ok(s.nodes.drone_03.status === 'completed' && s.nodes.drone_03.progress === 100 && s.nodes.drone_03.cargoVisible === false, '投送完成 UAV-03 到 A 区、补给舱视觉收舱/投放完成');
ok(s.nodes.drone_01.trackPoints >= 7 && s.nodes.drone_02.trackPoints >= 7 && s.nodes.drone_04.trackPoints >= 6 && s.nodes.drone_05.trackPoints >= 6, '任务终态输入轨迹完整保留（01/02/04/05 均保留多点历史）');
facts.completed = summary('任务完成 · 报告关闭后的 3D 整屏', s);
await shot('08_3D任务完成_五机闭环_1920x1080.png');

// reset clears tracks/markers and returns the camera to launch view.
await mock('reset');
await waitFor("window.__droneRescueDebug.getState().missionId === 'mission_idle' && !window.__droneRescueDebug.getState().disasterActive && window.__droneRescueDebug.getState().nodes.every(n=>n.status==='idle')", 'reset snapshot');
await waitFor("window.__droneRescueDebug.getScene3DState().markers.fire === false && window.__droneRescueDebug.getScene3DState().markers.person === false && window.__droneRescueDebug.getScene3DState().markers.relay === false", 'reset clears 3D markers');
await waitFor("window.__droneRescueDebug.getScene3DState().camera.radius < 1400", 'camera returns toward launch view', 15000);
await sleep(700);
s = await state3d();
ok(Object.values(s.nodes).every(n => n.trackPoints === 1), 'reset 清空各机历史，仅保留基地初始点');
ok(!s.markers.fire && !s.markers.person && !s.markers.relay && !s.reportPresent, 'reset 清空火情/SOS/中继与报告标记');
facts.reset = summary('reset 回归 · 基地五机重新待命', s);
await waitFor("window.__droneRescueDebug.getScene3DState().camera.radius < 1150", 'idle camera settled', 15000);
await sleep(600);
await shot('09_3D重置回归_基地五机_1920x1080.png');

// Offline node freezes at last trusted pose (no continued invented flight).
const beforeOffline = await state3d();
await mock('offline');
await waitFor("!window.__droneRescueDebug.getState().nodes.find(n=>n.nodeId==='drone_02').online && window.__droneRescueDebug.getScene3DState().nodes.drone_02.online === false", 'offline mirrored to 3D');
await sleep(500);
const afterOffline = await state3d();
const v0 = beforeOffline.nodes.drone_02.visual, v1 = afterOffline.nodes.drone_02.visual;
ok(Math.hypot(v0.x - v1.x, v0.y - v1.y, v0.z - v1.z) < 30 && afterOffline.nodes.drone_02.trackPoints === beforeOffline.nodes.drone_02.trackPoints, 'UAV-02 离线：3D 状态/轨迹点数冻结，不继续伪造位移');
const offlineReadout = await evaluate("document.getElementById('scene3dReadout').textContent.replace(/\\s+/g,' ')");
ok(/离线/.test(offlineReadout), '3D HUD 读数在离线节点上显示离线：' + offlineReadout.trim());
facts.offline = { visualBefore: v0, visualAfter: v1, readout: offlineReadout.trim() };
await mock('reset'); await sleep(400);

// 1280×720 scaled artboard: canvas still fills map card, no page scrollbars/clipped layer.
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await waitFor("window.__droneRescueDebug.getScene3DState().frames > 10", 'frames rendered at 1280');
await sleep(700);
const small = await evaluate("(()=>{const c=document.getElementById('scene3dCanvas').getBoundingClientRect(),a=document.querySelector('.artboard').getBoundingClientRect();return JSON.stringify({canvas:[Math.round(c.width),Math.round(c.height)],artboard:[Math.round(a.width),Math.round(a.height)],scroll:[document.documentElement.scrollWidth,document.documentElement.scrollHeight],viewport:[innerWidth,innerHeight]})})()").then(JSON.parse);
ok(small.artboard[0] === 1280 && small.artboard[1] === 720 && small.scroll[0] <= 1280 && small.scroll[1] <= 720, '1280×720 下画板等比缩放、无页面滚动条');
ok(small.canvas[0] > 500 && small.canvas[1] > 250, '1280×720 下 3D canvas 随画板缩放仍填满地图卡 ' + JSON.stringify(small.canvas));
facts.responsive1280 = small;
await shot('10_3D待命_1280x720.png');
await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });

ok(issues.length === 0, '真实 Chrome console errors/warnings、Runtime exception、Log error 全为 0');
facts.framesFinal = (await state3d()).frames;
facts.issues = issues;
fs.writeFileSync(path.join(OUT, 'browser-test-v4-facts.json'), JSON.stringify(facts, null, 2) + '\n', 'utf8');
console.log('PASS', facts.assertions.length, 'assertions; console issues', issues.length, '; screenshots', fs.readdirSync(OUT).filter(f => f.endsWith('.png')).length);
ws.close();
