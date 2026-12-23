'use strict';

/**
 * DroneRescue：低空智援 —— PC 指挥中心后端
 *  Express 静态资源（../public）+ WebSocket（/ws，设备节点/大屏共用）+ HTTP 降级接口。
 *  启动：PORT=8080 node server.js（可选 LLM_API_URL / LLM_API_KEY / LLM_MODEL）。
 */

const express = require('express');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const { WebSocketServer } = require('ws');

const protocol = require('./protocol');
const { MSG, NODE_IDS } = protocol;
const stateModule = require('./state');
const scheduler = require('./scheduler');
const aiAgent = require('./aiAgent');
const VERSION = require('./package.json').version;

function getLocalIPv4s() {
  const list = [];
  let ifaces = {};
  try {
    ifaces = os.networkInterfaces() || {};
  } catch (e) {
    ifaces = {};
  }
  for (const name of Object.keys(ifaces)) {
    for (const addr of ifaces[name] || []) {
      const fam = addr.family;
      if (!(fam === 'IPv4' || fam === 4)) continue;
      if (addr.internal) continue;
      const ip = addr.address;
      if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) continue;
      if (/^169\.254\./.test(ip)) continue;
      let score = 50;
      if (/^192\.168\./.test(ip)) score = 10;
      else if (/^10\./.test(ip)) score = 15;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) score = 20;
      if (/vEthernet|VMware|VirtualBox|WSL|Docker|Loopback|Hyper-V|VPN|Tailscale|Meta|Mihomo|Clash/i.test(name)) score += 100;
      if (/^192\.168\.56\./.test(ip)) score += 5;
      list.push({ name, address: ip, score });
    }
  }
  list.sort((a, b) => a.score - b.score || String(a.name).localeCompare(String(b.name)));
  const primary = list.length ? list[0].address : '127.0.0.1';
  return { primary, ips: list.map(({ name, address }) => ({ name, address })), candidates: list };
}

