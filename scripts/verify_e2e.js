#!/usr/bin/env node
'use strict';

/**
 * DroneRescue - M5 end-to-end WebSocket protocol acceptance.
 *
 * It opens six simultaneous WebSocket clients (1 dashboard + 5 drones) against a
 * running DroneRescue backend and verifies the six checks required by the M5
 * brief. It never starts or fakes the backend; it only observes real traffic.
 *
 * stdout on success is exactly one line:
 *   ALL 6 E2E CHECKS PASSED
 * Progress/diagnostics go to stderr so stdout remains machine-readable.
 *
 * Exit codes: 0 = all checks passed, 1 = a check failed, 2 = usage/dependency error.
 */

const path = require('node:path');

const DEFAULT_URL = 'ws://127.0.0.1:8080/ws';
const DEFAULT_TIMEOUT_MS = 8000;
const DEFAULT_DUPLICATE_WINDOW_MS = 2000;
const POST_COMMAND_SETTLE_MS = 400;
const RESET_SETTLE_MS = 500;
const SUCCESS_LINE = 'ALL 6 E2E CHECKS PASSED';
const WS_OPEN = 1;
const WS_CLOSED = 3;

const NODES = [
  { nodeId: 'drone_01', role: 'search', displayName: '人员搜索无人机', deviceName: 'RoboPi-01' },
  { nodeId: 'drone_02', role: 'scout', displayName: '火情侦察无人机', deviceName: 'RoboPi-02' },
  { nodeId: 'drone_03', role: 'transport', displayName: '物资运输无人机', deviceName: 'RoboPi-03' },
  { nodeId: 'drone_04', role: 'relay', displayName: '通信中继无人机', deviceName: 'RoboPi-04' },
  { nodeId: 'drone_05', role: 'coordinate', displayName: '综合协调无人机', deviceName: 'RoboPi-05' },
];

const INITIAL_PLAN = [
  { nodeId: 'drone_01', action: 'search' },
  { nodeId: 'drone_02', action: 'scout' },
  { nodeId: 'drone_04', action: 'relay' },
  { nodeId: 'drone_05', action: 'coordinate' },
];

const SCENARIO_TEXT = '山区 C 区突发森林火灾，A 区疑似有徒步人员失联，B 区信号中断';

// The contract fixes these map values (0-100 relative coordinates).
const MARKER_RULES = {
  fire: { zone: 'C', x: 75, y: 68, radius: 14, sender: 'drone_02' },
  relay: { zone: 'B', x: 58, y: 25, radius: 18, sender: 'drone_04' },
  person: { zone: 'A', x: 30, y: 45, sender: 'drone_01' },
};

const CHECK_TITLES = [
  '',
  'all 5 nodes register and the dashboard snapshot lists all 5 online',
  'trigger_disaster dispatches search/scout/relay/coordinate with one consistent missionId and leaves drone_03 idle',
  'fire/relay/person markers reach the dashboard and person_found auto-dispatches deliver to (30,45)',
  'a repeated person_found does not produce a duplicate deliver',
  'task_result completed produces a non-empty dashboard report',
  'reset_demo reaches all five nodes and all six WebSocket connections stay open',
];

const HELP_TEXT = [
  'DroneRescue E2E protocol acceptance (M5)',
  '',
  'Usage:',
  '  node scripts/verify_e2e.js [options]',
  '',
  'Options:',
  `  --url <ws-url>           Backend WebSocket endpoint (default: ${DEFAULT_URL})`,
  `  --timeout <ms>           Max wait for each protocol expectation (default: ${DEFAULT_TIMEOUT_MS})`,
  '  --duplicate-window <ms>  Observation window proving no duplicate deliver after the',
  `                           repeated person_found (default: ${DEFAULT_DUPLICATE_WINDOW_MS})`,
  '  -h, --help               Show this help and exit 0',
  '',
  'What it does:',
  '  1. Simultaneously connects 1 dashboard subscriber and 5 drone nodes; registers the',
  '     nodes and asserts the dashboard snapshot shows 5 online nodes.',
  '  2. Sends trigger_disaster and asserts the four initial commands, drone_03 standby,',
  '     and one consistent missionId across commands and the dashboard snapshot.',
  '  3. Sends fire_detected / relay_ready / person_found, validates the dashboard markers',
  '     (snapshot.markers or node_update), and asserts the automatic deliver to (30,45).',
  '  4. Repeats person_found and asserts no duplicate command reaches drone_03.',
  '  5. Sends task_result(completed) with the deliver taskId and asserts a non-empty report.',
  '  6. Sends reset_demo and asserts all 5 nodes receive reset and all 6 sockets stay open.',
  '',
  'Dependencies:',
  '  Requires the "ws" package. Loading order: normal require("ws"), then',
  '  server/node_modules/ws, then scripts/tests/e2e/node_modules/ws. This script never',
  '  installs or writes anything under server/.',
  '',
  'Output and exit codes:',
  '  On success stdout is exactly: ALL 6 E2E CHECKS PASSED',
  '  Progress and failure diagnostics are written to stderr.',
  '  0 = all six checks passed; 1 = a numbered check failed; 2 = usage or dependency error.',
  '',
  'The self-test contract mock under scripts/tests/e2e/ is NOT the real backend and',
  'proves only that this verification script behaves correctly.',
].join('\n');

class UsageError extends Error {}

class AcceptanceFailure extends Error {
  constructor(checkNo, checkTitle, expected, actual) {
    super(`E2E check ${checkNo} failed: ${checkTitle}`);
    this.name = 'AcceptanceFailure';
    this.checkNo = checkNo;
    this.checkTitle = checkTitle;
    this.expected = expected;
    this.actual = actual;
  }
}

class WaitTimeoutError extends Error {
  constructor(label, expected, actual, timeoutMs) {
    super(`Timed out after ${timeoutMs} ms while waiting for ${label}`);
    this.name = 'WaitTimeoutError';
    this.label = label;
    this.expected = expected;
    this.actual = actual;
    this.timeoutMs = timeoutMs;
  }
}

class WaitClosedError extends Error {
  constructor(label, peer, observed) {
    const closeInfo = peer.closeInfo
      ? ` (close code ${peer.closeInfo.code}${peer.closeInfo.reason ? `, reason ${JSON.stringify(peer.closeInfo.reason)}` : ''})`
      : '';
    super(`WebSocket on ${peer.label} closed while waiting for ${label}${closeInfo}; observed: ${observed}`);
    this.name = 'WaitClosedError';
  }
}

class WaitCancelledError extends Error {
  constructor(message) {
    super(message);
    this.name = 'WaitCancelledError';
  }
}

