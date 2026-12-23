/**
 * RescueMap：操作本地内联 SVG 的救援态势图。
 * 职责：坐标映射、五机图标的原地更新与平滑移动、航迹/火圈/中继圈/SOS 渲染。
 * 注意：无人机的 <g> 节点只在 init 时创建一次，更新位置时不重建 DOM。
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
export const MAP_WIDTH = 1000;
export const MAP_HEIGHT = 600;

const NODE_IDS = ['drone_01', 'drone_02', 'drone_03', 'drone_04', 'drone_05'];
const BASE = { x: 12, y: 82 };
const TARGETS = {
  drone_01: { x: 25, y: 40 },
  drone_02: { x: 75, y: 68 },
  drone_03: null,
  drone_04: { x: 58, y: 25 },
  drone_05: { x: 22, y: 76 },
};

// 仅用于基地待命时的停机位排布，不改变任何协议坐标。
// 待命的五架机错落停在基地下方，起飞后回到真实坐标附近，避免互相遮挡。
const BASE_FAN = {
  drone_01: { x: -90, y: 28 },
  drone_02: { x: -38, y: 53 },
  drone_03: { x: 15, y: 28 },
  drone_04: { x: 68, y: 53 },
  drone_05: { x: 120, y: 28 },
};

const DEFAULTS = {
  fire: { position: { x: 75, y: 68 }, radius: 14, severity: 'high' },
  relay: { position: { x: 58, y: 25 }, radius: 18 },
  person: { position: { x: 30, y: 45 }, peopleCount: 1, zone: 'A' },
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const finiteNumber = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
const cleanText = (value, fallback = '') => (
  typeof value === 'string' && value.trim() ? value.trim() : fallback
);

function normalizePoint(point, fallback) {
  if (!point || typeof point !== 'object') return { ...fallback };
  return {
    x: clamp(finiteNumber(point.x, fallback.x), 0, 100),
    y: clamp(finiteNumber(point.y, fallback.y), 0, 100),
  };
}

function readMarker(markers, key) {
  if (!markers || typeof markers !== 'object') return null;
  const raw = markers[key];
  if (!raw || raw === false) return null;
  const fallback = DEFAULTS[key];
  if (raw === true) {
    return {
      ...fallback,
      position: { ...fallback.position },
      ...(key === 'person' ? { peopleCount: 1 } : {}),
    };
  }
  if (typeof raw !== 'object') return null;

  const position = normalizePoint(
    raw.position && typeof raw.position === 'object'
      ? raw.position
      : { x: raw.x, y: raw.y },
    fallback.position,
  );
  if (key === 'fire') {
    return {
      ...raw,
      position,
      radius: clamp(finiteNumber(raw.radius, fallback.radius), 2, 45),
      severity: cleanText(raw.severity, fallback.severity),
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
  };
}

function normalizeMarkers(markers) {
  return {
    person: readMarker(markers, 'person'),
    fire: readMarker(markers, 'fire'),
    relay: readMarker(markers, 'relay'),
  };
}

export class RescueMap {
  constructor() {
    /** @type {HTMLElement | null} */
    this.container = null;
    /** @type {SVGSVGElement | null} */
    this.svg = null;
    /** @type {{ zones: SVGGElement, routes: SVGGElement, markers: SVGGElement, drones: SVGGElement } | null} */
    this.layers = null;
    this.initialized = false;
    this.drones = new Map();
    this.nodes = new Map();
    this.markers = normalizeMarkers(null);
    this.markerSignature = '';
    this.routeSignature = '';
  }

  /**
   * 读取本地 rescue-map.svg 并内联注入容器，然后只创建一次无人机图层节点。
   * @param {HTMLElement} containerEl
   */
  async init(containerEl) {
    if (!containerEl) throw new Error('RescueMap.init 缺少地图容器');
    this.container = containerEl;
    const assetUrl = new URL('../assets/rescue-map.svg', import.meta.url);
    const response = await fetch(assetUrl, { cache: 'no-store' });
    if (!response.ok) throw new Error(`地图资源加载失败：${response.status}`);
    const svgText = (await response.text()).replace(/<\?xml[^>]*\?>/i, '');
    containerEl.innerHTML = svgText;
    const svg = containerEl.querySelector('svg');
    if (!svg) throw new Error('rescue-map.svg 缺少根 <svg>');
    this.svg = svg;

    const layers = {
      zones: svg.querySelector('#layer-zones'),
      routes: svg.querySelector('#layer-routes'),
      markers: svg.querySelector('#layer-markers'),
      drones: svg.querySelector('#layer-drones'),
    };
    if (!layers.zones || !layers.routes || !layers.markers || !layers.drones) {
      throw new Error('rescue-map.svg 缺少必需的四个动态图层');
    }
    this.layers = layers;
    this.drones.clear();
    this.nodes.clear();
    this.layers.drones.replaceChildren();
    for (let i = 0; i < NODE_IDS.length; i += 1) this._createDrone(NODE_IDS[i], i);

    this.initialized = true;
    this.reset();
    return this;
  }

  /**
   * 0～100 的相对坐标 → SVG viewBox(1000×600) 坐标。
   * @param {{x: number, y: number}} pos
   * @returns {{x: number, y: number}}
   */
  toSvgPoint(pos) {
    const point = pos && typeof pos === 'object' ? pos : {};
    return {
      x: clamp(finiteNumber(point.x, 0), 0, 100) / 100 * MAP_WIDTH,
      y: clamp(finiteNumber(point.y, 0), 0, 100) / 100 * MAP_HEIGHT,
    };
  }

  /** 全量快照同步：节点状态 + 火情/中继/人员标记。 */
  renderSnapshot(snapshot) {
    if (!this.initialized || !snapshot) return;
    const nodes = Array.isArray(snapshot.nodes)
      ? snapshot.nodes
      : snapshot.nodes && typeof snapshot.nodes === 'object'
        ? Object.values(snapshot.nodes)
        : [];
    for (const node of nodes) {
      if (node && typeof node === 'object') this.updateNode(node);
    }
    this.updateMarkers(snapshot.markers || null);
  }

  /** 更新一张无人机图标；保留同一 DOM 节点，由 CSS transition 完成平滑移动。 */
  updateNode(rawNode) {
    if (!this.initialized || !rawNode || typeof rawNode !== 'object') return;
    const nodeId = rawNode.nodeId || rawNode.id;
    if (!NODE_IDS.includes(nodeId)) return;
    const previous = this.nodes.get(nodeId) || {
      nodeId,
      online: false,
      status: 'idle',
      battery: 100,
      progress: 0,
      position: { ...BASE },
    };
    const allowedStatus = ['idle', 'executing', 'completed', 'returning'];
    const status = allowedStatus.includes(rawNode.status) ? rawNode.status : previous.status || 'idle';
    const node = {
      ...previous,
      ...rawNode,
      nodeId,
      online: typeof rawNode.online === 'boolean' ? rawNode.online : previous.online === true,
      status,
      battery: clamp(finiteNumber(rawNode.battery, previous.battery ?? 100), 0, 100),
      progress: clamp(finiteNumber(rawNode.progress, previous.progress ?? 0), 0, 100),
      position: normalizePoint(rawNode.position || previous.position, BASE),
      displayName: cleanText(rawNode.displayName, previous.displayName || ''),
    };
    this.nodes.set(nodeId, node);
    this._paintDrone(node);
    this._syncRoutes();
  }

  /** 更新三类动态标记；相同标记重复下发时不重启脉冲动画。 */
  updateMarkers(rawMarkers) {
    if (!this.initialized) return;
    const markers = normalizeMarkers(rawMarkers);
    const signature = JSON.stringify({
      person: markers.person && { ...markers.person, position: markers.person.position },
      fire: markers.fire && { ...markers.fire, position: markers.fire.position },
      relay: markers.relay && { ...markers.relay, position: markers.relay.position },
    });
    if (signature === this.markerSignature) {
      this.markers = markers;
      return;
    }
    this.markers = markers;
    this.markerSignature = signature;
    this._renderMarkerLayers();
    this._syncRoutes(true);
  }

  /** 清空所有动态特效、航迹和人员/火情/中继状态，把所有无人机归位基地。 */
  reset() {
    if (!this.initialized) return;
    this.layers.zones.replaceChildren();
    this.layers.routes.replaceChildren();
    this.layers.markers.replaceChildren();
    this.markers = normalizeMarkers(null);
    this.markerSignature = JSON.stringify(normalizeMarkers(null));
    this.routeSignature = '';
    this.nodes.clear();
    for (const nodeId of NODE_IDS) {
      const fan = BASE_FAN[nodeId];
      const center = this.toSvgPoint(BASE);
      const entry = this.drones.get(nodeId);
      if (!entry) continue;
      entry.group.setAttribute('class', 'drone is-offline is-idle');
      entry.group.setAttribute('data-status', 'idle');
      entry.group.setAttribute('transform', `translate(${center.x + fan.x}, ${center.y + fan.y})`);
      entry.title.textContent = `${nodeId} · 等待指挥中心连接`;
      entry.group.setAttribute('aria-label', `${nodeId} 离线，位于基地`);
    }
  }

  /* ───────────────────────────── 内部实现 ───────────────────────────── */

  _svg(tag, attrs = {}, text) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs)) {
      if (value !== null && value !== undefined) el.setAttribute(name, String(value));
    }
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  _createDrone(nodeId, index) {
    const fan = BASE_FAN[nodeId];
    const base = this.toSvgPoint(BASE);
    const g = this._svg('g', {
      class: 'drone is-offline is-idle',
      'data-node': nodeId,
      'data-status': 'idle',
      role: 'img',
      'aria-label': `${nodeId} 离线，位于基地`,
      transform: `translate(${base.x + fan.x}, ${base.y + fan.y})`,
    });
    const title = this._svg('title', {}, `${nodeId} · 等待指挥中心连接`);
    g.appendChild(title);
    g.appendChild(this._svg('circle', { class: 'drone__halo', cx: 0, cy: 0, r: 26 }));

    // 四旋翼俯视图：四臂 + 四个旋翼 + 机身，全部用本地矢量绘制。
    const armPositions = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const [sx, sy] of armPositions) {
      g.appendChild(this._svg('line', {
        class: 'drone__arm',
        x1: sx * 3, y1: sy * 3, x2: sx * 12.5, y2: sy * 12.5,
      }));
    }
    for (const [sx, sy] of armPositions) {
      g.appendChild(this._svg('circle', {
        class: 'drone__rotor', cx: sx * 13.5, cy: sy * 13.5, r: 6.3,
      }));
    }
    g.appendChild(this._svg('rect', {
      class: 'drone__body', x: -5.2, y: -9.2, width: 10.4, height: 18.4, rx: 4.1,
    }));
    g.appendChild(this._svg('circle', { class: 'drone__core', cx: 0, cy: 0, r: 2.2 }));
    const label = this._svg('text', { class: 'drone__label', x: 0, y: 37 }, `UAV-0${index + 1}`);
    g.appendChild(label);

    const offline = this._svg('g', { class: 'drone__offline-tag', transform: 'translate(0, -37)' });
    offline.appendChild(this._svg('rect', {
      class: 'drone__offline-bg', x: -28, y: -9, width: 56, height: 17, rx: 4.5,
    }));
    offline.appendChild(this._svg('text', { class: 'drone__offline-text', x: 0, y: 3.4 }, 'OFFLINE'));
    g.appendChild(offline);

    this.layers.drones.appendChild(g);
    this.drones.set(nodeId, { group: g, title, label });
  }

  _paintDrone(node) {
    const entry = this.drones.get(node.nodeId);
    if (!entry) return;
    const point = this.toSvgPoint(node.position);
    const fan = BASE_FAN[node.nodeId];
    // 进度仍为 0 时（包括刚收到任务尚未产生位移）继续停在停机位；
    // 一旦有位移，只保留很小的视觉避让量，图标准确跟随遥测坐标。
    const fanFactor = node.progress <= 0 ? 1 : 0.15;
    let offsetX = fan.x * fanFactor;
    let offsetY = fan.y * fanFactor;
    // UAV-05 的巡航点离基地很近；起飞后把图标略向右让开 03 号待命停机位。
    if (node.nodeId === 'drone_05' && node.progress > 0) {
      offsetX = 50;
      offsetY = 0;
    }
    const tx = point.x + offsetX;
    const ty = point.y + offsetY;
    entry.group.setAttribute('transform', `translate(${tx.toFixed(2)}, ${ty.toFixed(2)})`);

    const classes = ['drone'];
    if (!node.online) {
      classes.push('is-offline');
    } else {
      classes.push('is-online', `is-${node.status}`);
    }
    entry.group.setAttribute('class', classes.join(' '));
    entry.group.setAttribute('data-status', node.online ? node.status : 'offline');
    const name = node.displayName || node.nodeId;
    const task = cleanText(node.taskName, '待命');
    entry.title.textContent = `${name} · ${task} · 电量 ${Math.round(node.battery)}% · 坐标 (${node.position.x}, ${node.position.y})`;
    entry.group.setAttribute('aria-label', entry.title.textContent);
  }

  _renderMarkerLayers() {
    const { zones, routes, markers } = this.layers;
    const base = this.toSvgPoint(BASE);
    zones.replaceChildren();
    markers.replaceChildren();
    routes.replaceChildren();
    this.routeSignature = '';

    const fire = this.markers.fire;
    if (fire) {
      const c = this.toSvgPoint(fire.position);
      const r = fire.radius * 10;
      const g = this._svg('g', { class: 'zone-fire', 'data-marker': 'fire' });
      g.appendChild(this._svg('circle', { class: 'zone-fire__field', cx: c.x, cy: c.y, r }));
      g.appendChild(this._svg('circle', { class: 'zone-fire__core', cx: c.x, cy: c.y, r: r * 0.42 }));
      g.appendChild(this._svg('circle', { class: 'zone-fire__ring', cx: c.x, cy: c.y, r }));
      g.appendChild(this._svg('circle', { class: 'zone-fire__pulse', cx: c.x, cy: c.y, r: r * 0.78 }));
      const labelY = clamp(c.y - r - 13, 23, 585);
      const severity = fire.severity === 'high' ? '高危' : cleanText(fire.severity, '告警');
      g.appendChild(this._svg('text', { class: 'zone-label zone-label--fire', x: c.x, y: labelY },
        `C 区火情 · ${severity} · 半径 ${fire.radius}`));
      zones.appendChild(g);
    }

    const relay = this.markers.relay;
    if (relay) {
      const c = this.toSvgPoint(relay.position);
      const r = relay.radius * 10;
      const g = this._svg('g', { class: 'zone-relay', 'data-marker': 'relay' });
      g.appendChild(this._svg('line', {
        class: 'relay-link', x1: base.x, y1: base.y, x2: c.x, y2: c.y,
      }));
      g.appendChild(this._svg('circle', { class: 'zone-relay__field', cx: c.x, cy: c.y, r }));
      g.appendChild(this._svg('circle', { class: 'zone-relay__ring', cx: c.x, cy: c.y, r }));
      g.appendChild(this._svg('circle', { class: 'zone-relay__inner', cx: c.x, cy: c.y, r: r * 0.72 }));
      g.appendChild(this._svg('circle', { class: 'relay-hub', cx: c.x, cy: c.y, r: 8 }));
      g.appendChild(this._svg('circle', { class: 'relay-hub__dot', cx: c.x, cy: c.y, r: 2.6 }));
      const labelY = clamp(c.y + r + 21, 23, 585);
      g.appendChild(this._svg('text', { class: 'zone-label zone-label--relay', x: c.x, y: labelY },
        `B 区中继 · 覆盖已恢复 · 半径 ${relay.radius}`));
      zones.appendChild(g);
    }

    const person = this.markers.person;
    if (person) {
      const p = this.toSvgPoint(person.position);
      markers.appendChild(this._svg('line', {
        class: 'delivery-route',
        x1: base.x, y1: base.y, x2: p.x, y2: p.y,
        'marker-end': 'url(#map-arrow)',
      }));
      const g = this._svg('g', {
        class: 'person-marker',
        'data-marker': 'person',
        transform: `translate(${p.x}, ${p.y})`,
      });
      g.appendChild(this._svg('circle', { class: 'person-halo', cx: 0, cy: 0, r: 44 }));
      g.appendChild(this._svg('circle', { class: 'person-ring', cx: 0, cy: 0, r: 30 }));
      g.appendChild(this._svg('circle', { class: 'person-core', cx: 0, cy: 0, r: 23 }));
      g.appendChild(this._svg('text', { class: 'person-sos', x: 0, y: 5.5 }, 'SOS'));
      g.appendChild(this._svg('text', { class: 'person-label', x: 0, y: 52 },
        `被困人员 · ${person.peopleCount} 人`));
      g.appendChild(this._svg('title', {}, '发现被困人员，已生成物资投送航线'));
      markers.appendChild(g);
    }
  }

  /** 仅为执行中/已完成的无人机画基地→目标虚线。只有状态变化时才重建 routes 层。 */
  _syncRoutes(force = false) {
    if (!this.initialized) return;
    const active = [];
    for (const nodeId of NODE_IDS) {
      const node = this.nodes.get(nodeId);
      if (!node) continue;
      if (node.online && (node.status === 'executing' || node.status === 'completed')) {
        active.push(`${nodeId}:${node.status}`);
      }
    }
    const hasPerson = Boolean(this.markers.person);
    const signature = `${active.join('|')}#${hasPerson ? 'p' : '-'}`;
    if (!force && signature === this.routeSignature) return;
    this.routeSignature = signature;
    const base = this.toSvgPoint(BASE);
    this.layers.routes.replaceChildren();

    for (const nodeId of NODE_IDS) {
      const node = this.nodes.get(nodeId);
      if (!node || !node.online || !['executing', 'completed'].includes(node.status)) continue;
      let target = TARGETS[nodeId];
      if (nodeId === 'drone_03') {
        if (this.markers.person) target = this.markers.person.position;
        else if (node.targetPosition) target = node.targetPosition;
        else target = null;
      }
      if (!target) continue;
      const end = this.toSvgPoint(target);
      const line = this._svg('line', {
        class: `route-line route-line--${nodeId}`,
        'data-route-for': nodeId,
        x1: base.x, y1: base.y, x2: end.x, y2: end.y,
      });
      this.layers.routes.appendChild(line);
    }
  }
}
