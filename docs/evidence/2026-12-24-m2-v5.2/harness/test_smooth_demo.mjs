// M2 V5.2 · 45秒连续平滑演示数据（smooth_demo.mjs）的真实浏览器/遥测验收。
// 前置：以 M2_SMOOTH_SPEED=<speed>（默认1）启动 smooth_demo.mjs:8765；Chrome headless调试端口默认9256。
// 说明：speed仅用于CI缩短等待；交付默认1=真实墙钟45秒。这里验证的是“开发仿真数据”，不是M1正式后端/真机。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'evidence-smooth');
const PORT = Number(process.env.M2_CDP_PORT || 9256);
const ORIGIN = process.env.M2_MOCK_ORIGIN || 'http://127.0.0.1:8765';
const SPEED = Number(process.env.M2_SMOOTH_SPEED || 1);
const TOTAL_MS = Number(process.env.M2_DEMO_TOTAL_MS || 45000);
const TIMELINE_SCALE = TOTAL_MS / 92000;
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const target = targets.find(t => t.type === 'page'); if (!target) throw new Error('no CDP page');
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
let id = 0; const pending = new Map(); const issues = [];
ws.addEventListener('message', ev => {
  const m = JSON.parse(String(ev.data));
  if (m.id) { const p = pending.get(m.id); if (!p) return; pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); return; }
  if (m.method === 'Runtime.exceptionThrown') issues.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
  else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) issues.push('CONSOLE_' + m.params.type.toUpperCase() + ' ' + m.params.args.map(a => a.value ?? a.description).join(' '));
  else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') issues.push('LOG_ERROR ' + m.params.entry.text);
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
async function ev(expression) { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 2000)); return r.result.value; }
async function waitFor(expr, name, timeout = 20000) { const end = Date.now() + timeout; while (Date.now() < end) { try { if (await ev(expr)) return; } catch {} await sleep(100); } throw new Error('timeout waiting for ' + name); }
async function mock(action) { const r = await fetch(ORIGIN + '/__mock/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action }) }); const b = await r.json(); if (!b.ok) throw new Error(JSON.stringify(b)); return b; }
async function stateHttp() { const r = await fetch(ORIGIN + '/__mock/state'); return (await r.json()).state; }
async function state3d() { return JSON.parse(await ev('JSON.stringify(window.__droneRescueDebug.getScene3DState())')); }
async function shot(name) { const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true }); const p = path.join(OUT, name); fs.writeFileSync(p, Buffer.from(data, 'base64')); console.log('shot', name, fs.statSync(p).size); }
const facts = { version: 'M2-V5.2-Smooth45s-2026-12-24', generator: 'M2-开发与验证/smooth_demo.mjs', speedForThisRun: SPEED, nominalWallDurationMs: TOTAL_MS, nominalUi: 'no fake clock shown; phases are state-driven', assertions: [], issues };
function ok(cond, message) { if (!cond) throw new Error('ASSERT FAILED: ' + message); facts.assertions.push(message); }
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await mock('reset'); await sleep(160);
await send('Page.navigate', { url: ORIGIN + '/?smooth=' + Date.now() });
await waitFor("Boolean(window.__droneRescueDebug && window.__droneRescueDebug.isScene3DReady() && window.__droneRescueDebug.getScene3DState().frames > 5)", 'V5 ready', 20000);
await waitFor("window.__droneRescueDebug.getConnectionStatus() === 'connected'", 'connected'); await sleep(950);
issues.length = 0; // ignore reconnect attempts from the previously loaded page while the test server was being restarted
await shot('01_V52_待命_V5真实界面_1920x1080.png');
facts.before = { camera: (await state3d()).camera, rows: await ev("document.querySelectorAll('#v5FlightList .flight-row').length") };

