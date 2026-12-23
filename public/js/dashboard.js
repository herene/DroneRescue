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
    this.nodeCards = new Map();
    this.logIds = new Set();
    this.reportReturnFocus = null;
    this.clockTimer = null;

    this.nodeCardsRoot = doc.getElementById('nodeCards');
    this.missionIdEl = doc.getElementById('missionId');
    this.aiBadgeEl = doc.getElementById('aiModeBadge');
    this.aiModeTextEl = doc.getElementById('aiModeText');
    this.clockEl = doc.getElementById('clock');
    this.connectionPillEl = doc.getElementById('connectionPill');
    this.connectionTextEl = doc.getElementById('connectionText');
    this.onlineCountEl = doc.getElementById('onlineCount');
    this.disasterFlagEl = doc.getElementById('disasterFlag');
    this.metricsGridEl = doc.getElementById('metricsGrid');
    this.logListEl = doc.getElementById('logList');
    this.logEmptyEl = doc.getElementById('logEmpty');
    this.reportModalEl = doc.getElementById('reportModal');
    this.reportBodyEl = doc.getElementById('reportBody');
    this.reportOriginEl = doc.getElementById('reportOrigin');
    this.reportTitleEl = doc.getElementById('reportTitle');
    this.reportCloseBtn = doc.getElementById('reportCloseBtn');
    this.reportDismissBtn = doc.getElementById('reportDismissBtn');
    this.reportDialogEl = this.reportModalEl ? this.reportModalEl.querySelector('.report-dialog') : null;
    this.toastRegionEl = doc.getElementById('toastRegion');
    this.reportBtnEl = doc.getElementById('reportBtn');

    this._buildFleetCards();
    this._bindReportDialog();
  }

  /** 启动顶部实时时钟。 */
  startClock() {
    if (this.clockTimer) clearInterval(this.clockTimer);
    const tick = () => {
      if (this.clockEl) this.clockEl.textContent = formatTime(Date.now());
    };
    tick();
    this.clockTimer = setInterval(tick, 1000);
  }

  /** 全量快照：替换 state 并重绘全部前端区域。 */
  applySnapshot(rawSnapshot) {
    this.state = normalizeSnapshot(rawSnapshot);
    this.logIds = new Set(this.state.logs.map((entry) => entry.id));
    this.renderAll();
  }

  /** 更新一个已规范化的完整节点对象。 */
  updateNode(node) {
    const index = this.state.nodes.findIndex((entry) => entry.nodeId === node.nodeId);
    if (index < 0) return;
    this.state.nodes[index] = node;
    this._renderNodeCard(node);
    this._renderOnlineCount();
    this._renderMetrics();
  }

  /** 用最新的三类 markers 替换状态并刷新进展指标。 */
  applyMarkers(markers) {
    this.state.markers = normalizeMarkers(markers);
    this._renderMetrics();
  }

  /**
   * 应用 node_update 顶层始终携带的上下文。
   * M1 最终实现每条 node_update 都有 missionId / aiMode / disasterActive。
   */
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
      this._renderMetrics();
    }
  }

  /** 追加事件日志；相同 id 自动去重。返回是否有新增。 */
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
    if (changed) this._renderLogs();
    return changed;
  }

  /** 整体重绘（不重建地图）。 */
  renderAll() {
    this._renderHeaderMeta();
    this._renderNodes();
    this._renderOnlineCount();
    this._renderMetrics();
    this._renderLogs();
  }

  /** 由 WebSocket 连接层调用。 */
  setConnection(status, detail = '') {
    this.connectionStatus = status;
    if (!this.connectionPillEl) return;
    this.connectionPillEl.classList.remove('is-connected', 'is-connecting', 'is-reconnecting', 'is-closed');
    this.connectionPillEl.classList.add(`is-${status}`);
    this.connectionPillEl.title = detail || '';
    const label = status === 'connected'
      ? '已连接'
      : status === 'reconnecting'
        ? '重连中…'
        : status === 'closed'
          ? '已断开'
          : '连接中…';
    if (this.connectionTextEl) this.connectionTextEl.textContent = label;
    if (this.connectionPillEl.hasAttribute('aria-label')) {
      this.connectionPillEl.setAttribute('aria-label', detail || label);
    }
  }

  /** 在右上角弹一条短提示，不阻塞鼠标操作。 */
  showToast(message, tone = 'info') {
    if (!this.toastRegionEl) return;
    while (this.toastRegionEl.children.length >= 3) {
      this.toastRegionEl.firstElementChild.remove();
    }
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

  /* ───────────────────────────── 内部：节点卡 ───────────────────────────── */

  _buildFleetCards() {
    if (!this.nodeCardsRoot) return;
    this.nodeCardsRoot.replaceChildren();
    for (const preset of NODE_PRESETS) {
      const article = this.doc.createElement('article');
      article.className = 'node-card is-offline';
      article.setAttribute('data-node', preset.nodeId);
      article.innerHTML = [
        '<div class="node-head">',
        '  <span class="node-beacon" aria-hidden="true"></span>',
        '  <div class="node-title"><span class="node-id"></span><span class="node-role"></span></div>',
        '  <span class="status-pill">离线</span>',
        '</div>',
        '<div class="node-task">等待连接</div>',
        '<div class="node-meter">',
        '  <span>进度</span>',
        '  <div class="bar-track"><i class="bar-track__fill"></i></div>',
        '  <span class="node-meter__value">0%</span>',
        '</div>',
        '<div class="node-foot">',
        '  <span class="node-battery">',
        '    <span class="battery-glyph" aria-hidden="true"><i class="battery-glyph__level"></i></span>',
        '    <span>电量 <b class="battery-value">100%</b></span>',
        '  </span>',
        '  <span class="node-signal">',
        '    <span class="signal-bars" data-level="2" aria-hidden="true"><i></i><i></i><i></i></span>',
        '    <span class="signal-text">信号 中</span>',
        '  </span>',
        '</div>',
      ].join('');
      this.nodeCardsRoot.appendChild(article);
      this.nodeCards.set(preset.nodeId, {
        card: article,
        nodeId: article.querySelector('.node-id'),
        role: article.querySelector('.node-role'),
        status: article.querySelector('.status-pill'),
        task: article.querySelector('.node-task'),
        progressFill: article.querySelector('.bar-track__fill'),
        progressValue: article.querySelector('.node-meter__value'),
        batteryBox: article.querySelector('.node-battery'),
        batteryGlyph: article.querySelector('.battery-glyph'),
        batteryValue: article.querySelector('.battery-value'),
        signalBox: article.querySelector('.node-signal'),
        signalBars: article.querySelector('.signal-bars'),
        signalText: article.querySelector('.signal-text'),
      });
    }
  }

  _renderNodes() {
    for (const node of this.state.nodes) this._renderNodeCard(node);
  }

  _renderNodeCard(node) {
    const refs = this.nodeCards.get(node.nodeId);
    if (!refs) return;
    const online = node.online === true;
    const status = online ? node.status : 'offline';
    const classes = ['node-card'];
    if (!online) classes.push('is-offline');
    else classes.push('is-online', `is-${node.status}`);
    refs.card.className = classes.join(' ');
    refs.card.setAttribute('data-status', status);

    refs.nodeId.textContent = nodeShortName(node.nodeId);
    refs.role.textContent = roleLabel(node);
    refs.card.title = `${roleLabel(node)} · ${online ? STATUS_LABELS[node.status] || node.status : '离线'}`;
    refs.status.textContent = online ? STATUS_LABELS[node.status] || node.status : '离线';
    const taskText = node.taskName || (online ? '待命 · 等待任务下发' : '节点离线 · 等待重连');
    refs.task.textContent = taskText;
    refs.task.title = taskText;

    const progress = clamp(finiteNumber(node.progress, 0), 0, 100);
    refs.progressFill.style.width = `${progress}%`;
    refs.progressValue.textContent = `${Math.round(progress)}%`;
    refs.card.setAttribute('aria-label', `${nodeShortName(node.nodeId)} ${roleLabel(node)} ${refs.status.textContent} 进度${Math.round(progress)}% 电量${Math.round(node.battery)}%`);

    const battery = clamp(finiteNumber(node.battery, 0), 0, 100);
    const low = battery < 30;
    refs.batteryBox.classList.toggle('is-low', low);
    refs.batteryGlyph.style.setProperty('--battery', `${battery}%`);
    refs.batteryGlyph.setAttribute('aria-label', `电量 ${Math.round(battery)}%`);
    refs.batteryValue.textContent = `${Math.round(battery)}%`;

    const quality = Object.prototype.hasOwnProperty.call(SIGNAL_LABELS, node.signalQuality)
      ? node.signalQuality
      : 'normal';
    refs.signalBars.setAttribute('data-level', String(SIGNAL_LEVEL[quality]));
    refs.signalText.textContent = `信号 ${SIGNAL_LABELS[quality]}`;
    refs.signalBox.classList.toggle('is-weak', quality === 'weak');
  }

  _renderOnlineCount() {
    if (this.onlineCountEl) {
      const online = this.state.nodes.filter((node) => node.online === true).length;
      this.onlineCountEl.textContent = `${online} / 5`;
    }
  }

  /* ───────────────────────────── 内部：头部、指标 ───────────────────────────── */

  _renderHeaderMeta() {
    if (this.missionIdEl) {
      this.missionIdEl.textContent = this.state.missionId || 'mission_idle';
      this.missionIdEl.title = this.state.missionId || '';
    }
    if (this.aiBadgeEl && this.aiModeTextEl) {
      const online = isAiMode(this.state.aiMode);
      this.aiBadgeEl.classList.toggle('is-ai', online);
      this.aiBadgeEl.classList.toggle('is-rule', !online);
      this.aiModeTextEl.textContent = online ? 'AI 智能体在线' : '离线规则护栏';
      this.aiBadgeEl.title = `当前决策模式：${this.state.aiMode || 'rule_fallback'}；无 Key / 超时 3 秒时自动降级为本地规则与模板。`;
    }
    if (this.disasterFlagEl) {
      this.disasterFlagEl.textContent = this.state.report
        ? '救援完成'
        : this.state.disasterActive
          ? '救援进行中'
          : '未触发';
    }
  }

  _renderMetrics() {
    if (!this.metricsGridEl) return;
    const active = this.state.disasterActive === true;
    const { person, fire, relay } = this.state.markers;
    const transport = this.state.nodes.find((node) => node.nodeId === 'drone_03');
    const stateTransport = transport && transport.online ? transport.status : 'offline';

    const setTile = (key, value, detail, tone = 'idle') => {
      const tile = this.metricsGridEl.querySelector(`[data-metric="${key}"]`);
      if (!tile) return;
      const valueEl = tile.querySelector('.metric-tile__value');
      const detailEl = tile.querySelector('.metric-tile__detail');
      if (valueEl) valueEl.textContent = value;
      if (detailEl) detailEl.textContent = detail;
      if (tone === 'idle') delete tile.dataset.tone;
      else tile.dataset.tone = tone;
    };

    if (person) {
      setTile('person', '已发现',
        `A 区 · (${person.position.x}, ${person.position.y}) · ${person.peopleCount} 人`,
        'warn');
    } else {
      setTile('person', active ? '搜索中' : '待搜索',
        active ? 'UAV-01 正在搜索 A 区' : '等待灾情指令',
        active ? 'active' : 'idle');
    }

    if (relay) {
      setTile('relay', '已恢复', `B 区 · 覆盖半径 ${relay.radius}`, 'success');
    } else {
      setTile('relay', active ? '部署中' : '未建立',
        active ? 'UAV-04 正在前往 B 区' : '通信盲区',
        active ? 'warn' : 'idle');
    }

    if (fire) {
      setTile('fire', fire.severity === 'high' ? '高危火情' : '已发现火情',
        `C 区 · 危险半径 ${fire.radius}`, 'danger');
    } else {
      setTile('fire', active ? '侦察中' : '未发现',
        active ? 'UAV-02 正在侦察 C 区' : '等待侦察',
        active ? 'active' : 'idle');
    }

    if (stateTransport === 'completed') {
      setTile('delivery', '已完成', '急救与饮水物资已投送', 'success');
    } else if (stateTransport === 'executing') {
      setTile('delivery', '投送中',
        `UAV-03 · 飞行进度 ${Math.round(transport.progress)}%`, 'warn');
    } else if (stateTransport === 'returning') {
      setTile('delivery', '返航中', `UAV-03 · 进度 ${Math.round(transport.progress)}%`, 'warn');
    } else if (stateTransport === 'offline') {
      setTile('delivery', '节点离线', 'UAV-03 · 等待重连', 'danger');
    } else {
      setTile('delivery', '待命', 'UAV-03 · 基地待命', 'idle');
    }
  }

  /* ───────────────────────────── 内部：事件日志 ───────────────────────────── */

  _renderLogs() {
    if (!this.logListEl) return;
    const logs = this.state.logs;
    this.logListEl.replaceChildren();
    const fragment = this.doc.createDocumentFragment();
    for (const entry of logs) {
      // 实际 M1 日志：source 指明产生者，level=danger 单独表示高危。
      // 高危优先显示红色 [高危] 徽标；其余保留 [AI]/[规则]/[设备]/[系统]。
      const badge = entry.source === 'alert' || entry.level === 'danger' ? 'alert' : entry.source;
      const levelClass = badge === 'alert'
        ? ' is-alert'
        : entry.level === 'warning'
          ? ' is-warning'
          : '';
      const li = this.doc.createElement('li');
      li.className = `log-item${levelClass}`;
      li.dataset.level = entry.level || 'info';
      if (entry.source) li.dataset.source = entry.source;
      const time = this.doc.createElement('time');
      time.className = 'log-time';
      time.dateTime = new Date(entry.timestamp).toISOString();
      time.textContent = formatTime(entry.timestamp);
      const source = this.doc.createElement('span');
      source.className = `log-source log-source--${badge}`;
      source.textContent = SOURCE_LABELS[badge] || '[规则]';
      const message = this.doc.createElement('span');
      message.className = 'log-message';
      message.textContent = entry.message;
      li.append(time, source, message);
      fragment.appendChild(li);
    }
    this.logListEl.appendChild(fragment);
    if (this.logEmptyEl) this.logEmptyEl.hidden = logs.length > 0;
    this.logListEl.hidden = logs.length === 0;
    if (logs.length > 0) {
      this.logListEl.scrollTop = this.logListEl.scrollHeight;
    }
  }

  /* ───────────────────────────── 内部：救援报告 ───────────────────────────── */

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
