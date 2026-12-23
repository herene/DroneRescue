#!/usr/bin/env node
/**
 * M5 真机联调辅助脚本：以“指挥大屏”身份连接真实 M1 服务端，对已经通过
 * WebSocket 注册的 5 块 RoboPi 连续触发两轮完整救援流程并重置。
 *
 * 它不模拟任何无人机，不替代 scripts/verify_e2e.js 的协议断言；它是为了在
 * 物理五板真实在线时，验证真实设备事件 -> M1 调度 -> 大屏快照/报告闭环。
 * 依赖 server/node_modules/ws（运行时设置 NODE_PATH）。
 */
'use strict';

const WebSocket = require('ws');
const URL = process.argv[2] || 'ws://127.0.0.1:8080/ws';
const ws = new WebSocket(URL);
const T0 = Date.now();
const TIMEOUT_MS = 150000;
const CYCLE_LIMIT_MS = 55000;
const SCENARIO = '山区 C 区突发森林火灾，A 区疑似有徒步人员失联，B 区信号中断';

const state = {
  phase: 'initial',
  cycles: [],
  cycle: 0,
  nodes: new Map(),
  markers: { fire: null, relay: null, person: null },
  missionId: null,
  report: null,
  events: [],
  phaseStartedAt: Date.now(),
  reportAt: null,
  allDoneAt: null,
};

const globalTimer = setTimeout(() => {
  fail(`GLOBAL_TIMEOUT after ${TIMEOUT_MS}ms; phase=${state.phase}`);
}, TIMEOUT_MS);

function event(kind, extra) {
  state.events.push({ tMs: Date.now() - T0, kind, ...(extra || {}) });
}
function send(obj) {
  ws.send(JSON.stringify({ ...obj, timestamp: Date.now() }));
}
function fail(msg) {
  clearTimeout(globalTimer);
  console.error('LIVE FLOW CHECK FAILED: ' + msg);
  console.error(JSON.stringify({
    phase: state.phase, cycle: state.cycle, missionId: state.missionId,
    markers: state.markers, report: state.report ? { title: state.report.title, summary: state.report.summary } : null,
    nodes: Array.from(state.nodes.values()).map((n) => ({ nodeId: n.nodeId, online: n.online, status: n.status, progress: n.progress })),
    events: state.events,
  }, null, 2));
  try { ws.close(); } catch (_) {}
  process.exit(1);
}
function setPhase(p) {
  state.phase = p;
  state.phaseStartedAt = Date.now();
}
function applyMarkers(markers) {
  if (!markers) return;
  for (const k of ['fire', 'relay', 'person']) {
    if (markers[k] && !state.markers[k]) {
      state.markers[k] = markers[k];
      event('marker:' + k, { manual: markers[k].manual, position: markers[k].position, radius: markers[k].radius });
    }
  }
}
function applyNodes(nodes) {
  if (!Array.isArray(nodes)) return;
  for (const n of nodes) if (n && n.nodeId) state.nodes.set(n.nodeId, { ...n });
}
function onlineCount() {
  return Array.from(state.nodes.values()).filter((n) => n.online === true).length;
}
function allComplete() {
  const on = Array.from(state.nodes.values()).filter((n) => n.online === true);
  return on.length === 5 && on.every((n) => n.status === 'completed' && Number(n.progress) >= 100);
}
function allIdle() {
  const on = Array.from(state.nodes.values()).filter((n) => n.online === true);
  return on.length === 5 && on.every((n) => n.status === 'idle');
}
function markersCleared() {
  return !state.markers.fire && !state.markers.relay && !state.markers.person;
}
function startCycle(n) {
  state.cycle = n;
  state.markers = { fire: null, relay: null, person: null };
  state.missionId = null;
  state.report = null;
  state.reportAt = null;
  state.allDoneAt = null;
  state.cycleRecord = {
    cycle: n, startedAt: new Date().toISOString(), startMs: Date.now(),
    offlineAtTrigger: 5 - onlineCount(),
    markers: {}, report: null, allCompletedAt: null, resetAt: null, afterReset: null,
  };
  setPhase('await-trigger');
  event('cycle_start', { cycle: n });
  send({ type: 'trigger_disaster', scenarioText: SCENARIO, useAi: true });
  event('trigger_disaster_sent', { cycle: n, useAi: true });
  // Per-cycle watchdog
  state.cycleWatchdog = setTimeout(() => {
    if (state.cycle === n && state.phase !== 'done') fail(`CYCLE_TIMEOUT cycle=${n} phase=${state.phase}`);
  }, CYCLE_LIMIT_MS);
}
function finishCycle() {
  clearTimeout(state.cycleWatchdog);
  const rec = state.cycleRecord;
  rec.endMs = Date.now();
  rec.durationMs = rec.endMs - rec.startMs;
  state.cycles.push(rec);
  event('cycle_complete', { cycle: state.cycle, durationMs: rec.durationMs });
  if (state.cycle < 2) {
    startCycle(state.cycle + 1);
  } else {
    setPhase('done');
    clearTimeout(globalTimer);
    const ok = state.cycles.length === 2 && state.cycles.every((c) =>
      c.markers.fire && c.markers.fire.manual !== true &&
      c.markers.relay && c.markers.relay.manual !== true &&
      c.markers.person && c.markers.person.manual !== true &&
      c.report && c.report.title && c.report.summary &&
      c.afterReset && c.afterReset.onlineCount === 5 && c.afterReset.idleCount === 5 && c.afterReset.markersCleared
    );
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      criterion: '2 consecutive full cycles on real registered RF boards via M1 dashboard; snapshot-driven',
      url: URL,
      scenarioText: SCENARIO,
      pass: ok,
      cycles: state.cycles,
      events: state.events,
    }, null, 2));
    try { ws.close(); } catch (_) {}
    process.exit(ok ? 0 : 1);
  }
}