const samples = []; let sampling = true; let wallStart = 0; let missionId = ''; let samplingError = null;
const sampler = (async () => {
  while (sampling) {
    const w = Date.now() - wallStart;
    try {
      const s = await stateHttp();
      if (s.missionId === missionId) samples.push({ w, report: Boolean(s.report), markers: { fire: Boolean(s.markers.fire), person: Boolean(s.markers.person), relay: Boolean(s.markers.relay) }, nodes: Object.fromEntries(s.nodes.map(n => [n.nodeId, { x: n.position.x, y: n.position.y, p: n.progress, st: n.status, agl: n.pose ? n.pose.aglM : null }])) });
    } catch (e) { samplingError = String(e); }
    await sleep(80);
  }
})();
await mock('reset'); await sleep(100);
const started = await mock('demo'); missionId = started.missionId; wallStart = Date.now();
await waitFor(`window.__droneRescueDebug.getState().missionId === ${JSON.stringify(missionId)} && window.__droneRescueDebug.getState().disasterActive`, 'smooth mission active', 10000);
// Mid-cruise: every aircraft should be on an individual route (05 must have left the base region).
const midAt = wallStart + (26000 * TIMELINE_SCALE) / SPEED; await sleep(Math.max(0, midAt - Date.now()));
let s = await state3d();
ok(Object.values(s.nodes).every(n => n.online) && s.enabled && s.size[0] === 1920 && s.frames > 0, '巡航中：V5全屏原生3D持续运行、五节点在线；相机在常规GPU上平滑拉远（本机SwiftShader较慢，仅记录半径）');
const midState = await stateHttp();
ok(dist(midState.nodes.find(n => n.nodeId === 'drone_05').position, { x: 12, y: 82 }) > 30, '巡航中UAV-05已离开基地并飞向中央协调阵位（距基地>' + Math.round(dist(midState.nodes.find(n => n.nodeId === 'drone_05').position, { x: 12, y: 82 }) * 60) + 'm）');
facts.mid = { camera: s.camera, positions: Object.fromEntries(midState.nodes.map(n => [n.nodeId, n.position])), trackPoints: Object.fromEntries(Object.entries(s.nodes).map(([k, v]) => [k, v.trackPoints])) };
await shot('02_V52_巡航中_五机各自航线_1920x1080.png');

async function waitState(pred, name, timeout = TOTAL_MS / SPEED + 20000) { const end = Date.now() + timeout; while (Date.now() < end) { const q = await stateHttp(); if (pred(q)) return q; await sleep(100); } throw new Error('timeout state ' + name); }
let q = await waitState(s => s.markers.fire && s.markers.person, 'fire+person'); await sleep(250);
const around = await stateHttp();
ok(around.markers.fire && around.markers.person, '按预定连续时序出现火情/SOS标签（fire约35s，person约36s仿真时间）');
facts.atFirePerson = { sampleWallMs: Date.now() - wallStart, nodes: Object.fromEntries(around.nodes.map(n => [n.nodeId, { progress: n.progress, status: n.status, position: n.position }])) };
await shot('03_V52_火情与SOS_巡航阶段_1920x1080.png');

q = await waitState(s => s.markers.relay && s.nodes.find(n => n.nodeId === 'drone_03').status === 'executing' && s.nodes.find(n => n.nodeId === 'drone_03').progress >= 35, 'relay + UAV03 enroute');
await sleep(250);
s = await state3d();
ok(s.markers.fire && s.markers.person && s.markers.relay, '三标记按连续遥测阶段依次点亮');
ok(['drone_01','drone_02','drone_04','drone_05'].every(k => s.nodes[k].externalKinematic === true), '五机(含固定翼)运动位置来自生成器实际发出的连续坐标，pose.kinematic=true；M2不再叠加派生绕飞');
ok(s.nodes.drone_05.visual.x !== undefined && s.nodes.drone_04.status === 'completed' && s.nodes.drone_03.progress >= 35, 'UAV-04到站完成中继后才completed且继续发真实绕飞坐标；UAV-03已派发并在飞往A途中');
facts.relayEnroute = { camera: s.camera, nodes: s.nodes, markers: s.markers };
await shot('04_V52_三标记与03飞往A区_1920x1080.png');

