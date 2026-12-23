#!/usr/bin/env node
/**
 * DroneRescue v0.3.0 五板真机证据录屏（一轮完整闭环）。
 *
 * 做法：
 *   1. 启动本机真实 Chrome（headless=new；WebGL2 由 ANGLE 实际选择 GPU，后端会记录到 facts/webgl2.json），通过 CDP 打开真实 M1
 *      http://127.0.0.1:8080/ 的 M2 V4 3D 大屏（默认 3D 视图）。
 *   2. 用 CDP Input.dispatchMouseEvent 做真实鼠标点击：#view2DBtn / #view3DBtn / #triggerBtn /
 *      #reportBtn / #reportDismissBtn / #resetBtn。没有模拟无人机节点，数据全部来自 M1
 *      与五块真机（/api/health 与页面 WebSocket snapshot）。
 *   3. 用 CDP Page.startScreencast(format=jpeg) 录制大屏；帧带 Chrome 时间戳，存在临时目录
 *      （默认 %TEMP%\drone_v030_video\frames），不进仓库；manifest 只保留时间戳数组。
 *   4. 执行中/报告后/重置后用 hdc snapshot_display 抓五块板真实屏幕（只读截图；为拍端侧
 *      模型卡会用 uitest uiInput click 切 A/B/C 的“系统状态”标签，不改变任务状态）。
 *   5. 写 recording-manifest.json 与 facts/*（含 /api/health、WebGL2 信息、3D debug 状态、
 *      bm dump 版本、报告正文）。不做任何 app/server/ohos-client 代码修改、不 commit。
 *
 * 用法（在仓库根）：
 *   node docs/evidence/2026-12-23-v030-video/record_v030_demo.mjs
 * 可选参数：
 *   --out <dir> --frames <dir> --chrome <exe> --hdc <exe> --url <url> --smoke
 * --smoke 只做 preflight + 录 2.5s 空闲 3D，不触发任务；仍会写 screenshots/keyframes。
 */
'use strict';

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO = path.resolve(__dirname, '..', '..', '..');
const require = createRequire(path.join(REPO, 'server', 'package.json'));
const WebSocket = require('ws');

const argv = process.argv.slice(2);
function opt(name, fallback) {
  const i = argv.indexOf('--' + name);
  return i >= 0 && i + 1 < argv.length && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
}
const flag = (name) => argv.includes('--' + name);