function fail(checkNo, expected, actual) {
  throw new AcceptanceFailure(checkNo, CHECK_TITLES[checkNo], expected, actual);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function snippet(value, maxLength = 500) {
  let text;
  try {
    text = typeof value === 'string' ? value : JSON.stringify(value);
  } catch {
    text = String(value);
  }
  if (text === undefined) text = String(value);
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}

function describeMessage(msg) {
  if (!msg || typeof msg !== 'object') return String(msg);
  const bits = [String(msg.type)];
  if (msg.nodeId !== undefined) bits.push(`nodeId=${msg.nodeId}`);
  if (msg.target !== undefined) bits.push(`target=${msg.target}`);
  if (msg.action !== undefined) bits.push(`action=${msg.action}`);
  if (msg.missionId !== undefined) bits.push(`missionId=${msg.missionId}`);
  if (msg.type === 'registered') bits.push(`success=${msg.success}`);
  if (msg.type === 'snapshot') {
    if (Array.isArray(msg.nodes)) {
      bits.push(`nodes=${msg.nodes.length}`, `online=${msg.nodes.filter((n) => n && n.online === true).length}`);
    }
    if (msg.markers && typeof msg.markers === 'object') {
      bits.push(`markers={${['person', 'fire', 'relay'].map((k) => `${k}:${msg.markers[k] ? 'set' : 'null'}`).join(',')}}`);
    }
    if (msg.report !== undefined && msg.report !== null) bits.push('report=present');
  }
  if (msg.type === 'node_update') {
    if (msg.markers && typeof msg.markers === 'object') {
      bits.push(`markers={${['person', 'fire', 'relay'].map((k) => `${k}:${msg.markers[k] ? 'set' : 'null'}`).join(',')}}`);
    }
    if (msg.report !== undefined && msg.report !== null) bits.push('report=present');
  }
  return bits.join(' ');
}

function assertTimestamp(msg, checkNo, context) {
  if (!msg || typeof msg.timestamp !== 'number' || !Number.isFinite(msg.timestamp)) {
    fail(
      checkNo,
      `${context}.timestamp is a finite numeric millisecond timestamp`,
      `actual message: ${snippet(msg)}`,
    );
  }
}

function parsePositiveInt(raw, optionName) {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
    throw new UsageError(`${optionName} requires a positive integer in milliseconds, got ${JSON.stringify(raw)}`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 50 || value > 600000) {
    throw new UsageError(`${optionName} must be an integer between 50 and 600000 ms, got ${raw}`);
  }
  return value;
}

function parseArgs(argv) {
  const opts = {
    url: DEFAULT_URL,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    duplicateWindowMs: DEFAULT_DUPLICATE_WINDOW_MS,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
      continue;
    }
    if (arg === '--url') {
      if (i + 1 >= argv.length) throw new UsageError('--url requires a value');
      opts.url = argv[(i += 1)];
      continue;
    }
    if (arg.startsWith('--url=')) {
      opts.url = arg.slice('--url='.length);
      continue;
    }
    if (arg === '--timeout') {
      if (i + 1 >= argv.length) throw new UsageError('--timeout requires a value');
      opts.timeoutMs = parsePositiveInt(argv[(i += 1)], '--timeout');
      continue;
    }
    if (arg.startsWith('--timeout=')) {
      opts.timeoutMs = parsePositiveInt(arg.slice('--timeout='.length), '--timeout');
      continue;
    }
    if (arg === '--duplicate-window') {
      if (i + 1 >= argv.length) throw new UsageError('--duplicate-window requires a value');
      opts.duplicateWindowMs = parsePositiveInt(argv[(i += 1)], '--duplicate-window');
      continue;
    }
    if (arg.startsWith('--duplicate-window=')) {
      opts.duplicateWindowMs = parsePositiveInt(arg.slice('--duplicate-window='.length), '--duplicate-window');
      continue;
    }
    throw new UsageError(`unknown argument ${JSON.stringify(arg)}`);
  }

  if (!opts.help) {
    let parsed;
    try {
      parsed = new URL(opts.url);
    } catch {
      throw new UsageError(`--url is not a valid URL: ${JSON.stringify(opts.url)}`);
    }
    if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
      throw new UsageError(`--url must use ws:// or wss://, got ${JSON.stringify(opts.url)}`);
    }
  }
  return opts;
}

/**
 * Resolve "ws" without ever writing under server/.
 * Order: normal module resolution, server/node_modules/ws (if backend deps are
 * installed), then the self-test dependency under scripts/tests/e2e/node_modules.
 */
function loadWebSocket() {
  const attempts = [];
  const tryLoad = (spec) => {
    try {
      const mod = require(spec);
      const impl = mod && mod.WebSocket ? mod.WebSocket : mod;
      if (typeof impl === 'function') return impl;
      attempts.push(`${spec}: module has no WebSocket constructor`);
    } catch (err) {
      attempts.push(`${spec}: ${err && (err.code || err.message) ? err.code || err.message : err}`);
    }
    return null;
  };

  let impl = tryLoad('ws');
  if (!impl) {
    const candidates = [
      path.resolve(__dirname, '..', 'server', 'node_modules', 'ws'),
      path.resolve(process.cwd(), 'server', 'node_modules', 'ws'),
      path.resolve(__dirname, 'tests', 'e2e', 'node_modules', 'ws'),
      path.resolve(process.cwd(), 'scripts', 'tests', 'e2e', 'node_modules', 'ws'),
    ];
    const seen = new Set();
    for (const candidate of candidates) {
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      impl = tryLoad(candidate);
      if (impl) break;
    }
  }

  if (!impl) {
    const error = new Error([
      'Cannot load the "ws" module required by scripts/verify_e2e.js.',
      `Attempts: ${attempts.join('; ') || '(none)'}`,
      'Install the self-test dependency inside the scoped fixture directory only:',
      '  npm install --prefix scripts/tests/e2e',
      'Alternatively, install the backend dependencies in server/ yourself so that',
      'server/node_modules/ws exists. verify_e2e.js never installs or writes anything.',
    ].join('\n'));
    error.code = 'WS_MODULE_NOT_FOUND';
    throw error;
  }
  return impl;
}

