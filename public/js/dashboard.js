/**
 * DashboardUI：PC 指挥大屏的非地图渲染。
 * 包括五张节点卡、救援指标、事件时间线、AI 模式徽标和救援评估报告弹窗。
 *
 * 数据规范化集中在本文件：后端的 node_update / report / log 可带轻微的命名差异，
 * 统一转为 UI 使用的稳定结构；缺失或未知字段安全降级，不抛异常阻塞整屏。
 */

export const NODE_PRESETS = [
  { nodeId: 'drone_01', role: 'search', displayName: '人员搜索无人机' },
  { nodeId: 'drone_02', role: 'scout', displayName: '火情侦察无人机' },
  { nodeId: 'drone_03', role: 'transport', displayName: '物资运输无人机' },
  { nodeId: 'drone_04', role: 'relay', displayName: '通信中继无人机' },
  { nodeId: 'drone_05', role: 'coordinate', displayName: '综合协调无人机' },
];

const PRESET_BY_ID = new Map(NODE_PRESETS.map((preset) => [preset.nodeId, preset]));
const VALID_STATUSES = ['idle', 'executing', 'completed', 'returning'];
const STATUS_LABELS = {
  idle: '待命',
  executing: '执行中',
  completed: '已完成',
  returning: '返航中',
};
const SIGNAL_LABELS = { strong: '强', normal: '中', weak: '弱' };
const SIGNAL_LEVEL = { strong: 3, normal: 2, weak: 1 };
const SOURCE_LABELS = {
  ai: '[AI]', rule: '[规则]', device: '[设备]', alert: '[高危]', system: '[系统]',
};
const LOG_LEVELS = ['info', 'success', 'warning', 'danger'];
const BASE_POSITION = { x: 12, y: 82 };

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const finiteNumber = (value, fallback) => {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const cleanText = (value, fallback = '') => (
  typeof value === 'string' && value.trim() ? value.trim() : fallback
);
const firstText = (...values) => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
};
const firstPrimitive = (...values) => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    if (typeof value === 'boolean') return value ? '是' : '否';
  }
  return '';
};

