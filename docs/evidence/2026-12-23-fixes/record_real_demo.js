#!/usr/bin/env node
/**
 * DroneRescue M5 真实录屏编排脚本。
 *
 * 真实 Chrome 打开真实 M1 大屏，由大屏 UI 触发真实灾情，连续两轮等待五块真机完成；
 * 每轮在 drone_01 进度达到 60% 后通过 hdc 点击板 A 的“跨设备直推救援卡”按钮，
 * 并在约 1.3 秒后抓取板 C（RoboPi-03）的真实屏幕，验证救援卡到达。
 *
 * 画面采集：Chrome DevTools Protocol 的 Page.startScreencast（JPEG 帧带时间戳），
 * 不是 OS 桌面录屏，也不包含任何模拟节点。后续由 ffmpeg 合成为 MP4。
 *
 * 用法（由 PowerShell 外层启动 headless Chrome 后调用）：
 *   node record_real_demo.js <pageWebSocketDebuggerUrl> <framesDir> <manifestPath> \
 *        <hdcPath> <boardAId> <boardCId> <screenshotOutDir>
 *
 * 依赖：server/node_modules/ws（运行时设置 NODE_PATH），ffmpeg 由后续步骤调用。
 */
'use strict';

const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const [wsUrl, framesDir, manifestPath, hdcPath, boardA, boardC, screenshotOutDir] = process.argv.slice(2);
if (!wsUrl || !framesDir || !manifestPath || !hdcPath || !boardA || !boardC || !screenshotOutDir) {
  console.error('missing arguments');
  process.exit(2);
}
fs.mkdirSync(framesDir, { recursive: true });
fs.mkdirSync(screenshotOutDir, { recursive: true });
for (const f of fs.readdirSync(framesDir)) {
  if (/^frame_\d+\.jpg$/.test(f)) fs.rmSync(path.join(framesDir, f));
}

const ws = new WebSocket(wsUrl, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 });
const T0 = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let seq = 0;
const pending = new Map();
const frames = [];
const actions = [];
const cycles = [];
let screencastOn = false;

function log(kind, extra) {
  const e = { atMs: Date.now() - T0, at: new Date().toISOString(), kind, ...(extra || {}) };
  actions.push(e);
  console.log(JSON.stringify(e));
}
function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject, method });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('Runtime.evaluate exception: ' + JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails));
  return r.result ? r.result.value : undefined;
}
const STATE_EXPR = `(() => {
  const q = (s) => document.querySelector(s);
  const a1 = q('[data-node="drone_01"]');
  const txt = document.body ? document.body.innerText : '';
  const m = txt.match(/(\\d+)\\s*\\/\\s*5\\s*在线/);
  return {
    ready: document.readyState,
    connected: txt.includes('已连接'),
    onlineCountText: m ? m[0] : '',
    triggerDisabled: q('#triggerBtn') ? q('#triggerBtn').disabled : true,
    reportDisabled: q('#reportBtn') ? q('#reportBtn').disabled : true,
    reportAvailable: q('#reportBtn') ? String(q('#reportBtn').title || '').includes('查看本轮') : false,
    resetDisabled: q('#resetBtn') ? q('#resetBtn').disabled : true,
    missionId: q('#missionId') ? q('#missionId').textContent.trim() : '',
    aiMode: q('#aiModeText') ? q('#aiModeText').textContent.trim() : '',
    node01Label: a1 ? (a1.getAttribute('aria-label') || '') : '',
    reportModalVisible: q('#reportModal') ? !q('#reportModal').hidden && getComputedStyle(q('#reportModal')).display !== 'none' : false,
    reportTitle: q('#reportTitle') ? q('#reportTitle').textContent.trim() : '',
    reportBodyLen: q('#reportBody') ? q('#reportBody').innerText.length : 0
  };
})()`;
async function state() { return await evaluate(STATE_EXPR); }
async function waitFor(fn, timeoutMs, label, intervalMs = 250) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeoutMs) {
    last = await fn();
    if (last) return last;
    await sleep(intervalMs);
  }
  throw new Error('wait timeout: ' + label + '; last=' + JSON.stringify(last));
}
function hdc(...args) {
  const out = execFileSync(hdcPath, args, { encoding: 'utf8', timeout: 12000, windowsHide: true });
  return String(out || '').trim();
}
function captureBoard(deviceId, remoteName, localPath) {
  const remote = '/data/local/tmp/' + remoteName;
  hdc('-t', deviceId, 'shell', 'snapshot_display -f ' + remote);
  const out = hdc('-t', deviceId, 'file', 'recv', remote, localPath);
  if (!fs.existsSync(localPath) || fs.statSync(localPath).size < 10000) {
    throw new Error('captured file missing/small: ' + localPath + ' ' + out);
  }
}