const OUT = path.resolve(opt('out', __dirname));
const FRAMES_DIR = path.resolve(opt('frames', path.join(os.tmpdir(), 'drone_v030_video', 'frames')));
const CHROME = opt('chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
const HDC = opt('hdc', 'D:\\OH61\\ohos-toolchains-6.1.0.31\\windows\\toolchains\\hdc.exe');
const URL_TARGET = opt('url', 'http://127.0.0.1:8080/');
const SMOKE = flag('smoke');
const SHOT_DIR = path.join(OUT, 'screenshots');
const KEY_DIR = path.join(OUT, 'keyframes');
const FACT_DIR = path.join(OUT, 'facts');
const WORK_DIR = path.dirname(FRAMES_DIR);
const PROFILE_DIR = path.join(WORK_DIR, 'chrome-profile-' + process.pid + '-' + Date.now());

const BOARDS = [
  { letter: 'A', node: 'drone_01', hdc: '10.77.0.11:8710', role: 'search', roleZh: '人员搜索无人机', model: 'YOLOv5s RKNN' },
  { letter: 'B', node: 'drone_02', hdc: '10.77.0.12:8710', role: 'scout', roleZh: '火情侦察无人机', model: 'GroundingDINO-tiny-360p' },
  { letter: 'C', node: 'drone_03', hdc: '10.77.0.13:8710', role: 'transport', roleZh: '物资运输无人机', model: 'Qwen3-0.6B Q8（文本顾问，2500ms 超时规则兜底）' },
  { letter: 'D', node: 'drone_04', hdc: '10.77.0.14:8710', role: 'relay', roleZh: '通信中继无人机', model: '无（本角色不加载端侧模型）' },
  { letter: 'E', node: 'drone_05', hdc: '10.77.0.15:8710', role: 'coordinate', roleZh: '综合协调无人机', model: '无（本角色不加载端侧模型）' },
];
const BOARD_BY_ID = Object.fromEntries(BOARDS.map((b) => [b.node, b]));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const T0 = Date.now();
let T0_ISO = new Date(T0).toISOString();
function isoAt(atMs) { return new Date(T0 + atMs).toISOString(); }
function elapsed() { return Date.now() - T0; }

// ---------------------------------------------------------------- state
const actions = [];
function action(kind, extra) {
  const e = { atMs: elapsed(), at: new Date().toISOString(), kind, ...(extra || {}) };
  actions.push(e);
  console.log(JSON.stringify({ atMs: e.atMs, kind, ...(extra || {}) }));
  return e;
}

const screenshots = [];
const samples = [];
let stateReadErrors = 0;

// ---------------------------------------------------------------- hdc helpers
function hdcRun(device, args, timeout = 30000) {
  const t = Date.now();
  const r = spawnSync(HDC, ['-t', device, ...args], { encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  const out = { status: r.status, stdout: String(r.stdout || '').trim(), stderr: String(r.stderr || '').trim(), ms: Date.now() - t, error: r.error ? String(r.error.message || r.error) : null };
  return out;
}
// async hdc: the CDP event loop (screencast frames, polling) must keep running while a board command runs.
function hdcRunAsync(device, args, timeout = 30000) {
  return new Promise((resolve) => {
    const t = Date.now();
    let stdout = '';
    let stderr = '';
    const p = spawn(HDC, ['-t', device, ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const finish = (extra) => resolve({ status: p.exitCode, stdout: stdout.trim(), stderr: stderr.trim(), ms: Date.now() - t, ...extra });
    const timer = setTimeout(() => { try { p.kill(); } catch (_) {} finish({ error: 'timeout ' + timeout + 'ms' }); }, timeout);
    p.stdout.on('data', (d) => { stdout += d.toString(); });
    p.stderr.on('data', (d) => { stderr += d.toString(); });
    p.on('error', (e) => { clearTimeout(timer); finish({ error: String(e.message || e) }); });
    p.on('close', () => { clearTimeout(timer); finish({ error: null }); });
  });
}
async function hdcClickTab(board, x, y, tabName) {
  const r = await hdcRunAsync(board.hdc, ['shell', `uitest uiInput click ${x} ${y}`], 15000);
  action('hdc_tab_click', { board: board.letter, node: board.node, tab: tabName, x, y, ms: r.ms, stdout: r.stdout.slice(0, 80), stderr: r.stderr.slice(0, 120) });
  return r;
}
async function hdcShot(board, name) {
  const rel = 'screenshots/' + name + '.jpeg';
  const local = path.join(OUT, rel);
  const remote = '/data/local/tmp/dr-v030-video-' + name + '.jpeg';
  const t = Date.now();
  const a = await hdcRunAsync(board.hdc, ['shell', `snapshot_display -f ${remote}`], 30000);
  const b = await hdcRunAsync(board.hdc, ['file', 'recv', remote, local], 30000);
  if (!fs.existsSync(local)) {
    throw new Error(`hdc shot missing: ${board.letter} ${name}; snapshot="${a.stdout.slice(0, 120)}"/"${a.stderr.slice(0, 120)}" recv="${b.stdout.slice(0, 120)}"/"${b.stderr.slice(0, 120)}"`);
  }
  const size = fs.statSync(local).size;
  if (size < 20000) throw new Error(`hdc shot too small: ${board.letter} ${name} size=${size}`);
  const rec = { file: rel, board: board.letter, node: board.node, atMs: elapsed(), at: new Date().toISOString(), bytes: size, hdcMs: Date.now() - t };
  screenshots.push(rec);
  action('board_screenshot', { ...rec });
  return rec;
}
async function boardBmDump(board) {
  const r = await hdcRunAsync(board.hdc, ['shell', 'bm dump -n com.ache.aeromesh'], 20000);
  const s = r.stdout + '\n' + r.stderr;
  const i = s.indexOf('{');
  const j = s.lastIndexOf('}');
  if (i < 0 || j <= i) throw new Error('no bm dump JSON for ' + board.letter + ': ' + s.slice(0, 160));
  const obj = JSON.parse(s.slice(i, j + 1));
  const ai = obj.applicationInfo || {};
  return {
    letter: board.letter, node: board.node, hdc: board.hdc, bundleName: 'com.ache.aeromesh',
    versionName: ai.versionName ?? obj.versionName ?? null,
    versionCode: ai.versionCode ?? obj.versionCode ?? null,
    updateTime: obj.updateTime ?? null, installTime: obj.installTime ?? null,
    firstInstallTime: obj.firstInstallTime ?? null,
  };
}
function hdcTargets() {
  const r = spawnSync(HDC, ['list', 'targets'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
  return String(r.stdout || r.stderr || '').trim().split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
}

// ---------------------------------------------------------------- CDP
let ws = null;
let seq = 0;
const pending = new Map();
const frameTs = [];
const frameRecvMs = [];
let frameTotalBytes = 0;
let screencastActive = false;
const consoleErrors = [];
let chromeVersion = null;

function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject, method });
    try { ws.send(JSON.stringify({ id, method, params })); }
    catch (e) { pending.delete(id); reject(e); }
  });
}
async function evaluate(expression) {
  const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r && r.exceptionDetails) {
    const d = r.exceptionDetails.exception && (r.exceptionDetails.exception.description || r.exceptionDetails.exception.value);
    throw new Error('Runtime.evaluate exception: ' + String(d || r.exceptionDetails.text || 'unknown'));
  }
  return r && r.result ? r.result.value : undefined;
}
function onFrame(params) {
  const idx = frameTs.length + 1;
  const file = path.join(FRAMES_DIR, 'frame_' + String(idx).padStart(6, '0') + '.jpg');
  const buf = Buffer.from(params.data, 'base64');
  fs.writeFileSync(file, buf);
  frameTs.push(params.metadata && typeof params.metadata.timestamp === 'number' ? params.metadata.timestamp : Date.now() / 1000);
  frameRecvMs.push(elapsed());
  frameTotalBytes += buf.length;
}
function attachWs(socket) {
  ws = socket;
  ws.on('message', (data) => {
    let m;
    try { m = JSON.parse(data.toString('utf8')); } catch (_) { return; }
    if (m.id) {
      const p = pending.get(m.id);
      if (p) {
        pending.delete(m.id);
        if (m.error) p.reject(new Error(p.method + ': ' + JSON.stringify(m.error)));
        else p.resolve(m.result);
      }
      return;
    }
    if (m.method === 'Page.screencastFrame' && screencastActive) {
      try { onFrame(m.params); } catch (e) { console.error('frame_write_error ' + e.message); }
      const ackId = ++seq;
      try { ws.send(JSON.stringify({ id: ackId, method: 'Page.screencastFrameAck', params: { sessionId: m.params.sessionId } })); } catch (_) {}
    } else if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails || {};
      consoleErrors.push({ atMs: elapsed(), kind: 'exception', text: String((d.exception && (d.exception.description || d.exception.value)) || d.text || '').slice(0, 500) });
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      consoleErrors.push({ atMs: elapsed(), kind: 'console.error', text: (m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 500) });
    }
  });
  ws.on('error', (e) => console.error('WS_ERROR ' + e.message));
}