function findMarkerCandidates(msg, kind) {
  const candidates = [];
  if (!msg || typeof msg !== 'object') return candidates;

  if (msg.type === 'snapshot' || msg.type === 'node_update') {
    if (msg.markers && typeof msg.markers === 'object' && Object.prototype.hasOwnProperty.call(msg.markers, kind)) {
      candidates.push({ value: msg.markers[kind], where: `${msg.type}.markers.${kind}`, message: msg });
    }
  }
  if (msg.type === 'node_update' && msg.marker !== undefined) {
    // Also accept node_update.marker when it is explicitly tagged with its kind.
    // If untagged, validateMarker() decides from its fields.
    const marker = msg.marker;
    const markerKind = marker && typeof marker === 'object'
      ? (marker.kind !== undefined ? marker.kind : (marker.markerKind !== undefined ? marker.markerKind : msg.kind))
      : undefined;
    if (markerKind === undefined || markerKind === kind) {
      candidates.push({ value: marker, where: 'node_update.marker', message: msg });
    }
  }
  return candidates;
}

/**
 * The contract defines the event fields but leaves the exact marker container
 * shape open. We therefore accept both marker.position and flattened x/y, but
 * require the semantically important values: exact coordinates, the expected
 * zone when present, the event radius for fire/relay, and zone or peopleCount
 * for person. Any extra fields that are present must also be consistent.
 */
function validateMarker(kind, marker) {
  const rule = MARKER_RULES[kind];
  const invalid = (reason) => ({ ok: false, reason });

  if (marker === null) return invalid('marker is null (not updated)');
  if (typeof marker !== 'object' || Array.isArray(marker)) {
    return invalid(`marker must be an object, got ${Array.isArray(marker) ? 'array' : typeof marker}`);
  }

  const positions = [];
  if (marker.position !== undefined) positions.push({ from: 'position', value: marker.position });
  if (marker.x !== undefined || marker.y !== undefined) positions.push({ from: 'x/y', value: { x: marker.x, y: marker.y } });
  if (positions.length === 0) return invalid('marker has no position {x,y} (or flattened x/y)');
  for (const candidate of positions) {
    const p = candidate.value;
    if (!p || typeof p !== 'object' || typeof p.x !== 'number' || typeof p.y !== 'number' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      return invalid(`marker.${candidate.from} is malformed: ${snippet(p)}`);
    }
    if (p.x !== rule.x || p.y !== rule.y) {
      return invalid(`marker.${candidate.from} is (${p.x},${p.y}), expected (${rule.x},${rule.y})`);
    }
  }

  if (marker.zone != null && marker.zone !== rule.zone) {
    return invalid(`marker.zone is ${JSON.stringify(marker.zone)}, expected ${JSON.stringify(rule.zone)}`);
  }
  if (marker.nodeId != null && marker.nodeId !== rule.sender) {
    return invalid(`marker.nodeId is ${JSON.stringify(marker.nodeId)}, expected ${JSON.stringify(rule.sender)}`);
  }

  if (rule.radius !== undefined) {
    if (typeof marker.radius !== 'number' || !Number.isFinite(marker.radius)) {
      return invalid(`marker.radius is missing or not numeric, expected ${rule.radius}`);
    }
    if (marker.radius !== rule.radius) {
      return invalid(`marker.radius is ${marker.radius}, expected ${rule.radius}`);
    }
  }

  if (kind === 'fire' && marker.severity != null && marker.severity !== 'high') {
    return invalid(`marker.severity is ${JSON.stringify(marker.severity)}, expected "high"`);
  }

  if (kind === 'person') {
    if (marker.peopleCount != null && marker.peopleCount !== 1) {
      return invalid(`marker.peopleCount is ${JSON.stringify(marker.peopleCount)}, expected 1`);
    }
    if (marker.confidence != null && (typeof marker.confidence !== 'number' || !Number.isFinite(marker.confidence) || marker.confidence < 0 || marker.confidence > 1)) {
      return invalid(`marker.confidence must be a number in [0,1], got ${JSON.stringify(marker.confidence)}`);
    }
    // Coordinates alone are not enough: require at least one payload field of the event.
    if (marker.zone == null && marker.peopleCount == null) {
      return invalid('person marker must also carry zone "A" or peopleCount 1');
    }
  }

  return { ok: true };
}

function markerExpectation(kind) {
  if (kind === 'fire') return 'fire marker at position (75,68) with radius 14 and zone C when present';
  if (kind === 'relay') return 'relay marker at position (58,25) with radius 18 and zone B when present';
  return 'person marker at position (30,45) with zone A or peopleCount 1';
}

function isNonEmptyReport(value) {
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.some(isNonEmptyReport);
  if (value && typeof value === 'object') return Object.values(value).some(isNonEmptyReport);
  return false;
}

function openSocket(WebSocketImpl, url, timeoutMs) {
  return new Promise((resolve, reject) => {
    let ws;
    let settled = false;
    let connectTimer = null;

    const finish = (err) => {
      if (settled) return;
      settled = true;
      if (connectTimer) clearTimeout(connectTimer);
      if (err) reject(err);
      else resolve(ws);
    };

    try {
      ws = new WebSocketImpl(url, { handshakeTimeout: timeoutMs });
    } catch (err) {
      reject(new Error(`Cannot create a WebSocket for ${url}: ${err.message}`));
      return;
    }

    // Keep an error listener attached for the lifetime of the socket so a late
    // "error" event can never become an uncaught EventEmitter error.
    ws.on('error', (err) => {
      finish(new Error(`WebSocket error while connecting to ${url}: ${err && err.message ? err.message : err}`));
    });
    ws.once('open', () => finish(null));
    ws.once('unexpected-response', (_req, res) => {
      try { res.destroy(); } catch { /* ignore */ }
      try { ws.terminate(); } catch { /* ignore */ }
      finish(new Error(`WebSocket handshake to ${url} was rejected with HTTP ${res.statusCode}`));
    });
    connectTimer = setTimeout(() => {
      try { ws.terminate(); } catch { /* ignore */ }
      finish(new Error(`Timed out after ${timeoutMs} ms connecting to ${url}`));
    }, timeoutMs);
  });
}

class Peer {
  constructor(label, ws) {
    this.label = label;
    this.ws = ws;
    this.messages = [];
    this.invalidFrames = 0;
    this.closed = false;
    this.closing = false;
    this.closeInfo = null;
    this.errors = [];
    this.waiters = new Set();

    ws.on('message', (data, isBinary) => {
      let text;
      try {
        if (typeof data === 'string') text = data;
        else if (Buffer.isBuffer(data)) text = data.toString('utf8');
        else if (Array.isArray(data)) text = Buffer.concat(data).toString('utf8');
        else text = Buffer.from(data).toString('utf8');
        const msg = JSON.parse(text);
        if (!msg || typeof msg !== 'object') {
          this.invalidFrames += 1;
        } else {
          this.messages.push({ msg, at: Date.now(), binary: Boolean(isBinary) });
        }
      } catch {
        this.invalidFrames += 1;
      }
      this._notify();
    });

    ws.on('close', (code, reason) => {
      this.closed = true;
      this.closeInfo = { code, reason: reason ? reason.toString() : '' };
      this._notify();
    });

    ws.on('error', (err) => {
      this.errors.push(err && err.message ? err.message : String(err));
    });
  }

