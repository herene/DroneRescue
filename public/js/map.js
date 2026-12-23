/**
 * RescueMap — V2 深色指挥大屏的动态态势层。
 * 底图是本地卫星影像；本模块只负责其上方的火情/中继/人员/航迹/五机 SVG 图层。
 * 所有位置、进度、电量、状态均由 M1 snapshot / node_update 驱动，不编造数据。
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const BASE = { x: 12, y: 82 };
const NODE_IDS = ['drone_01', 'drone_02', 'drone_03', 'drone_04', 'drone_05'];
const ROLE_CLASS = {
  drone_01: 'search', drone_02: 'scout', drone_03: 'transport', drone_04: 'relay', drone_05: 'coord',
};
const ROLE_COLOR = {
  drone_01: '#62d9ee', drone_02: '#ffb35f', drone_03: '#ffd166', drone_04: '#4be0c1', drone_05: '#b0a8ff',
};
// UAV-01/02/03 保持四旋翼；UAV-04/05 使用固定翼机种图标。
const AIRFRAME = {
  drone_01: 'rotor', drone_02: 'rotor', drone_03: 'rotor', drone_04: 'fixed-wing', drone_05: 'fixed-wing',
};
const AIRFRAME_LABEL = { rotor: '四旋翼', 'fixed-wing': '固定翼' };
// 停机位只在“位于基地且进度为0”时使用，是视觉列阵，不改变协议坐标。
const PARKED = {
  drone_01: { x: 145, y: 518 },
  drone_02: { x: 215, y: 546 },
  drone_03: { x: 70, y: 546 },
  drone_04: { x: 285, y: 518 },
  drone_05: { x: 355, y: 546 },
};
// 起飞/投送图标的轻微视觉偏移，避免压在 SOS 或基地文字上，不改变状态中的真实坐标。
const ROLE_OFFSET = {
  drone_01: { x: 0, y: 0 },
  drone_02: { x: 0, y: 0 },
  drone_03: { x: 52, y: 16 },
  drone_04: { x: 0, y: 0 },
  drone_05: { x: 0, y: 0 },
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const text = (v, fallback = '') => (typeof v === 'string' && v.trim() ? v.trim() : fallback);

function pointOf(pos, fallback = BASE) {
  if (!pos || typeof pos !== 'object') return { ...fallback };
  return {
    x: clamp(num(pos.x, fallback.x), 0, 100),
    y: clamp(num(pos.y, fallback.y), 0, 100),
  };
}

export class RescueMap {
  constructor() {
    this.layer = null;
    this.initialized = false;
    this.active = false;
    this.markers = { person: null, fire: null, relay: null };
    this.nodes = new Map();
    this.entries = new Map();
    this.routeSignature = '';
  }

  /** 绑定已有 <g id="dynamicMapLayer">，清掉静态预览占位并创建一次动态节点。 */
  init(layer) {
    const root = layer || document.getElementById('dynamicMapLayer');
    if (!root) throw new Error('RescueMap.init 缺少动态地图图层');
    this.layer = root;
    root.replaceChildren();
    root.innerHTML = this._sceneMarkup();

    this.routeLayer = root.querySelector('.route-layer');
    this.baseRouteLayer = root.querySelector('.route-base');
    this.deliveryRouteLayer = root.querySelector('.route-delivery');
    this.fireGroup = root.querySelector('.zone-fire');
    this.fireCaption = root.querySelector('[data-map-caption="fire"]');
    this.relayGroup = root.querySelector('.zone-relay');
    this.sosGroup = root.querySelector('.sos');
    this.sosCaption = root.querySelector('[data-person-caption]');
    this.baseGroup = root.querySelector('.base');
    this.droneLayer = root.querySelector('.drone-layer');

    for (const nodeId of NODE_IDS) {
      const color = ROLE_COLOR[nodeId];
      const roleClass = ROLE_CLASS[nodeId];
      const fixedWing = AIRFRAME[nodeId] === 'fixed-wing';
      const g = document.createElementNS(SVG_NS, 'g');
      g.setAttribute('class', `drone-node drone-node--${roleClass}${fixedWing ? ' is-fixed-wing' : ''} is-offline is-idle`);
      g.setAttribute('data-node', nodeId);
      g.setAttribute('data-airframe', AIRFRAME[nodeId]);
      g.setAttribute('role', 'img');
      g.style.setProperty('--c', color);
      g.innerHTML = [
        '<title></title>',
        '<circle class="node-glow" r="30"/><circle class="node-ring" r="19"/><circle class="node-bg" r="14"/>',
        `<svg class="icon node-icon${fixedWing ? ' node-icon--fixed' : ''}" x="-10" y="-10" width="20" height="20"><use href="#${fixedWing ? 'i-fixed-wing' : 'i-drone'}"></use></svg>`,
        '<g class="node-tag" transform="translate(-61 -56)"><rect width="122" height="27" rx="8"/>',
        '<circle cx="12" cy="13.5" r="3"/><text x="21" y="18">UAV-' + nodeId.slice(-2) + '</text>',
        '<text class="node-pct" x="110" y="18">0%</text></g>',
      ].join('');
      this.droneLayer.appendChild(g);
      this.entries.set(nodeId, {
        group: g,
        title: g.querySelector('title'),
        tag: g.querySelector('.node-tag'),
        pct: g.querySelector('.node-pct'),
        icon: g.querySelector('.node-icon'),
      });
    }

    this.initialized = true;
    this.reset();
    return this;
  }

  _sceneMarkup() {
    return `
      <g class="zones-layer">
        <g class="zone-fire" style="display:none">
          <circle r="164" fill="url(#fireGlow)"/>
          <circle class="fire-orbit" r="158"/>
          <circle class="fire-ring" r="140"/>
          <circle class="fire-core-ring" r="54"/>
          <g class="fire-cross"><path d="M0-68v18M0 50v18M-68 0h18M50 0h18"/></g>
          <g class="zone-caption zone-caption--fire" transform="translate(0 92)">
            <rect x="-88" y="-17" width="176" height="34" rx="10"/>
            <svg class="icon" x="-74" y="-10" width="20" height="20"><use href="#i-flame"></use></svg>
            <text data-map-caption="fire" x="-46" y="5">C 区火情 · 高危 HIGH</text>
          </g>
        </g>
        <g class="zone-relay" style="display:none">
          <circle r="190" fill="url(#relayGlow)"/>
          <circle class="relay-orbit" r="180"/>
          <circle class="relay-ring-dash" r="128"/>
          <g class="relay-compass" transform="translate(0 0)">
            <circle r="26"/><path d="M0-16V16M-16 0H16"/>
          </g>
          <g class="zone-caption zone-caption--relay" transform="translate(0 157)">
            <rect x="-88" y="-17" width="176" height="34" rx="10"/>
            <svg class="icon" x="-74" y="-10" width="20" height="20"><use href="#i-radio"></use></svg>
            <text x="-46" y="5">B 区中继 · 覆盖恢复</text>
          </g>
        </g>
      </g>
      <g class="route-layer" style="display:none">
        <g class="route-base">
          <path id="routePathViolet" class="route route--violet" d="M120 492C136 480 151 463 172 444C185 434 196 438 206 436"/>
          <path id="routePathCyan" class="route route--cyan" d="M120 492C146 458 153 421 165 389C177 358 197 327 208 296"/>
          <path id="routePathAmber" class="route route--amber" d="M120 492C189 463 280 407 378 394C478 380 625 315 720 346"/>
          <path id="routePathMint" class="route route--mint" d="M120 492C175 413 252 349 334 291C425 227 514 162 580 150"/>
          <g class="route-packets" aria-hidden="true">
            <circle class="route-packet route-packet--cyan" r="2.5"><animateMotion dur="7.4s" begin="-1.8s" repeatCount="indefinite"><mpath href="#routePathCyan"/></animateMotion></circle>
            <circle class="route-packet route-packet--amber" r="2.4"><animateMotion dur="9.8s" begin="-5.2s" repeatCount="indefinite"><mpath href="#routePathAmber"/></animateMotion></circle>
            <circle class="route-packet route-packet--mint" r="2.6"><animateMotion dur="8.2s" begin="-3.1s" repeatCount="indefinite"><mpath href="#routePathMint"/></animateMotion></circle>
            <circle class="route-packet route-packet--violet" r="2.3"><animateMotion dur="6.4s" begin="-0.9s" repeatCount="indefinite"><mpath href="#routePathViolet"/></animateMotion></circle>
          </g>
          <g class="route-node" transform="translate(212 396)"><circle r="9"/><circle r="3.6"/></g>
          <g class="route-node" transform="translate(450 366)"><circle r="9"/><circle r="3.6"/></g>
        </g>
        <g class="route-delivery" style="display:none">
          <path class="route route--delivery-glow" d="M120 492C160 480 173 436 200 397C226 354 251 314 300 270" filter="url(#routeBlur)"/>
          <path id="deliveryPath" class="route route--delivery" d="M120 492C160 480 173 436 200 397C226 354 251 314 300 270" marker-end="url(#arrowGold)"/>
          <circle class="route-comet" r="4.4"><animateMotion dur="3.2s" repeatCount="indefinite" rotate="auto"><mpath href="#deliveryPath"/></animateMotion></circle>
        </g>
      </g>
      <g class="sos" style="display:none">
        <circle r="64" fill="url(#sosGlow)"/>
        <circle class="sos-pulse" r="38"/>
        <circle class="sos-ring" r="28"/>
        <circle class="sos-core" r="21"/>
        <text class="sos-word" x="0" y="5.5">SOS</text>
        <g class="person-caption" transform="translate(0 49)">
          <rect x="-67" y="-16" width="134" height="32" rx="10"/>
          <circle cx="-49" cy="0" r="3"/>
          <text data-person-caption x="-39" y="4.6">被困人员 · 1 人</text>
        </g>
      </g>
      <g class="base">
        <circle class="base-ripple" r="38"/>
        <circle class="base-ring" r="27"/>
        <circle class="base-ring-inner" r="18"/>
        <path class="base-cross" d="M-9 0H9M0-9V9"/>
        <g class="base-caption" transform="translate(0 -46)">
          <rect x="-58" y="-15" width="116" height="30" rx="9"/>
          <text x="0" y="4.5">救援基地 · BASE</text>
        </g>
      </g>
      <g class="drone-layer"></g>
    `;
  }

  reset() {
    if (!this.initialized) return;
    this.active = false;
    this.markers = { person: null, fire: null, relay: null };
    this.nodes.clear();
    this._resetScene();
    for (const nodeId of NODE_IDS) {
      this._paintNode({
        nodeId, online: false, status: 'idle', progress: 0, battery: 100,
        position: { ...BASE }, taskName: '', signalQuality: 'normal',
      });
    }
  }

  _resetScene() {
    if (this.routeLayer) this.routeLayer.style.display = 'none';
    if (this.fireGroup) this.fireGroup.style.display = 'none';
    if (this.relayGroup) this.relayGroup.style.display = 'none';
    if (this.sosGroup) this.sosGroup.style.display = 'none';
    if (this.deliveryRouteLayer) this.deliveryRouteLayer.style.display = 'none';
    if (this.baseGroup) this.baseGroup.setAttribute('transform', `translate(${BASE.x * 10} ${BASE.y * 6})`);
    this.markers = { person: null, fire: null, relay: null };
    this.routeSignature = '';
  }

  /** 0–100 相对百分比 → SVG viewBox(1000×600) 像素。 */
  toSvgPoint(pos) {
    const p = pos && typeof pos === 'object' ? pos : {};
    return { x: clamp(num(p.x, 0), 0, 100) * 10, y: clamp(num(p.y, 0), 0, 100) * 6 };
  }

  /** 全量同步：先更新五机位置/状态，再更新标记。 */
  renderSnapshot(snapshot) {
    if (!this.initialized || !snapshot) return;
    this.active = snapshot.disasterActive === true;
    const list = Array.isArray(snapshot.nodes) ? snapshot.nodes : [];
    for (const node of list) this._paintNode(node);
    this.updateMarkers(snapshot.markers || null);
    this._syncRoutes();
  }

  updateNode(node) {
    if (!this.initialized || !node) return;
    const id = node.nodeId;
    if (!NODE_IDS.includes(id)) return;
    this.nodes.set(id, { ...node });
    this._paintNode(node);
  }

  updateMarkers(markers) {
    if (!this.initialized) return;
    const src = markers && typeof markers === 'object' ? markers : {};
    this.markers = { person: src.person || null, fire: src.fire || null, relay: src.relay || null };
    this._renderFire();
    this._renderRelay();
    this._renderPerson();
    this._syncRoutes();
  }

  setActive(active) {
    if (!this.initialized) return;
    this.active = active === true;
    this._syncRoutes();
  }

  _renderFire() {
    const marker = this.markers.fire;
    if (!marker || !this.fireGroup) {
      if (this.fireGroup) this.fireGroup.style.display = 'none';
      return;
    }
    const p = this.toSvgPoint(marker.position);
    const radius = clamp(num(marker.radius, 14), 2, 45);
    this.fireGroup.style.display = '';
    this.fireGroup.setAttribute('transform', `translate(${p.x} ${p.y}) scale(${radius / 14})`);
    if (this.fireCaption) {
      const severity = marker.severity === 'high' ? '高危 HIGH' : text(marker.severity, '告警');
      this.fireCaption.textContent = `C 区火情 · ${severity}`;
    }
  }

  _renderRelay() {
    const marker = this.markers.relay;
    if (!marker || !this.relayGroup) {
      if (this.relayGroup) this.relayGroup.style.display = 'none';
      return;
    }
    const p = this.toSvgPoint(marker.position);
    const radius = clamp(num(marker.radius, 18), 2, 45);
    this.relayGroup.style.display = '';
    this.relayGroup.setAttribute('transform', `translate(${p.x} ${p.y}) scale(${radius / 18})`);
  }

  _renderPerson() {
    const marker = this.markers.person;
    if (!marker || !this.sosGroup) {
      if (this.sosGroup) this.sosGroup.style.display = 'none';
      return;
    }
    const p = this.toSvgPoint(marker.position);
    this.sosGroup.style.display = '';
    this.sosGroup.setAttribute('transform', `translate(${p.x} ${p.y})`);
    if (this.sosCaption) {
      const count = Math.max(0, Math.round(num(marker.peopleCount, 1)));
      this.sosCaption.textContent = `被困人员 · ${count} 人`;
    }
  }

  _syncRoutes() {
    if (this.routeLayer) this.routeLayer.style.display = this.active ? '' : 'none';
    if (this.baseRouteLayer) this.baseRouteLayer.style.display = this.active ? '' : 'none';
    if (this.deliveryRouteLayer) this.deliveryRouteLayer.style.display = this.active && this.markers.person ? '' : 'none';
  }

  _paintNode(node) {
    const entry = this.entries.get(node.nodeId);
    if (!entry) return;
    this.nodes.set(node.nodeId, { ...node });
    const progress = clamp(num(node.progress, 0), 0, 100);
    const position = pointOf(node.position || BASE);
    const raw = this.toSvgPoint(position);
    const isParked = Math.hypot(raw.x - BASE.x * 10, raw.y - BASE.y * 6) < 2.5;
    let x = raw.x;
    let y = raw.y;

    if (progress <= 0 && isParked) {
      x = PARKED[node.nodeId].x;
      y = PARKED[node.nodeId].y;
    } else if (progress > 0) {
      const fanWeight = Math.max(0, 1 - progress / 25);
      const off = ROLE_OFFSET[node.nodeId];
      let roleDx = off.x * (progress / 100);
      let roleDy = off.y * (progress / 100);
      // 05号机航点离基地很近；去程中段用平滑侧移短暂腾出基地文字，抵达时回真实坐标。
      if (node.nodeId === 'drone_05' && progress < 100) {
        const wave = Math.sin(Math.PI * progress / 100);
        roleDx = 50 * wave;
        roleDy = -50 * wave;
      }
      x += (PARKED[node.nodeId].x - BASE.x * 10) * fanWeight + roleDx;
      y += (PARKED[node.nodeId].y - BASE.y * 6) * fanWeight + roleDy;
    }

    entry.group.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    const allowed = ['idle', 'executing', 'completed', 'returning'];
    const status = allowed.includes(node.status) ? node.status : 'idle';
    const online = node.online === true;
    const classes = ['drone-node', `drone-node--${ROLE_CLASS[node.nodeId]}`];
    if (AIRFRAME[node.nodeId] === 'fixed-wing') classes.push('is-fixed-wing');
    if (!online) classes.push('is-offline');
    else classes.push(`is-${status}`);
    entry.group.setAttribute('class', classes.join(' '));
    entry.group.style.setProperty('--c', online ? ROLE_COLOR[node.nodeId] : '#728696');
    entry.pct.textContent = online ? `${Math.round(progress)}%` : 'OFF';

    // 固定翼按“基地→当前位置”的实际位移方向转向（只作用于 04/05 的机种图标，不旋转标签）。
    if (AIRFRAME[node.nodeId] === 'fixed-wing' && entry.icon) {
      let heading = 0;
      if (progress > 0) {
        const dx = raw.x - BASE.x * 10;
        const dy = raw.y - BASE.y * 6;
        if (Math.hypot(dx, dy) > 8) heading = Math.atan2(dx, -dy) * 180 / Math.PI;
      }
      entry.icon.style.transform = `rotate(${heading.toFixed(1)}deg)`;
    }

    // 03 号机完成投送时常落在 SOS 标记旁，将小标签放到右侧避免遮住 SOS。
    if (node.nodeId === 'drone_03' && online && progress > 35) {
      entry.tag.setAttribute('transform', 'translate(17 -44)');
    } else if (node.nodeId === 'drone_04' && progress > 0) {
      // 固定翼 04 沿东北航迹飞行时，标注移到右上，避开 01 的标签。
      entry.tag.setAttribute('transform', 'translate(14 -34)');
    } else if (node.nodeId === 'drone_05' && progress > 0) {
      // 05 贴近基地，标注移到右下，避免与 01/02/基地标注重叠。
      entry.tag.setAttribute('transform', 'translate(14 9)');
    } else {
      entry.tag.setAttribute('transform', 'translate(-61 -56)');
    }

    const name = text(node.displayName, text(node.taskName, node.nodeId));
    const task = text(node.taskName, online ? '待命' : '节点离线');
    const airframe = AIRFRAME_LABEL[AIRFRAME[node.nodeId]] || '无人机';
    const titleText = `${node.nodeId} · ${airframe} · ${name} · ${task} · 电量 ${Math.round(num(node.battery, 0))}% · 进度 ${Math.round(progress)}% · (${position.x}, ${position.y})`;
    if (entry.title) entry.title.textContent = titleText;
    entry.group.setAttribute('aria-label', titleText);
  }
}