// ---------------------------------------------------------------- page state
const READ_STATE_EXPR = `(() => {
  const dbg = window.__droneRescueDebug;
  if (!dbg) return { ready: document.readyState, debugApi: false };
  let st = null, s3 = null;
  try { st = dbg.getState(); } catch (e) {}
  try { s3 = dbg.getScene3DState(); } catch (e) {}
  const q = (s) => document.querySelector(s);
  const txt = (s) => { const el = q(s); return el ? String(el.innerText || el.textContent || '').trim() : ''; };
  const modal = q('#reportModal');
  const r = st && st.report ? st.report : null;
  let reportMeta = null;
  if (r) reportMeta = { title: r.title || '', generatedBy: r.generatedBy || '', generatedAt: r.generatedAt === undefined ? null : r.generatedAt, durationText: r.durationText || '', mode: r.mode || '', aiGenerated: r.aiGenerated === undefined ? null : r.aiGenerated, summaryLen: String(r.summary || '').length, sectionKeys: r.sections ? Object.keys(r.sections) : [], timelineLen: Array.isArray(r.timeline) ? r.timeline.length : 0, nodesLen: Array.isArray(r.nodes) ? r.nodes.length : 0 };
  const nodes = st && Array.isArray(st.nodes) ? st.nodes.map((n) => ({ id: n.nodeId, online: n.online === true, role: n.role || '', status: n.status || '', progress: Math.round(Number(n.progress) || 0), battery: Math.round(Number(n.battery) || 0), taskName: n.taskName || '' })) : [];
  const mk = st && st.markers ? st.markers : null;
  const s3n = s3 && s3.nodes ? Object.fromEntries(Object.entries(s3.nodes).map(([k, v]) => [k, v ? { online: v.online, status: v.status, progress: Math.round(v.progress), trackPoints: v.trackPoints, screen: v.screen } : null])) : null;
  return {
    ready: document.readyState,
    debugApi: true,
    connection: dbg.getConnectionStatus(),
    view: dbg.getMapView(),
    onlineCountText: txt('#onlineCount'),
    missionIdText: txt('#missionId'),
    aiModeText: txt('#aiModeText'),
    aiModeSub: txt('#aiModeSub'),
    missionId: st ? st.missionId : null,
    active: st ? st.disasterActive === true : null,
    aiMode: st ? st.aiMode : null,
    onlineCount: nodes.filter((n) => n.online).length,
    nodes,
    markers: mk ? { fire: !!mk.fire, person: !!mk.person, relay: !!mk.relay } : null,
    report: reportMeta,
    reportTitleText: txt('#reportTitle'),
    reportBodyLen: txt('#reportBody').length,
    modalVisible: modal ? (!modal.hidden && getComputedStyle(modal).display !== 'none') : false,
    triggerDisabled: q('#triggerBtn') ? q('#triggerBtn').disabled : null,
    resetDisabled: q('#resetBtn') ? q('#resetBtn').disabled : null,
    reportBtnTitle: q('#reportBtn') ? String(q('#reportBtn').title || '') : '',
    scene3d: s3 ? { available: s3.available, enabled: s3.enabled, renderer: s3.renderer, frames: s3.frames, time: s3.time, cameraMode: s3.cameraMode, size: s3.size, markers: s3.markers, reportPresent: s3.reportPresent, connected: s3.connected, nodes: s3n } : null
  };
})()`;

async function readState() {
  try { return await evaluate(READ_STATE_EXPR); } catch (e) { stateReadErrors += 1; return null; }
}
function isIdleState(s) {
  return !!s && s.debugApi === true && s.missionId === 'mission_idle' && s.active === false && s.onlineCount === 5
    && s.nodes && s.nodes.length === 5 && s.nodes.every((n) => n.online && n.status === 'idle' && n.progress === 0)
    && s.markers && !s.markers.fire && !s.markers.person && !s.markers.relay && !s.report && !s.modalVisible;
}
function markersOn(s) { return s && s.markers ? ['fire', 'person', 'relay'].filter((k) => s.markers[k]) : []; }
function compactSample(s, atMs) {
  const s3 = s.scene3d;
  return {
    atMs,
    missionId: s.missionId,
    active: s.active,
    online: s.onlineCount,
    view: s.view,
    markers: markersOn(s),
    report: !!s.report,
    modal: s.modalVisible,
    nodes: s.nodes.map((n) => `${n.id.replace('drone_', '')}:${n.status}:${n.progress}`).join(' | '),
    s3: s3 ? {
      enabled: s3.enabled,
      frames: s3.frames,
      time: s3.time,
      markers: s3.markers,
      track: Object.fromEntries(Object.entries(s3.nodes || {}).map(([k, v]) => [k, v ? v.trackPoints : null])),
      nodes: Object.fromEntries(Object.entries(s3.nodes || {}).map(([k, v]) => [k, v ? { online: v.online, status: v.status, progress: v.progress } : null])),
    } : null,
  };
}
function sigOf(s) {
  const mk = s.markers ? `${+s.markers.fire}${+s.markers.person}${+s.markers.relay}` : '';
  return [s.missionId, s.active, s.onlineCount, s.view, s.report ? 1 : 0, s.modalVisible ? 1 : 0, mk,
    s.nodes.map((n) => `${n.id}:${n.status}:${n.progress}:${n.online ? 1 : 0}`).join(',')].join(';');
}

let pollStop = false;
let pollPromise = null;
let prevState = null;
let lastSig = '';
let lastSampleAt = -1;
let trackGrowthLogged = false;
async function pollLoop() {
  while (!pollStop) {
    const s = await readState();
    if (s && s.debugApi) {
      if (isIdleState(s) && !s.missionIdText) s.missionIdText = '';
      if (prevState) {
        if (prevState.missionId !== s.missionId) action('mission_id_changed', { from: prevState.missionId, to: s.missionId, source: 'poll' });
        if (prevState.active !== s.active) action('disaster_active_changed', { active: s.active, source: 'poll' });
        for (const k of ['fire', 'person', 'relay']) {
          if (s.markers && s.markers[k] && !(prevState.markers && prevState.markers[k])) action('marker_appeared', { marker: k, source: 'poll', scene3dMarkers: s.scene3d ? s.scene3d.markers : null });
        }
        if (!!s.report !== !!prevState.report) action(s.report ? 'report_present' : 'report_cleared', { source: 'poll', title: s.report ? s.report.title : null });
        if (s.modalVisible !== prevState.modalVisible) action('report_modal_visibility', { visible: s.modalVisible, source: 'poll' });
        for (const n of s.nodes) {
          const p = prevState.nodes.find((x) => x.id === n.id);
          if (p && p.status !== n.status) action('node_status_changed', { node: n.id, from: p.status, to: n.status, progress: n.progress, source: 'poll' });
        }
        const wasAll = prevState.markers && prevState.markers.fire && prevState.markers.person && prevState.markers.relay;
        const nowAll = s.markers && s.markers.fire && s.markers.person && s.markers.relay;
        if (nowAll && !wasAll) {
          action('three_markers_present', {
            source: 'poll',
            scene3dMarkers: s.scene3d ? s.scene3d.markers : null,
            trackPoints: s.scene3d ? Object.fromEntries(Object.entries(s.scene3d.nodes || {}).map(([k, v]) => [k, v ? v.trackPoints : null])) : null,
          });
        }
      }
      if (!trackGrowthLogged && s.scene3d && s.scene3d.nodes) {
        const maxTrack = Math.max(0, ...Object.values(s.scene3d.nodes).filter(Boolean).map((v) => Number(v.trackPoints) || 0));
        if (maxTrack >= 3) {
          trackGrowthLogged = true;
          action('scene3d_track_growth', { source: 'poll', trackPoints: Object.fromEntries(Object.entries(s.scene3d.nodes).map(([k, v]) => [k, v ? v.trackPoints : null])), frames: s.scene3d.frames });
        }
      }
      const sig = sigOf(s);
      const now = elapsed();
      if (sig !== lastSig || now - lastSampleAt >= 1000) {
        samples.push(compactSample(s, now));
        lastSig = sig;
        lastSampleAt = now;
      }
      prevState = s;
    }
    await sleep(110);
  }
}