  mark() {
    return this.messages.length;
  }

  _notify() {
    for (const waiter of Array.from(this.waiters)) waiter.check();
  }

  send(message) {
    if (this.closed || this.ws.readyState !== WS_OPEN) {
      throw new Error(`Cannot send ${message && message.type} on ${this.label}: socket is not open (readyState=${this.ws.readyState}${this.closed ? ', closed' : ''})`);
    }
    const payload = { ...message };
    if (payload.timestamp === undefined) payload.timestamp = Date.now();
    this.ws.send(JSON.stringify(payload), (err) => {
      if (err) this.errors.push(`send failed: ${err.message}`);
    });
  }

  waitForMessage(predicate, { timeoutMs, label, expected = 'matching message', since = this.messages.length } = {}) {
    return new Promise((resolve, reject) => {
      const waiter = {
        since,
        done: false,
        timer: null,
        reject,
        finish: (fn, value) => {
          if (waiter.done) return;
          waiter.done = true;
          if (waiter.timer) clearTimeout(waiter.timer);
          this.waiters.delete(waiter);
          fn(value);
        },
        check: () => {
          if (waiter.done) return;
          for (let i = waiter.since; i < this.messages.length; i += 1) {
            let matches = false;
            try {
              matches = Boolean(predicate(this.messages[i].msg));
            } catch (err) {
              waiter.finish(reject, new WaitCancelledError(`predicate error while waiting for ${label}: ${err && err.message ? err.message : err}`));
              return;
            }
            if (matches) {
              waiter.finish(resolve, this.messages[i].msg);
              return;
            }
          }
          if (this.closed) {
            waiter.finish(reject, new WaitClosedError(label, this, this.describeSince(waiter.since)));
          }
        },
      };
      waiter.timer = setTimeout(() => {
        waiter.finish(reject, new WaitTimeoutError(label, expected, this.describeSince(waiter.since), timeoutMs));
      }, timeoutMs);
      this.waiters.add(waiter);
      waiter.check();
    });
  }

  cancelWaiters(error) {
    for (const waiter of Array.from(this.waiters)) {
      if (waiter.done) continue;
      waiter.done = true;
      if (waiter.timer) clearTimeout(waiter.timer);
      this.waiters.delete(waiter);
      waiter.reject(error);
    }
  }

  describeSince(since, maxMessages = 6) {
    const observed = this.messages.slice(Math.max(0, since));
    const parts = [];
    if (observed.length === 0) {
      parts.push('no messages received');
    } else {
      const shown = observed.slice(0, maxMessages).map((entry) => describeMessage(entry.msg));
      parts.push(`${observed.length} message(s): ${shown.join(' | ')}${observed.length > maxMessages ? ` (+${observed.length - maxMessages} more)` : ''}`);
    }
    if (this.invalidFrames > 0) parts.push(`${this.invalidFrames} non-JSON/invalid frame(s) ignored`);
    if (this.errors.length > 0) parts.push(`socket errors: ${this.errors.slice(0, 3).join('; ')}`);
    return parts.join('; ');
  }

  close(graceMs = 400) {
    return new Promise((resolve) => {
      if (this.closed || this.ws.readyState === WS_CLOSED) {
        resolve();
        return;
      }
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        try { this.ws.terminate(); } catch { /* ignore */ }
        done();
      }, graceMs);
      this.ws.once('close', done);
      try {
        this.ws.close();
      } catch {
        try { this.ws.terminate(); } catch { /* ignore */ }
        done();
      }
    });
  }
}

class E2EVerifier {
  constructor(options, WebSocketImpl) {
    this.opts = options;
    this.WebSocket = WebSocketImpl;
    this.peers = [];
    this.drones = new Map();
    this.dashboard = null;
    this._cleanedUp = false;
    this.heartbeatTimer = null;
    this.heartbeatState = new Map();
  }

  log(line) {
    console.error(line);
  }

  async connect(role, nodeId) {
    const ws = await openSocket(this.WebSocket, this.opts.url, this.opts.timeoutMs);
    const peer = new Peer(nodeId || 'dashboard', ws);
    this.peers.push(peer);
    if (role === 'dashboard') this.dashboard = peer;
    else this.drones.set(nodeId, peer);
    return peer;
  }