function createAppServer() {
  const state = stateModule.createInitialState();
  state.ai.configured = aiAgent.isLlmConfigured();
  state.ai.mode = state.ai.configured ? 'hybrid' : 'rule_fallback';

  const dashboards = new Set();
  let triggerBusy = false;
  let offlineTimer = null;
  let summaryTimer = null;
  let started = false;

  const app = express();
  const server = http.createServer(app);

  function safeSend(ws, obj) {
    if (!ws || ws.readyState !== 1) return false;
    try {
      ws.send(JSON.stringify(obj));
      return true;
    } catch (e) {
      return false;
    }
  }

  function broadcastDashboards(message) {
    const text = JSON.stringify(message);
    for (const ws of Array.from(dashboards)) {
      if (!ws || ws.readyState !== 1) {
        dashboards.delete(ws);
        continue;
      }
      try {
        ws.send(text);
      } catch (e) {
        dashboards.delete(ws);
      }
    }
  }

  function dropPendingSummaries(nodeId) {
    const q = state.pendingHttpCommands.get(nodeId);
    if (!q) return;
    for (let i = q.length - 1; i >= 0; i--) {
      if (q[i] && q[i].type === MSG.FLEET_SUMMARY) q.splice(i, 1);
    }
    if (q.length === 0) state.pendingHttpCommands.delete(nodeId);
  }

  // 每 2 秒或状态变化时向 drone_05 推送 fleet_summary；HTTP 模式则进入待发队列（只保留最新一份）
  function pushFleetSummary() {
    try {
      const node = state.nodes.drone_05;
      if (!node || !node.online) return;
      const summary = scheduler.buildFleetSummary(state);
      dropPendingSummaries('drone_05');
      if (node.ws && node.ws.readyState === 1) {
        const sent = safeSend(node.ws, summary);
        if (sent) return;
      }
      stateModule.enqueuePending(state, 'drone_05', summary);
    } catch (e) {
      console.error(`[fleet] 生成/推送 fleet_summary 失败：${e && e.message}`);
    }
  }

  stateModule.setHooks(state, {
    eventLog: (frame) => broadcastDashboards(frame),
    nodeUpdate: (frame) => {
      broadcastDashboards(frame);
      pushFleetSummary();
    },
    snapshot: (snap) => broadcastDashboards(snap),
  });

  // -------------------------------------------------------------------------
  // HTTP 中间件
  // -------------------------------------------------------------------------
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use(express.json({ limit: '256kb' }));

  // -------------------------------------------------------------------------
  // REST / HTTP 降级接口
  // -------------------------------------------------------------------------
  app.get('/api/health', (req, res) => {
    const port = boundPort();
    const ipInfo = getLocalIPv4s();
    res.json({
      ok: true,
      status: 'ok',
      service: 'DroneRescue PC Server',
      version: VERSION,
      port,
      ip: ipInfo.primary,
      ips: ipInfo.ips,
      wsUrl: `ws://${ipInfo.primary}:${port}/ws`,
      onlineCount: stateModule.countOnline(state),
      onlineNodes: NODE_IDS.filter((id) => state.nodes[id].online),
      missionId: state.missionId,
      disasterActive: state.disasterActive,
      aiConfigured: aiAgent.isLlmConfigured(),
      uptimeSec: Math.floor(process.uptime()),
      timestamp: Date.now(),
    });
  });

  // 设备轮询：上报 status（心跳），取走待发命令
  app.post('/api/node/heartbeat', (req, res) => {
    try {
      const v = protocol.validateMessage(req.body);
      if (!v.ok) return res.status(400).json({ ok: false, error: v.error });
      if (v.type !== MSG.STATUS) return res.status(400).json({ ok: false, error: `heartbeat 仅接受 status 消息，收到 ${v.type}` });
      const msg = v.message;
      const result = stateModule.handleStatusMessage(state, msg, { via: 'http' });
      if (!result.ok) return res.status(400).json({ ok: false, error: '心跳被拒绝（未知节点）' });
      const commands = stateModule.drainPendingCommands(state, msg.nodeId);
      res.json({ ok: true, commands, missionId: state.missionId, timestamp: Date.now() });
    } catch (e) {
      console.error(`[http] heartbeat 处理异常：${e && e.message}`);
      res.status(500).json({ ok: false, error: '服务端处理异常' });
    }
  });

  // 设备轮询/直连：注册与业务事件上报
  app.post('/api/node/event', async (req, res) => {
    try {
      const v = protocol.validateMessage(req.body);
      if (!v.ok) return res.status(400).json({ ok: false, error: v.error });
      const msg = v.message;
      switch (msg.type) {
        case MSG.REGISTER: {
          const node = stateModule.registerNode(state, msg, { via: 'http' });
          if (!node) return res.status(400).json({ ok: false, error: '未知节点' });
          console.log(`[http] register ${msg.nodeId} role=${msg.role} device="${msg.deviceName || ''}"`);
          scheduler.resumeRoundForNode(state, msg.nodeId);
          const ack = protocol.makeRegistered(msg.nodeId, { success: true, missionId: state.missionId, message: '节点注册成功' });
          return res.json(Object.assign({ ok: true }, ack));
        }
        case MSG.FIRE_DETECTED:
        case MSG.RELAY_READY: {
          const r = msg.type === MSG.FIRE_DETECTED ? scheduler.handleFireDetected(state, msg) : scheduler.handleRelayReady(state, msg);
          pushFleetSummary();
          return res.json({ ok: true, accepted: r.ok !== false && !r.ignored, ignored: !!r.ignored, duplicate: !!r.duplicate, reason: r.reason || null, missionId: state.missionId });
        }
        case MSG.PERSON_FOUND: {
          const r = scheduler.handlePersonFound(state, msg);
          pushFleetSummary();
          return res.json({
            ok: true,
            accepted: r.ok !== false && !r.ignored,
            ignored: !!r.ignored,
            duplicate: !!r.duplicate,
            dispatched: !!r.dispatched,
            guard: r.guard ? { code: r.guard.code, reason: r.guard.reason } : null,
            reason: r.reason || null,
            missionId: state.missionId,
          });
        }
        case MSG.TASK_RESULT: {
          const r = await scheduler.handleTaskResult(state, msg);
          pushFleetSummary();
          return res.json({
            ok: true,
            accepted: r.ok !== false && !r.ignored,
            ignored: !!r.ignored,
            duplicate: !!r.duplicate,
            reportGenerated: !!r.reportGenerated,
            discarded: !!r.discarded,
            reason: r.reason || r.error || null,
            missionId: state.missionId,
          });
        }
        default:
          return res.status(400).json({ ok: false, error: `/api/node/event 不支持消息类型 ${msg.type}` });
      }
    } catch (e) {
      console.error(`[http] event 处理异常：${e && e.message}`);
      if (!res.headersSent) res.status(500).json({ ok: false, error: '服务端处理异常' });
    }
  });

  // 统一错误处理（含 JSON 解析错误）
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (res.headersSent) return;
    const status = err && (err.status || err.statusCode) ? (err.status || err.statusCode) : 400;
    const message = err && err.type === 'entity.parse.failed' ? '请求体不是合法 JSON' : (err && err.message ? err.message : '请求处理失败');
    res.status(status >= 400 && status < 600 ? status : 400).json({ ok: false, error: message });
  });

  // -------------------------------------------------------------------------
  // WebSocket
  // -------------------------------------------------------------------------
  const wss = new WebSocketServer({ server, path: '/ws' });

  function isBoundDevice(ws, msg) {
    return ws._kind === 'device' && ws._nodeId === msg.nodeId && state.nodes[msg.nodeId] && state.nodes[msg.nodeId].ws === ws;
  }

  function handleResetDemo(reason) {
    const why = typeof reason === 'string' && reason.trim() ? reason : '指挥中心重置演示';
    const resetMsg = scheduler.resetDemo(state, why);
    // 不关闭任何已连 socket；向在线设备发 reset。WS 直发；HTTP/无 ws 的在线节点入待发队列。
    for (const id of NODE_IDS) {
      const node = state.nodes[id];
      let sent = false;
      if (node.ws && node.ws.readyState === 1) sent = safeSend(node.ws, resetMsg);
      if (!sent && node.online) stateModule.enqueuePending(state, id, resetMsg);
    }
    console.log(`[reset_demo] ${resetMsg.reason}（missionId=${state.missionId}），已向在线设备下发 reset，连接保持`);
    stateModule.emitSnapshot(state);
    pushFleetSummary();
  }

  async function handleTrigger(msg) {
    if (triggerBusy) {
      stateModule.addLog(state, { source: '规则引擎', level: 'warn', message: '上一轮灾情触发方案仍在解析中，忽略重复的 trigger_disaster' });
      return;
    }
    triggerBusy = true;
    try {
      const epochBefore = state.control.epoch;
      const scenarioText = typeof msg.scenarioText === 'string' ? msg.scenarioText : '';
      const useAi = msg.useAi !== false;
      console.log(`[trigger] 收到 trigger_disaster：scenarioText="${scenarioText}" useAi=${useAi}`);
      stateModule.addLog(state, { source: '规则引擎', level: 'info', message: `指挥台触发灾情：“${scenarioText || '标准预案'}”，正在解析调度方案（${useAi ? '优先 AI 智能体，3 秒超时自动降级' : '按指令使用离线规则引擎'}）` });
      const nodesView = stateModule.listPublicNodes(state);
      let plan;
      try {
        plan = await aiAgent.planWithAi(scenarioText, nodesView, { useAi });
      } catch (e) {
        plan = null;
      }
      if (!plan || typeof plan !== 'object') {
        plan = { mode: 'rule_fallback', summary: '离线规则引擎：按标准协同预案展开搜救', taskReasons: {}, priorities: {}, keywords: null, fallbackReason: 'plan_unavailable' };
      }
      if (state.control.epoch !== epochBefore) {
        console.warn('[trigger] 方案返回前演示已被重置，丢弃本次调度（旧轮触发不生效）');
        return;
      }
      state.scenarioText = scenarioText;
      const result = scheduler.dispatchInitialMission(state, Object.assign({}, plan, { scenarioText }));
      console.log(`[trigger] 已启动 missionId=${result.missionId} seq=${result.seq} aiMode=${result.aiMode}${result.fallbackReason ? ' fallbackReason=' + result.fallbackReason : ''} summary=${JSON.stringify(result.summary)}`);
      pushFleetSummary();
    } catch (e) {
      console.error(`[trigger] 处理异常：${e && e.stack ? e.stack : e}`);
      try {
        stateModule.addLog(state, { source: '规则引擎', level: 'warn', message: '灾情触发处理异常，已记录服务端日志' });
      } catch (_) {
        /* ignore */
      }
    } finally {
      triggerBusy = false;
    }
  }

  async function handleWsMessage(ws, raw) {
    let text;
    if (typeof raw === 'string') text = raw;
    else if (Buffer.isBuffer(raw)) text = raw.toString('utf8');
    else if (Array.isArray(raw)) text = Buffer.concat(raw).toString('utf8');
    else if (raw && typeof raw.toString === 'function') text = raw.toString('utf8');
    else text = String(raw);

    const parsed = protocol.validateMessage(text);
    if (!parsed.ok) {
      console.warn(`[ws] 丢弃非法消息：${parsed.error}`);
      let obj = null;
      try {
        obj = JSON.parse(text);
      } catch (e) {
        obj = null;
      }
      if (obj && obj.type === MSG.REGISTER && ws.readyState === 1) {
        safeSend(ws, protocol.makeRegistered(typeof obj.nodeId === 'string' ? obj.nodeId : 'unknown', {
          success: false,
          missionId: state.missionId,
          message: `注册失败：${parsed.error}`,
        }));
      }
      return;
    }
    const msg = parsed.message;

    switch (msg.type) {
      case MSG.REGISTER: {
        if (ws._kind === 'dashboard') {
          dashboards.delete(ws);
          ws._dashboard = false;
        }
        if (ws._kind === 'device' && ws._nodeId && ws._nodeId !== msg.nodeId) {
          stateModule.unbindNodeSocket(state, ws._nodeId, ws);
        }
        const node = state.nodes[msg.nodeId];
        const oldWs = node ? node.ws : null;
        ws._kind = 'device';
        ws._nodeId = msg.nodeId;
        const registered = stateModule.registerNode(state, msg, { via: 'ws', ws });
        if (!registered) {
          safeSend(ws, protocol.makeRegistered(msg.nodeId, { success: false, missionId: state.missionId, message: '未知节点' }));
          return;
        }
        safeSend(ws, protocol.makeRegistered(msg.nodeId, { success: true, missionId: state.missionId, message: '节点注册成功' }));
        console.log(`[ws] register ${msg.nodeId} role=${msg.role} device="${msg.deviceName || ''}"${oldWs && oldWs !== ws ? '（替换旧连接）' : ''}`);
        scheduler.resumeRoundForNode(state, msg.nodeId);
        return;
      }
      case MSG.DASHBOARD_REGISTER: {
        if (ws._kind === 'device' && ws._nodeId) {
          stateModule.unbindNodeSocket(state, ws._nodeId, ws);
          ws._nodeId = null;
        }
        ws._kind = 'dashboard';
        ws._dashboard = true;
        dashboards.add(ws);
        safeSend(ws, stateModule.buildSnapshot(state));
        console.log(`[ws] dashboard_register，当前大屏连接数 ${dashboards.size}`);
        return;
      }
      case MSG.STATUS: {
        if (!isBoundDevice(ws, msg)) {
          console.warn(`[ws] 丢弃未绑定/旧连接迟到的 status：nodeId=${msg.nodeId}`);
          return;
        }
        stateModule.handleStatusMessage(state, msg, { via: 'ws' });
        return;
      }
      case MSG.FIRE_DETECTED: {
        if (!isBoundDevice(ws, msg)) {
          console.warn(`[ws] 丢弃未绑定/旧连接迟到的 fire_detected：nodeId=${msg.nodeId}`);
          return;
        }
        scheduler.handleFireDetected(state, msg);
        pushFleetSummary();
        return;
      }
      case MSG.RELAY_READY: {
        if (!isBoundDevice(ws, msg)) {
          console.warn(`[ws] 丢弃未绑定/旧连接迟到的 relay_ready：nodeId=${msg.nodeId}`);
          return;
        }
        scheduler.handleRelayReady(state, msg);
        pushFleetSummary();
        return;
      }
      case MSG.PERSON_FOUND: {
        if (!isBoundDevice(ws, msg)) {
          console.warn(`[ws] 丢弃未绑定/旧连接迟到的 person_found：nodeId=${msg.nodeId}`);
          return;
        }
        scheduler.handlePersonFound(state, msg);
        pushFleetSummary();
        return;
      }
      case MSG.TASK_RESULT: {
        if (!isBoundDevice(ws, msg)) {
          console.warn(`[ws] 丢弃未绑定/旧连接迟到的 task_result：nodeId=${msg.nodeId}`);
          return;
        }
        await scheduler.handleTaskResult(state, msg);
        pushFleetSummary();
        return;
      }
      case MSG.TRIGGER_DISASTER: {
        if (ws._kind === 'device') {
          console.warn(`[ws] 忽略设备连接发来的 trigger_disaster：${ws._nodeId}`);
          return;
        }
        await handleTrigger(msg);
        return;
      }
      case MSG.RESET_DEMO: {
        if (ws._kind === 'device') {
          console.warn(`[ws] 忽略设备连接发来的 reset_demo：${ws._nodeId}`);
          return;
        }
        handleResetDemo(msg.reason || '指挥中心重置演示');
        return;
      }
      case MSG.MANUAL_STEP: {
        if (ws._kind === 'device') {
          console.warn(`[ws] 忽略设备连接发来的 manual_step：${ws._nodeId}`);
          return;
        }
        const r = await scheduler.handleManualStep(state, msg.step);
        pushFleetSummary();
        console.log(`[manual] step=${msg.step} ok=${r && r.ok !== false}${r && r.reason ? ' reason=' + r.reason : ''}${r && r.guard ? ' guard=' + r.guard.code : ''}${r && r.reportGenerated ? ' reportGenerated=true' : ''}`);
        return;
      }
      default:
        // registered/reset/command 等服务端下行类型被客户端误发回来时直接忽略
        return;
    }
  }

  function onSocketClose(ws) {
    if (ws._dashboard || ws._kind === 'dashboard') {
      dashboards.delete(ws);
      ws._dashboard = false;
      console.log(`[ws] dashboard 断开，当前大屏连接数 ${dashboards.size}`);
    }
    if (ws._nodeId) {
      const node = state.nodes[ws._nodeId];
      const wasBound = !!(node && node.ws === ws);
      stateModule.unbindNodeSocket(state, ws._nodeId, ws);
      if (wasBound) {
        // 不立即判离线：保留 6 秒心跳宽限，由离线巡检决定
        console.log(`[ws] ${ws._nodeId} 的 socket 已关闭，进入心跳宽限期`);
      } else {
        console.log(`[ws] ${ws._nodeId} 的旧 socket 已关闭（当前连接已被新连接替换，忽略）`);
      }
    }
  }

  wss.on('connection', (ws, req) => {
    ws._kind = 'unknown';
    ws._nodeId = null;
    ws._dashboard = false;
    const remote = req && req.socket ? req.socket.remoteAddress : '';
    ws.on('message', (data) => {
      handleWsMessage(ws, data).catch((err) => {
        console.error(`[ws] 消息处理异常（${remote}）：${err && err.stack ? err.stack : err}`);
      });
    });
    ws.on('close', () => onSocketClose(ws));
    ws.on('error', (err) => {
      console.warn(`[ws] socket 错误（${remote}）：${err && err.message ? err.message : err}`);
    });
  });

  function boundPort() {
    const addr = server.address();
    return addr && typeof addr === 'object' ? addr.port : requestedPort;
  }

  const requestedPort = Number(process.env.PORT || 8080);
  const listenPort = Number.isFinite(requestedPort) && requestedPort >= 0 ? requestedPort : 8080;

  function printBanner(port) {
    const ipInfo = getLocalIPv4s();
    const ip = ipInfo.primary;
    const lines = [
      '============================================================',
      `  DroneRescue：低空智援 · PC 指挥中心后端 v${VERSION}`,
      `  监听地址: 0.0.0.0:${port}（HTTP + WebSocket）`,
      `  本机健康检查: http://127.0.0.1:${port}/api/health`,
      `  局域网 WebSocket 地址: ws://${ip}:${port}/ws`,
      `  局域网 HTTP 地址: http://${ip}:${port}/`,
    ];
    if (ipInfo.ips.length > 1) {
      lines.push(`  其他可用 IPv4: ${ipInfo.ips.slice(1).map((x) => `${x.address}(${x.name})`).join(', ')}`);
    }
    if (ip === '127.0.0.1') lines.push('  [提示] 未检测到非回环 IPv4，仅本机可访问');
    lines.push(`  AI 模式: ${aiAgent.isLlmConfigured() ? '已配置 LLM（3 秒超时自动降级离线规则引擎）' : '未配置 LLM_API_KEY，全程离线规则引擎'}`);
    lines.push(`  心跳约定: 设备每 1.5 秒 status；超过 6 秒未上报判离线`);
    lines.push('============================================================');
    for (const l of lines) console.log(l);
  }

  function start() {
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        reject(err);
      };
      server.once('error', onError);
      server.listen(listenPort, '0.0.0.0', () => {
        server.removeListener('error', onError);
        started = true;
        const port = boundPort();
        offlineTimer = stateModule.startOfflineMonitor(state);
        summaryTimer = setInterval(() => pushFleetSummary(), 2000);
        printBanner(port);
        resolve(port);
      });
    });
  }

  async function stop() {
    if (offlineTimer) clearInterval(offlineTimer);
    if (summaryTimer) clearInterval(summaryTimer);
    offlineTimer = null;
    summaryTimer = null;
    for (const client of Array.from(wss.clients)) {
      try {
        client.terminate();
      } catch (e) {
        /* ignore */
      }
    }
    dashboards.clear();
    await new Promise((resolve) => {
      try {
        wss.close(() => resolve());
      } catch (e) {
        resolve();
      }
    });
    if (started) {
      await new Promise((resolve) => {
        try {
          server.close(() => resolve());
        } catch (e) {
          resolve();
        }
      });
      if (typeof server.closeAllConnections === 'function') {
        try {
          server.closeAllConnections();
        } catch (e) {
          /* ignore */
        }
      }
    }
    started = false;
  }

  return { app, server, wss, state, dashboards, aiAgent, scheduler, stateModule, protocol, start, stop, pushFleetSummary };
}

if (require.main === module) {
  const runtime = createAppServer();
  runtime
    .start()
    .then((port) => {
      console.log(`[ready] DroneRescue PC 后端已启动，端口 ${port}`);
    })
    .catch((err) => {
      console.error(`启动失败：${err && err.message ? err.message : err}`);
      process.exit(1);
    });
  let stopping = false;
  const shutdown = (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`[shutdown] 收到 ${signal}，正在关闭服务...`);
    const force = setTimeout(() => process.exit(0), 1200);
    if (force.unref) force.unref();
    runtime
      .stop()
      .then(() => process.exit(0))
      .catch(() => process.exit(0));
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGBREAK', () => shutdown('SIGBREAK'));
}

module.exports = { createAppServer, getLocalIPv4s };
