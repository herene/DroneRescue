/**
 * DroneRescue 指挥大屏入口：组装 DashboardSocket、RescueMap 与 DashboardUI。
 * 业务规则只有一条：所有状态以服务端 snapshot / node_update / event_log 为准，
 * 页面不自行编造航迹、进度或救援成功。
 */

import { DashboardSocket } from './websocket.js';
import { RescueMap } from './map.js';
import {
  DashboardUI,
  NODE_PRESETS,
  normalizeMarkers,
  normalizeNode,
} from './dashboard.js';

const MANUAL_STEPS = new Set(['fire_detected', 'relay_ready', 'person_found', 'delivery_done']);

function byId(id) {
  return document.getElementById(id);
}

async function main() {
  const ui = new DashboardUI(document);
  ui.startClock();
  ui.renderAll();

  const map = new RescueMap();
  let mapReady = false;
  try {
    await map.init(byId('mapContainer'));
    mapReady = true;
  } catch (error) {
    console.error('[DroneRescue] 地图初始化失败', error);
    const container = byId('mapContainer');
    if (container) {
      container.innerHTML = '<div class="map-loading is-error">地图资源加载失败，请检查 assets/rescue-map.svg 是否完整。</div>';
    }
    ui.showToast('救援地图加载失败：请检查本地 assets/rescue-map.svg。', 'error');
  }

  const scenarioText = byId('scenarioText');
  const useAi = byId('useAi');
  const triggerBtn = byId('triggerBtn');
  const resetBtn = byId('resetBtn');
  const reportBtn = byId('reportBtn');
  const manualButtons = Array.from(document.querySelectorAll('.manual-btn[data-step]'));
  const lastActionAt = new Map();
  const reportShownForMission = new Set();

  function throttle(key, waitMs = 500) {
    const now = Date.now();
    if (now - (lastActionAt.get(key) || 0) < waitMs) return false;
    lastActionAt.set(key, now);
    return true;
  }

  function syncControls() {
    const connected = socket.isConnected();
    const disasterActive = ui.state.disasterActive === true;
    if (triggerBtn) {
      triggerBtn.disabled = !connected || disasterActive;
      triggerBtn.title = !connected
        ? '尚未连接指挥中心，正在自动重连'
        : disasterActive
          ? '救援任务进行中；如需重新演示请先点击“重置演示”'
          : '下发当前自然语言灾情与五机初始任务';
    }
    if (resetBtn) {
      resetBtn.disabled = !connected;
      resetBtn.title = connected ? '重置本轮演示：五机归位、清除标记与报告' : '尚未连接指挥中心';
    }
    if (reportBtn) {
      reportBtn.title = ui.state.report
        ? '查看本轮救援评估报告'
        : '物资投送完成并生成报告后可查看';
    }
    if (scenarioText) {
      scenarioText.title = connected ? '输入自然语言灾情，随任务下发给 PC 调度引擎' : '可先编辑，连接恢复后再下发';
    }
    for (const button of manualButtons) {
      button.disabled = !connected || !disasterActive;
      button.title = !connected
        ? '尚未连接指挥中心'
        : !disasterActive
          ? '请先触发灾情，再使用手动推进作为现场兜底'
          : '演示兜底：由后端按此步骤推进，适用于现场某块板临时异常';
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

  function handleSnapshot(message) {
    ui.applySnapshot(message);
    if (mapReady) map.renderSnapshot(ui.state);
    rememberReportForMission();
    syncControls();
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

  function handleNodeUpdate(message) {
    let touched = false;
    // M1 最终实现：每条 node_update 顶层都带 missionId/aiMode/disasterActive。
    if (message.aiMode !== undefined || message.disasterActive !== undefined || message.missionId !== undefined) {
      ui.applyMeta(message);
      touched = true;
    }
    for (const raw of extractNodePatches(message)) {
      const nodeId = raw.nodeId || raw.id || message.nodeId;
      if (!nodeId || !NODE_PRESETS.some((preset) => preset.nodeId === nodeId)) continue;
      const previous = ui.state.nodes.find((node) => node.nodeId === nodeId);
      const merged = normalizeNode({ ...raw, nodeId }, previous);
      ui.updateNode(merged);
      if (mapReady) map.updateNode(merged);
      touched = true;
    }

    // 契约允许 node_update 携带最新的覆盖圈/告警状态；若是部分字段则与旧 markers 合并。
    if (message.markers && typeof message.markers === 'object' && !Array.isArray(message.markers)) {
      const mergedMarkers = { ...ui.state.markers };
      for (const key of ['person', 'fire', 'relay']) {
        if (Object.prototype.hasOwnProperty.call(message.markers, key)) {
          mergedMarkers[key] = message.markers[key];
        }
      }
      const normalizedMarkers = normalizeMarkers(mergedMarkers);
      ui.applyMarkers(normalizedMarkers);
      if (mapReady) map.updateMarkers(normalizedMarkers);
      touched = true;
    }
    if (touched) syncControls();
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
    // 只把明确的日志载体交给规范化器，避免把 type 包装对象误认为日志。
    const items = extractLogItems(message).filter((item) => {
      if (typeof item === 'string') return true;
      return item && typeof item === 'object'
        && (item.message !== undefined || item.text !== undefined || item.msg !== undefined
          || item.content !== undefined || item.detail !== undefined);
    });
    if (items.length > 0) ui.appendLogs(items);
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
        // 其他方向的消息（registered/command/...）不属于大屏，不当作错误。
        break;
    }
  }

  function dispatch(payload) {
    if (!socket.isConnected()) {
      ui.showToast('与指挥中心的连接尚未就绪，请等待顶部状态显示“已连接”。', 'warn');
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
      ui.showToast('救援任务正在进行中，请先点击“重置演示”。', 'warn');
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
    ui.closeReport();
    ui.showToast('重置指令已发送，等待五机归位。', 'info');
  });

  reportBtn?.addEventListener('click', () => {
    if (!throttle('report')) return;
    if (!ui.openReport()) lastActionAt.delete('report');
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
      dispatch({ type: 'manual_step', step, timestamp: Date.now() });
    });
  }

  // 页面初始化后连接层是唯一给按钮解锁的来源；重连时间与按钮状态始终同步。
  const socket = new DashboardSocket();
  socket.onStatusChange((status, detail) => {
    ui.setConnection(status, detail);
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