ws.on('open', () => {
  event('ws_open');
  send({ type: 'dashboard_register' });
});
ws.on('error', (e) => fail('WS_ERROR ' + e.message));
ws.on('message', (data) => {
  let m;
  try { m = JSON.parse(data.toString()); } catch (_) { return; }
  if (!m || typeof m !== 'object') return;
  if (m.type === 'node_update') {
    if (m.node) applyNodes([m.node]);
    if (m.markers) applyMarkers(m.markers);
    if (state.phase === 'await-complete' && allComplete()) maybeComplete();
    return;
  }
  if (m.type !== 'snapshot') return;

  // A snapshot always carries nodes/markers; update local state.
  applyNodes(m.nodes);
  if (m.markers) {
    // A snapshot is authoritative for markers. Reset snapshots must be able to
    // clear markers from the previous cycle, so replace rather than merge.
    const previous = state.markers;
    const next = {
      fire: m.markers.fire || null,
      relay: m.markers.relay || null,
      person: m.markers.person || null,
    };
    state.markers = next;
    for (const k of ['fire', 'relay', 'person']) {
      if (next[k] && !previous[k]) {
        event('marker:' + k, { manual: next[k].manual, position: next[k].position, radius: next[k].radius });
      }
    }
  }

  if (state.phase === 'initial') {
    if (m.nodes && onlineCount() === 5) {
      event('initial_5online', { missionId: m.missionId });
      // Clean any previous mission left by manual testing before starting two fresh cycles.
      send({ type: 'reset_demo' });
      setPhase('await-initial-reset');
    }
    return;
  }

  if (state.phase === 'await-initial-reset') {
    if (!m.disasterActive && m.missionId === 'mission_idle' && onlineCount() === 5) {
      // Give the reset status a moment to settle, then start cycle 1.
      event('initial_reset_confirmed');
      setTimeout(() => startCycle(1), 600);
      setPhase('starting-cycle-1');
    }
    return;
  }

  if (state.phase === 'await-trigger') {
    if (m.disasterActive === true && typeof m.missionId === 'string' && m.missionId !== 'mission_idle') {
      state.missionId = m.missionId;
      state.cycleRecord.missionId = m.missionId;
      event('mission_started', { cycle: state.cycle, missionId: m.missionId });
      setPhase('await-markers-report');
      // If a fast event already populated markers, keep it; continue to wait for report.
    }
    return;
  }

  if (state.phase === 'await-markers-report') {
    if (m.missionId !== state.missionId) return;
    applyMarkers(m.markers);
    if (m.report && typeof m.report === 'object' && Object.keys(m.report).length) {
      state.report = m.report;
      state.reportAt = Date.now();
      state.cycleRecord.report = {
        title: m.report.title, summary: m.report.summary, mode: m.report.mode,
        aiGenerated: m.report.aiGenerated, durationText: m.report.durationText,
        generatedAt: m.report.generatedAt,
      };
      state.cycleRecord.markers = {
        fire: state.markers.fire,
        relay: state.markers.relay,
        person: state.markers.person,
      };
      event('report_received', { cycle: state.cycle, missionId: m.missionId, mode: m.report.mode });
      setPhase('await-complete');
      if (allComplete()) {
        maybeComplete();
      } else {
        state.allDoneTimer = setTimeout(() => {
          if (state.phase === 'await-complete') maybeComplete();
        }, 5000);
      }
    }
    return;
  }

  if (state.phase === 'await-complete' && m.missionId === state.missionId) {
    if (allComplete()) maybeComplete();
    return;
  }

  if (state.phase === 'await-reset') {
    if (!m.disasterActive && m.missionId === 'mission_idle' && onlineCount() === 5) {
      const idle = Array.from(state.nodes.values()).filter((n) => n.status === 'idle').length;
      const cleared = markersCleared();
      state.cycleRecord.afterReset = {
        onlineCount: onlineCount(), idleCount: idle, markersCleared: cleared,
        missionId: m.missionId, disasterActive: m.disasterActive, reportPresent: Boolean(m.report),
      };
      state.cycleRecord.resetAt = new Date().toISOString();
      event('reset_snapshot', { cycle: state.cycle, onlineCount: onlineCount(), idleCount: idle, markersCleared: cleared });
      if (!(onlineCount() === 5 && idle === 5 && cleared)) fail(`bad reset state in cycle ${state.cycle}`);
      finishCycle();
    }
    return;
  }
});

function maybeComplete() {
  if (state.phase !== 'await-complete') return;
  clearTimeout(state.allDoneTimer);
  state.cycleRecord.allCompletedAt = new Date().toISOString();
  state.cycleRecord.markers = {
    fire: state.markers.fire,
    relay: state.markers.relay,
    person: state.markers.person,
  };
  event('all_nodes_completed', { cycle: state.cycle });
  send({ type: 'reset_demo' });
  setPhase('await-reset');
  event('reset_demo_sent', { cycle: state.cycle });
}