  async runCheck(checkNo, fn) {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof AcceptanceFailure) throw err;
      if (err instanceof WaitTimeoutError) {
        throw new AcceptanceFailure(checkNo, CHECK_TITLES[checkNo], err.expected || 'expected protocol message arrives before timeout', err.actual || err.message);
      }
      if (err instanceof WaitClosedError) {
        throw new AcceptanceFailure(checkNo, CHECK_TITLES[checkNo], 'the WebSocket connection stays open for the whole check', err.message);
      }
      if (err instanceof WaitCancelledError) {
        throw new AcceptanceFailure(checkNo, CHECK_TITLES[checkNo], 'the check is not cancelled by cleanup', err.message);
      }
      const detail = err && err.stack ? String(err.stack).split('\n').slice(0, 4).join(' | ') : String(err);
      throw new AcceptanceFailure(checkNo, CHECK_TITLES[checkNo], 'check completes without an unexpected JavaScript error', detail);
    }
  }

  async run() {
    try {
      await this.runCheck(1, () => this.check1());
      const round = await this.runCheck(2, () => this.check2());
      const third = await this.runCheck(3, () => this.check3(round));
      await this.runCheck(4, () => this.check4(round));
      await this.runCheck(5, () => this.check5(round, third.deliver));
      await this.runCheck(6, () => this.check6());
    } finally {
      await this.cleanup();
    }
  }

  async cleanup() {
    if (this._cleanedUp) return;
    this._cleanedUp = true;
    this.stopHeartbeats();
    const cancelled = new WaitCancelledError('verifier cleanup: socket closed / run finished');
    for (const peer of this.peers) peer.cancelWaiters(cancelled);
    await Promise.allSettled(this.peers.map((peer) => peer.close(400)));
    this.peers = [];
  }

  /**
   * Contract-compliant status heartbeats (every 1.5 s) keep our simulated nodes
   * "online" under the backend's 6 s offline detector while the slower checks
   * (AI planning/report up to 3 s, the duplicate observation window, etc.) run.
   * They are transport housekeeping only; the six PASS/FAIL checks never depend
   * on heartbeat replies. Heartbeats stop before reset_demo is sent.
   */
  startHeartbeats(registeredAcks) {
    this.stopHeartbeats();
    this.heartbeatState.clear();
    for (let i = 0; i < NODES.length; i += 1) {
      const ack = registeredAcks[i];
      this.heartbeatState.set(NODES[i].nodeId, {
        missionId: ack && typeof ack.missionId === 'string' && ack.missionId.trim() !== '' ? ack.missionId : 'mission_idle',
        status: 'idle',
        progress: 0,
        battery: 96,
        taskId: null,
        taskName: null,
        position: { x: 12, y: 82 },
        scanIndex: 0,
      });
    }
    this.heartbeatTimer = setInterval(() => this.sendHeartbeats(), 1500);
    if (typeof this.heartbeatTimer.unref === 'function') this.heartbeatTimer.unref();
    this.log('[info] contract status heartbeats started (1500 ms interval) for all 5 nodes');
  }

  stopHeartbeats() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  _syncHeartbeatState() {
    for (const [nodeId, state] of this.heartbeatState) {
      const peer = this.drones.get(nodeId);
      if (!peer) continue;
      while (state.scanIndex < peer.messages.length) {
        const msg = peer.messages[state.scanIndex].msg;
        state.scanIndex += 1;
        if (msg.type === 'command') {
          state.status = 'executing';
          state.progress = 0;
          if (typeof msg.missionId === 'string') state.missionId = msg.missionId;
          if (typeof msg.taskId === 'string') state.taskId = msg.taskId;
          if (typeof msg.taskName === 'string') state.taskName = msg.taskName;
          const target = msg.targetPosition;
          if (target && typeof target === 'object' && typeof target.x === 'number' && typeof target.y === 'number') {
            state.position = { x: target.x, y: target.y };
          }
        } else if (msg.type === 'reset') {
          state.status = 'idle';
          state.progress = 0;
          state.taskId = null;
          state.taskName = null;
          state.position = { x: 12, y: 82 };
          state.missionId = typeof msg.missionId === 'string' ? msg.missionId : 'mission_idle';
        }
      }
    }
  }

  sendHeartbeats() {
    if (this._cleanedUp) return;
    this._syncHeartbeatState();
    for (const [nodeId, state] of this.heartbeatState) {
      const peer = this.drones.get(nodeId);
      if (!peer || peer.closed || peer.ws.readyState !== WS_OPEN) continue;
      const message = {
        type: 'status',
        nodeId,
        missionId: state.missionId,
        status: state.status,
        battery: state.battery,
        progress: state.progress,
        position: { ...state.position },
        signalQuality: 'strong',
        timestamp: Date.now(),
      };
      if (state.taskId) message.taskId = state.taskId;
      if (state.taskName) message.taskName = state.taskName;
      try {
        peer.send(message);
      } catch {
        // A closed socket is reported by the explicit checks; a heartbeat must
        // never crash the timer callback.
      }
    }
  }

  async check1() {
    const connectionSpecs = [{ role: 'dashboard' }, ...NODES.map((node) => ({ role: node.nodeId, nodeId: node.nodeId }))];
    const outcomes = await Promise.all(connectionSpecs.map((spec) => this.connect(spec.role, spec.nodeId).then(
      () => ({ ok: true, spec }),
      (err) => ({ ok: false, spec, err }),
    )));
    const connectFailures = outcomes.filter((outcome) => !outcome.ok);
    if (connectFailures.length > 0) {
      fail(
        1,
        `all 6 WebSocket connections to ${this.opts.url} are open (1 dashboard + 5 drone nodes)`,
        connectFailures.map((outcome) => `${outcome.spec.nodeId || 'dashboard'}: ${outcome.err.message}`).join(' | '),
      );
    }

    for (const node of NODES) {
      this.drones.get(node.nodeId).send({
        type: 'register',
        nodeId: node.nodeId,
        role: node.role,
        displayName: node.displayName,
        deviceName: node.deviceName,
        timestamp: Date.now(),
      });
    }

    const ackResults = await Promise.allSettled(NODES.map((node) => this.drones.get(node.nodeId).waitForMessage(
      (msg) => msg.type === 'registered',
      {
        since: 0,
        timeoutMs: this.opts.timeoutMs,
        label: `registered ack for ${node.nodeId}`,
        expected: 'registered ack after register',
      },
    )));
    const ackFailures = [];
    ackResults.forEach((result, index) => {
      if (result.status === 'rejected') {
        const node = NODES[index];
        ackFailures.push(`${node.nodeId}: ${result.reason.actual || result.reason.message}`);
      }
    });
    if (ackFailures.length > 0) {
      fail(1, 'each of the 5 register messages receives its own registered ack', ackFailures.join(' | '));
    }

    for (let i = 0; i < NODES.length; i += 1) {
      const node = NODES[i];
      const ack = ackResults[i].value;
      if (ack.success !== true) {
        fail(1, `registered.success === true for ${node.nodeId}`, `actual registered ack: ${snippet(ack)}`);
      }
      if (ack.nodeId !== node.nodeId) {
        fail(1, `registered.nodeId === "${node.nodeId}"`, `actual registered ack: ${snippet(ack)}`);
      }
      if (typeof ack.missionId !== 'string' || ack.missionId.trim() === '') {
        fail(1, `registered.missionId is a non-empty string for ${node.nodeId}`, `actual registered ack: ${snippet(ack)}`);
      }
      assertTimestamp(ack, 1, `registered ack for ${node.nodeId}`);
    }

    const dash = this.dashboard;
    const since = dash.mark();
    dash.send({ type: 'dashboard_register', timestamp: Date.now() });
    let snapshot;
    try {
      snapshot = await dash.waitForMessage((msg) => msg.type === 'snapshot', {
        since,
        timeoutMs: this.opts.timeoutMs,
        label: 'snapshot after dashboard_register',
        expected: 'snapshot reply to dashboard_register',
      });
    } catch (err) {
      if (err instanceof WaitTimeoutError) {
        fail(1, 'the dashboard receives a snapshot after dashboard_register', err.actual);
      }
      throw err;
    }
    assertTimestamp(snapshot, 1, 'dashboard snapshot');
    if (!Array.isArray(snapshot.nodes)) {
      fail(1, 'snapshot.nodes is an array', `actual snapshot.nodes: ${snippet(snapshot.nodes)}`);
    }
    const onlineNodes = snapshot.nodes.filter((node) => node && node.online === true);
    if (onlineNodes.length !== 5) {
      fail(
        1,
        'snapshot.nodes contains exactly 5 nodes with online === true',
        `actual online count: ${onlineNodes.length}; nodes: ${snippet(snapshot.nodes.map((node) => ({ nodeId: node && node.nodeId, online: node && node.online })))}`,
      );
    }
    const onlineIds = onlineNodes.map((node) => node.nodeId);
    const missingIds = NODES.map((node) => node.nodeId).filter((id) => !onlineIds.includes(id));
    if (missingIds.length > 0) {
      fail(
        1,
        'snapshot.nodes online ids are exactly drone_01, drone_02, drone_03, drone_04, drone_05',
        `missing online ids: ${missingIds.join(', ')}; actual online ids: ${onlineIds.join(', ')}`,
      );
    }

    this.log('[1/6] PASS - 5 nodes registered; dashboard snapshot reports 5 online nodes');
    this.startHeartbeats(ackResults.map((result) => result.value));
    return { snapshot, acks: ackResults.map((result) => result.value) };
  }

  async check2() {
    const dash = this.dashboard;
    const dashSince = dash.mark();
    const commandSince = new Map(NODES.map((node) => [node.nodeId, this.drones.get(node.nodeId).mark()]));

    dash.send({
      type: 'trigger_disaster',
      scenarioText: SCENARIO_TEXT,
      useAi: true,
      timestamp: Date.now(),
    });

    const commandResults = await Promise.allSettled(INITIAL_PLAN.map((plan) => this.drones.get(plan.nodeId).waitForMessage(
      (msg) => msg.type === 'command',
      {
        since: commandSince.get(plan.nodeId),
        timeoutMs: this.opts.timeoutMs,
        label: `initial command on ${plan.nodeId}`,
        expected: `command with action=${plan.action}`,
      },
    )));

    const failures = [];
    commandResults.forEach((result, index) => {
      if (result.status === 'rejected') {
        const plan = INITIAL_PLAN[index];
        failures.push(`${plan.nodeId} (expected action=${plan.action}): ${result.reason.actual || result.reason.message}`);
      }
    });
    if (failures.length > 0) {
      fail(
        2,
        'drone_01 gets search, drone_02 gets scout, drone_04 gets relay, drone_05 gets coordinate commands',
        failures.join(' | '),
      );
    }

    const commands = {};
    const missionIds = new Set();
    for (let i = 0; i < INITIAL_PLAN.length; i += 1) {
      const plan = INITIAL_PLAN[i];
      const command = commandResults[i].value;
      commands[plan.nodeId] = command;
      if (command.target !== plan.nodeId) {
        fail(2, `command.target === "${plan.nodeId}" on the ${plan.action} command`, `actual command: ${snippet(command)}`);
      }
      if (command.action !== plan.action) {
        fail(2, `${plan.nodeId} receives action "${plan.action}"`, `actual command: ${snippet(command)}`);
      }
      if (typeof command.missionId !== 'string' || command.missionId.trim() === '') {
        fail(2, `command.missionId is a non-empty string for ${plan.nodeId}`, `actual command: ${snippet(command)}`);
      }
      assertTimestamp(command, 2, `initial command for ${plan.nodeId}`);
      missionIds.add(command.missionId);
    }
    if (missionIds.size !== 1) {
      fail(
        2,
        'all four initial commands belong to the same mission round (one identical missionId)',
        `actual missionIds: ${Array.from(missionIds).map((id) => JSON.stringify(id)).join(', ')}`,
      );
    }
    const missionId = Array.from(missionIds)[0];
    if (missionId === 'mission_idle') {
      fail(2, 'trigger_disaster starts a new mission (missionId must not remain "mission_idle")', `actual missionId: ${JSON.stringify(missionId)}`);
    }
    // Keep the simulated node status heartbeats on the new round, including
    // drone_03 which has not received a command yet.
    for (const state of this.heartbeatState.values()) state.missionId = missionId;

    let snapshot;
    try {
      snapshot = await dash.waitForMessage(
        (msg) => msg.type === 'snapshot' && msg.missionId === missionId,
        {
          since: dashSince,
          timeoutMs: this.opts.timeoutMs,
          label: `dashboard snapshot for missionId ${missionId}`,
          expected: 'snapshot broadcast for the new mission round',
        },
      );
    } catch (err) {
      if (err instanceof WaitTimeoutError) {
        const observedSnapshots = dash.messages.slice(dashSince)
          .filter((entry) => entry.msg.type === 'snapshot')
          .map((entry) => `missionId=${JSON.stringify(entry.msg.missionId)}`);
        fail(
          2,
          `the dashboard snapshot after trigger_disaster has the same missionId as the four commands (${JSON.stringify(missionId)})`,
          `${err.actual}; snapshot missionIds observed: ${observedSnapshots.length > 0 ? observedSnapshots.join(', ') : 'none'}`,
        );
      }
      throw err;
    }
    if (snapshot.disasterActive !== true) {
      fail(2, 'the trigger_disaster round snapshot has disasterActive === true', `actual snapshot.disasterActive: ${JSON.stringify(snapshot.disasterActive)}`);
    }
    assertTimestamp(snapshot, 2, 'trigger_disaster snapshot');

    // Check 2 also requires drone_03 to remain on standby: no initial task.
    await sleep(POST_COMMAND_SETTLE_MS);
    const drone03 = this.drones.get('drone_03');
    const unexpected = drone03.messages
      .slice(commandSince.get('drone_03'))
      .map((entry) => entry.msg)
      .filter((msg) => msg && msg.type === 'command');
    if (unexpected.length > 0) {
      fail(
        2,
        'drone_03 receives no command during the initial dispatch (it stays on standby)',
        `drone_03 received ${unexpected.length} command(s): ${unexpected.map((msg) => describeMessage(msg)).join(' | ')}`,
      );
    }

    this.log(`[2/6] PASS - search/scout/relay/coordinate dispatched with missionId=${missionId}; drone_03 stayed idle`);
    return { missionId, commands, snapshot };
  }

  async awaitMarker(kind, since) {
    const dash = this.dashboard;
    let found = null;
    let lastInvalid = null;
    try {
      await dash.waitForMessage((msg) => {
        for (const candidate of findMarkerCandidates(msg, kind)) {
          const result = validateMarker(kind, candidate.value);
          if (result.ok) {
            found = candidate;
            return true;
          }
          lastInvalid = `${candidate.where} is invalid: ${result.reason} (value: ${snippet(candidate.value)})`;
        }
        return false;
      }, {
        since,
        timeoutMs: this.opts.timeoutMs,
        label: `dashboard "${kind}" marker update`,
        expected: `snapshot.markers.${kind} or node_update carrying ${markerExpectation(kind)}`,
      });
    } catch (err) {
      if (err instanceof WaitTimeoutError) {
        fail(
          3,
          `dashboard receives an updated "${kind}" marker via snapshot.markers.${kind} or node_update (${markerExpectation(kind)})`,
          lastInvalid || `no snapshot/node_update carrying markers.${kind}; ${err.actual}`,
        );
      }
      throw err;
    }
    if (!found) {
      fail(3, `dashboard receives an updated "${kind}" marker (${markerExpectation(kind)})`, 'matching predicate resolved without a candidate');
    }
    assertTimestamp(found.message, 3, `${kind} marker carrier (${found.where})`);
    return found;
  }

  async check3(round) {
    const { missionId } = round;
    const dash = this.dashboard;

    // fire_detected -> node_update carrier
    let since = dash.mark();
    this.drones.get('drone_02').send({
      type: 'fire_detected',
      nodeId: 'drone_02',
      missionId,
      zone: 'C',
      position: { x: 75, y: 68 },
      radius: 14,
      severity: 'high',
      timestamp: Date.now(),
    });
    await this.awaitMarker('fire', since);

    // relay_ready -> snapshot carrier
    since = dash.mark();
    this.drones.get('drone_04').send({
      type: 'relay_ready',
      nodeId: 'drone_04',
      missionId,
      zone: 'B',
      position: { x: 58, y: 25 },
      radius: 18,
      timestamp: Date.now(),
    });
    await this.awaitMarker('relay', since);

    // person_found must update the person marker AND auto-dispatch deliver to drone_03.
    const drone03 = this.drones.get('drone_03');
    const deliverSince = drone03.mark();
    const personSince = dash.mark();
    this.drones.get('drone_01').send({
      type: 'person_found',
      nodeId: 'drone_01',
      missionId,
      zone: 'A',
      position: { x: 30, y: 45 },
      peopleCount: 1,
      confidence: 0.91,
      timestamp: Date.now(),
    });

    const [markerResult, deliverResult] = await Promise.allSettled([
      this.awaitMarker('person', personSince),
      drone03.waitForMessage(
        (msg) => msg.type === 'command' && msg.action === 'deliver',
        {
          since: deliverSince,
          timeoutMs: this.opts.timeoutMs,
          label: 'automatic deliver command on drone_03 after person_found',
          expected: 'command with action="deliver" on drone_03',
        },
      ),
    ]);

    const concurrentFailures = [];
    if (markerResult.status === 'rejected') {
      concurrentFailures.push(markerResult.reason.actual || markerResult.reason.message);
    }
    if (deliverResult.status === 'rejected') {
      concurrentFailures.push(deliverResult.reason.actual || deliverResult.reason.message);
    }
    if (concurrentFailures.length > 0) {
      fail(
        3,
        'person_found updates the dashboard person marker and automatically sends deliver to drone_03',
        concurrentFailures.join(' | '),
      );
    }

    const deliver = deliverResult.value;
    if (deliver.target !== 'drone_03') {
      fail(3, 'deliver.target === "drone_03"', `actual deliver command: ${snippet(deliver)}`);
    }
    if (deliver.missionId !== missionId) {
      fail(
        3,
        `deliver.missionId === ${JSON.stringify(missionId)} (same round as person_found and the initial commands)`,
        `actual deliver command: ${snippet(deliver)}`,
      );
    }
    const target = deliver.targetPosition;
    if (!target || typeof target !== 'object' || target.x !== 30 || target.y !== 45) {
      fail(
        3,
        'deliver.targetPosition is exactly { x: 30, y: 45 } (the person_found position)',
        `actual deliver command: ${snippet(deliver)}`,
      );
    }
    if (typeof deliver.taskId !== 'string' || deliver.taskId.trim() === '') {
      fail(3, 'deliver carries a non-empty taskId (required for the later task_result)', `actual deliver command: ${snippet(deliver)}`);
    }
    assertTimestamp(deliver, 3, 'deliver command');

    // A single person_found must not lead to more than one deliver task.
    await sleep(POST_COMMAND_SETTLE_MS);
    const delivers = drone03.messages
      .map((entry) => entry.msg)
      .filter((msg) => msg && msg.type === 'command' && msg.action === 'deliver');
    if (delivers.length !== 1) {
      fail(
        3,
        'exactly one deliver command is dispatched for one person_found',
        `drone_03 received ${delivers.length} deliver command(s): ${delivers.map((msg) => describeMessage(msg)).join(' | ')}`,
      );
    }

    this.log('[3/6] PASS - fire/relay/person markers verified; deliver dispatched to drone_03 at (30,45)');
    return { deliver };
  }

  async check4(round) {
    const drone03 = this.drones.get('drone_03');
    const since = drone03.mark();
    const deliverCountBefore = drone03.messages
      .filter((entry) => entry.msg && entry.msg.type === 'command' && entry.msg.action === 'deliver').length;

    this.drones.get('drone_01').send({
      type: 'person_found',
      nodeId: 'drone_01',
      missionId: round.missionId,
      zone: 'A',
      position: { x: 30, y: 45 },
      peopleCount: 1,
      confidence: 0.91,
      timestamp: Date.now(),
    });

    let unexpected;
    try {
      unexpected = await drone03.waitForMessage(
        (msg) => msg.type === 'command',
        {
          since,
          timeoutMs: this.opts.duplicateWindowMs,
          label: `any repeated command on drone_03 within the ${this.opts.duplicateWindowMs} ms duplicate observation window`,
          expected: 'no new command on drone_03 during the duplicate observation window',
        },
      );
    } catch (err) {
      if (err instanceof WaitTimeoutError) {
        const deliverCountAfter = drone03.messages
          .filter((entry) => entry.msg && entry.msg.type === 'command' && entry.msg.action === 'deliver').length;
        if (deliverCountAfter !== deliverCountBefore) {
          fail(
            4,
            `the deliver count on drone_03 stays ${deliverCountBefore} during the ${this.opts.duplicateWindowMs} ms observation window after the repeated person_found`,
            `deliver count changed from ${deliverCountBefore} to ${deliverCountAfter}`,
          );
        }
        this.log(`[4/6] PASS - no duplicate deliver on drone_03 during the ${this.opts.duplicateWindowMs} ms observation window`);
        return;
      }
      throw err;
    }

    fail(
      4,
      `no new command/deliver on drone_03 during the ${this.opts.duplicateWindowMs} ms observation window after the repeated person_found (deliver count must stay ${deliverCountBefore})`,
      `received after the repeated person_found: ${describeMessage(unexpected)}; full: ${snippet(unexpected)}`,
    );
  }

  async check5(round, deliver) {
    const dash = this.dashboard;
    const since = dash.mark();
    this.drones.get('drone_03').send({
      type: 'task_result',
      nodeId: 'drone_03',
      missionId: round.missionId,
      taskId: deliver.taskId,
      result: 'completed',
      message: '急救与饮水物资已精准投送至被困人员点',
      timestamp: Date.now(),
    });
    const drone03Heartbeat = this.heartbeatState.get('drone_03');
    if (drone03Heartbeat) {
      drone03Heartbeat.status = 'completed';
      drone03Heartbeat.progress = 100;
    }

    let lastInvalid = null;
    let carrier;
    try {
      carrier = await dash.waitForMessage((msg) => {
        if (msg.type !== 'snapshot' && msg.type !== 'node_update') return false;
        if (!Object.prototype.hasOwnProperty.call(msg, 'report')) return false;
        if (isNonEmptyReport(msg.report)) return true;
        lastInvalid = `${msg.type}.report is empty: ${JSON.stringify(msg.report)}`;
        return false;
      }, {
        since,
        timeoutMs: this.opts.timeoutMs,
        label: 'dashboard report after task_result(completed)',
        expected: 'snapshot or node_update carrying a non-empty report',
      });
    } catch (err) {
      if (err instanceof WaitTimeoutError) {
        fail(
          5,
          'dashboard receives a snapshot/node_update with a non-empty report after task_result (result="completed")',
          lastInvalid || `no report field observed; ${err.actual}`,
        );
      }
      throw err;
    }
    assertTimestamp(carrier, 5, 'report carrier message');

    this.log(`[5/6] PASS - dashboard received a non-empty report via ${carrier.type}.report`);
    return { report: carrier.report };
  }

  async check6() {
    const dash = this.dashboard;
    // No more heartbeats after this point: reset changes the mission round and
    // nothing later needs the nodes to stay "online" for the verifier.
    this.stopHeartbeats();
    const resetSince = new Map(NODES.map((node) => [node.nodeId, this.drones.get(node.nodeId).mark()]));
    const dashSince = dash.mark();

    dash.send({ type: 'reset_demo', timestamp: Date.now() });

    const resetResults = await Promise.allSettled(NODES.map((node) => this.drones.get(node.nodeId).waitForMessage(
      (msg) => msg.type === 'reset',
      {
        since: resetSince.get(node.nodeId),
        timeoutMs: this.opts.timeoutMs,
        label: `reset on ${node.nodeId} after reset_demo`,
        expected: 'reset message after reset_demo',
      },
    )));

    const failures = [];
    resetResults.forEach((result, index) => {
      if (result.status === 'rejected') {
        failures.push(`${NODES[index].nodeId}: ${result.reason.actual || result.reason.message}`);
      }
    });
    if (failures.length > 0) {
      fail(6, 'all five drone WebSockets receive a reset message after reset_demo', failures.join(' | '));
    }
    resetResults.forEach((result, index) => assertTimestamp(result.value, 6, `reset message for ${NODES[index].nodeId}`));

    // Allow a buggy server's close frames to arrive before asserting the sockets live on.
    await sleep(RESET_SETTLE_MS);
    const allPeers = [dash, ...NODES.map((node) => this.drones.get(node.nodeId))];
    const notOpen = allPeers.filter((peer) => peer.closed || peer.closeInfo || peer.ws.readyState !== WS_OPEN);
    if (notOpen.length > 0) {
      fail(
        6,
        'all 6 WebSocket connections (5 drone nodes + 1 dashboard) remain open after reset_demo',
        notOpen.map((peer) => {
          const close = peer.closeInfo ? ` closeCode=${peer.closeInfo.code} reason=${JSON.stringify(peer.closeInfo.reason)}` : '';
          const errors = peer.errors.length > 0 ? ` errors=${peer.errors.slice(0, 2).join('; ')}` : '';
          return `${peer.label}: readyState=${peer.ws.readyState}${close}${errors}`;
        }).join(' | '),
      );
    }

    // Optional (not part of the pass/fail criteria): report the reset snapshot if present.
    const resetSnapshot = dash.messages.slice(dashSince)
      .map((entry) => entry.msg)
      .find((msg) => msg && msg.type === 'snapshot');
    if (resetSnapshot) {
      this.log(`[info] dashboard snapshot observed after reset: missionId=${JSON.stringify(resetSnapshot.missionId)}, disasterActive=${JSON.stringify(resetSnapshot.disasterActive)}, report=${resetSnapshot.report == null ? 'null' : 'present'}`);
    }

    this.log('[6/6] PASS - all 5 nodes received reset; all 6 WebSocket connections remained open');
  }
}

