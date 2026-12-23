/**
 * M2 V5 · 航线专注模式的可交互 HUD。
 * 只读 ui.state / Rescue3D debug，不修改 M1 数据；所有读数来自真实消息或明确标注的派生量。
 * 原 V3/V4 面板 DOM 与绑定不删除：任务指令/告警在抽屉中打开现有面板，“总览面板”回完整 Bento。
 */
const ROLE = {
  drone_01: { name: '人员搜索', type: '四旋翼', color: '#65e2f2', fixed: false },
  drone_02: { name: '火情侦察', type: '四旋翼', color: '#ffb45c', fixed: false },
  drone_03: { name: '物资运输', type: '四旋翼', color: '#ffd36b', fixed: false },
  drone_04: { name: '通信中继', type: '固定翼', color: '#5cf0ce', fixed: true },
  drone_05: { name: '综合协调', type: '固定翼', color: '#b8adff', fixed: true },
};
const STATUS = { idle: '待命', executing: '执行中', completed: '已完成', returning: '返航中' };
const SIGNAL = { strong: '强', normal: '中', weak: '弱' };
const STAGES = [
  { key: 'launch', label: '起飞升空', sub: 'LAUNCH' },
  { key: 'fire', label: '火情确认', sub: 'FIRE · C区' },
  { key: 'person', label: '发现 SOS', sub: 'A区 · 1人' },
  { key: 'relay', label: '中继上线', sub: 'RELAY · B区' },
  { key: 'deliver', label: '物资投送', sub: 'DELIVERY' },
  { key: 'report', label: '任务评估', sub: 'AFTER ACTION' },
];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
function icon(id) { return `<svg aria-hidden="true"><use href="#${id}"></use></svg>`; }