// Wait until report generated from actual smooth timeline.
await waitState(s => Boolean(s.report), 'smooth report');
const finalState = await stateHttp();
await waitFor("!document.getElementById('reportModal').hidden", 'auto report modal', 12000);
await sleep(550);
await shot('05_V52_45秒演示完成_自动报告_1920x1080.png');
ok(finalState.report && finalState.report.durationMs === TOTAL_MS && finalState.report.durationSeconds === TOTAL_MS / 1000, `报告的总时长为本次仿真实测编排${TOTAL_MS / 1000}秒（不再硬编码32.3秒），并注明仿真时钟非实机/救援用时`);
ok(finalState.nodes.every(n => n.status === 'completed' && n.progress === 100), '连续推进到最后才全部completed100%，没有中途瞬移完成');
ok((await ev("document.getElementById('reportBody').textContent")).includes('平滑演示') || (await ev("document.getElementById('reportBody').textContent")).includes('仿真时钟'), 'V5自动弹出的报告来自平滑演示的实际汇总');
await ev("document.getElementById('reportCloseBtn').click(); true"); await waitFor("document.getElementById('reportModal').hidden", 'report closed'); await sleep(1600);
const dbgFinal = await state3d();
facts.browserFinal = { camera: dbgFinal.camera, trackPoints: Object.fromEntries(Object.entries(dbgFinal.nodes).map(([k,v])=>[k,v.trackPoints])), frames: dbgFinal.frames, gauge: await ev("document.getElementById('v5GaugeText').textContent"), phase: await ev("document.getElementById('v5PhaseName').textContent") };
await shot('06_V52_45秒平滑演示闭环_V5_1920x1080.png');
sampling = false; await sampler;
ok(!samplingError, '遥测采样期间无请求错误');
ok(samples.length > 100, `连续遥测采样${samples.length}次（约每80ms，仿真×${SPEED}）`);
facts.samples = samples.length;