async function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (err) {
    if (err instanceof UsageError) {
      console.error(`Usage error: ${err.message}`);
      console.error('Run with --help for usage.');
      return 2;
    }
    throw err;
  }

  if (options.help) {
    console.log(HELP_TEXT);
    return 0;
  }

  let WebSocketImpl;
  try {
    WebSocketImpl = loadWebSocket();
  } catch (err) {
    console.error(err.message || String(err));
    return 2;
  }

  console.error('DroneRescue E2E protocol acceptance (M5)');
  console.error(`Target: ${options.url}`);
  console.error(`Timeouts: ${options.timeoutMs} ms per step; duplicate observation window: ${options.duplicateWindowMs} ms`);

  const verifier = new E2EVerifier(options, WebSocketImpl);
  try {
    await verifier.run();
  } catch (err) {
    console.error('');
    if (err instanceof AcceptanceFailure) {
      console.error(`E2E CHECK ${err.checkNo}/6 FAILED - ${err.checkTitle}`);
      console.error(`  Expected: ${err.expected}`);
      console.error(`  Actual: ${err.actual}`);
      console.error('');
      console.error(`E2E verification FAILED at check ${err.checkNo}/6.`);
      return 1;
    }
    console.error(`E2E verification failed outside a numbered check: ${err && err.stack ? err.stack : String(err)}`);
    return 1;
  }

  console.log(SUCCESS_LINE);
  return 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (err) => {
      console.error(err && err.stack ? err.stack : String(err));
      process.exitCode = 1;
    },
  );
}

module.exports = {
  DEFAULT_URL,
  SUCCESS_LINE,
  parseArgs,
  loadWebSocket,
  main,
};