async function waitFor(fn, timeoutMs, label, intervalMs = 120) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeoutMs) {
    try { const v = await fn(); if (v) return v; last = v; } catch (e) { last = 'ERR ' + e.message; }
    await sleep(intervalMs);
  }
  throw new Error('timeout waiting for ' + label + ' after ' + timeoutMs + 'ms; last=' + JSON.stringify(last).slice(0, 600));
}

// ---------------------------------------------------------------- UI clicks via CDP Input
async function elementInfo(selector) {
  return await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const b = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { x: b.left + b.width / 2, y: b.top + b.height / 2, left: b.left, top: b.top, w: b.width, h: b.height, disabled: !!el.disabled, visible: cs.display !== 'none' && cs.visibility !== 'hidden' && b.width > 0 && b.height > 0, text: String(el.innerText || el.textContent || '').trim().slice(0, 80) }; })()`);
}
async function realClick(selector, label, verify, verifyMs = 4000) {
  const info = await elementInfo(selector);
  if (!info || !info.visible) throw new Error('click target not visible: ' + selector + ' label=' + label + ' info=' + JSON.stringify(info));
  if (info.disabled) throw new Error('click target disabled: ' + selector + ' label=' + label);
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: info.x, y: info.y, button: 'none' });
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: info.x, y: info.y, button: 'left', buttons: 1, clickCount: 1 });
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: info.x, y: info.y, button: 'left', buttons: 0, clickCount: 1 });
  action('mouse_click', { label, selector, x: Math.round(info.x * 10) / 10, y: Math.round(info.y * 10) / 10, w: Math.round(info.w), h: Math.round(info.h), text: info.text });
  if (verify) return await waitFor(verify, verifyMs, 'effect of click ' + label);
  return null;
}

// ---------------------------------------------------------------- facts
const facts = {};

function stateSummary(s) {
  if (!s) return null;
  return {
    atMs: elapsed(),
    missionId: s.missionId,
    active: s.active,
    aiMode: s.aiMode,
    aiModeText: s.aiModeText,
    aiModeSub: s.aiModeSub,
    onlineCount: s.onlineCount,
    onlineIds: s.nodes.filter((n) => n.online).map((n) => n.id),
    markers: s.markers,
    view: s.view,
    report: s.report,
    reportTitleText: s.reportTitleText,
    reportBodyLen: s.reportBodyLen,
    modalVisible: s.modalVisible,
    nodes: s.nodes,
    scene3d: s.scene3d,
  };
}
async function grabScene3D() {
  try { return await evaluate('window.__droneRescueDebug && window.__droneRescueDebug.getScene3DState ? window.__droneRescueDebug.getScene3DState() : null'); }
  catch (e) { return { error: String(e.message || e) }; }
}
function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n');
}

// ---------------------------------------------------------------- manifest
let chromeProc = null;
let pollPromiseRef = null;
let pass = false;
let failure = null;
let gitHead = null;
let debugPort = null;
function buildManifest() {
  const f = frameTs;
  const frameInfo = f.length ? {
    count: f.length,
    firstTimestampSec: f[0],
    lastTimestampSec: f[f.length - 1],
    firstReceivedAtMs: frameRecvMs[0],
    lastReceivedAtMs: frameRecvMs[frameRecvMs.length - 1],
    totalBytes: frameTotalBytes,
    timestampsSec: f.map((x) => Math.round(x * 1e6) / 1e6),
    receivedAtMs: frameRecvMs,
  } : { count: 0 };
  return {
    schema: 'drone-rescue.v030-video.recording-manifest.v1',
    generatedAt: new Date().toISOString(),
    kind: 'real_chrome_cdp_screencast_plus_real_board_hdc_screenshots',
    version: '0.3.0',
    repo: REPO,
    gitHead,
    url: URL_TARGET,
    simulatedDrones: false,
    t0: T0_ISO,
    t0EpochMs: T0,
    totalElapsedMs: elapsed(),
    capture: {
      browser: chromeVersion,
      cdp: ['Page.startScreencast(jpeg,quality=82,maxWidth=1920,maxHeight=1080,everyNthFrame=2)', 'Input.dispatchMouseEvent for real clicks', 'hdc snapshot_display for board screenshots'],
      viewport: { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false },
      screencastFramesDirTemp: FRAMES_DIR,
      simulatedNodes: false,
    },
    boards: BOARDS,
    cycles,
    screenshots,
    stateSamples: samples,
    facts,
    actions,
    frames: frameInfo,
    consoleErrors: consoleErrors.slice(0, 40),
    stats: { stateReadErrors, actionCount: actions.length, screenshotCount: screenshots.length },
    pass,
    error: failure,
  };
}
function writeManifest() {
  writeJson(path.join(OUT, 'recording-manifest.json'), buildManifest());
}

// ---------------------------------------------------------------- main
const cycles = [];

function findBoard(nodeId) { return BOARDS.find((b) => b.node === nodeId); }

async function launchChrome(port) {
  debugPort = port;
  if (fs.existsSync(PROFILE_DIR)) {
    try { fs.rmSync(PROFILE_DIR, { recursive: true, force: true }); } catch (_) {}
  }
  const args = [
    '--headless=new', `--remote-debugging-port=${port}`, '--remote-allow-origins=*',
    `--user-data-dir=${PROFILE_DIR}`, '--window-size=1920,1080', '--force-device-scale-factor=1', '--hide-scrollbars',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--ignore-gpu-blocklist', '--enable-webgl',
    '--autoplay-policy=no-user-gesture-required', 'about:blank',
  ];
  chromeProc = spawn(CHROME, args, { stdio: 'ignore', windowsHide: false });
  action('chrome_launched', { port, pid: chromeProc.pid });
  let version = null;
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) { version = await r.json(); break; }
    } catch (_) {}
    await sleep(300);
  }
  if (!version) throw new Error('Chrome CDP endpoint did not come up on port ' + port);
  chromeVersion = version.Browser || null;
  let target = null;
  const deadline2 = Date.now() + 15000;
  while (Date.now() < deadline2) {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
    if (target) break;
    await sleep(250);
  }
  if (!target) throw new Error('no page target on Chrome CDP');
  const socket = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 128 * 1024 * 1024 });
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  attachWs(socket);
  action('cdp_connected', { browser: chromeVersion, targetUrl: target.url });
}
async function stopChrome() {
  try { if (ws && ws.readyState === 1) ws.close(); } catch (_) {}
  // graceful: Browser.close over the browser-level CDP websocket
  try {
    if (debugPort) {
      const r = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
      if (r.ok) {
        const v = await r.json();
        if (v && v.webSocketDebuggerUrl) {
          const bws = new WebSocket(v.webSocketDebuggerUrl, { perMessageDeflate: false });
          await new Promise((resolve) => {
            const done = () => { try { bws.close(); } catch (_) {} resolve(); };
            const timer = setTimeout(done, 2500);
            bws.once('open', () => { try { bws.send(JSON.stringify({ id: 1, method: 'Browser.close' })); } catch (_) {} });
            bws.once('close', () => { clearTimeout(timer); resolve(); });
            bws.once('error', () => { clearTimeout(timer); resolve(); });
          });
        }
      }
    }
  } catch (_) {}
  await sleep(500);
  // fallback: kill ONLY this run's headless Chrome (matched by the unique --user-data-dir path)
  try {
    const marker = PROFILE_DIR.replace(/'/g, "''");
    const ps = `$m='${marker}'; Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($m) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
    spawnSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8', timeout: 20000, windowsHide: true });
  } catch (_) {}
  try { if (chromeProc && !chromeProc.killed) chromeProc.kill(); } catch (_) {}
}
async function fetchHealth() {
  const r = await fetch(URL_TARGET.replace(/\/$/, '') + '/api/health');
  const j = await r.json();
  return { fetchedAt: new Date().toISOString(), status: r.status, body: j };
}
function summarizeHealth(h) {
  const b = h.body || {};
  return { fetchedAt: h.fetchedAt, status: h.status, onlineCount: b.onlineCount, onlineNodes: b.onlineNodes, missionId: b.missionId, disasterActive: b.disasterActive, aiConfigured: b.aiConfigured, version: b.version, service: b.service };
}