export class V5Ui {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.root = document.getElementById('v5Ui');
    this.list = document.getElementById('v5FlightList');
    this.selected = 'drone_02';
    this.state = null;
    this.layers = { tracks: true, risk: true, relay: true };
    this._bind();
  }
  _bind() {
    this.list?.addEventListener('click', (event) => {
      const action = event.target.closest('[data-v5-action]');
      if (action) {
        event.stopPropagation();
        if (action.dataset.v5Action === 'follow') this.handlers.onFollow?.();
        if (action.dataset.v5Action === 'focus') this.handlers.onFocusRoute?.();
        return;
      }
      const row = event.target.closest('[data-v5-node]');
      if (row) this.handlers.onSelect?.(row.dataset.v5Node);
    });
    document.getElementById('v5CommandBtn')?.addEventListener('click', () => this.handlers.onCommand?.());
    document.getElementById('v5OverviewBtn')?.addEventListener('click', () => this.handlers.onOverview?.());
    document.getElementById('v5AlertToast')?.addEventListener('click', () => this.handlers.onAlerts?.());
    document.getElementById('v5PanoramaBtn')?.addEventListener('click', () => this.handlers.onPanorama?.());
    document.getElementById('v5FollowBtn')?.addEventListener('click', () => this.handlers.onFollow?.());
    document.getElementById('v5ZoomOutBtn')?.addEventListener('click', () => this.handlers.onZoom?.(1.22));
    document.getElementById('v5ZoomInBtn')?.addEventListener('click', () => this.handlers.onZoom?.(0.82));
    for (const button of document.querySelectorAll('[data-v5-layer]')) {
      button.addEventListener('click', () => {
        const name = button.dataset.v5Layer;
        if (!Object.prototype.hasOwnProperty.call(this.layers, name)) return;
        this.layers[name] = !this.layers[name];
        button.classList.toggle('is-on', this.layers[name]);
        button.classList.toggle('off', !this.layers[name]);
        button.setAttribute('aria-pressed', String(this.layers[name]));
        this.handlers.onLayer?.(name, this.layers[name]);
      });
    }
  }
  select(id) { if (ROLE[id] && this.selected !== id) { this.selected = id; if (this.state) this.render(this.state, this.lastDebug); } }
  /** 用真实 state + Rescue3D 的派生读数刷新整个 HUD。 */
  update(state, debug = null) { if (!state) return; this.state = state; this.lastDebug = debug; this.render(state, debug); }
  setActiveCamera(mode) {
    document.getElementById('v5PanoramaBtn')?.classList.toggle('is-active', mode === 'overview');
    document.getElementById('v5FollowBtn')?.classList.toggle('is-active', mode === 'follow');
  }
  _stageInfo(state) {
    const m = state.markers || {};
    const nodes = state.nodes || [];
    const n03 = nodes.find((n) => n.nodeId === 'drone_03');
    const complete = Boolean(state.report);
    if (!state.disasterActive) return { active: false, current: -1, done: [], label: '待命 · 等待任务', index: '-- / 06' };
    const launched = Boolean(m.fire || m.person || m.relay || complete || nodes.some((n) => n.status === 'executing' ? (Number(n.progress) || 0) > 0 : n.status === 'completed'));
    const done = [
      launched,
      Boolean(m.fire),
      Boolean(m.person),
      Boolean(m.relay),
      complete || n03?.status === 'completed',
      complete,
    ];
    let current = done.findIndex((v) => !v);
    if (current < 0) return { active: true, current: -1, done, label: '救援闭环完成', index: '06 / 06', allDone: true };
    return { active: true, current, done, label: STAGES[current].label, index: `${String(current + 1).padStart(2, '0')} / 06` };
  }
  render(state, debug) {
    if (!this.root) return;
    const nodes = state.nodes || [];
    const markers = state.markers || {};
    const online = nodes.filter((n) => n.online).length;
    const allStrong = nodes.length > 0 && nodes.every((n) => n.online && n.signalQuality === 'strong');
    const onlineEl = document.getElementById('v5Online');
    if (onlineEl) onlineEl.innerHTML = `<i></i>${online} / 5 在线`;
    const sig = document.getElementById('v5SignalText');
    if (sig) sig.textContent = online < 5 ? `${online}/5 在线 · 部分失联` : allStrong ? '全队强信号' : '链路组网中';
    const mode = document.getElementById('v5ModeLabel');
    if (mode) mode.textContent = !state.disasterActive ? '待命 · 等待任务' : /rule|fallback/.test(String(state.aiMode || '')) ? '规则护栏 · 人工确认' : 'AI协同 · 人工护栏';
    // Mission brief: status tags only light from real markers; gauge comes from the existing dashboard summary.
    for (const tag of this.root.querySelectorAll('[data-v5-marker]')) tag.classList.toggle('is-on', Boolean(markers[tag.dataset.v5Marker]));
    const rawGauge = document.getElementById('gaugeValue')?.textContent || '0';
    const gauge = clamp(Number.parseFloat(rawGauge.replace(/[^\d.]/g, '')) || 0, 0, 100);
    const bar = document.getElementById('v5GaugeBar'); if (bar) bar.style.width = `${gauge}%`;
    const gv = document.getElementById('v5GaugeText'); if (gv) gv.textContent = String(Math.round(gauge));
    const stage = this._stageInfo(state);
    const phaseName = document.getElementById('v5PhaseName'); if (phaseName) phaseName.textContent = stage.label;
    const phaseIndex = document.getElementById('v5PhaseIndex'); if (phaseIndex) phaseIndex.textContent = stage.index;
    const briefPhase = document.getElementById('v5BriefPhase'); if (briefPhase) briefPhase.textContent = !stage.active ? '阶段 · 待命' : stage.allDone ? '阶段 · 闭环完成' : `阶段 · ${STAGES[Math.max(0, stage.current)]?.label || '物资投送'}`;
    const stepsTrack = document.getElementById('v5Steps');
    if (stepsTrack) stepsTrack.style.setProperty('--v5-progress', String(stage.active ? (stage.allDone ? 1 : Math.max(0, stage.current) / (STAGES.length - 1)) : 0));
    for (const step of this.root.querySelectorAll('[data-v5-stage]')) {
      const i = Number(step.dataset.v5Stage);
      const done = stage.active && (stage.allDone || i < stage.current);
      const current = stage.active && !stage.allDone && i === stage.current;
      step.classList.toggle('done', done); step.classList.toggle('current', current);
      const node = step.querySelector('.node');
      if (node) node.innerHTML = done ? icon('v5-check') : current ? icon('v5-target') : '';
    }
    this._renderRail(state, debug);
    this._renderAlert(state, markers);
    this._updateTagText(state, debug);
    if (debug) this.setActiveCamera(debug.cameraMode);
  }
  _nodeLabel(node) {
    const role = ROLE[node.nodeId] || {};
    if (node.status === 'executing' && node.nodeId === 'drone_03' && (node.progress || 0) <= 0) return '待投送';
    if (node.status === 'completed' && node.nodeId === 'drone_04') return '已完成';
    return STATUS[node.status] || node.status;
  }
  _renderRail(state, debug) {
    if (!this.list) return;
    const nodes = state.nodes || [];
    const dm = debug?.nodes || {};
    const parts = nodes.map((node) => {
      const id = node.nodeId, role = ROLE[id] || { name: node.role || '', type: '', color: '#65e2f2' };
      const d = dm[id] || {};
      const online = node.online === true;
      const statusText = online ? this._nodeLabel(node) : '离线';
      const progress = clamp(Number(node.progress) || 0, 0, 100);
      const battery = Math.round(Number(node.battery) || 0);
      const agl = Math.max(0, Math.round(Number(d.agl) || 0));
      const tracks = Number(d.trackPoints) || 0;
      const sig = SIGNAL[node.signalQuality] || '—';
      const selected = id === this.selected;
      const glyph = role.type === '固定翼' ? 'v5-ico-fixed' : 'v5-ico-quad';
      const stateClass = !online ? 'idle' : node.status === 'completed' ? 'done' : node.status === 'idle' || (id === 'drone_03' && progress === 0) ? 'idle' : '';
      let detail = '';
      if (selected) {
        let extra = '';
        const m = state.markers || {};
        if (id === 'drone_02' && m.fire) extra = `<span class="task-risk">${esc(String(m.fire.severity || 'high').toUpperCase())} · r=${esc(m.fire.radius ?? 14)}</span>`;
        else if (id === 'drone_01' && m.person) extra = `<span class="task-risk" style="color:#ffe0a0;border-color:rgba(255,203,108,.36);background:rgba(150,105,35,.22)">SOS · 置信度 ${Math.round((Number(m.person.confidence) || 0) * 100)}%</span>`;
        else if (id === 'drone_04' && m.relay) extra = `<span class="task-risk" style="color:#9df5df;border-color:rgba(92,240,206,.35);background:rgba(28,135,115,.24)">RELAY · r=${esc(m.relay.radius ?? 18)}</span>`;
        else if (id === 'drone_03' && m.person) extra = `<span class="task-risk" style="color:#ffe0a0;border-color:rgba(255,203,108,.36);background:rgba(150,105,35,.22)">投送给 ${esc(m.person.peopleCount ?? 1)} 人</span>`;
        detail = `<div class="detail">
          <div class="task-line"><i></i><span>当前任务&nbsp;<b>${esc(node.taskName || (online ? STATUS[node.status] : '离线等待重连'))}</b></span>${extra}</div>
          <div class="detail-grid">
            <div class="metric hl"><label>离地高度</label><strong>${online ? `≈${agl}<small>m</small>` : '—'}</strong><span class="sub">SIM 派生</span></div>
            <div class="metric"><label>电量</label><strong>${battery}<small>%</small></strong><span class="sub">${online ? '遥测回传' : '离线'}</span></div>
            <div class="metric"><label>链路</label><strong style="font-family:var(--sans);font-size:17px;line-height:18px">${online ? sig : '—'}</strong><span class="sub">${node.signalQuality === 'strong' ? '强信号' : online ? '遥测链路' : '离线'}</span></div>
            <div class="metric"><label>轨迹</label><strong>${tracks}<small>点</small></strong><span class="sub">收到位置</span></div>
          </div>
          <div class="detail-actions"><button class="mini-btn primary" type="button" data-v5-action="follow">${icon('v5-target')}跟随此机</button><button class="mini-btn" type="button" data-v5-action="focus">${icon('v5-eye')}聚焦航线</button><span class="source">TELEMETRY · SIM</span></div>
        </div>`;
      }
      return `<article class="flight-row${selected ? ' selected' : ''}" data-v5-node="${id}" style="--role:${role.color};--p:${progress}%" tabindex="0" role="button" aria-expanded="${selected}" aria-label="${id} ${esc(role.name)} ${esc(statusText)} ${progress}%">
        <div class="row-main">
          <div class="row-top"><span class="role-ico">${icon(glyph)}</span><span class="callsign">UAV-${id.slice(-2)}</span><span class="role">${esc(role.name)}</span>${selected ? '<span class="picked">已选中</span>' : `<span class="airframe">${role.type}</span>`}<span class="state ${stateClass}">${esc(statusText)} ${progress}%</span><span class="chev">${icon('v5-chev')}</span></div>
          <div class="row-line"><div class="mini-bar"><i></i></div><span class="row-meta">${online ? `<b>${node.status === 'idle' ? '基地' : `≈${agl}m`}</b> ${node.status === 'idle' ? 'AGL' : 'AGL'} · ${tracks}轨迹点 · ${battery}%` : `<b>离线</b> · 保持最后可信位置 · ${tracks}轨迹点`}</span></div>
        </div>${detail}
      </article>`;
    });
    this.list.innerHTML = parts.join('');
    this.list.querySelectorAll('.flight-row').forEach((row) => row.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target === row) { e.preventDefault(); this.handlers.onSelect?.(row.dataset.v5Node); }
    }));
  }
  _renderAlert(state, markers) {
    const el = document.getElementById('v5AlertToast');
    if (!el) return;
    let title = '系统待命 · 暂无告警', sub = '任务下发后，关键告警显示在这里', tag = '', cls = 'is-idle', kicker = 'SYSTEM READY · 系统待命';
    if (markers.fire) {
      title = 'C 区火情已确认'; tag = String(markers.fire.severity || 'high').toUpperCase();
      sub = `危险半径 <b>r = ${esc(markers.fire.radius ?? 14)}</b> · 火情已标定 · 注意避让`;
      cls = ''; kicker = 'CRITICAL ALERT · 关键告警';
    } else if (markers.person) {
      title = 'A 区发现被困人员'; tag = 'SOS';
      sub = `人数 <b>${esc(markers.person.peopleCount ?? 1)}</b> · 置信度 <b>${Math.round((Number(markers.person.confidence) || 0) * 100)}%</b> · 待派发物资`;
      cls = ''; kicker = 'CRITICAL ALERT · 关键告警';
    } else if (markers.relay) {
      title = 'B 区中继覆盖建立'; tag = 'RELAY';
      sub = `覆盖半径 <b>r = ${esc(markers.relay.radius ?? 18)}</b> · 全队链路恢复`;
      cls = ''; kicker = 'KEY EVENT · 关键事件';
    } else if (state.disasterActive) {
      title = '五机协同任务已下发'; tag = 'LIVE';
      sub = '正在接收位置、电量与任务进度遥测';
      cls = ''; kicker = 'MISSION UPDATE · 任务动态';
    }
    el.className = `v5-toast ${cls}`;
    el.innerHTML = `<div class="toast-icon">${icon('v5-alert')}</div><div class="toast-body"><div class="toast-kicker"><span>${kicker}</span><time>点击展开告警流 ›</time></div><div class="toast-title">${title}${tag ? ` <em>${esc(tag)}</em>` : ''}</div><div class="toast-sub">${sub}</div></div><span class="toast-arrow">›</span>`;
  }
  _selectedInfo(state, debug) {
    const node = (state.nodes || []).find((n) => n.nodeId === this.selected) || { nodeId: this.selected, status: 'idle', online: false };
    const role = ROLE[this.selected] || { name: '' };
    const d = debug?.nodes?.[this.selected] || {};
    const status = node.online === false ? '离线' : this._nodeLabel(node);
    return { node, role, d, text: `${role.name} · ${status}`, agl: Math.max(0, Math.round(Number(d.agl) || 0)) };
  }
  _updateTagText(state, debug) {
    const info = this._selectedInfo(state, debug);
    const tag = document.getElementById('v5MapTag');
    if (!tag) return;
    tag.style.setProperty('--role', info.role.color || '#ffb45c');
    const id = document.getElementById('v5TagId'); if (id) id.textContent = `UAV-${this.selected.slice(-2)}`;
    const role = document.getElementById('v5TagRole'); if (role) role.textContent = info.text;
    const agl = document.getElementById('v5TagAgl'); if (agl) agl.textContent = info.node.online === false ? 'OFFLINE' : `AGL≈${info.agl}m`;
  }
  /** 每帧把选中机标签贴到 Rescue3D 投影位置（派生定位，不参与业务状态）。 */
  tick(projection) {
    const tag = document.getElementById('v5MapTag');
    if (!tag || !projection || projection.id !== this.selected) return;
    const x = clamp(projection.x, 190, 1420), y = clamp(projection.y - 61, 150, 900);
    tag.style.left = `${x.toFixed(1)}px`; tag.style.top = `${y.toFixed(1)}px`;
  }
}