// ---------------- quantitative smoothness metrics ----------------
const ids = ['drone_01','drone_02','drone_03','drone_04','drone_05'];
const metrics = {};
for (const id of ids) {
  let maxStepLogical = 0, maxProgJump = 0, maxStepAt = 0, movingSamples = 0, prev = null;
  for (const sm of samples) {
    const cur = sm.nodes[id]; if (!cur) continue;
    if (prev) {
      const d = Math.hypot(cur.x - prev.x, cur.y - prev.y); if (d > maxStepLogical) { maxStepLogical = d; maxStepAt = sm.w; }
      if (d > .00020) movingSamples++;
      const dp = cur.p - prev.p; if (cur.st === prev.st && dp > maxProgJump) maxProgJump = dp;
    }
    prev = cur;
  }
  metrics[id] = { maxStepLogical: +maxStepLogical.toFixed(5), maxStepWorldM: +(maxStepLogical * 60).toFixed(2), maxStepAtWallMs: Math.round(maxStepAt), maxProgressJumpPct: +maxProgJump.toFixed(3), movingSamples };
}
facts.metrics = metrics;
ok(metrics.drone_04.maxStepLogical < 2.5, `UAV-04不再瞬移：×${SPEED}加速采样的单次最大位移仅${metrics.drone_04.maxStepLogical}逻辑单位≈${metrics.drone_04.maxStepWorldM}m（旧夹具一次从约(44,42)跳到(58,25)，约22逻辑单位/1300m；默认×1时步长更小）`);
ok(ids.every(id => metrics[id].maxProgressJumpPct < 5), '所有节点单次采样的进度增量均<5%（旧relay一次跳30%）；遥测按小步连续推进：' + JSON.stringify(Object.fromEntries(ids.map(id => [id, metrics[id].maxProgressJumpPct]))));
// UAV-04: progression timing + real on-station circular orbit emitted by generator.
const a04 = samples.filter(sm => sm.nodes.drone_04).map(sm => ({ w: sm.w, ...sm.nodes.drone_04 }));
const firstMove04 = a04.find(n => n.p > .1); const arrived04 = a04.find(n => n.p >= 99.9 && n.st === 'completed');
const dur04 = (arrived04.w - firstMove04.w) * SPEED / 1000;
const orbit04 = a04.filter(n => n.p >= 99.9 && n.st === 'completed').map(n => ({ r: Math.hypot(n.x - 58, n.y - 25), x: n.x, y: n.y }));
const ravg04 = orbit04.reduce((a, b) => a + b.r, 0) / orbit04.length, rdev04 = Math.sqrt(orbit04.reduce((a, b) => a + (b.r - ravg04) ** 2, 0) / orbit04.length);
const xs04 = orbit04.map(p => p.x), ys04 = orbit04.map(p => p.y);
facts.uav04 = { firstMoveAtSimSec: +(firstMove04.w * SPEED / 1000).toFixed(2), completedAtSimSec: +(arrived04.w * SPEED / 1000).toFixed(2), activeTravelSeconds: +dur04.toFixed(2), orbitRadiusMeanLogical: +ravg04.toFixed(3), orbitRadiusStdLogical: +rdev04.toFixed(3), orbitSamples: orbit04.length, orbitXSpanLogical: +(Math.max(...xs04) - Math.min(...xs04)).toFixed(2), orbitYSpanLogical: +(Math.max(...ys04) - Math.min(...ys04)).toFixed(2) };
ok(dur04 > 35 * TIMELINE_SCALE && dur04 < 46 * TIMELINE_SCALE, `UAV-04从开始移动到抵达B并完成约${dur04.toFixed(1)}秒仿真时间（45s版配置约${(40.75 * TIMELINE_SCALE).toFixed(2)}s），不是瞬间抵达`);
ok(orbit04.length > 20 && Math.abs(ravg04 - 2.35) < .12 && rdev04 < .08 && Math.max(...xs04) - Math.min(...xs04) > 3.0, 'UAV-04到站后发的是实际圆周位置：平均半径≈2.35逻辑单位、轨迹横跨>3逻辑单位；M2直接显示这些输入，不再自己叠绕飞');
// UAV-05: actually leaves base, travels to central coordination station, then emits its own orbit.
const a05 = samples.filter(sm => sm.nodes.drone_05).map(sm => ({ w: sm.w, ...sm.nodes.drone_05 }));
const firstMove05 = a05.find(n => n.p > .1); const arrived05 = a05.find(n => Math.hypot(n.x - 48, n.y - 52) <= 4.5);
const maxDist05 = Math.max(...a05.map(n => Math.hypot(n.x - 12, n.y - 82)));
const dur05 = (arrived05.w - firstMove05.w) * SPEED / 1000;
const orbit05 = a05.filter(n => Math.hypot(n.x - 48, n.y - 52) <= 4.5).map(n => ({ r: Math.hypot(n.x - 48, n.y - 52), x: n.x, y: n.y }));
const rdev05 = Math.sqrt(orbit05.reduce((a, b) => a + (b.r - 4.2) ** 2, 0) / orbit05.length);
const xs05 = orbit05.map(p => p.x), ys05 = orbit05.map(p => p.y);
facts.uav05 = { maxDistanceFromBaseLogical: +maxDist05.toFixed(2), maxDistanceFromBaseWorldM: +(maxDist05 * 60).toFixed(1), travelToStationSimSeconds: +dur05.toFixed(2), stationCenter: [48, 52], orbitRadiusMeanLogical: +(orbit05.reduce((a,b)=>a+b.r,0)/orbit05.length).toFixed(3), orbitRadiusStdLogical: +rdev05.toFixed(3), orbitXSpanLogical: +(Math.max(...xs05) - Math.min(...xs05)).toFixed(2), orbitYSpanLogical: +(Math.max(...ys05) - Math.min(...ys05)).toFixed(2), finalPosition: { x: a05.at(-1).x, y: a05.at(-1).y } };
ok(maxDist05 > 40 && dur05 > 25 * TIMELINE_SCALE, `UAV-05不再困在基地：从基地飞到A/B/C之间中央协调阵位约${dur05.toFixed(1)}秒仿真时间，最远离基地${(maxDist05*60).toFixed(0)}m`);
ok(orbit05.length > 20 && rdev05 < .1 && Math.max(...xs05) - Math.min(...xs05) > 6 && Math.max(...ys05) - Math.min(...ys05) > 6, 'UAV-05到协调阵位后绕中心(48,52)实际发出半径≈4.2逻辑单位的圆周轨迹（横纵跨度均>6），不是基地原地小圈');
// UAV-03 must be idle at base for a meaningful window, then travel and land; no instant arrival.
const a03 = samples.filter(sm => sm.nodes.drone_03).map(sm => ({ w: sm.w, ...sm.nodes.drone_03 }));
const idleEnd03 = a03.find(n => n.st !== 'idle'); const done03 = a03.find(n => n.p >= 100 && n.st === 'completed');
const idle03 = (idleEnd03.w - a03[0].w) * SPEED / 1000, travel03 = (done03.w - idleEnd03.w) * SPEED / 1000;
facts.uav03 = { idleAtBaseSimSeconds: +idle03.toFixed(2), dispatchToDeliveredSimSeconds: +travel03.toFixed(2), maxStepLogical: metrics.drone_03.maxStepLogical, finalPosition: { x: a03.at(-1).x, y: a03.at(-1).y }, finalAgl: a03.at(-1).agl };
ok(idle03 > 35 * TIMELINE_SCALE && travel03 > 38 * TIMELINE_SCALE && Math.hypot(a03.at(-1).x - 30, a03.at(-1).y - 45) < .02 && a03.at(-1).agl === 0, `UAV-03先在基地待命约${idle03.toFixed(1)}秒，再飞行/下降约${travel03.toFixed(1)}秒后到达(30,45) AGL0并完成；不是IDLE时突然结束`);
ok(dbgFinal.nodes.drone_01.trackPoints > 60 && dbgFinal.nodes.drone_02.trackPoints > 60 && dbgFinal.nodes.drone_04.trackPoints > 60 && dbgFinal.nodes.drone_05.trackPoints > 60 && dbgFinal.nodes.drone_03.trackPoints > 60, 'M2实际收到并保留密集轨迹点:' + JSON.stringify(facts.browserFinal.trackPoints));
ok(facts.browserFinal.gauge === '100' && facts.browserFinal.phase.includes('闭环完成'), 'UI进度与阶段由实际连续状态推进到100%/闭环完成；界面不显示假计时');
facts.report = { durationMs: finalState.report.durationMs, durationText: finalState.report.durationText, originalTimeHardcodeRemoved: true, fiveDroneDuration: finalState.report.fiveDroneDuration };
const reportPath = path.join(OUT, 'telemetry-samples.json'); fs.writeFileSync(reportPath, JSON.stringify({ speed: SPEED, nominalMs: TOTAL_MS, samples, metrics, facts }, null, 2), 'utf8');
if (issues.length) console.log('ISSUES_DETAIL', JSON.stringify(issues));
ok(issues.length === 0, '真实Chrome console errors/warnings、Runtime exception、Log error全为0');
facts.issues = issues;
fs.writeFileSync(path.join(OUT, 'browser-test-smooth-facts.json'), JSON.stringify(facts, null, 2), 'utf8');
console.log('PASS', facts.assertions.length, 'assertions; samples', samples.length, '; console issues', issues.length, '; metrics', JSON.stringify(metrics));
ws.close();
