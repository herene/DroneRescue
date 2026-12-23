/**
 * DroneRescue · M2 指挥大屏入口（V2 视觉 + M1 最终协议）
 * 状态完全由 M1 的 snapshot / node_update / event_log 驱动；页面不编造任务或救援结果。
 */

import { DashboardSocket } from './websocket.js';
import { RescueMap } from './map.js';
import { Rescue3D } from './rescue3d.js';
import { V5Ui } from './v5ui.js';
import {
  DashboardUI,
  NODE_PRESETS,
  normalizeMarkers,
  normalizeNode,
} from './dashboard.js';

const MANUAL_STEPS = new Set(['fire_detected', 'relay_ready', 'person_found', 'delivery_done']);
const DESIGN_WIDTH = 1920;
const DESIGN_HEIGHT = 1080;

function byId(id) {
  return document.getElementById(id);
}

function fitArtboard() {
  const artboard = byId('artboard');
  if (!artboard) return;
  const scale = Math.min(window.innerWidth / DESIGN_WIDTH, window.innerHeight / DESIGN_HEIGHT);
  artboard.style.transform = `scale(${scale})`;
  document.documentElement.style.setProperty('--ui-scale', String(scale));
}

async function main() {
  fitArtboard();
  window.addEventListener('resize', fitArtboard, { passive: true });
  window.addEventListener('orientationchange', fitArtboard, { passive: true });

  const ui = new DashboardUI(document);
  ui.startClock();
  ui.renderAll();

  const map = new RescueMap();
  let mapReady = false;
  try {
    map.init(byId('dynamicMapLayer'));
    mapReady = true;
  } catch (error) {
    console.error('[DroneRescue] 动态态势层初始化失败', error);
    ui.showToast('动态地图层初始化失败，请刷新或检查浏览器控制台。', 'error');
  }

  // V4 · 方案 A：同一份 ui.state 同时驱动 2D SVG 与可交互 3D；任何一步失败都保留 2D。
  const scene3d = new Rescue3D();
  let scene3dReady = false;
  const mapPanel = document.querySelector('.map-panel');
  const commandGrid = document.querySelector('.command-grid');
  const view2DBtn = byId('view2DBtn');
  const view3DBtn = byId('view3DBtn');
  const viewSwitch = byId('mapViewSwitch');
  const mapExpandBtn = byId('mapExpandBtn');
  const mapExpandText = byId('mapExpandText');
  const railTabs = Array.from(document.querySelectorAll('.rail-tab'));
  const railTabOrder = ['telemetry', 'mission', 'fleet', 'alerts', 'roster', 'report'];
  let activeRailTab = 'telemetry';
  /** V5：focus=全屏航线专注；overview=原V3全量Bento面板（都不删除原功能）。 */
  let desiredLayout = 'focus';
  let v5Ui = null;
  const artboard = byId('artboard');
  function setRailTab(name) {
    const next = railTabOrder.includes(name) ? name : 'telemetry';
    activeRailTab = next;
    if (commandGrid) {
      for (const key of railTabOrder) commandGrid.classList.toggle(`rail-tab-${key}`, key === next);
    }
    for (const button of railTabs) {
      const selected = button.dataset.railTab === next;
      button.classList.toggle('is-active', selected);
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
  }
  function setMapExpanded(expanded) {
    const canExpand = expanded === true && scene3dReady && mapPanel && mapPanel.classList.contains('is-view-3d');
    mapPanel?.classList.toggle('is-expanded', canExpand);
    commandGrid?.classList.toggle('has-expanded-map', canExpand);
    if (mapExpandBtn) {
      mapExpandBtn.classList.toggle('is-active', canExpand);
      mapExpandBtn.setAttribute('aria-pressed', String(canExpand));
      mapExpandBtn.title = canExpand ? '还原 Bento 布局（Esc）' : '放大 3D 态势至整屏内容区（Esc 退出）';
    }
    if (mapExpandText) mapExpandText.textContent = canExpand ? '还原' : '放大';
    if (scene3dReady) scene3d.resize();
  }
  function setMapView(mode) {
    const use3d = mode === '3d' && scene3dReady;
    const focus = use3d && desiredLayout === 'focus';
    if (mapPanel) {
      mapPanel.classList.toggle('is-view-3d', use3d);
      mapPanel.classList.toggle('is-view-2d', !use3d);
      mapPanel.dataset.view = use3d ? '3d' : '2d';
      mapPanel.classList.remove('is-expanded');
    }
    // V5 replaces the intermediate V4.2 tabbed layout. Overview uses the original complete V3 Bento.
    commandGrid?.classList.remove('is-3d-mode', 'has-expanded-map');
    commandGrid?.classList.toggle('is-v5-mode', focus);
    artboard?.classList.toggle('is-v5-mode', focus);
    artboard?.classList.toggle('is-v5-overview', !focus);
    artboard?.classList.remove('is-v5-command-open', 'is-v5-alerts-open');
    if (mapExpandBtn) { mapExpandBtn.disabled = !use3d || focus; mapExpandBtn.setAttribute('aria-hidden', String(!use3d || focus)); }
    if (view2DBtn) { view2DBtn.classList.toggle('is-active', !use3d); view2DBtn.setAttribute('aria-pressed', String(!use3d)); }
    if (view3DBtn) { view3DBtn.classList.toggle('is-active', use3d); view3DBtn.setAttribute('aria-pressed', String(use3d)); }
    const layer = byId('scene3dLayer'); if (layer) layer.setAttribute('aria-hidden', String(!use3d));
    byId('v5Ui')?.setAttribute('aria-hidden', String(!focus));
    const v5Return = byId('v5ReturnBtn'); if (v5Return) v5Return.disabled = !scene3dReady;
    if (scene3dReady) {
      scene3d.setEnabled(use3d);
      requestAnimationFrame(() => {
        if (!scene3dReady) return;
        scene3d.resize();
        if (focus) scene3d.setCameraMode('overview');
        refreshV5();
      });
    }
    refreshV5();
  }
  try {
    await scene3d.init();
    scene3dReady = true;
    scene3d.syncState(ui.state, { snapshot: true });
    if (viewSwitch) viewSwitch.classList.remove('is-unsupported');
  } catch (error) {
    scene3dReady = false;
    if (viewSwitch) viewSwitch.classList.add('is-unsupported');
    if (view3DBtn) { view3DBtn.disabled = true; view3DBtn.title = '当前环境不支持 WebGL，已保留 2D 地图'; }
    console.warn('[DroneRescue] 3D 态势初始化失败，继续使用 2D 地图：', error && error.message ? error.message : error);
  }
  function refreshV5() {
    if (!v5Ui) return;
    v5Ui.update(ui.state, scene3dReady ? scene3d.getDebugState() : null);
    if (scene3dReady) v5Ui.tick(scene3d.getSelectedProjection());
  }
  function closeV5Drawers() {
    artboard?.classList.remove('is-v5-command-open', 'is-v5-alerts-open');
    byId('v5CommandBtn')?.setAttribute('aria-expanded', 'false');
    byId('v5AlertToast')?.setAttribute('aria-expanded', 'false');
  }
  function toggleV5Drawer(kind) {
    if (!artboard?.classList.contains('is-v5-mode')) return;
    const commandOpen = artboard.classList.contains('is-v5-command-open');
    const alertsOpen = artboard.classList.contains('is-v5-alerts-open');
    closeV5Drawers();
    if (kind === 'command' && !commandOpen) {
      artboard.classList.add('is-v5-command-open');
      byId('v5CommandBtn')?.setAttribute('aria-expanded', 'true');
      refreshV5();
    } else if (kind === 'alerts' && !alertsOpen) {
      artboard.classList.add('is-v5-alerts-open');
      byId('v5AlertToast')?.setAttribute('aria-expanded', 'true');
      refreshV5();
    }
  }
  function goV5Overview() {
    closeV5Drawers();
    desiredLayout = 'overview';
    setMapView(scene3dReady ? '3d' : '2d');
  }
  function returnToV5Focus() {
    if (!scene3dReady) return;
    closeV5Drawers();
    desiredLayout = 'focus';
    setMapView('3d');
  }
  v5Ui = new V5Ui({
    onSelect: (id) => { if (scene3dReady) scene3d.selectPreset(id); else v5Ui?.select(id); },
    onCommand: () => toggleV5Drawer('command'),
    onAlerts: () => toggleV5Drawer('alerts'),
    onOverview: goV5Overview,
    onPanorama: () => { if (scene3dReady) { scene3d.setCameraMode('overview'); v5Ui.setActiveCamera('overview'); } },
    onFollow: () => { if (scene3dReady) { scene3d.setCameraMode('follow'); v5Ui.setActiveCamera('follow'); } },
    onFocusRoute: () => { if (scene3dReady) { scene3d.setCameraMode('follow'); v5Ui.setActiveCamera('follow'); } },
    onZoom: (factor) => { if (scene3dReady) scene3d.zoomBy(factor); },
    onLayer: (name, enabled) => { if (scene3dReady) scene3d.setLayer(name, enabled); },
  });
  if (scene3dReady) scene3d.onSelect = (id) => { v5Ui?.select(id); };
  byId('v5ReturnBtn')?.addEventListener('click', returnToV5Focus);
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const reportModal = byId('reportModal');
    if (reportModal && !reportModal.hidden) return;
    if (artboard?.classList.contains('is-v5-command-open') || artboard?.classList.contains('is-v5-alerts-open')) closeV5Drawers();
  });
  view2DBtn?.addEventListener('click', () => setMapView('2d'));
  view3DBtn?.addEventListener('click', () => { if (scene3dReady) { desiredLayout = 'overview'; setMapView('3d'); } });
  mapExpandBtn?.addEventListener('click', () => setMapExpanded(!mapPanel?.classList.contains('is-expanded')));
  for (const button of railTabs) button.addEventListener('click', () => setRailTab(button.dataset.railTab));
  setRailTab(activeRailTab);
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !mapPanel?.classList.contains('is-expanded')) return;
    const reportModal = byId('reportModal');
    if (reportModal && !reportModal.hidden) return;
    setMapExpanded(false);
  });
  const requestedView = new URLSearchParams(window.location.search).get('view');
  desiredLayout = requestedView === '2d' || requestedView === 'overview' || !scene3dReady ? 'overview' : 'focus';
  setMapView(requestedView === '2d' ? '2d' : scene3dReady ? '3d' : '2d');
  refreshV5();
  function v5Tick() {
    if (scene3dReady && artboard?.classList.contains('is-v5-mode')) {
      const projection = scene3d.getSelectedProjection();
      if (projection) v5Ui?.tick(projection);
    }
    requestAnimationFrame(v5Tick);
  }
  requestAnimationFrame(v5Tick);

  // 3D 视角控件：全部只读选择/相机参数，不修改任何 M1 业务状态。
  byId('scene3dOverviewBtn')?.addEventListener('click', () => {
    if (!scene3dReady) return;
    scene3d.setCameraMode('overview');
    byId('scene3dOverviewBtn')?.classList.add('is-active'); byId('scene3dFollowBtn')?.classList.remove('is-active');
  });
  byId('scene3dFollowBtn')?.addEventListener('click', () => {
    if (!scene3dReady) return;
    scene3d.setCameraMode('follow');
    byId('scene3dFollowBtn')?.classList.add('is-active'); byId('scene3dOverviewBtn')?.classList.remove('is-active');
  });
  const zoom3d = (factor) => { if (scene3dReady) scene3d.zoomBy(factor); };
  byId('scene3dZoomInBtn')?.addEventListener('click', () => zoom3d(0.82));
  byId('scene3dZoomOutBtn')?.addEventListener('click', () => zoom3d(1.22));

  const scenarioText = byId('scenarioText');
  const useAi = byId('useAi');
  const useAiSwitch = byId('useAiSwitch');
  const triggerBtn = byId('triggerBtn');
  const triggerBtnText = byId('triggerBtnText');
  const resetBtn = byId('resetBtn');
  const reportBtn = byId('reportBtn');
  const manualToggle = byId('manualToggle');
  const manualPopover = byId('manualPopover');
  const manualButtons = Array.from(document.querySelectorAll('.manual-btn[data-step]'));
  const lastActionAt = new Map();
  const reportShownForMission = new Set();

  function throttle(key, waitMs = 500) {
    const now = Date.now();
    if (now - (lastActionAt.get(key) || 0) < waitMs) return false;
    lastActionAt.set(key, now);
    return true;
  }

  function setManualOpen(open) {
    if (!manualPopover || !manualToggle) return;
    manualPopover.hidden = !open;
    manualToggle.setAttribute('aria-expanded', String(Boolean(open)));
  }

  function syncControls() {
    const connected = socket.isConnected();
    const active = ui.state.disasterActive === true;
    if (triggerBtn) {
      triggerBtn.disabled = !connected || active;
      triggerBtn.title = !connected
        ? '尚未连接指挥中心，正在自动重连'
        : active ? '救援任务执行中；如需重新演示请先点击重置'
          : '将当前自然语言灾情下发给指挥中心';
    }
    if (triggerBtnText) {
      triggerBtnText.textContent = active
        ? (ui.state.report ? '本轮救援已完成' : '协同救援执行中')
        : connected ? '下发协同救援指令' : '等待链路恢复';
    }
    if (resetBtn) {
      resetBtn.disabled = !connected;
      resetBtn.title = connected ? '重置演示：五机归位、清空标记、事件与报告' : '尚未连接指挥中心';
    }
    if (reportBtn) {
      reportBtn.title = ui.state.report ? '查看本轮救援评估报告' : '投送完成并生成报告后可查看';
    }
    if (manualToggle) {
      manualToggle.disabled = !connected;
      manualToggle.title = connected ? '演示兜底：手动推进步骤' : '尚未连接指挥中心';
    }
    if (useAiSwitch) useAiSwitch.classList.toggle('is-disabled', active);
    if (scenarioText) {
      scenarioText.title = connected ? '输入自然语言灾情，随任务发送给 PC 调度引擎' : '可先编辑；链路恢复后再下发';
    }
    for (const button of manualButtons) {
      button.disabled = !connected || !active;
      button.title = !connected
        ? '尚未连接指挥中心'
        : !active ? '请先触发灾情，再使用手动推进兜底' : '演示兜底：由后端按此步骤推进';
    }
  }

  function rememberReportForMission() {
    const report = ui.state.report;
    if (!report) {
      ui.closeReport();
      if (!ui.state.disasterActive) reportShownForMission.clear();
      return;
    }
    const missionKey = ui.state.missionId || '__current__';
    if (!reportShownForMission.has(missionKey)) {
      reportShownForMission.add(missionKey);
      ui.openReport();
    }
  }

  function extractNodePatches(message) {
    const patches = [];
    if (Array.isArray(message.nodes)) {
      for (const item of message.nodes) patches.push(item);
    } else if (message.node && typeof message.node === 'object') {
      patches.push(message.node);
    } else if (message.data && typeof message.data === 'object'
      && (message.data.nodeId || message.data.id)) {
      patches.push(message.data);
    } else if (message.nodeId || (message.id && NODE_PRESETS.some((p) => p.nodeId === message.id))) {
      patches.push(message);
    }
    return patches.filter((item) => item && typeof item === 'object');
  }

  function handleSnapshot(message) {
    ui.applySnapshot(message);
    if (mapReady) map.renderSnapshot(ui.state);
    if (scene3dReady) scene3d.syncState(ui.state, { snapshot: true });
    rememberReportForMission();
    refreshV5();
    if (!ui.state.disasterActive) setManualOpen(false);
    syncControls();
  }

  function handleNodeUpdate(message) {
    // M1 最终实现：每条 node_update 顶层都带 missionId / aiMode / disasterActive。
    ui.applyMeta(message);
    for (const raw of extractNodePatches(message)) {
      const nodeId = raw.nodeId || raw.id || message.nodeId;
      if (!nodeId || !NODE_PRESETS.some((preset) => preset.nodeId === nodeId)) continue;
      const previous = ui.state.nodes.find((node) => node.nodeId === nodeId);
      const merged = normalizeNode({ ...raw, nodeId }, previous);
      ui.updateNode(merged);
      if (mapReady) map.updateNode(merged);
    }
    // 火情/中继/人员事件都通过 node_update 的顶层完整 markers 到达（不单独发 snapshot）。
    if (message.markers && typeof message.markers === 'object' && !Array.isArray(message.markers)) {
      const normalizedMarkers = normalizeMarkers(message.markers);
      ui.applyMarkers(normalizedMarkers);
      if (mapReady) map.updateMarkers(normalizedMarkers);
    }
    if (mapReady) map.setActive(ui.state.disasterActive === true);
    if (scene3dReady) scene3d.syncState(ui.state, { snapshot: false });
    refreshV5();
    syncControls();
  }

  function extractLogItems(message) {
    if (Array.isArray(message.logs)) return message.logs;
    if (Array.isArray(message.entries)) return message.entries;
    if (message.log !== undefined) return Array.isArray(message.log) ? message.log : [message.log];
    if (message.entry !== undefined) return [message.entry];
    if (message.data && typeof message.data === 'object' && !Array.isArray(message.data)) return [message.data];
    return [message];
  }

  function handleEventLog(message) {
    const items = extractLogItems(message).filter((item) => {
      if (typeof item === 'string') return true;
      return item && typeof item === 'object'
        && (item.message !== undefined || item.text !== undefined || item.msg !== undefined
          || item.content !== undefined || item.detail !== undefined);
    });
    if (items.length > 0) ui.appendLogs(items);
    refreshV5();
  }

  function handleMessage(message) {
    if (!message || typeof message !== 'object') return;
    switch (message.type) {
      case 'snapshot':
        handleSnapshot(message);
        break;
      case 'node_update':
        handleNodeUpdate(message);
        break;
      case 'event_log':
        handleEventLog(message);
        break;
      default:
        // 其他方向的消息不属于大屏，不当作错误。
        break;
    }
  }

  function dispatch(payload) {
    if (!socket.isConnected()) {
      ui.showToast('与指挥中心的连接尚未就绪，请等待顶部链路显示恢复。', 'warn');
      return false;
    }
    const ok = socket.send(payload);
    if (!ok) ui.showToast('指令发送失败，请稍后重试。', 'error');
    return ok;
  }

  triggerBtn?.addEventListener('click', () => {
    if (!socket.isConnected()) {
      ui.showToast('尚未连接指挥中心，正在自动重连。', 'warn');
      return;
    }
    if (ui.state.disasterActive) {
      ui.showToast('救援任务正在进行中，请先点击重置演示。', 'warn');
      return;
    }
    if (!throttle('trigger')) return;
    const text = (scenarioText?.value || '').trim();
    if (!text) {
      ui.showToast('请先输入自然语言灾情描述。', 'warn');
      scenarioText?.focus();
      lastActionAt.delete('trigger');
      return;
    }
    dispatch({
      type: 'trigger_disaster',
      scenarioText: text,
      useAi: Boolean(useAi?.checked),
      timestamp: Date.now(),
    });
  });

  resetBtn?.addEventListener('click', () => {
    if (!throttle('reset')) return;
    if (!dispatch({ type: 'reset_demo', timestamp: Date.now() })) {
      lastActionAt.delete('reset');
      return;
    }
    setManualOpen(false);
    ui.closeReport();
    ui.showToast('重置指令已发送，等待五机归位。', 'info');
  });

  reportBtn?.addEventListener('click', () => {
    if (!throttle('report')) return;
    if (!ui.openReport()) lastActionAt.delete('report');
  });

  manualToggle?.addEventListener('click', () => {
    if (!ui.state.disasterActive && !manualPopover.hidden) {
      setManualOpen(false);
      return;
    }
    setManualOpen(manualPopover.hidden);
  });

  for (const button of manualButtons) {
    button.addEventListener('click', () => {
      const step = button.getAttribute('data-step');
      if (!MANUAL_STEPS.has(step)) return;
      if (!socket.isConnected()) {
        ui.showToast('尚未连接指挥中心，无法推进。', 'warn');
        return;
      }
      if (!ui.state.disasterActive) {
        ui.showToast('请先触发森林火灾救援，再使用手动推进兜底。', 'warn');
        return;
      }
      const key = `manual:${step}`;
      if (!throttle(key)) return;
      if (dispatch({ type: 'manual_step', step, timestamp: Date.now() })) setManualOpen(false);
    });
  }

  useAi?.addEventListener('change', () => {
    useAiSwitch?.classList.toggle('is-on', useAi.checked);
    useAiSwitch?.classList.toggle('is-off', !useAi.checked);
  });

  document.addEventListener('click', (event) => {
    if (!manualPopover || manualPopover.hidden) return;
    if (manualPopover.contains(event.target) || manualToggle?.contains(event.target)) return;
    setManualOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && manualPopover && !manualPopover.hidden
      && (!byId('reportModal') || byId('reportModal').hidden)) {
      setManualOpen(false);
    }
  });

  const socket = new DashboardSocket();
  socket.onStatusChange((status, detail) => {
    ui.setConnection(status, detail);
    if (scene3dReady) scene3d.setConnection(status === 'connected');
    refreshV5();
    syncControls();
  });
  socket.onMessage(handleMessage);
  syncControls();
  socket.connect();

  // 供浏览器开发者与集成测试做只读诊断，不提供修改状态的后门。
  if (window && typeof window === 'object') {
    window.__droneRescueDebug = {
      getState: () => JSON.parse(JSON.stringify(ui.state)),
      getConnectionStatus: () => socket.status,
      isMapReady: () => mapReady,
      isScene3DReady: () => scene3dReady,
      getMapView: () => (mapPanel ? mapPanel.dataset.view : 'unknown'),
      isMapExpanded: () => Boolean(mapPanel && mapPanel.classList.contains('is-expanded')),
      getRailTab: () => activeRailTab,
      getLayoutMode: () => (artboard?.classList.contains('is-v5-mode') ? 'focus' : 'overview'),
      isV5CommandOpen: () => Boolean(artboard?.classList.contains('is-v5-command-open')),
      isV5AlertsOpen: () => Boolean(artboard?.classList.contains('is-v5-alerts-open')),
      getV5Selected: () => (v5Ui ? v5Ui.selected : null),
      getScene3DState: () => (scene3dReady ? JSON.parse(JSON.stringify(scene3d.getDebugState())) : null),
    };
  }
}

main().catch((error) => {
  console.error('[DroneRescue] 指挥大屏启动失败', error);
  const region = document.getElementById('toastRegion');
  if (region) {
    const toast = document.createElement('div');
    toast.className = 'toast is-error';
    toast.textContent = '指挥大屏启动失败，请打开浏览器控制台查看错误。';
    region.appendChild(toast);
  }
});