async function main() {
  action('run_start', { out: OUT, framesDir: FRAMES_DIR, url: URL_TARGET, smoke: SMOKE });
  // dirs + cleanup generated artifacts of an earlier attempt in the same out dir
  fs.mkdirSync(SHOT_DIR, { recursive: true });
  fs.mkdirSync(KEY_DIR, { recursive: true });
  fs.mkdirSync(FACT_DIR, { recursive: true });
  fs.rmSync(SHOT_DIR, { recursive: true, force: true }); fs.mkdirSync(SHOT_DIR, { recursive: true });
  fs.rmSync(KEY_DIR, { recursive: true, force: true }); fs.mkdirSync(KEY_DIR, { recursive: true });
  fs.rmSync(FRAMES_DIR, { recursive: true, force: true }); fs.mkdirSync(FRAMES_DIR, { recursive: true });

  gitHead = (() => { try { return spawnSync('git', ['-C', REPO, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 10000 }).stdout.trim(); } catch (_) { return null; } })();

  // ---------- preflight facts (before recording)
  const healthBefore = await fetchHealth();
  facts.healthBefore = summarizeHealth(healthBefore);
  writeJson(path.join(FACT_DIR, 'health-before.json'), healthBefore);
  action('health_before', facts.healthBefore);
  const targets = hdcTargets();
  fs.writeFileSync(path.join(FACT_DIR, 'hdc-targets.txt'), targets.join('\n') + '\n');
  action('hdc_targets', { count: targets.length, targets });

  const versions = [];
  for (const b of BOARDS) {
    try { versions.push(await boardBmDump(b)); }
    catch (e) { versions.push({ letter: b.letter, node: b.node, error: String(e.message || e) }); }
  }
  facts.installedVersions = versions;
  writeJson(path.join(FACT_DIR, 'installed-versions.json'), { capturedAt: new Date().toISOString(), bundleName: 'com.ache.aeromesh', source: 'hdc -t <board> shell bm dump -n com.ache.aeromesh', boards: versions });
  action('installed_versions', { versions: versions.map((v) => ({ letter: v.letter, versionName: v.versionName, versionCode: v.versionCode, error: v.error || null })) });
  // Reference the build hash file produced by the autovision evidence task (read-only); never re-sign or rebuild here.
  try {
    const p = path.join(REPO, 'docs', 'evidence', '2026-12-23-v030-autovision', 'signed-hap-sha256.txt');
    if (fs.existsSync(p)) {
      fs.copyFileSync(p, path.join(FACT_DIR, 'source-signed-hap-sha256.txt'));
      facts.sourceHapHashFile = 'facts/source-signed-hap-sha256.txt';
    }
  } catch (_) {}
  const missingTargets = BOARDS.filter((b) => !targets.includes(b.hdc)).map((b) => b.letter);
  if (missingTargets.length) throw new Error('missing hdc targets: ' + missingTargets.join(','));

  // ---------- launch Chrome + load real M1/M2
  const port = await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => { const p = srv.address().port; srv.close(() => resolve(p)); });
  });
  await launchChrome(port);
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await call('Page.navigate', { url: URL_TARGET });
  action('page_navigate', { url: URL_TARGET });

  await waitFor(async () => {
    const t = await evaluate("typeof window.__droneRescueDebug === 'object' && !!window.__droneRescueDebug.getScene3DState");
    return t === true;
  }, 25000, 'dashboard debug API');
  const ready = await waitFor(async () => {
    const s = await readState();
    return s && s.debugApi && s.ready === 'complete' && s.connection === 'connected' && s.view === '3d'
      && s.scene3d && s.scene3d.available && s.scene3d.enabled && Number(s.scene3d.frames) > 0 && isIdleState(s) ? s : null;
  }, 30000, 'dashboard ready (connected, view=3d, 5/5 idle)');
  action('dashboard_ready', stateSummary(ready));

  const webgl = await evaluate(`(() => {
    const c = document.querySelector('#scene3dCanvas');
    let gl = null;
    try { gl = c ? c.getContext('webgl2') : null; } catch (e) {}
    let dbgExt = null;
    try { dbgExt = gl ? gl.getExtension('WEBGL_debug_renderer_info') : null; } catch (e) {}
    return {
      canvas: c ? { width: c.width, height: c.height, clientWidth: c.clientWidth, clientHeight: c.clientHeight } : null,
      contextIsWebGL2: typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext,
      version: gl ? gl.getParameter(gl.VERSION) : null,
      shadingLanguageVersion: gl ? gl.getParameter(gl.SHADING_LANGUAGE_VERSION) : null,
      renderer: gl ? gl.getParameter(gl.RENDERER) : null,
      vendor: gl ? gl.getParameter(gl.VENDOR) : null,
      unmaskedRenderer: dbgExt ? gl.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) : null,
      unmaskedVendor: dbgExt ? gl.getParameter(dbgExt.UNMASKED_VENDOR_WEBGL) : null,
      drawingBufferWidth: gl ? gl.drawingBufferWidth : null,
      drawingBufferHeight: gl ? gl.drawingBufferHeight : null,
      debug: window.__droneRescueDebug.getScene3DState()
    };
  })()`);
  facts.webgl2 = webgl;
  writeJson(path.join(FACT_DIR, 'webgl2.json'), webgl);
  action('webgl2', { contextIsWebGL2: webgl.contextIsWebGL2, version: webgl.version, renderer: webgl.renderer, unmaskedRenderer: webgl.unmaskedRenderer, drawingBuffer: [webgl.drawingBufferWidth, webgl.drawingBufferHeight] });
  if (!webgl.contextIsWebGL2) throw new Error('3D canvas is not WebGL2: ' + JSON.stringify(webgl).slice(0, 400));

  // prove the 3D render loop is advancing (frames counter grows)
  const fBefore = (await readState()).scene3d.frames;
  await sleep(800);
  const fAfter = (await readState()).scene3d.frames;
  facts.scene3dFrameProgressAtReady = { framesBefore: fBefore, framesAfter: fAfter, delta: fAfter - fBefore, ms: 800 };
  action('scene3d_render_check', facts.scene3dFrameProgressAtReady);
  if (!(fAfter - fBefore > 0)) throw new Error('3D frame counter did not advance: ' + fBefore + ' -> ' + fAfter);

  // ---------- put boards on the 实时画面 tab and take idle screenshots (hdc, before recording)
  for (const b of BOARDS) {
    if (b.letter === 'A' || b.letter === 'B' || b.letter === 'C') {
      await hdcClickTab(b, 84, 79, '实时画面');
      await sleep(420);
    }
    await hdcShot(b, `board-${b.letter}-idle-realtime`);
    await sleep(120);
  }
  // after hdc interactions, state must still be untouched idle
  const afterPreShots = await waitFor(async () => { const s = await readState(); return isIdleState(s) ? s : null; }, 5000, 'idle after preflight screenshots');
  action('preflight_screens_done', { stillIdle: true, missionId: afterPreShots.missionId });

  // ---------- start real CDP screencast
  writeJson(path.join(FACT_DIR, 'scene3d-initial.json'), await grabScene3D());
  facts.scene3d = { initial: await grabScene3D() };
  facts.initial = stateSummary(afterPreShots);
  await call('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 2 });
  screencastActive = true;
  action('screencast_started', { format: 'jpeg', quality: 82, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 2 });
  await sleep(1200);
  action('recording_idle_captured', { framesSoFar: frameTs.length });

  if (SMOKE) {
    await sleep(2500);
    action('smoke_state', stateSummary(await readState()));
    await call('Page.stopScreencast'); screencastActive = false;
    await sleep(500);
    pass = true;
    const mf = path.join(OUT, 'smoke-manifest.json');
    writeJson(mf, buildManifest());
    const fout = path.join(OUT, 'smoke-frames-summary.json');
    writeJson(fout, { frames: frameTs.length, first: frameTs[0], last: frameTs[frameTs.length - 1], bytes: frameTotalBytes, timestampsSec: frameTs });
    console.log('SMOKE_OK ' + JSON.stringify({ frames: frameTs.length, bytes: frameTotalBytes }));
    return;
  }

  // ---------- 2D / 3D real click switch (read-only view switch, no task-state impact)
  await realClick('#view2DBtn', 'view2D', async () => { const s = await readState(); return s && s.view === '2d' ? s : null; }, 3000);
  action('view_switched', { view: (await readState()).view });
  await sleep(1150);
  await realClick('#view3DBtn', 'view3D', async () => { const s = await readState(); return s && s.view === '3d' ? s : null; }, 3000);
  action('view_switched', { view: (await readState()).view });
  await sleep(900);

  // start scheduler polling then trigger via real mouse click
  pollStop = false;
  pollPromise = pollLoop(); pollPromiseRef = pollPromise;
  let preTrigger = await readState();
  if (!isIdleState(preTrigger)) throw new Error('not idle before trigger: ' + JSON.stringify(stateSummary(preTrigger)).slice(0, 600));
  await realClick('#triggerBtn', 'trigger', async () => { const s = await readState(); return s && s.active === true && s.missionId !== 'mission_idle' ? s : null; }, 6000);
  const triggerAtMs = elapsed();
  action('trigger_confirmed', { missionId: (await readState()).missionId });
  const rec = {
    cycle: 1, triggeredAt: new Date().toISOString(), triggerAtMs,
    missionId: (await readState()).missionId, onlineAtTrigger: preTrigger.nodes.filter((n) => n.online).map((n) => n.id),
    reportPresentAtMs: null, reportModalAtMs: null, reportDismissedAtMs: null, resetClickedAtMs: null, resetConfirmedAtMs: null,
    triggerToReportStateMs: null, triggerToReportModalMs: null, triggerToResetConfirmedMs: null,
  };
  cycles.push(rec);

  // ---------- board screenshots during the mission (A/B system status, D/E realtime)
  await sleep(1200);
  await hdcClickTab(BOARDS[0], 474, 79, '系统状态'); await sleep(520); await hdcShot(BOARDS[0], 'board-A-system-yolo-online');
  await hdcClickTab(BOARDS[1], 474, 79, '系统状态'); await sleep(520); await hdcShot(BOARDS[1], 'board-B-system-dino-online');
  await hdcShot(BOARDS[3], 'board-D-realtime-mission');
  await hdcShot(BOARDS[4], 'board-E-realtime-mission');

  // wait for drone_03 delivery to start (progress > 0), then wait 2.7s for Qwen 2500ms timeout -> rule fallback
  const d3Started = await waitFor(async () => {
    const s = await readState();
    if (!s) return null;
    const n3 = s.nodes.find((n) => n.id === 'drone_03');
    return n3 && Number(n3.progress) > 0 ? s : null;
  }, 50000, 'drone_03 delivery started (progress>0)');
  action('drone_03_delivery_started', { progress: d3Started.nodes.find((n) => n.id === 'drone_03').progress, status: d3Started.nodes.find((n) => n.id === 'drone_03').status });
  await sleep(2700);
  await hdcClickTab(BOARDS[2], 474, 79, '系统状态'); await sleep(520);
  const cShot = await hdcShot(BOARDS[2], 'board-C-system-qwen-fallback');
  facts.boardCAdvisorShotAtMs = cShot.atMs;

  // wait until all three markers are visible in state+3D, take keyframe
  const allMarkers = await waitFor(async () => { const s = await readState(); return s && s.markers && s.markers.fire && s.markers.person && s.markers.relay ? s : null; }, 15000, 'fire+person+relay markers');
  if (!allMarkers.scene3d || !allMarkers.scene3d.markers || !allMarkers.scene3d.markers.fire || !allMarkers.scene3d.markers.person || !allMarkers.scene3d.markers.relay) {
    throw new Error('state markers present but 3D markers not all present: ' + JSON.stringify(allMarkers.scene3d && allMarkers.scene3d.markers));
  }
  facts.atMarkers = stateSummary(allMarkers);
  facts.scene3d.atMarkers = await grabScene3D();
  writeJson(path.join(FACT_DIR, 'scene3d-at-markers.json'), facts.scene3d.atMarkers);
  action('markers_state_recorded', { trackPoints: facts.scene3d.atMarkers && facts.scene3d.atMarkers.nodes ? Object.fromEntries(Object.entries(facts.scene3d.atMarkers.nodes).map(([k, v]) => [k, v ? v.trackPoints : null])) : null, scene3dMarkers: facts.scene3d.atMarkers && facts.scene3d.atMarkers.markers });

  // ---------- wait for report
  const reportState = await waitFor(async () => { const s = await readState(); return s && s.report ? s : null; }, 90000, 'report present');
  rec.reportPresentAtMs = elapsed();
  rec.triggerToReportStateMs = rec.reportPresentAtMs - rec.triggerAtMs;
  action('report_state_seen', { report: reportState.report, missionId: reportState.missionId, aiMode: reportState.aiMode });
  if (!reportState.modalVisible) {
    await realClick('#reportBtn', 'openReport', async () => { const s = await readState(); return s && s.modalVisible ? s : null; }, 4000);
  } else {
    action('report_modal_auto_visible', {});
  }
  const modalState = await waitFor(async () => { const s = await readState(); return s && s.modalVisible ? s : null; }, 5000, 'report modal visible');
  rec.reportModalAtMs = elapsed();
  rec.triggerToReportModalMs = rec.reportModalAtMs - rec.triggerAtMs;
  await sleep(500);

  const reportBody = await evaluate("(() => { const t = document.querySelector('#reportBody'); return t ? t.innerText : ''; })()");
  const reportTitle = await evaluate("(() => { const t = document.querySelector('#reportTitle'); return t ? t.innerText : ''; })()");
  fs.writeFileSync(path.join(FACT_DIR, 'report-body.txt'), String(reportBody || ''));
  const reportJson = await evaluate('window.__droneRescueDebug.getState().report');
  writeJson(path.join(FACT_DIR, 'report-state.json'), reportJson);
  facts.atReport = stateSummary(modalState);
  facts.reportTitle = reportTitle;
  facts.reportBodyLen = String(reportBody || '').length;
  facts.reportState = reportJson ? {
    title: reportJson.title, mode: reportJson.mode, aiGenerated: reportJson.aiGenerated, generatedBy: reportJson.generatedBy,
    generatedAt: reportJson.generatedAt, durationText: reportJson.durationText, summary: reportJson.summary,
    sections: reportJson.sections ? Object.keys(reportJson.sections) : null,
  } : null;
  facts.scene3d.atReport = await grabScene3D();
  writeJson(path.join(FACT_DIR, 'scene3d-at-report.json'), facts.scene3d.atReport);
  action('report_opened', { title: reportTitle, bodyLen: facts.reportBodyLen, reportMeta: modalState.report, aiMode: modalState.aiMode, aiModeText: modalState.aiModeText });
  await sleep(1800);

  // post-report board screenshots (A/B/C still on 系统状态 tab, D/E realtime)
  await hdcShot(BOARDS[0], 'board-A-system-yolo-after-report');
  await hdcShot(BOARDS[1], 'board-B-system-dino-after-report');
  await hdcShot(BOARDS[2], 'board-C-system-qwen-after-report');
  await hdcShot(BOARDS[3], 'board-D-realtime-after-report');
  await hdcShot(BOARDS[4], 'board-E-realtime-after-report');

  // ---------- dismiss report then reset via real clicks
  await realClick('#reportDismissBtn', 'dismissReport', async () => { const s = await readState(); return s && s.modalVisible === false ? s : null; }, 3000);
  rec.reportDismissedAtMs = elapsed();
  action('report_dismissed', { modalVisible: (await readState()).modalVisible });
  await sleep(400);
  const beforeReset = await readState();
  if (beforeReset.resetDisabled) throw new Error('reset button disabled before reset click');
  rec.resetClickedAtMs = elapsed();
  await realClick('#resetBtn', 'reset', async () => { const s = await readState(); return isIdleState(s) ? s : null; }, 25000);
  rec.resetConfirmedAtMs = elapsed();
  rec.triggerToResetConfirmedMs = rec.resetConfirmedAtMs - rec.triggerAtMs;
  const resetState = await readState();
  action('reset_confirmed', stateSummary(resetState));
  action('cycle_finished', { cycle: 1, triggerToReportStateMs: rec.triggerToReportStateMs, triggerToReportModalMs: rec.triggerToReportModalMs, triggerToResetConfirmedMs: rec.triggerToResetConfirmedMs });

  await sleep(800);
  // after reset: A/B/C back to 实时画面 and fresh screenshots of all five (idle)
  for (const b of BOARDS) {
    if (b.letter === 'A' || b.letter === 'B' || b.letter === 'C') { await hdcClickTab(b, 84, 79, '实时画面'); await sleep(420); }
    await hdcShot(b, `board-${b.letter}-reset-realtime`);
    await sleep(80);
  }
  // state must still be idle after reset screenshots
  const finalState = await waitFor(async () => { const s = await readState(); return isIdleState(s) ? s : null; }, 5000, 'idle after reset screenshots');
  facts.afterReset = stateSummary(finalState);
  facts.scene3d.afterReset = await grabScene3D();
  writeJson(path.join(FACT_DIR, 'scene3d-after-reset.json'), facts.scene3d.afterReset);
  const healthAfter = await fetchHealth();
  facts.healthAfter = summarizeHealth(healthAfter);
  writeJson(path.join(FACT_DIR, 'health-after.json'), healthAfter);
  action('health_after', facts.healthAfter);

  // stop polling + screencast
  pollStop = true;
  try { await pollPromise; } catch (_) {}
  pollPromiseRef = null;
  await call('Page.stopScreencast');
  screencastActive = false;
  action('screencast_stopped', { frameCount: frameTs.length, frameBytes: frameTotalBytes });
  await sleep(900);

  // ---------- pass criteria (objective, no invention)
  const v3 = await evaluate('window.__droneRescueDebug.getScene3DState()');
  facts.scene3d.atEnd = v3;
  const versionsOk = versions.length === 5 && versions.every((v) => v.versionName === '0.3.0' && v.versionCode === 1000002);
  const criteria = {
    versionsAllFive030: versionsOk,
    healthBefore5OnlineIdle: facts.healthBefore.onlineCount === 5 && facts.healthBefore.missionId === 'mission_idle' && facts.healthBefore.disasterActive === false,
    healthAfter5OnlineIdle: facts.healthAfter.onlineCount === 5 && facts.healthAfter.missionId === 'mission_idle' && facts.healthAfter.disasterActive === false,
    reportPresent: !!rec.reportPresentAtMs,
    reportOpened: !!rec.reportModalAtMs,
    reportDismissed: !!rec.reportDismissedAtMs,
    resetConfirmedIdle: !!rec.resetConfirmedAtMs && isIdleState(finalState),
    markers3dObserved: !!(facts.scene3d.atMarkers && facts.scene3d.atMarkers.markers && facts.scene3d.atMarkers.markers.fire && facts.scene3d.atMarkers.markers.person && facts.scene3d.atMarkers.markers.relay),
    webgl2: !!webgl.contextIsWebGL2,
    screencastFrames: frameTs.length > 30,
    boardScreenshots: screenshots.length >= 15,
    qwenFallbackShotCaptured: screenshots.some((x) => x.file.includes('board-C-system-qwen-fallback')),
    allFiveBoardsScreenshots: BOARDS.every((b) => screenshots.some((x) => x.board === b.letter && x.file.includes('reset-realtime'))),
  };
  facts.criteria = criteria;
  pass = Object.values(criteria).every(Boolean);
  if (!pass) failure = 'criteria not met: ' + Object.entries(criteria).filter(([, v]) => !v).map(([k]) => k).join(',');
  action('criteria_evaluated', criteria);
  writeManifest();
  console.log('RECORDING_DONE ' + JSON.stringify({ pass, cycles: cycles.length, screenshots: screenshots.length, frames: frameTs.length, totalElapsedMs: elapsed() }));
  if (!pass) throw new Error(failure);
}

let exitCode = 0;
try {
  await main();
} catch (e) {
  failure = String(e && e.stack ? e.stack : e);
  console.error('RECORDING_FAILED ' + failure);
  exitCode = 1;
  try {
    pollStop = true;
    if (pollPromiseRef) await Promise.race([pollPromiseRef.catch(() => {}), sleep(1000)]);
    if (screencastActive && ws && ws.readyState === 1) { try { await call('Page.stopScreencast'); } catch (_) {} screencastActive = false; }
    writeManifest();
  } catch (e2) { console.error('manifest_write_failed ' + e2.message); }
} finally {
  await stopChrome();
  try { await sleep(300); } catch (_) {}
}
process.exit(exitCode);