/** 毫秒时间戳 → 本地 HH:mm:ss。非法值显示占位符。 */
export function formatTime(timestamp) {
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatDateTime(timestamp) {
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${formatTime(timestamp)}`;
}

function formatDurationMs(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value < 0) return '';
  if (value < 60000) return `${(value / 1000).toFixed(1)} 秒`;
  const minutes = Math.floor(value / 60000);
  const seconds = ((value % 60000) / 1000).toFixed(1);
  return `${minutes} 分 ${seconds} 秒`;
}

function toTimestamp(...values) {
  for (const value of values) {
    if (value === null || value === undefined || value === '') continue;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') {
      const asNumber = Number(value);
      if (Number.isFinite(asNumber) && value.trim() !== '') return asNumber;
      const parsed = Date.parse(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return Date.now();
}

function normalizePoint(point, fallback) {
  if (!point || typeof point !== 'object') return { ...fallback };
  return {
    x: clamp(finiteNumber(point.x, fallback.x), 0, 100),
    y: clamp(finiteNumber(point.y, fallback.y), 0, 100),
  };
}

function defaultNode(preset) {
  return {
    nodeId: preset.nodeId,
    role: preset.role,
    displayName: preset.displayName,
    online: false,
    status: 'idle',
    battery: 100,
    progress: 0,
    taskId: '',
    taskName: '',
    position: { ...BASE_POSITION },
    targetPosition: null,
    signalQuality: 'normal',
  };
}

/** 将单个节点（完整或部分字段）规范化，previous 用于保留未下发的旧值。 */
export function normalizeNode(raw, previous) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const nodeId = cleanText(source.nodeId || source.id, previous && previous.nodeId ? previous.nodeId : 'drone_01');
  const preset = PRESET_BY_ID.get(nodeId) || NODE_PRESETS[0];
  const base = previous || defaultNode(preset);
  const online = typeof source.online === 'boolean'
    ? source.online
    : typeof source.connected === 'boolean'
      ? source.connected
      : base.online === true;
  const status = VALID_STATUSES.includes(source.status) ? source.status : base.status || 'idle';
  const signalRaw = source.signalQuality !== undefined ? source.signalQuality : source.signal;
  const signalQuality = Object.prototype.hasOwnProperty.call(SIGNAL_LABELS, signalRaw)
    ? signalRaw
    : base.signalQuality || 'normal';
  const next = {
    ...base,
    ...source,
    nodeId,
    role: cleanText(source.role, preset.role),
    displayName: cleanText(source.displayName, preset.displayName),
    online,
    status,
    battery: clamp(finiteNumber(source.battery, base.battery ?? 100), 0, 100),
    progress: clamp(finiteNumber(source.progress, base.progress ?? 0), 0, 100),
    taskId: firstText(source.taskId, base.taskId),
    taskName: firstText(source.taskName, source.currentTask, source.task, base.taskName),
    position: normalizePoint(source.position || source.pos || base.position, BASE_POSITION),
    targetPosition: source.targetPosition && typeof source.targetPosition === 'object'
      ? normalizePoint(source.targetPosition, { ...BASE_POSITION })
      : base.targetPosition || null,
    signalQuality,
  };
  return next;
}

function normalizeMarker(raw, key, fallback) {
  if (raw === null || raw === undefined || raw === false) return null;
  if (raw === true) {
    return { ...fallback, position: { ...fallback.position }, ...(key === 'person' ? { peopleCount: 1 } : {}) };
  }
  if (typeof raw !== 'object') return null;
  const rawPos = raw.position && typeof raw.position === 'object'
    ? raw.position
    : { x: raw.x, y: raw.y };
  const position = normalizePoint(rawPos, fallback.position);
  if (key === 'fire') {
    return {
      ...raw,
      position,
      radius: clamp(finiteNumber(raw.radius, fallback.radius), 2, 45),
      severity: cleanText(raw.severity, 'high'),
    };
  }
  if (key === 'relay') {
    return {
      ...raw,
      position,
      radius: clamp(finiteNumber(raw.radius, fallback.radius), 2, 45),
    };
  }
  return {
    ...raw,
    position,
    peopleCount: Math.max(0, Math.round(finiteNumber(raw.peopleCount, fallback.peopleCount))),
    confidence: clamp(finiteNumber(raw.confidence, 0), 0, 1),
  };
}

/** markers 是 {person, fire, relay}；未激活的标记统一为 null。 */
export function normalizeMarkers(rawMarkers) {
  const src = rawMarkers && typeof rawMarkers === 'object' && !Array.isArray(rawMarkers) ? rawMarkers : {};
  return {
    person: normalizeMarker(src.person, 'person', { position: { x: 30, y: 45 }, peopleCount: 1, zone: 'A' }),
    fire: normalizeMarker(src.fire, 'fire', { position: { x: 75, y: 68 }, radius: 14, severity: 'high' }),
    relay: normalizeMarker(src.relay, 'relay', { position: { x: 58, y: 25 }, radius: 18 }),
  };
}

/**
 * 将后端的日志来源、时间与文本转成固定 UI 结构。
 * M1 最终来源为：系统 / 设备 / 规则引擎 / AI 智能体；危险等级由 level 单独给出。
 */
export function normalizeLog(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string') {
    const message = raw.trim();
    if (!message) return null;
    const ts = Date.now();
    const source = inferSource('', message);
    return { id: `${ts}|${source}|${message}`, timestamp: ts, source, level: 'info', message };
  }
  if (typeof raw !== 'object') return null;
  const message = firstText(raw.message, raw.text, raw.msg, raw.content, raw.detail, raw.description);
  if (!message) return null;
  const timestamp = toTimestamp(raw.timestamp, raw.time, raw.ts, raw.createdAt);
  const source = inferSource(firstText(raw.source, raw.tag, raw.origin, raw.category, raw.from), message);
  const levelRaw = firstText(raw.level, raw.severity).toLowerCase();
  const level = LOG_LEVELS.includes(levelRaw) ? levelRaw : 'info';
  const rawId = firstPrimitive(raw.id, raw.logId, raw.seq, raw.sequence);
  const id = rawId || `${timestamp}|${source}|${message}`;
  return { id: String(id), timestamp, source, level, message };
}

function inferSource(rawSource, message) {
  const source = String(rawSource || '').toLowerCase().replace(/\s+/g, '').trim();
  if (source) {
    if (['ai', 'ai智能体', 'agent', 'llm', 'model', '大模型', '智能体'].includes(source)) return 'ai';
    if (['alert', 'warning', 'warn', 'danger', 'high', '高危', '告警'].includes(source)) return 'alert';
    if (['device', 'node', 'drone', '设备', '节点'].includes(source)) return 'device';
    if (['rule', 'rules', 'scheduler', '规则', '规则引擎'].includes(source)) return 'rule';
    if (['system', '系统'].includes(source)) return 'system';
    // 容错自定义来源前缀，例如 “规则引擎-安全” / “AI 智能体调度”。
    if (source.includes('ai') || source.includes('智能')) return 'ai';
    if (source.includes('规则') || source.includes('rule')) return 'rule';
    if (source.includes('设备') || source.includes('device')) return 'device';
    if (source.includes('系统') || source.includes('system')) return 'system';
    if (source.includes('高危') || source.includes('告警')) return 'alert';
  }
  const msg = String(message || '').trim();
  if (/^\[AI\]/i.test(msg) || /^AI[\s·:]/.test(msg)) return 'ai';
  if (/^\[?(高危|告警|警报|警告)/.test(msg)) return 'alert';
  if (/^\[?(设备|节点|UAV|drone_)/.test(msg)) return 'device';
  if (/^\[?(系统)/.test(msg)) return 'system';
  return 'rule';
}

function normalizeReportEvent(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string') return raw.trim() ? { time: '', text: raw.trim() } : null;
  if (typeof raw !== 'object') return null;
  const text = firstText(raw.text, raw.message, raw.description, raw.title, raw.event, raw.summary);
  if (!text) return null;
  let time = '';
  const stamp = raw.timestamp ?? raw.time ?? raw.ts ?? raw.at;
  if (typeof stamp === 'string' && !/^\d+$/.test(stamp.trim()) && Number.isNaN(Number(stamp))) {
    time = stamp.trim().slice(0, 24);
  } else if (stamp !== null && stamp !== undefined && stamp !== '') {
    time = formatTime(toTimestamp(stamp));
  }
  const source = firstText(raw.source, raw.tag);
  return { time, text, ...(source ? { source } : {}) };
}

/**
 * 将 report 统一成渲染结构。
 * M1 最终版：{title, summary, mode, aiGenerated, generatedAt, durationText,
 *   sections:{灾情概述, 五机协同耗时, 关键节点事件, 安全规则执行情况},
 *   timeline, nodes, safetyRules, ...}；同时兼容旧 mock 的 summary+keyEvents+workloads。
 */
export function normalizeReport(raw) {
  if (raw === null || raw === undefined || raw === false || raw === '') return null;
  if (typeof raw === 'string') {
    const summary = raw.trim();
    return summary ? { summary, generatedBy: '', generatedAt: null, keyEvents: [], workloads: [] } : null;
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return null;
  let summary = firstText(
    raw.summary, raw.text, raw.content, raw.message, raw.overview, raw.aiSummary,
    raw.result, raw.details, raw.description,
  );
  if (!summary) {
    try {
      const brief = JSON.stringify(raw);
      summary = brief.length > 700 ? `${brief.slice(0, 700)}…` : brief;
    } catch {
      summary = '救援评估已完成。';
    }
  }
  const generatedBy = firstText(raw.generatedBy, raw.generator, raw.source, raw.mode, raw.aiMode, raw.provider);
  const generatedAtRaw = raw.generatedAt ?? raw.timestamp ?? raw.createdAt ?? raw.time;
  const generatedAt = generatedAtRaw !== null && generatedAtRaw !== undefined && generatedAtRaw !== ''
    ? toTimestamp(generatedAtRaw)
    : null;
  const eventsRaw = raw.keyEvents ?? raw.events ?? raw.timeline ?? raw.keyNodeEvents ?? raw.milestones ?? raw.highlights;
  const keyEvents = Array.isArray(eventsRaw)
    ? eventsRaw.map(normalizeReportEvent).filter(Boolean)
    : [];
  const workloadsRaw = raw.workloads ?? raw.nodeWorkloads ?? raw.workload ?? raw.contributions ?? raw.nodes;
  const workloads = Array.isArray(workloadsRaw)
    ? workloadsRaw
    : workloadsRaw && typeof workloadsRaw === 'object'
      ? Object.entries(workloadsRaw).map(([nodeId, value]) => (
        value && typeof value === 'object' ? { nodeId, ...value } : { nodeId, workload: value }
      ))
      : [];
  return {
    ...raw,
    summary,
    generatedBy,
    generatedAt,
    keyEvents,
    workloads,
  };
}

/** 将任意节点/uplink 快照统一为 UI 状态。nodes 永远补齐五个预设槽位。 */
export function normalizeSnapshot(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawNodes = Array.isArray(src.nodes)
    ? src.nodes
    : src.nodes && typeof src.nodes === 'object'
      ? Object.values(src.nodes)
      : [];
  const byId = new Map();
  for (const item of rawNodes) {
    if (item && typeof item === 'object') {
      const id = item.nodeId || item.id;
      if (id) byId.set(id, item);
    }
  }
  const nodes = NODE_PRESETS.map((preset) => (
    byId.has(preset.nodeId)
      ? normalizeNode(byId.get(preset.nodeId), defaultNode(preset))
      : defaultNode(preset)
  ));
  const logs = Array.isArray(src.logs)
    ? src.logs.map(normalizeLog).filter(Boolean)
    : [];
  return {
    missionId: cleanText(src.missionId, 'mission_idle'),
    disasterActive: src.disasterActive === true,
    aiMode: cleanText(src.aiMode, 'rule_fallback'),
    nodes,
    markers: normalizeMarkers(src.markers),
    report: normalizeReport(src.report),
    logs,
  };
}

function describeGenerator(generatedBy) {
  const value = String(generatedBy || '').toLowerCase().trim();
  if (!value) return '指挥中心生成';
  if (['llm', 'ai', 'hybrid', 'model', 'ai_agent', 'ai agent'].some((v) => value.includes(v))) return 'AI 智能体生成';
  if (['rule', 'template', 'fallback', 'rule_fallback', 'offline'].some((v) => value.includes(v))) return '规则模板生成';
  return String(generatedBy).slice(0, 32);
}

function isAiMode(aiMode) {
  const value = String(aiMode || '').toLowerCase().trim();
  return ['llm', 'hybrid', 'ai', 'online', 'agent', 'ai_online'].includes(value);
}

function roleLabel(node) {
  return cleanText(node.displayName, (PRESET_BY_ID.get(node.nodeId) || {}).displayName || '无人机');
}

function nodeShortName(nodeId) {
  const match = String(nodeId || '').match(/(\d+)$/);
  return match ? `UAV-${match[1].padStart(2, '0')}` : String(nodeId || 'UAV');
}

export class DashboardUI {
  constructor(doc = document) {
    this.doc = doc;
    this.state = normalizeSnapshot(null);
    this.connectionStatus = 'connecting';
    this.logIds = new Set();
    this.reportReturnFocus = null;
    this.clockTimer = null;

    this.get = (id) => doc.getElementById(id);
    this.missionIdEl = this.get('missionId');
    this.aiBadgeEl = this.get('aiModeBadge');
    this.aiModeTextEl = this.get('aiModeText');
    this.aiModeSubEl = this.get('aiModeSub');
    this.connectionPillEl = this.get('connectionPill');
    this.connectionTextEl = this.get('connectionText');
    this.onlineCountEl = this.get('onlineCount');
    this.clockEl = this.get('liveClock');
    this.mapLiveChipEl = this.get('mapLiveChip');
    this.mapEyebrowEl = doc.querySelector('.map-intel__eyebrow');
    this.intelEventsEl = this.get('intelEvents');
    this.intelPeopleEl = this.get('intelPeople');
    this.consoleHintTextEl = this.get('consoleHintText');
    this.triggerBtnTextEl = this.get('triggerBtnText');
    this.missionCountEl = this.get('missionCount');
    this.alertCountEl = this.get('alertCount');
    this.alertListEl = this.get('alertList');
    this.rosterActiveSummaryEl = this.get('rosterActiveSummary');
    this.rosterDoneSummaryEl = this.get('rosterDoneSummary');
    this.reportGaugeValueEl = this.get('gaugeValue');
    this.reportGaugeCircleEl = this.get('gaugeValueCircle');
    this.reportHeadlineEl = this.get('reportHeadline');
    this.reportSummaryEl = this.get('reportSummary');
    this.safetyTagEl = this.get('safetyTag');
    this.riskTagEl = this.get('riskTag');
    this.traceBadgeEl = this.get('traceBadge');

    this.reportModalEl = this.get('reportModal');
    this.reportBodyEl = this.get('reportBody');
    this.reportOriginEl = this.get('reportOrigin');
    this.reportTitleEl = this.get('reportTitle');
    this.reportCloseBtn = this.get('reportCloseBtn');
    this.reportDismissBtn = this.get('reportDismissBtn');
    this.reportDialogEl = this.reportModalEl ? this.reportModalEl.querySelector('.report-dialog') : null;
    this.reportBtnEl = this.get('reportBtn');
    this.toastRegionEl = this.get('toastRegion');

    this.statTiles = new Map(Array.from(doc.querySelectorAll('[data-stat]')).map((el) => [el.dataset.stat, el]));
    this.missionRows = new Map(Array.from(doc.querySelectorAll('[data-mission]')).map((el) => [el.dataset.mission, el]));
    this.fleetStats = new Map(Array.from(doc.querySelectorAll('[data-fleet]')).map((el) => [el.dataset.fleet, el]));
    this.uavCards = new Map(Array.from(doc.querySelectorAll('.uav-card[data-node]')).map((el) => [el.dataset.node, el]));
    this.traceSteps = new Map(Array.from(doc.querySelectorAll('.trace-step[data-trace]')).map((el) => [el.dataset.trace, el]));

    this._bindReportDialog();
  }

  startClock() {
    if (this.clockTimer) clearInterval(this.clockTimer);
    const tick = () => {
      if (this.clockEl) this.clockEl.textContent = formatTime(Date.now());
    };
    tick();
    this.clockTimer = setInterval(tick, 1000);
  }

  applySnapshot(rawSnapshot) {
    this.state = normalizeSnapshot(rawSnapshot);
    this.logIds = new Set(this.state.logs.map((entry) => entry.id));
    this.renderAll();
  }

  updateNode(node) {
    const index = this.state.nodes.findIndex((entry) => entry.nodeId === node.nodeId);
    if (index < 0) return;
    this.state.nodes[index] = node;
    this._renderDerived();
  }

  applyMarkers(markers) {
    this.state.markers = normalizeMarkers(markers);
    this._renderIntel();
    this._renderDerived();
  }

  applyMeta(fields) {
    if (!fields || typeof fields !== 'object') return;
    let changed = false;
    if (typeof fields.missionId === 'string' && fields.missionId.trim()
      && fields.missionId !== this.state.missionId) {
      this.state.missionId = fields.missionId.trim();
      changed = true;
    }
    if (typeof fields.aiMode === 'string' && fields.aiMode.trim()
      && fields.aiMode !== this.state.aiMode) {
      this.state.aiMode = fields.aiMode.trim();
      changed = true;
    }
    if (typeof fields.disasterActive === 'boolean'
      && fields.disasterActive !== this.state.disasterActive) {
      this.state.disasterActive = fields.disasterActive;
      changed = true;
    }
    if (changed) {
      this._renderHeaderMeta();
      this._renderIntel();
      this._renderDerived();
    }
  }

  appendLogs(rawItems) {
    const items = Array.isArray(rawItems) ? rawItems : [rawItems];
    let changed = false;
    for (const raw of items) {
      const entry = normalizeLog(raw);
      if (!entry || this.logIds.has(entry.id)) continue;
      this.logIds.add(entry.id);
      this.state.logs.push(entry);
      changed = true;
    }
    if (this.state.logs.length > 100) {
      this.state.logs = this.state.logs.slice(-100);
      this.logIds = new Set(this.state.logs.map((entry) => entry.id));
    }
    if (changed) {
      this._renderAlerts();
      this._renderReportPanel();
      this._renderTrace();
    }
    return changed;
  }

  renderAll() {
    this._renderHeaderMeta();
    this._renderIntel();
    this._renderDerived();
  }

  setConnection(status, detail = '') {
    this.connectionStatus = status;
    if (this.connectionPillEl) {
      this.connectionPillEl.classList.toggle('is-reconnecting', status === 'connecting' || status === 'reconnecting');
      this.connectionPillEl.classList.toggle('is-closed', status === 'closed');
      this.connectionPillEl.title = detail || '';
    }
    if (this.connectionTextEl) {
      this.connectionTextEl.textContent = status === 'connected'
        ? '链路稳定'
        : status === 'reconnecting'
          ? '重连中…'
          : status === 'closed'
            ? '链路已断开'
            : '连接中…';
    }
    if (this.mapLiveChipEl) {
      this.mapLiveChipEl.classList.toggle('is-reconnecting', status !== 'connected');
      this.mapLiveChipEl.lastChild.nodeValue = status === 'connected' ? 'LIVE' : 'SYNC';
    }
  }

  showToast(message, tone = 'info') {
    if (!this.toastRegionEl) return;
    while (this.toastRegionEl.children.length >= 3) this.toastRegionEl.firstElementChild.remove();
    const toast = this.doc.createElement('div');
    toast.className = `toast${tone === 'warn' ? ' is-warn' : tone === 'error' ? ' is-error' : ''}`;
    toast.textContent = String(message);
    this.toastRegionEl.appendChild(toast);
    setTimeout(() => {
      toast.classList.add('is-leaving');
      setTimeout(() => toast.remove(), 260);
    }, 3300);
  }

  get hasReport() {
    return Boolean(this.state.report);
  }

  /** 打开救援报告；无报告时提示并返回 false。 */
  openReport() {
    if (!this.state.report) {
      this.showToast('救援评估尚未生成：完成物资投送后可查看报告。', 'warn');
      return false;
    }
    if (!this.reportModalEl) return false;
    this._renderReport();
    this.reportReturnFocus = this.doc.activeElement;
    this.reportModalEl.hidden = false;
    if (this.reportCloseBtn) this.reportCloseBtn.focus();
    return true;
  }

  closeReport() {
    if (!this.reportModalEl || this.reportModalEl.hidden) return;
    this.reportModalEl.hidden = true;
    const target = this.reportReturnFocus;
    this.reportReturnFocus = null;
    if (target && typeof target.focus === 'function' && this.doc.contains(target)) {
      target.focus();
    }
  }

  _onlineNodes() {
    return this.state.nodes.filter((node) => node.online === true);
  }

  _activeCount() {
    return this.state.nodes.filter((node) => node.online && ['executing', 'returning'].includes(node.status)).length;
  }

  _completedCount() {
    return this.state.nodes.filter((node) => node.online && node.status === 'completed').length;
  }

  _dangerCount() {
    return this.state.logs.filter((entry) => entry.level === 'danger' || entry.source === 'alert').length;
  }

  _phaseCount() {
    const active = this.state.disasterActive === true ? 1 : 0;
    const { person, fire, relay } = this.state.markers;
    const delivery = this.state.nodes.some((node) => node.nodeId === 'drone_03' && node.status === 'completed') ? 1 : 0;
    return active + (person ? 1 : 0) + (fire ? 1 : 0) + (relay ? 1 : 0) + delivery;
  }

  _renderHeaderMeta() {
    if (this.missionIdEl) {
      this.missionIdEl.textContent = this.state.missionId || 'mission_idle';
      this.missionIdEl.title = this.state.missionId || '';
    }
    if (this.aiBadgeEl) {
      const online = isAiMode(this.state.aiMode);
      this.aiBadgeEl.classList.toggle('is-ai', online);
      this.aiBadgeEl.classList.toggle('is-rule', !online);
      this.aiBadgeEl.title = `当前决策模式：${this.state.aiMode || 'rule_fallback'}；无 Key、超时或异常自动降级本地规则。`;
      if (this.aiModeTextEl) this.aiModeTextEl.textContent = online ? 'AI 智能体在线' : '离线规则护栏';
      if (this.aiModeSubEl) this.aiModeSubEl.textContent = online ? '规则引擎护栏' : '规则模板兜底';
    }
    if (this.onlineCountEl) {
      this.onlineCountEl.textContent = `${this._onlineNodes().length} / 5 在线`;
    }
  }

  _renderIntel() {
    const { person, fire, relay } = this.state.markers;
    const events = [person, fire, relay].filter(Boolean).length;
    if (this.intelEventsEl) this.intelEventsEl.textContent = String(events);
    if (this.intelPeopleEl) this.intelPeopleEl.textContent = String(person ? Math.max(0, Math.round(finiteNumber(person.peopleCount, 1))) : 0);
    if (this.mapEyebrowEl) {
      const label = this.state.disasterActive ? 'ACTIVE INCIDENT' : 'STANDBY';
      const textNode = this.mapEyebrowEl.lastChild;
      if (textNode && textNode.nodeType === Node.TEXT_NODE) textNode.nodeValue = label;
    }
  }

  _setStat(key, value, unit, tag, percent, note) {
    const tile = this.statTiles.get(key);
    if (!tile) return;
    const strong = tile.querySelector('.stat-reading strong');
    if (strong) {
      strong.replaceChildren();
      strong.appendChild(this.doc.createTextNode(String(value)));
      if (unit) {
        const small = this.doc.createElement('small');
        small.textContent = unit;
        strong.appendChild(small);
      }
    }
    const tagEl = tile.querySelector('.stat-reading > span');
    if (tagEl) tagEl.textContent = tag;
    const meter = tile.querySelector('.meter i');
    if (meter) meter.style.setProperty('--w', `${clamp(finiteNumber(percent, 0), 0, 100)}%`);
    const noteEl = tile.querySelector('.stat-note-text');
    if (noteEl) noteEl.textContent = note;
  }

  _renderTelemetry() {
    const online = this._onlineNodes();
    const qualityRank = { weak: 1, normal: 2, strong: 3 };
    const qualityLabel = { weak: '弱', normal: '中', strong: '强' };
    const qualities = online.map((node) => node.signalQuality).filter((q) => qualityRank[q]);
    if (qualities.length === 0) {
      this._setStat('link', '待命', '', 'LINK', 0, '等待节点上线');
    } else {
      const weakest = qualities.reduce((a, b) => qualityRank[a] <= qualityRank[b] ? a : b);
      const pct = { weak: 38, normal: 68, strong: 100 }[weakest];
      this._setStat('link', qualityLabel[weakest], '', 'LINK', pct,
        this.state.markers.relay ? 'UAV-04 中继已就绪' : '等待中继到位');
    }

    if (online.length === 0) {
      this._setStat('battery', '—', '%', 'OFFLINE', 0, '等待节点上线');
    } else {
      const values = online.map((node) => clamp(finiteNumber(node.battery, 0), 0, 100));
      const avg = values.reduce((a, b) => a + b, 0) / values.length;
      const min = Math.min(...values);
      const low = min < 30;
      this._setStat('battery', String(Math.round(avg)), '%', low ? 'LOW' : 'HEALTHY', avg,
        `最低 ${Math.round(min)}% · ${low ? '低电量告警' : '状态健康'}`);
    }

    const transport = this.state.nodes.find((node) => node.nodeId === 'drone_03');
    if (!transport || !transport.online) {
      this._setStat('delivery', '—', '%', 'OFFLINE', 0, 'UAV-03 · 节点离线');
    } else if (transport.status === 'completed') {
      this._setStat('delivery', '100', '%', 'DELIVERED', 100, 'UAV-03 · 物资已送达');
    } else if (transport.status === 'executing' || transport.status === 'returning') {
      const p = clamp(finiteNumber(transport.progress, 0), 0, 100);
      this._setStat('delivery', String(Math.round(p)), '%', transport.status === 'returning' ? 'RETURN' : 'EN ROUTE', p,
        'UAV-03 → A 区被困点');
    } else {
      this._setStat('delivery', '0', '%', 'STANDBY', 0,
        this.state.disasterActive ? '等待人员发现后派发' : '等待人员发现');
    }

    const report = this.state.report;
    const safety = report && report.safetyRules && typeof report.safetyRules === 'object' ? report.safetyRules : null;
    if (safety) {
      const checked = finiteNumber(safety.checked, NaN);
      const allowed = finiteNumber(safety.allowed, NaN);
      const blocked = finiteNumber(safety.blocked, 0);
      if (Number.isFinite(checked)) {
        const pass = Number.isFinite(allowed) ? allowed : Math.max(0, checked - blocked);
        this._setStat('safety', String(pass), ` / ${checked}`, 'PASSED', checked ? pass / checked * 100 : 0,
          blocked > 0 ? `拦截 ${blocked} 项 · 请复核` : '规则护栏全部通过');
      } else {
        this._setStat('safety', '已校验', '', 'PASSED', 100, '规则护栏已执行');
      }
    } else if (this.state.disasterActive) {
      this._setStat('safety', '实时', '', 'GUARD', 100, '规则护栏实时生效');
    } else {
      this._setStat('safety', '待命', '', 'GUARD', 0, '等待任务校验');
    }
  }

  _setMissionRow(key, title, detail, value, tone, hot = false) {
    const row = this.missionRows.get(key);
    if (!row) return;
    row.classList.toggle('is-hot', hot);
    const strong = row.querySelector('.mission-copy b');
    const small = row.querySelector('.mission-copy small');
    const val = row.querySelector('.mission-value');
    if (strong) strong.textContent = title;
    if (small) { small.textContent = detail; small.title = detail; }
    if (val) {
      val.className = `mission-value${tone ? ` mission-value--${tone}` : ''}`;
      val.textContent = value;
    }
  }

  _renderMission() {
    const active = this.state.disasterActive === true;
    const byId = Object.fromEntries(this.state.nodes.map((node) => [node.nodeId, node]));
    const { person, fire, relay } = this.state.markers;
    const n1 = byId.drone_01;
    const n2 = byId.drone_02;
    const n3 = byId.drone_03;
    const n4 = byId.drone_04;

    if (person) {
      this._setMissionRow('search', 'A 区人员搜索',
        `UAV-01 · 已发现 ${person.peopleCount} 名被困人员 (${person.position.x},${person.position.y})`,
        '已发现', 'amber', true);
    } else if (n1 && !n1.online) {
      this._setMissionRow('search', 'A 区人员搜索', 'UAV-01 · 节点离线', '离线', 'red');
    } else if (active) {
      const p = Math.round(finiteNumber(n1 && n1.progress, 0));
      this._setMissionRow('search', 'A 区人员搜索', `UAV-01 · 搜索中 · 进度 ${p}%`,
        n1 && n1.status === 'completed' ? '待确认' : '搜索中', n1 && n1.status === 'completed' ? 'amber' : 'cyan');
    } else {
      this._setMissionRow('search', 'A 区人员搜索', 'UAV-01 · 等待任务指令', '待搜索', 'idle');
    }

    if (fire) {
      this._setMissionRow('fire', 'C 区火情侦察',
        `UAV-02 · 火情告警 · 危险半径 ${fire.radius} · ${String(fire.severity || '').toUpperCase()}`,
        fire.severity === 'high' ? '高危' : '已发现', 'red');
    } else if (n2 && !n2.online) {
      this._setMissionRow('fire', 'C 区火情侦察', 'UAV-02 · 节点离线', '离线', 'red');
    } else if (active) {
      this._setMissionRow('fire', 'C 区火情侦察',
        `UAV-02 · 侦察中 · 进度 ${Math.round(finiteNumber(n2 && n2.progress, 0))}%`, '侦察中', 'amber');
    } else {
      this._setMissionRow('fire', 'C 区火情侦察', 'UAV-02 · 等待任务指令', '待侦察', 'idle');
    }

    if (relay) {
      this._setMissionRow('relay', 'B 区通信中继',
        `UAV-04 · 覆盖半径 ${relay.radius} · 链路恢复`, '已就绪', 'green');
    } else if (n4 && !n4.online) {
      this._setMissionRow('relay', 'B 区通信中继', 'UAV-04 · 节点离线', '离线', 'red');
    } else if (active) {
      this._setMissionRow('relay', 'B 区通信中继',
        `UAV-04 · 部署中 · 进度 ${Math.round(finiteNumber(n4 && n4.progress, 0))}%`, '部署中', 'amber');
    } else {
      this._setMissionRow('relay', 'B 区通信中继', 'UAV-04 · 等待任务指令', '未部署', 'idle');
    }

    if (!n3 || !n3.online) {
      this._setMissionRow('delivery', 'A 区物资投送', 'UAV-03 · 节点离线', '离线', 'red');
    } else if (n3.status === 'completed') {
      const p = n3.position || { x: 30, y: 45 };
      this._setMissionRow('delivery', 'A 区物资投送', `UAV-03 · 物资已送达 (${p.x},${p.y})`, '已完成', 'green');
    } else if (n3.status === 'executing' || n3.status === 'returning') {
      this._setMissionRow('delivery', 'A 区物资投送',
        `UAV-03 · 飞往被困点 · 进度 ${Math.round(finiteNumber(n3.progress, 0))}%`, '投送中', 'cyan');
    } else {
      this._setMissionRow('delivery', 'A 区物资投送',
        active ? 'UAV-03 · 等待人员发现后自动派发' : 'UAV-03 · 基地待命', '待命', 'idle');
    }

    if (this.missionCountEl) this.missionCountEl.textContent = `${this._phaseCount()} / 5`;
  }

  _renderFleet() {
    const nodes = this.state.nodes;
    const values = {
      total: nodes.length,
      active: this._activeCount(),
      completed: this._completedCount(),
      offline: nodes.filter((node) => node.online !== true).length,
    };
    for (const [key, value] of Object.entries(values)) {
      const stat = this.fleetStats.get(key);
      if (!stat) continue;
      const numEl = stat.querySelector('.fleet-num');
      if (numEl) numEl.textContent = String(value);
      const fill = stat.querySelector('.meter i');
      if (fill) fill.style.setProperty('--w', `${value / Math.max(1, nodes.length) * 100}%`);
    }
  }

  _alertText(entry) {
    let msg = String(entry.message || '').trim().replace(/^\[[^\]]+\]\s*/, '');
    const colon = msg.match(/^([^：:]{2,10})[：:]\s*(.+)$/);
    const prefix = colon ? colon[1] : '';
    let content = colon ? colon[2] : msg;
    const parts = content.split(/[，。；;]/).map((p) => p.trim()).filter(Boolean);
    const title = parts.shift() || content || msg;
    let rest = parts.join('，');
    if (prefix && !/^(UAV|AI)/i.test(prefix)) rest = rest ? `${prefix} · ${rest}` : prefix;
    return { title, rest };
  }

  _alertStyle(entry) {
    const m = entry.message || '';
    if (entry.level === 'danger' || entry.source === 'alert') {
      if (/人员|被困|失联/.test(m)) return { tone: 'amber', icon: 'pin' };
      return { tone: 'danger', icon: 'flame' };
    }
    if (entry.source === 'ai') return { tone: 'cyan', icon: 'spark' };
    if (/中继|通信恢复|链路恢复/.test(m)) return { tone: 'green', icon: 'radio' };
    if (/火情|火灾|火势/.test(m)) return { tone: 'danger', icon: 'flame' };
    if (/人员|被困/.test(m)) return { tone: 'amber', icon: 'pin' };
    if (entry.source === 'system') return { tone: 'amber', icon: 'alert' };
    if (entry.source === 'rule') return { tone: 'cyan', icon: 'command' };
    if (entry.source === 'device') return { tone: 'green', icon: 'drone' };
    return { tone: 'cyan', icon: 'spark' };
  }

  _renderAlerts() {
    if (!this.alertListEl) return;
    const logs = this.state.logs;
    if (this.alertCountEl) this.alertCountEl.textContent = `${this._dangerCount()} 高危`;
    this.alertListEl.replaceChildren();
    if (logs.length === 0) {
      const empty = this.doc.createElement('div');
      empty.className = 'alert-empty';
      empty.innerHTML = '<svg class="icon"><use href="#i-alert"></use></svg><span>暂无事件，等待任务下发…</span>';
      this.alertListEl.appendChild(empty);
      return;
    }
    const sourceLabels = { ai: 'AI 智能体', rule: '规则引擎', device: '设备', system: '系统', alert: '高危' };
    for (const entry of logs.slice(-4).reverse()) {
      const style = this._alertStyle(entry);
      const split = this._alertText(entry);
      const row = this.doc.createElement('div');
      row.className = `alert-row alert-row--${style.tone}`;
      const icon = this.doc.createElement('span');
      icon.className = 'alert-icon';
      icon.innerHTML = `<svg class="icon"><use href="#i-${style.icon}"></use></svg>`;
      const copy = this.doc.createElement('div');
      copy.className = 'alert-copy';
      const title = this.doc.createElement('b');
      title.textContent = split.title;
      const small = this.doc.createElement('small');
      const source = this.doc.createElement('span');
      source.className = 'alert-source';
      source.textContent = `[${sourceLabels[entry.source] || '事件'}]`;
      small.append(source, this.doc.createTextNode(split.rest ? ` ${split.rest}` : ''));
      copy.append(title, small);
      const time = this.doc.createElement('time');
      time.textContent = formatTime(entry.timestamp);
      row.append(icon, copy, time);
      this.alertListEl.appendChild(row);
    }
  }

  _renderRosterSummary() {
    if (this.rosterActiveSummaryEl) this.rosterActiveSummaryEl.textContent = `${this._activeCount()} 执行中`;
    if (this.rosterDoneSummaryEl) this.rosterDoneSummaryEl.textContent = `${this._completedCount()} 已完成`;
  }

  _renderRosterCard(node) {
    const card = this.uavCards.get(node.nodeId);
    if (!card) return;
    const online = node.online === true;
    const progress = clamp(finiteNumber(node.progress, 0), 0, 100);
    const roleText = cleanText(node.displayName, (PRESET_BY_ID.get(node.nodeId) || {}).displayName || '无人机');
    const roleEl = card.querySelector('.uav-head div span');
    if (roleEl) roleEl.textContent = roleText;
    const stateEl = card.querySelector('.uav-state');
    let label = '待命';
    let stateClass = 'uav-state--idle';
    if (!online) { label = '离线'; stateClass = 'uav-state--idle'; }
    else if (node.status === 'completed') { label = '已完成'; stateClass = 'uav-state--done'; }
    else if (node.status === 'executing') { label = node.nodeId === 'drone_03' ? '投送中' : '执行中'; stateClass = 'uav-state--active'; }
    else if (node.status === 'returning') { label = '返航中'; stateClass = 'uav-state--returning'; }
    if (stateEl) { stateEl.className = `uav-state ${stateClass}`; stateEl.textContent = label; }

    card.classList.toggle('is-offline', !online);
    card.classList.toggle('uav-card--done', online && node.status === 'completed');
    card.setAttribute('aria-label', `${nodeShortName(node.nodeId)} ${roleText} ${label} 进度 ${Math.round(progress)}% 电量 ${Math.round(finiteNumber(node.battery, 0))}%`);
    const num = card.querySelector('.uav-progress-num');
    if (num) num.textContent = String(Math.round(progress));
    const task = card.querySelector('.uav-task');
    if (task) task.textContent = node.taskName || (online ? (node.status === 'idle' ? '等待任务' : label) : '节点离线');
    const fill = card.querySelector('.meter i');
    if (fill) fill.style.setProperty('--w', `${progress}%`);
    const batt = card.querySelector('.uav-batt');
    if (batt) batt.textContent = `${Math.round(clamp(finiteNumber(node.battery, 0), 0, 100))}%`;
    const sig = card.querySelector('.uav-sig');
    if (sig) sig.textContent = online ? (SIGNAL_LABELS[node.signalQuality] || '中') : '—';
    const eta = card.querySelector('.uav-eta');
    if (eta) {
      eta.textContent = !online ? 'OFFLINE'
        : node.status === 'executing' ? 'LIVE'
          : node.status === 'completed' ? 'DONE'
            : node.status === 'returning' ? 'RETURN' : 'ONLINE';
    }
  }

  _renderRoster() {
    for (const node of this.state.nodes) this._renderRosterCard(node);
    this._renderRosterSummary();
  }

  _renderReportPanel() {
    const report = this.state.report;
    const active = this.state.disasterActive === true;
    const phases = this._phaseCount();
    const pct = Math.round(phases / 5 * 100);
    if (this.reportGaugeValueEl) this.reportGaugeValueEl.textContent = String(pct);
    if (this.reportGaugeCircleEl) {
      this.reportGaugeCircleEl.style.strokeDashoffset = String(245.04 * (1 - pct / 100));
    }

    const { person, fire, relay } = this.state.markers;
    const transport = this.state.nodes.find((node) => node.nodeId === 'drone_03');
    if (report) {
      if (this.reportHeadlineEl) this.reportHeadlineEl.textContent = '救援闭环已完成';
      if (this.reportSummaryEl) {
        const summary = cleanText(report.summary, '救援评估已生成，可查看完整报告。');
        this.reportSummaryEl.textContent = summary;
      }
    } else if (active) {
      if (person) {
        const delivering = transport && transport.status === 'executing';
        if (this.reportHeadlineEl) this.reportHeadlineEl.textContent = delivering ? '投送闭环进行中' : '投送任务已派发';
        if (this.reportSummaryEl) {
          this.reportSummaryEl.textContent = `UAV-01 已确认 ${person.peopleCount} 名被困人员，UAV-03 ${delivering ? '正接近目标' : '已接收投送任务'}；${relay ? '中继覆盖已恢复' : '中继正在部署'}，${fire ? '火情圈已标注' : '火情正在侦察'}。`;
        }
      } else if (fire || relay) {
        if (this.reportHeadlineEl) this.reportHeadlineEl.textContent = '多机协同进行中';
        if (this.reportSummaryEl) this.reportSummaryEl.textContent = '五机正按搜索、侦察、中继与协调分工执行；火情与链路状态持续汇聚，安全护栏全程在线。';
      } else {
        if (this.reportHeadlineEl) this.reportHeadlineEl.textContent = '协同救援进行中';
        if (this.reportSummaryEl) this.reportSummaryEl.textContent = '五机初始任务已下发，正在等待各节点遥测与事件上报；所有指令均经过安全护栏校验。';
      }
    } else {
      if (this.reportHeadlineEl) this.reportHeadlineEl.textContent = '系统待命就绪';
      if (this.reportSummaryEl) this.reportSummaryEl.textContent = '等待任务指令。输入灾情或使用默认场景，即可生成五机协同方案。';
    }

    const safety = report && report.safetyRules && typeof report.safetyRules === 'object' ? report.safetyRules : null;
    if (this.safetyTagEl) {
      if (safety) {
        const checked = finiteNumber(safety.checked, NaN);
        const allowed = finiteNumber(safety.allowed, NaN);
        this.safetyTagEl.textContent = Number.isFinite(checked)
          ? `安全护栏 ${Number.isFinite(allowed) ? allowed : checked} / ${checked}`
          : '安全护栏 已执行';
      } else {
        this.safetyTagEl.textContent = active ? '安全护栏 实时生效' : '安全护栏 待命';
      }
    }
    if (this.riskTagEl) this.riskTagEl.textContent = `高危事件 ${this._dangerCount()}`;
  }

  _setTrace(key, state, smallText) {
    const el = this.traceSteps.get(key);
    if (!el) return;
    el.classList.remove('is-done', 'is-live');
    if (state) el.classList.add(state === 'live' ? 'is-live' : 'is-done');
    const small = el.querySelector('small');
    if (small) small.textContent = smallText;
  }

  _renderTrace() {
    const report = this.state.report;
    const active = this.state.disasterActive === true;
    if (this.traceBadgeEl) this.traceBadgeEl.textContent = report ? '5 / 5 COMPLETE' : active ? '3 / 3 VALIDATED' : 'WAITING';
    if (!active && !report) {
      this._setTrace('intent', '', '等待任务');
      this._setTrace('safety', '', '等待校验');
      this._setTrace('execute', '', '等待执行');
      return;
    }
    this._setTrace('intent', 'done', this.state.aiMode === 'hybrid' ? 'AI 语义解析' : '3 项任务');
    this._setTrace('safety', 'done', report ? '统计已出具' : '护栏在线');
    if (report) {
      this._setTrace('execute', 'done', `${this._completedCount()} / 5 完成`);
    } else {
      this._setTrace('execute', 'live', `${this._activeCount()} / 5 执行`);
    }
  }

  _renderConsoleHint() {
    if (!this.consoleHintTextEl) return;
    if (this.state.report) {
      this.consoleHintTextEl.textContent = '评估报告已生成 · 可回看本轮协同结果';
    } else if (this.state.disasterActive) {
      this.consoleHintTextEl.innerHTML = this.state.aiMode === 'hybrid'
        ? 'AI 已拆解灾情意图 · 生成 <b>5 机协同方案</b>'
        : '规则引擎已解析灾情 · 生成 <b>5 机协同方案</b>';
    } else {
      this.consoleHintTextEl.textContent = '等待指挥中心下发任务';
    }
  }

  _renderDerived() {
    this._renderHeaderMeta();
    this._renderTelemetry();
    this._renderMission();
    this._renderFleet();
    this._renderAlerts();
    this._renderRoster();
    this._renderReportPanel();
    this._renderTrace();
    this._renderConsoleHint();
  }

  _bindReportDialog() {
    if (this.reportCloseBtn) this.reportCloseBtn.addEventListener('click', () => this.closeReport());
    if (this.reportDismissBtn) this.reportDismissBtn.addEventListener('click', () => this.closeReport());
    if (this.reportModalEl) {
      this.reportModalEl.addEventListener('click', (event) => {
        if (event.target === this.reportModalEl || event.target.closest('[data-action="close-report"]')) {
          this.closeReport();
        }
      });
    }
    this.doc.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.reportModalEl && !this.reportModalEl.hidden) {
        this.closeReport();
      }
    });
  }

  _reportEvents(report) {
    // 最终 M1 报告优先使用 sections["关键节点事件"]（时间 + 来源 + 文本的字符串数组）。
    const sectionEvents = report.sections && typeof report.sections === 'object'
      ? report.sections['关键节点事件']
      : null;
    if (Array.isArray(sectionEvents) && sectionEvents.length > 0) {
      return sectionEvents.map((raw) => {
        if (typeof raw !== 'string') return normalizeReportEvent(raw);
        const text = raw.trim();
        const match = text.match(/^(\d{1,2}:\d{2}:\d{2})\s*(.*)$/s);
        return match ? { time: match[1], text: match[2] } : { time: '', text };
      }).filter((entry) => entry && entry.text);
    }
    if (report.keyEvents.length > 0) return report.keyEvents;
    // 如果后端报告只有总结文本，用当前事件时间线的最近若干条作为可读补充。
    return this.state.logs.slice(-8).map((entry) => ({
      time: formatTime(entry.timestamp),
      text: entry.message,
    }));
  }

  _reportWorkloadRows(report) {
    if (Array.isArray(report.workloads) && report.workloads.length > 0) {
      const rows = [];
      for (const raw of report.workloads) {
        if (!raw || typeof raw !== 'object') {
          if (typeof raw === 'string' || typeof raw === 'number') {
            rows.push({ id: '—', role: '—', task: String(raw), result: '—', measure: '—' });
          }
          continue;
        }
        const id = firstPrimitive(raw.nodeId, raw.id, raw.droneId, raw.node) || '—';
        const preset = PRESET_BY_ID.get(id) || {};
        const role = firstText(raw.displayName, raw.roleName, raw.role, preset.displayName) || '—';
        const task = firstText(raw.taskName, raw.task, raw.description, raw.assignment, raw.contribution) || '—';
        const stateKey = firstText(raw.status, raw.state).toLowerCase();
        const outcomeRaw = firstText(raw.result, raw.outcome, raw.resultMessage, raw.message);
        const result = STATUS_LABELS[outcomeRaw.toLowerCase()]
          || STATUS_LABELS[stateKey] || firstPrimitive(raw.result, raw.outcome, raw.status, raw.message) || '—';
        const progress = finiteNumber(raw.progress, NaN);
        const durationMs = finiteNumber(raw.durationMs ?? raw.elapsedMs, NaN);
        let measure = '';
        if (Number.isFinite(durationMs)) {
          measure = formatDurationMs(durationMs);
          if (Number.isFinite(progress)) measure += ` · ${Math.round(progress)}%`;
        } else if (Number.isFinite(progress)) {
          measure = `${Math.round(progress)}%`;
        } else {
          measure = firstPrimitive(
            raw.workload, raw.work, raw.score, raw.count, raw.tasks, raw.elapsed,
            raw.duration,
          ) || '—';
        }
        rows.push({ id, role, task, result, measure });
      }
      if (rows.length > 0) return rows;
    }
    return this.state.nodes.map((node) => ({
      id: node.nodeId,
      role: roleLabel(node),
      task: node.taskName || '待命',
      result: node.online ? STATUS_LABELS[node.status] || node.status : '离线',
      measure: `${Math.round(node.progress)}%`,
    }));
  }

  _renderReport() {
    const report = this.state.report;
    if (!report || !this.reportBodyEl) return;
    if (this.reportTitleEl) this.reportTitleEl.textContent = report.title || '救援评估报告';
    if (this.reportOriginEl) {
      this.reportOriginEl.textContent = report.aiGenerated === true
        ? 'AI 智能体生成'
        : describeGenerator(report.generatedBy);
    }
    this.reportBodyEl.replaceChildren();
    const fragment = this.doc.createDocumentFragment();

    if (report.summary) {
      const summary = this.doc.createElement('p');
      summary.className = 'report-summary';
      summary.textContent = report.summary;
      fragment.appendChild(summary);
    }

    const meta = this.doc.createElement('div');
    meta.className = 'report-meta';
    const metaItems = [`任务轮次 ${this.state.missionId}`];
    if (firstText(report.durationText)) metaItems.push(`总耗时 ${report.durationText}`);
    else if (Number.isFinite(finiteNumber(report.durationMs, NaN))) metaItems.push(`总耗时 ${formatDurationMs(report.durationMs)}`);
    if (report.generatedAt) metaItems.push(`生成时间 ${formatDateTime(report.generatedAt)}`);
    if (report.mode) metaItems.push(report.aiGenerated === true ? `生成模式 AI 增强（${report.mode}）` : `生成模式 规则模板（${report.mode}）`);
    if (report.model) metaItems.push(`模型 ${report.model}`);
    if (report.deliveryCompleted === true) metaItems.push('物资投送已完成');
    metaItems.push('仅用于协同应急仿真');
    for (const text of metaItems) {
      const chip = this.doc.createElement('span');
      chip.className = 'report-meta__item';
      chip.textContent = text;
      meta.appendChild(chip);
    }
    fragment.appendChild(meta);

    const sections = report.sections && typeof report.sections === 'object' && !Array.isArray(report.sections)
      ? report.sections
      : {};
    const addNarrativeSection = (title, text) => {
      const content = typeof text === 'string' ? text.trim() : '';
      if (!content) return;
      const section = this.doc.createElement('section');
      section.className = 'report-section';
      const heading = this.doc.createElement('h3');
      heading.textContent = title;
      const prose = this.doc.createElement('p');
      prose.className = 'report-prose';
      prose.textContent = content;
      section.append(heading, prose);
      fragment.appendChild(section);
    };
    addNarrativeSection('灾情概述', sections['灾情概述'] || report.disasterOverview);
    addNarrativeSection('五机协同耗时', sections['五机协同耗时'] || report.fiveDroneDuration);

    const events = this._reportEvents(report);
    if (events.length > 0 || sections['关键节点事件'] !== undefined || report.keyNodeEvents !== undefined) {
      const eventSection = this.doc.createElement('section');
      eventSection.className = 'report-section';
      const eventHeading = this.doc.createElement('h3');
      eventHeading.textContent = '关键节点事件';
      eventSection.appendChild(eventHeading);
      if (events.length > 0) {
        const list = this.doc.createElement('ol');
        list.className = 'report-timeline';
        for (const entry of events) {
          const li = this.doc.createElement('li');
          li.className = 'report-event';
          const time = this.doc.createElement('span');
          time.className = 'report-event__time';
          time.textContent = entry.time || '—';
          const pin = this.doc.createElement('span');
          pin.className = 'report-event__pin';
          pin.setAttribute('aria-hidden', 'true');
          const text = this.doc.createElement('span');
          text.className = 'report-event__text';
          text.textContent = entry.text;
          li.append(time, pin, text);
          list.appendChild(li);
        }
        eventSection.appendChild(list);
      } else {
        const empty = this.doc.createElement('p');
        empty.className = 'report-empty-note';
        empty.textContent = '本轮没有可展示的关键事件。';
        eventSection.appendChild(empty);
      }
      fragment.appendChild(eventSection);
    }

    const safetyText = sections['安全规则执行情况'] || report.safetyRuleExecution;
    const safetyRules = report.safetyRules && typeof report.safetyRules === 'object' ? report.safetyRules : null;
    if (typeof safetyText === 'string' && safetyText.trim()) {
      addNarrativeSection('安全规则执行情况', safetyText);
    } else if (safetyRules) {
      const section = this.doc.createElement('section');
      section.className = 'report-section';
      const heading = this.doc.createElement('h3');
      heading.textContent = '安全规则执行情况';
      section.appendChild(heading);
      fragment.appendChild(section);
    }
    if (safetyRules) {
      const statsRow = this.doc.createElement('div');
      statsRow.className = 'report-safety-stats';
      const stats = [];
      const checked = finiteNumber(safetyRules.checked, NaN);
      const allowed = finiteNumber(safetyRules.allowed, NaN);
      const blocked = finiteNumber(safetyRules.blocked, NaN);
      if (Number.isFinite(checked)) stats.push(['安全检查', `${checked} 项`, 'info']);
      if (Number.isFinite(allowed)) stats.push(['放行', `${allowed} 项`, 'ok']);
      if (Number.isFinite(blocked)) stats.push(['拦截', `${blocked} 项`, blocked > 0 ? 'danger' : 'ok']);
      if (Number.isFinite(finiteNumber(safetyRules.batteryThreshold, NaN))) stats.push(['电量阈值', `≥ ${safetyRules.batteryThreshold}%`, 'info']);
      if (Array.isArray(safetyRules.coordinateRange) && safetyRules.coordinateRange.length === 2) stats.push(['坐标范围', `${safetyRules.coordinateRange[0]}–${safetyRules.coordinateRange[1]}`, 'info']);
      if (safetyRules.duplicateDeliveryGuard === true) stats.push(['重复投送护栏', '已启用', 'ok']);
      if (safetyRules.enforced === true) stats.push(['安全规则约束', '已执行', 'ok']);
      for (const [label, value, tone] of stats) {
        const chip = this.doc.createElement('span');
        chip.className = `report-stat report-stat--${tone}`;
        const labelEl = this.doc.createElement('span');
        labelEl.className = 'report-stat__label';
        labelEl.textContent = label;
        const valueEl = this.doc.createElement('strong');
        valueEl.className = 'report-stat__value';
        valueEl.textContent = value;
        chip.append(labelEl, valueEl);
        statsRow.appendChild(chip);
      }
      if (statsRow.children.length > 0) {
        const safetySection = fragment.querySelectorAll('.report-section');
        const last = safetySection[safetySection.length - 1];
        if (last) last.appendChild(statsRow);
      }
    }

    const workSection = this.doc.createElement('section');
    workSection.className = 'report-section';
    const workHeading = this.doc.createElement('h3');
    workHeading.textContent = '五机任务与工作量';
    workSection.appendChild(workHeading);
    const wrap = this.doc.createElement('div');
    wrap.className = 'report-table-wrap';
    const table = this.doc.createElement('table');
    table.className = 'report-table';
    const thead = this.doc.createElement('thead');
    const headRow = this.doc.createElement('tr');
    for (const title of ['无人机', '角色', '任务', '结果', '协同耗时 / 工作量']) {
      const th = this.doc.createElement('th');
      th.textContent = title;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = this.doc.createElement('tbody');
    for (const row of this._reportWorkloadRows(report)) {
      const tr = this.doc.createElement('tr');
      const idCell = this.doc.createElement('td');
      idCell.className = 'cell-mono';
      idCell.textContent = /^\d{2}$/.test(String(row.id).slice(-2)) ? nodeShortName(row.id) : String(row.id);
      const roleCell = this.doc.createElement('td');
      roleCell.textContent = row.role;
      const taskCell = this.doc.createElement('td');
      taskCell.textContent = row.task;
      const resultCell = this.doc.createElement('td');
      resultCell.className = 'cell-state';
      resultCell.textContent = row.result;
      const measureCell = this.doc.createElement('td');
      measureCell.className = 'cell-mono';
      measureCell.textContent = row.measure;
      tr.append(idCell, roleCell, taskCell, resultCell, measureCell);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    workSection.appendChild(wrap);
    fragment.appendChild(workSection);
    this.reportBodyEl.appendChild(fragment);
    this.reportBodyEl.scrollTop = 0;
  }
}