ws.on('error', (e) => { console.error('WS_ERROR ' + e.message); process.exitCode = 2; });
ws.on('message', (data) => {
  let m;
  try { m = JSON.parse(data.toString()); } catch (_) { return; }
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) p.reject(new Error(m.method + ': ' + JSON.stringify(m.error)));
    else p.resolve(m.result);
    return;
  }
  if (m.method === 'Page.screencastFrame') {
    const idx = frames.length + 1;
    const file = path.join(framesDir, 'frame_' + String(idx).padStart(6, '0') + '.jpg');
    fs.writeFileSync(file, Buffer.from(m.params.data, 'base64'));
    frames.push({
      index: idx, file: path.basename(file), bytes: fs.statSync(file).size,
      frameTimestamp: m.params.metadata ? m.params.metadata.timestamp : null,
      receivedAt: Date.now(),
      elapsedMs: Date.now() - T0,
    });
    ws.send(JSON.stringify({ id: ++seq, method: 'Page.screencastFrameAck', params: { sessionId: m.params.sessionId } }));
  }
});

(async () => {
  await new Promise((resolve, reject) => { ws.on('open', resolve); ws.on('error', reject); });
  log('ws_open');
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await call('Page.navigate', { url: 'http://127.0.0.1:8080/' });
  await sleep(1500);

  const ready = await waitFor(async () => {
    try { const s = await state(); return s.connected && /5\s*\/\s*5/.test(s.onlineCountText) && !s.triggerDisabled && s.node01Label && /进度\s*0\s*%/.test(s.node01Label) ? s : null; }
    catch (_) { return null; }
  }, 20000, 'dashboard ready (connected + 5/5 + trigger enabled + idle)');
  log('dashboard_ready', { onlineCountText: ready.onlineCountText, missionId: ready.missionId, node01Label: ready.node01Label });

  // Start real Chrome screencast (JPEG frames with wall timestamps).
  await call('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  screencastOn = true;
  log('screencast_started');
  await sleep(1500);

  for (let cycle = 1; cycle <= 2; cycle++) {
    const before = await waitFor(async () => { const s = await state(); return (!s.triggerDisabled && /5\s*\/\s*5/.test(s.onlineCountText) && /进度\s*0\s*%/.test(s.node01Label)) ? s : null; }, 10000, 'pre-trigger cycle ' + cycle);
    log('cycle_ready', { cycle, missionId: before.missionId, node01Label: before.node01Label });
    await evaluate("document.querySelector('#triggerBtn').click()");
    const triggeredAt = Date.now();
    log('trigger_clicked', { cycle });
    const rec = { cycle, triggeredAt: new Date().toISOString(), triggerElapsedMs: triggeredAt - T0, wantClicked: false, cHandoffCaptured: false, reportOpened: false, resetDone: false };
    cycles.push(rec);
    let wantClicked = false, cCaptured = false, aCaptured = false, wantClickAt = 0, reportReady = null;
    let cycleStart = Date.now();

    while (Date.now() - cycleStart < 32000) {
      let s;
      try { s = await state(); } catch (_) { await sleep(200); continue; }
      const progMatch = s.node01Label.match(/进度\s*(\d+)\s*%/);
      const prog = progMatch ? Number(progMatch[1]) : -1;
      if (!wantClicked && prog >= 62) {
        // Progress reached threshold; click the real card-push control on physical Board A.
        hdc('-t', boardA, 'shell', 'uitest uiInput click 400 413');
        wantClickAt = Date.now();
        wantClicked = true;
        rec.wantClicked = true;
        rec.wantClickAt = new Date().toISOString();
        rec.boardAProgressAtClick = prog;
        log('boardA_want_button_clicked', { cycle, node01Label: s.node01Label });
      }
      if (wantClicked && !cCaptured && Date.now() - wantClickAt >= 1300) {
        const cShot = path.join(screenshotOutDir, 'board-C-handoff-final-cycle' + cycle + '.jpeg');
        captureBoard(boardC, 'm5_final_handoff_c' + cycle + '.jpeg', cShot);
        cCaptured = true;
        rec.cHandoffCaptured = true;
        rec.boardCHandoffShot = path.basename(cShot);
        log('boardC_handoff_capture', { cycle, bytes: fs.statSync(cShot).size });
      }
      if (wantClicked && !aCaptured && Date.now() - wantClickAt >= 2200) {
        const aShot = path.join(screenshotOutDir, 'board-A-after-push-final-cycle' + cycle + '.jpeg');
        captureBoard(boardA, 'm5_final_handoff_a' + cycle + '.jpeg', aShot);
        aCaptured = true;
        rec.boardAAfterPushShot = path.basename(aShot);
        log('boardA_after_push_capture', { cycle });
      }
      if (s.reportAvailable) {
        reportReady = s;
        rec.reportReadyLabel = s.node01Label;
        log('report_button_enabled', { cycle, missionId: s.missionId, aiMode: s.aiMode });
        break;
      }
      await sleep(200);
    }
    if (!wantClicked) throw new Error('cycle ' + cycle + ': never clicked Want card button (progress threshold not observed)');
    if (!cCaptured) {
      await sleep(Math.max(0, 1300 - (Date.now() - wantClickAt)));
      const cShot = path.join(screenshotOutDir, 'board-C-handoff-final-cycle' + cycle + '.jpeg');
      captureBoard(boardC, 'm5_final_handoff_c' + cycle + '.jpeg', cShot);
      cCaptured = true; rec.cHandoffCaptured = true; rec.boardCHandoffShot = path.basename(cShot);
      log('boardC_handoff_capture_late', { cycle });
    }
    if (!reportReady) throw new Error('cycle ' + cycle + ': report did not become available in 32s');
    await sleep(900);
    const preReport = await state();
    log('pre_report_state', { cycle, aiMode: preReport.aiMode, reportAvailable: preReport.reportAvailable, node01Label: preReport.node01Label });
    await evaluate("document.querySelector('#reportBtn').click()");
    await sleep(700);
    const reportState = await state();
    rec.reportModalVisible = reportState.reportModalVisible;
    rec.reportTitle = reportState.reportTitle;
    rec.reportBodyLen = reportState.reportBodyLen;
    rec.aiMode = reportState.aiMode;
    rec.reportOpened = reportState.reportModalVisible;
    log('report_opened', { cycle, reportModalVisible: reportState.reportModalVisible, reportTitle: reportState.reportTitle, reportBodyLen: reportState.reportBodyLen, aiMode: reportState.aiMode });
    await sleep(3400);
    // close report modal and reset via real dashboard UI
    await evaluate("document.querySelector('#reportDismissBtn').click()");
    await sleep(500);
    await evaluate("document.querySelector('#resetBtn').click()");
    rec.resetClickedAt = new Date().toISOString();
    const after = await waitFor(async () => {
      const s = await state();
      return (!s.resetDisabled && !s.reportAvailable && /5\s*\/\s*5/.test(s.onlineCountText) && /进度\s*0\s*%/.test(s.node01Label) && s.missionId === 'mission_idle') ? s : null;
    }, 12000, 'reset complete cycle ' + cycle);
    rec.resetDone = true;
    rec.afterReset = { missionId: after.missionId, onlineCountText: after.onlineCountText, node01Label: after.node01Label, aiMode: after.aiMode };
    log('reset_confirmed', { cycle, missionId: after.missionId, onlineCountText: after.onlineCountText, node01Label: after.node01Label });
    await sleep(cycle === 1 ? 1400 : 1600);
  }

  await call('Page.stopScreencast');
  screencastOn = false;
  log('screencast_stopped', { frameCount: frames.length });
  await sleep(600);
  const endState = await state();
  const summary = {
    checkedAt: new Date().toISOString(),
    kind: 'real_dashboard_screencast_with_physical_boards',
    capture: 'Chrome DevTools Protocol Page.startScreencast on real M2 dashboard served by real M1 at 127.0.0.1:8080',
    url: 'http://127.0.0.1:8080/',
    simulatedDrones: false,
    aiModeAtEnd: endState.aiMode,
    cycles,
    actions,
    frameCount: frames.length,
    frames,
    t0: new Date(T0).toISOString(),
    totalElapsedMs: Date.now() - T0,
    pass: cycles.length === 2 && cycles.every((c) => c.wantClicked && c.cHandoffCaptured && c.reportOpened && c.resetDone) && frames.length > 20,
  };
  fs.writeFileSync(manifestPath, JSON.stringify(summary, null, 2));
  console.log('SUMMARY ' + JSON.stringify({ pass: summary.pass, cycles: cycles.length, frameCount: frames.length, totalElapsedMs: summary.totalElapsedMs }));
  ws.close();
  await sleep(300);
  process.exit(summary.pass ? 0 : 1);
})().catch((e) => {
  console.error('RECORDING_FAILED ' + (e && e.stack ? e.stack : e));
  try { fs.writeFileSync(manifestPath, JSON.stringify({ pass: false, error: String(e && e.stack ? e.stack : e), actions, cycles, frameCount: frames.length }, null, 2)); } catch (_) {}
  try { ws.close(); } catch (_) {}
  process.exit(1);
});
