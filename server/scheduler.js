'use strict';

/**
 * DroneRescue 确定性任务调度与安全规则引擎。
 * 所有下发命令统一经过 checkSafetyGuard：
 *   1. 节点必须在线；
 *   2. 电量不得低于 25%；
 *   3. 目标坐标 x/y 必须在 [0,100]；
 *   4. 同一 missionId 轮次内 drone_03 投送任务只派发一次。
 * 规则引擎是固定的，AI 只做语义解析与任务理由说明，不能绕过护栏（防提示词注入）。
 */

const {
  MSG,
  NODE_IDS,
  makeCommand,
  makeReset,
  makeFleetSummary,
} = require('./protocol');
const {
  IDLE_MISSION_ID,
  BASE_POSITION,
  createRoundState,
  addLog,
  cloneMarkers,
  emitNodeUpdate,
  emitSnapshot,
  enqueuePending,
} = require('./state');
const { generateRescueReport } = require('./aiAgent');

const MIN_BATTERY = 25;
const DELIVERY_TARGET = Object.freeze({ x: 30, y: 45 });
const SAFETY_RULES = Object.freeze([
  '仅向在线节点派发任务',
  '节点电量低于 25% 时拒绝派发新任务',
  '目标坐标必须位于 [0,100] 空域边界内',
  '同一 missionId 轮次内 drone_03 投送任务只允许派发一次',
]);

const ROLE_MISSIONS = Object.freeze({
  drone_01: Object.freeze({
    action: 'search',
    taskName: '搜索 A 区人员',
    zone: 'A',
    targetPosition: Object.freeze({ x: 25, y: 40 }),
    reason: '规则/AI 调度：A 区疑似有徒步人员失联，前往搜索 A 区并确认被困位置',
  }),
  drone_02: Object.freeze({
    action: 'scout',
    taskName: '侦察 C 区火情',
    zone: 'C',
    targetPosition: Object.freeze({ x: 75, y: 68 }),
    reason: '规则/AI 调度：C 区突发森林火灾，前往侦察火情并评估危险半径',
  }),
  drone_04: Object.freeze({
    action: 'relay',
    taskName: '建立 B 区通信中继',
    zone: 'B',
    targetPosition: Object.freeze({ x: 58, y: 25 }),
    reason: '规则/AI 调度：B 区通信盲区，前往建立通信中继，保障回传链路',
  }),
  drone_05: Object.freeze({
    action: 'coordinate',
    taskName: '基地协同巡航',
    zone: 'BASE',
    targetPosition: Object.freeze({ x: 22, y: 76 }),
    reason: '规则/AI 调度：升空至基地观测点，协同汇总全队态势',
  }),
  drone_03: Object.freeze({
    action: 'deliver',
    taskName: '向 A 区投送救援物资',
    zone: 'A',
    targetPosition: DELIVERY_TARGET,
    reason: '规则/AI 调度：A 区发现被困人员，drone_03 自动前往投送急救与饮水物资',
  }),
});

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function validPoint(p) {
  return !!p && isFiniteNum(p.x) && isFiniteNum(p.y) && p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100;
}

/**
 * 确定性安全护栏：不修改任何状态，只返回判断。
 * @param {object} node 节点（内部结构或公开结构皆可，需要 nodeId/online/battery）
 * @param {{x:number,y:number}} targetPosition
 * @param {{state?:object, action?:string}} [ctx] 传入 state+action 时启用同轮防重派检查
 * @returns {{ok:true,nodeId?:string,checks:object}|{ok:false,code:string,reason:string}}
 */
function checkSafetyGuard(node, targetPosition, ctx = {}) {
  if (!node || typeof node !== 'object') {
    return { ok: false, code: 'INVALID_NODE', reason: '节点不存在，拒绝派单' };
  }
  const id = node.nodeId || '未知节点';
  if (!node.online) {
    return { ok: false, code: 'OFFLINE', reason: `${id} 当前离线，拒绝派发新任务` };
  }
  if (!isFiniteNum(node.battery) || node.battery < MIN_BATTERY) {
    return { ok: false, code: 'LOW_BATTERY', reason: `${id} 当前电量 ${node.battery}% 低于 ${MIN_BATTERY}% 安全阈值，拒绝派发新任务` };
  }
  if (!validPoint(targetPosition)) {
    const tx = targetPosition && targetPosition.x;
    const ty = targetPosition && targetPosition.y;
    return { ok: false, code: 'OUT_OF_BOUNDS', reason: `目标坐标 (${tx}, ${ty}) 越界或非法，必须在 [0,100] 范围内，拒绝派单` };
  }
  const ctxState = ctx && ctx.state;
  const action = ctx && ctx.action;
  if (ctxState && ctxState.round && action === 'deliver') {
    const r = ctxState.round;
    if (r.deliveryDispatched || r.deliveryCompleted) {
      return { ok: false, code: 'DUPLICATE_DELIVERY', reason: `同一轮次 ${ctxState.missionId} 内 drone_03 投送任务已派发或完成，禁止重复派单` };
    }
  }
  return { ok: true, nodeId: id, checks: { online: true, battery: true, coords: true, dedup: true } };
}

function recordSafetyIntercept(state, nodeId, guard, action, targetPosition) {
  const evt = {
    timestamp: Date.now(),
    missionId: state.missionId,
    nodeId: nodeId || 'unknown',
    action: action || '',
    code: guard.code,
    reason: guard.reason,
    targetPosition: targetPosition && isFiniteNum(targetPosition.x) && isFiniteNum(targetPosition.y)
      ? { x: targetPosition.x, y: targetPosition.y }
      : null,
  };
  if (state.round) state.round.safetyEvents.push(evt);
  addLog(state, { source: '规则引擎', level: 'danger', message: `安全拦截：${guard.reason}` });
  return evt;
}

function recordRoundEvent(state, evt) {
  if (!state.round) return;
  state.round.events.push(Object.assign({ timestamp: Date.now(), missionId: state.missionId }, evt));
}

function nextCommandId(state, nodeId) {
  state.round.commandCounter += 1;
  return `cmd_${state.round.seq}_${String(nodeId).slice(-2)}_${state.round.commandCounter}`;
}

function nextTaskId(state, nodeId) {
  return `task_${state.round.seq}_${String(nodeId).slice(-2)}`;
}

function pickReason(state, nodeId, fallback) {
  const map = state.ai && state.ai.taskReasons;
  const r = map && typeof map[nodeId] === 'string' ? map[nodeId].trim() : '';
  return r || fallback;
}

/**
 * 下发一条任务命令（唯一出口，统一过护栏）。不广播 snapshot，由调用方决定。
 * @returns {{ok:true,command:object,wsSent:boolean}|{ok:false,guard:object}}
 */
function sendCommand(state, node, spec) {
  const r = state.round;
  const command = makeCommand({
    commandId: spec.commandId || nextCommandId(state, node.nodeId),
    missionId: state.missionId,
    taskId: spec.taskId || nextTaskId(state, node.nodeId),
    target: node.nodeId,
    action: spec.action,
    taskName: spec.taskName,
    zone: spec.zone,
    targetPosition: { x: spec.targetPosition.x, y: spec.targetPosition.y },
    reason: spec.reason,
  });
  const guard = checkSafetyGuard(node, command.targetPosition, { state, action: command.action });
  if (!guard.ok) {
    recordSafetyIntercept(state, node.nodeId, guard, command.action, command.targetPosition);
    return { ok: false, guard };
  }
  r.commands[command.commandId] = command;
  r.roundCommands[node.nodeId] = command;
  r.passedGuards.push({
    timestamp: command.timestamp,
    nodeId: node.nodeId,
    commandId: command.commandId,
    action: command.action,
    targetPosition: { x: command.targetPosition.x, y: command.targetPosition.y },
    checks: guard.checks,
  });
  if (command.action === 'deliver') {
    r.deliveryDispatched = true;
    r.deliveryCommandId = command.commandId;
    r.deliveryTaskId = command.taskId;
  }
  node.targetPosition = { x: command.targetPosition.x, y: command.targetPosition.y };
  node.taskId = command.taskId;
  node.taskName = command.taskName;
  node.missionId = state.missionId;
  let wsSent = false;
  if (node.ws && node.ws.readyState === 1) {
    try {
      node.ws.send(JSON.stringify(command));
      wsSent = true;
    } catch (e) {
      addLog(state, { source: '规则引擎', level: 'warn', message: `向 ${node.nodeId} 直发命令失败：${e.message}，已保留 HTTP 待发队列` });
    }
  }
  // 同时入 HTTP 待发队列，供降级/重连客户端拉取
  enqueuePending(state, node.nodeId, command);
  recordRoundEvent(state, {
    type: 'command',
    nodeId: node.nodeId,
    commandId: command.commandId,
    taskId: command.taskId,
    action: command.action,
    taskName: command.taskName,
    zone: command.zone,
    targetPosition: command.targetPosition,
    reason: command.reason,
    wsSent,
  });
  addLog(state, {
    source: '规则引擎',
    level: 'info',
    message: `下发任务：${node.nodeId}「${command.taskName}」（${command.action}），${command.zone} 区目标 (${command.targetPosition.x}, ${command.targetPosition.y})，任务 ${command.taskId}`,
  });
  emitNodeUpdate(state, node);
  return { ok: true, command, wsSent };
}

/**
 * 启动新一轮救援：生成新 missionId、清旧轮状态、按固定阵位给 01/02/04/05 派单，03 待命。
 * @param {object} state
 * @param {{mode?:string, summary?:string, taskReasons?:object, priorities?:object, keywords?:object, fallbackReason?:string, model?:string, scenarioText?:string}} [customPlan]
 */
function dispatchInitialMission(state, customPlan = {}) {
  const now = Date.now();
  const prevSeq = state.round && state.round.seq ? state.round.seq : 0;
  const seq = prevSeq + 1;
  const prevMission = state.missionId;
  let missionId = `m_${now}`;
  let bump = 0;
  while (missionId === prevMission) {
    bump += 1;
    missionId = `m_${now + bump}`;
  }
  const round = createRoundState(seq);
  round.startedAt = now;
  state.round = round;
  state.missionId = missionId;
  state.disasterActive = true;
  state.markers = { person: null, fire: null, relay: null };
  state.report = null;
  state.logs = [];
  state.pendingHttpCommands.clear();
  if (typeof customPlan.scenarioText === 'string') state.scenarioText = customPlan.scenarioText;
  const mode = customPlan.mode === 'llm' ? 'llm' : 'rule_fallback';
  state.ai = {
    mode,
    configured: !!(state.ai && state.ai.configured),
    summary: typeof customPlan.summary === 'string' ? customPlan.summary : '',
    taskReasons: customPlan.taskReasons && typeof customPlan.taskReasons === 'object' ? customPlan.taskReasons : {},
    priorities: customPlan.priorities && typeof customPlan.priorities === 'object' ? customPlan.priorities : {},
    keywords: customPlan.keywords || null,
    fallbackReason: customPlan.fallbackReason || null,
    model: customPlan.model || null,
  };

  for (const id of NODE_IDS) {
    const n = state.nodes[id];
    n.status = 'idle';
    n.progress = 0;
    n.taskId = '';
    n.taskName = '';
    n.targetPosition = null;
    n.missionId = missionId;
    n.startedAt = null;
    n.completedAt = null;
    n.staleStatusNotified = null;
    n.signalQuality = 'normal';
    // 保留 online / ws / transport / lastSeenAt / battery / position
  }

  const startSource = mode === 'llm' ? 'AI 智能体' : '规则引擎';
  addLog(state, {
    source: startSource,
    level: 'info',
    message: `启动第 ${seq} 轮救援任务（${missionId}，AI 模式 ${mode}）：${state.ai.summary || '按标准协同预案展开搜救'}${state.ai.fallbackReason ? `（AI 降级原因：${state.ai.fallbackReason}）` : ''}`,
  });
  recordRoundEvent(state, {
    type: 'mission_started',
    seq,
    scenarioText: state.scenarioText || '',
    aiMode: mode,
    summary: state.ai.summary || '',
    fallbackReason: state.ai.fallbackReason || null,
  });

  for (const id of ['drone_01', 'drone_02', 'drone_04', 'drone_05']) {
    const node = state.nodes[id];
    const preset = ROLE_MISSIONS[id];
    sendCommand(state, node, {
      action: preset.action,
      taskName: preset.taskName,
      zone: preset.zone,
      targetPosition: { x: preset.targetPosition.x, y: preset.targetPosition.y },
      reason: pickReason(state, id, preset.reason),
    });
  }
  addLog(state, {
    source: '规则引擎',
    level: 'info',
    message: 'drone_03（物资运输无人机）留在基地待命，待 drone_01 发现被困人员后自动投送物资',
  });
  emitSnapshot(state);
  return {
    missionId,
    seq,
    aiMode: mode,
    summary: state.ai.summary,
    taskReasons: state.ai.taskReasons,
    fallbackReason: state.ai.fallbackReason || null,
  };
}

/**
 * 心跳/状态/事件到达时判定是否属于当前有效轮次。
 */
function isCurrentRoundMsg(state, msg) {
  return state.disasterActive === true && !!msg && msg.missionId === state.missionId;
}

function staleDrop(state, msg, kind) {
  addLog(state, {
    source: '设备',
    level: 'warn',
    message: `丢弃过期/错轮 ${kind}：来自 ${msg && msg.nodeId ? msg.nodeId : '未知节点'}，missionId=${msg && msg.missionId ? msg.missionId : '缺失'}，当前轮次 ${state.missionId}${state.disasterActive ? '' : '（当前无进行中的灾情轮次）'}`,
  });
  return { ok: false, ignored: true, reason: 'stale_mission', missionId: state.missionId };
}

/**
 * 处理 fire_detected：仅 drone_02 或 manual_step 可作为来源。
 */
function handleFireDetected(state, msg) {
  if (!isCurrentRoundMsg(state, msg)) return staleDrop(state, msg, MSG.FIRE_DETECTED);
  if (msg.nodeId !== 'drone_02' && msg.nodeId !== 'manual_step') {
    addLog(state, { source: '规则引擎', level: 'warn', message: `拒绝 ${msg.type}：仅 drone_02 可上报火情（来源 ${msg.nodeId}）` });
    return { ok: false, ignored: true, reason: 'invalid_sender' };
  }
  const r = state.round;
  const now = Date.now();
  const manual = msg.nodeId === 'manual_step';
  const pos = { x: msg.position.x, y: msg.position.y };
  const marker = {
    zone: msg.zone || 'C',
    position: pos,
    radius: isFiniteNum(msg.radius) ? msg.radius : 14,
    severity: msg.severity || 'high',
    nodeId: manual ? 'drone_02' : msg.nodeId,
    manual,
    timestamp: now,
  };
  const duplicate = !!r.fireDetected;
  state.markers.fire = marker;
  r.fireDetected = true;
  if (!duplicate || manual) {
    addLog(state, {
      source: manual ? '规则引擎' : '设备',
      level: 'danger',
      message: `高危警报：${marker.zone} 区发现火情，危险半径 ${marker.radius}，等级 ${marker.severity}${manual ? '（指挥员手动兜底触发）' : ''}`,
    });
  }
  if (!duplicate) {
    recordRoundEvent(state, { type: 'fire_detected', nodeId: marker.nodeId, zone: marker.zone, position: pos, radius: marker.radius, severity: marker.severity, manual });
  }
  emitSnapshot(state);
  return { ok: true, duplicate, marker };
}

/**
 * 处理 relay_ready：仅 drone_04 或 manual_step 可作为来源。
 */
function handleRelayReady(state, msg) {
  if (!isCurrentRoundMsg(state, msg)) return staleDrop(state, msg, MSG.RELAY_READY);
  if (msg.nodeId !== 'drone_04' && msg.nodeId !== 'manual_step') {
    addLog(state, { source: '规则引擎', level: 'warn', message: `拒绝 ${msg.type}：仅 drone_04 可上报中继就绪（来源 ${msg.nodeId}）` });
    return { ok: false, ignored: true, reason: 'invalid_sender' };
  }
  const r = state.round;
  const now = Date.now();
  const manual = msg.nodeId === 'manual_step';
  const pos = { x: msg.position.x, y: msg.position.y };
  const marker = {
    zone: msg.zone || 'B',
    position: pos,
    radius: isFiniteNum(msg.radius) ? msg.radius : 18,
    nodeId: manual ? 'drone_04' : msg.nodeId,
    manual,
    timestamp: now,
  };
  const duplicate = !!r.relayReady;
  state.markers.relay = marker;
  r.relayReady = true;
  if (!duplicate || manual) {
    addLog(state, {
      source: manual ? '规则引擎' : '设备',
      level: 'info',
      message: `通信中继就绪：${marker.zone} 区中继覆盖圈已建立，中心 (${pos.x}, ${pos.y})，覆盖半径 ${marker.radius}${manual ? '（指挥员手动兜底触发）' : ''}`,
    });
  }
  if (!duplicate) {
    recordRoundEvent(state, { type: 'relay_ready', nodeId: marker.nodeId, zone: marker.zone, position: pos, radius: marker.radius, manual });
  }
  emitSnapshot(state);
  return { ok: true, duplicate, marker };
}

/**
 * 处理 person_found：仅 drone_01 或 manual_step 可作为来源。
 * 首次发现 → 写人员标记 → 过护栏后给 drone_03 派送物资；重复上报不重复派单。
 */
function handlePersonFound(state, msg) {
  if (!isCurrentRoundMsg(state, msg)) return staleDrop(state, msg, MSG.PERSON_FOUND);
  if (msg.nodeId !== 'drone_01' && msg.nodeId !== 'manual_step') {
    addLog(state, { source: '规则引擎', level: 'warn', message: `拒绝 ${msg.type}：仅 drone_01 可上报人员发现（来源 ${msg.nodeId}）` });
    return { ok: false, ignored: true, reason: 'invalid_sender' };
  }
  const r = state.round;
  const now = Date.now();
  const manual = msg.nodeId === 'manual_step';
  const pos = { x: msg.position.x, y: msg.position.y };
  const peopleCount = isFiniteNum(msg.peopleCount) ? msg.peopleCount : 1;
  const confidence = isFiniteNum(msg.confidence) ? msg.confidence : 0.9;
  const duplicateFound = !!r.personFound;
  if (!duplicateFound) {
    r.personFound = true;
    state.markers.person = {
      zone: msg.zone || 'A',
      position: pos,
      peopleCount,
      confidence,
      nodeId: manual ? 'manual_step' : 'drone_01',
      manual,
      timestamp: now,
    };
    addLog(state, {
      source: manual ? '规则引擎' : '设备',
      level: 'info',
      message: `人员发现：${msg.zone || 'A'} 区 (${pos.x}, ${pos.y}) 发现 ${peopleCount} 名被困人员，置信度 ${confidence}${manual ? '（指挥员手动兜底触发）' : ''}`,
    });
    recordRoundEvent(state, {
      type: 'person_found',
      nodeId: manual ? 'drone_01' : msg.nodeId,
      manual,
      zone: msg.zone || 'A',
      position: pos,
      peopleCount,
      confidence,
      targetPosition: { ...DELIVERY_TARGET },
    });
  }
  if (r.deliveryDispatched || r.deliveryCompleted) {
    addLog(state, {
      source: '规则引擎',
      level: 'warn',
      message: `忽略重复 person_found：本轮 ${state.missionId} 已向 drone_03 派发投送任务（${r.deliveryCommandId || '已派发'}），不重复派单`,
    });
    emitSnapshot(state);
    return { ok: true, duplicate: true, dispatched: false, deliveryCommandId: r.deliveryCommandId };
  }
  // 首次发现，或此前派单被护栏拦下（例如 03 当时离线/低电量）：尝试派发投送
  const node03 = state.nodes.drone_03;
  const target = { x: DELIVERY_TARGET.x, y: DELIVERY_TARGET.y };
  const res = sendCommand(state, node03, {
    action: 'deliver',
    taskName: ROLE_MISSIONS.drone_03.taskName,
    zone: 'A',
    targetPosition: target,
    reason: pickReason(state, 'drone_03', ROLE_MISSIONS.drone_03.reason),
  });
  if (res.ok) {
    addLog(state, {
      source: '规则引擎',
      level: 'info',
      message: `自动派单：drone_03 前往 A 区 (${target.x}, ${target.y}) 投送救援物资，任务 ${res.command.taskId}`,
    });
    recordRoundEvent(state, {
      type: 'delivery_dispatched',
      nodeId: 'drone_03',
      commandId: res.command.commandId,
      taskId: res.command.taskId,
      targetPosition: target,
    });
  } else {
    addLog(state, {
      source: '规则引擎',
      level: 'warn',
      message: `投送派单被安全护栏拦截（${res.guard.code}），本轮 drone_03 投送尚未派出，待条件恢复后由 person_found 或手动兜底重试`,
    });
  }
  emitSnapshot(state);
  return { ok: true, duplicate: duplicateFound, dispatched: res.ok, guard: res.guard || null, command: res.command || null };
}

/**
 * 处理 task_result（async：drone_03 完成时生成最终报告）。
 */
async function handleTaskResult(state, msg) {
  if (!isCurrentRoundMsg(state, msg)) return staleDrop(state, msg, MSG.TASK_RESULT);
  const r = state.round;
  const node = state.nodes[msg.nodeId];
  if (!node) return { ok: false, ignored: true, reason: 'unknown_node' };
  const now = Date.now();
  const manual = !!msg.manual;
  const completed = msg.result === 'completed';

  if (msg.nodeId === 'drone_03' && completed && r.deliveryCompleted) {
    addLog(state, { source: '规则引擎', level: 'warn', message: `忽略重复投送完成回报：本轮 ${state.missionId} 已完成 drone_03 投送并生成报告` });
    return { ok: true, duplicate: true, reportGenerated: !!state.report };
  }

  r.taskResults.push({ timestamp: now, nodeId: msg.nodeId, taskId: msg.taskId, result: msg.result, message: msg.message || '', manual });
  if (completed) {
    node.status = 'completed';
    node.progress = 100;
    if (!node.completedAt) node.completedAt = now;
    if (msg.taskId) node.taskId = msg.taskId;
    node.missionId = state.missionId;
  }
  addLog(state, {
    source: manual ? '规则引擎' : '设备',
    level: completed ? 'info' : 'warn',
    message: `${manual ? '手动兜底：' : ''}任务结果：${msg.nodeId} 任务 ${msg.taskId} ${completed ? '已完成' : '上报 ' + msg.result}${msg.message ? '，' + msg.message : ''}`,
  });
  recordRoundEvent(state, {
    type: 'task_result',
    nodeId: msg.nodeId,
    taskId: msg.taskId,
    result: msg.result,
    message: msg.message || '',
    manual,
    completed,
  });
  emitNodeUpdate(state, node);

  if (msg.nodeId !== 'drone_03' || !completed) {
    return { ok: true, completed, reportGenerated: false };
  }

  // 投送完成 → 生成最终报告
  r.deliveryCompleted = true;
  r.deliveryCompletedAt = now;
  r.endedAt = now;
  r.reportPending = true;
  const token = state.missionId;
  let report = null;
  try {
    report = await generateRescueReport(state);
  } catch (e) {
    console.error(`[scheduler] 生成报告异常: ${e && e.message}`);
    report = null;
  }
  if (state.missionId !== token || state.disasterActive !== true || state.round !== r) {
    // 等待报告期间演示被重置或已开启新一轮：旧报告丢弃，不污染新状态
    return { ok: true, reportGenerated: false, discarded: true };
  }
  if (!report) {
    addLog(state, { source: '规则引擎', level: 'warn', message: '救援评估报告生成失败，请检查服务端日志' });
    emitSnapshot(state);
    return { ok: true, reportGenerated: false, error: 'report_generation_failed' };
  }
  r.reportPending = false;
  r.reportCompletedAt = Date.now();
  state.report = report;
  addLog(state, {
    source: report.mode === 'llm' ? 'AI 智能体' : '规则引擎',
    level: 'info',
    message: `救援评估报告已生成（${report.mode === 'llm' ? 'AI 智能体' : '离线结构化模板'}）：${report.title || '救援评估报告'}，五机协同总耗时 ${(report.totalDurationMs / 1000).toFixed(1)} 秒${report.fallbackReason ? `，AI 报告降级原因：${report.fallbackReason}` : ''}`,
  });
  recordRoundEvent(state, { type: 'report_generated', mode: report.mode, title: report.title || '' });
  emitSnapshot(state);
  return { ok: true, reportGenerated: true, report };
}

/**
 * 手动兜底步骤：fire_detected / relay_ready / person_found / delivery_done。
 * 可合理重放（便于演示中人工补触发），但同轮 drone_03 投送只派一次。
 */
async function handleManualStep(state, step) {
  if (!['fire_detected', 'relay_ready', 'person_found', 'delivery_done'].includes(step)) {
    return { ok: false, error: 'invalid_step' };
  }
  if (!state.disasterActive) {
    addLog(state, { source: '规则引擎', level: 'warn', message: `手动兜底 ${step} 被忽略：当前没有进行中的灾情轮次` });
    return { ok: false, ignored: true, reason: 'no_active_mission' };
  }
  const missionId = state.missionId;
  switch (step) {
    case 'fire_detected':
      return handleFireDetected(state, {
        type: MSG.FIRE_DETECTED,
        nodeId: 'manual_step',
        missionId,
        zone: 'C',
        position: { x: 75, y: 68 },
        radius: 14,
        severity: 'high',
        timestamp: Date.now(),
      });
    case 'relay_ready':
      return handleRelayReady(state, {
        type: MSG.RELAY_READY,
        nodeId: 'manual_step',
        missionId,
        zone: 'B',
        position: { x: 58, y: 25 },
        radius: 18,
        timestamp: Date.now(),
      });
    case 'person_found':
      return handlePersonFound(state, {
        type: MSG.PERSON_FOUND,
        nodeId: 'manual_step',
        missionId,
        zone: 'A',
        position: { x: 30, y: 45 },
        peopleCount: 1,
        confidence: 0.95,
        timestamp: Date.now(),
      });
    case 'delivery_done':
      return handleTaskResult(state, {
        type: MSG.TASK_RESULT,
        nodeId: 'drone_03',
        missionId,
        taskId: state.round.deliveryTaskId || `task_${state.round.seq}_03_manual`,
        result: 'completed',
        message: '急救与饮水物资已精准投送至被困人员点（指挥员手动兜底确认）',
        manual: true,
        timestamp: Date.now(),
      });
    default:
      return { ok: false, error: 'invalid_step' };
  }
}

/**
 * 重置演示：旧轮次立即失效（control.epoch 递增、missionId 回到 mission_idle），
 * 不关闭任何已连接 socket。返回 makeReset 消息由 server 广播给在线设备。
 */
function resetDemo(state, reason = '指挥中心重置演示') {
  state.control.epoch = (state.control.epoch || 0) + 1;
  const prevSeq = state.round && state.round.seq ? state.round.seq : 0;
  state.missionId = IDLE_MISSION_ID;
  state.disasterActive = false;
  state.markers = { person: null, fire: null, relay: null };
  state.report = null;
  state.logs = [];
  state.pendingHttpCommands.clear();
  state.scenarioText = '';
  state.round = createRoundState(prevSeq);
  const configured = !!(state.ai && state.ai.configured);
  state.ai = {
    mode: configured ? 'hybrid' : 'rule_fallback',
    configured,
    summary: '',
    taskReasons: {},
    priorities: {},
    keywords: null,
    fallbackReason: null,
    model: null,
  };
  for (const id of NODE_IDS) {
    const n = state.nodes[id];
    n.status = 'idle';
    n.battery = 100;
    n.progress = 0;
    n.position = { x: BASE_POSITION.x, y: BASE_POSITION.y };
    n.targetPosition = null;
    n.missionId = IDLE_MISSION_ID;
    n.taskId = '';
    n.taskName = '';
    n.signalQuality = 'normal';
    n.startedAt = null;
    n.completedAt = null;
    n.staleStatusNotified = null;
    // 保留 online / ws / transport / lastSeenAt
  }
  const resetMsg = makeReset(IDLE_MISSION_ID, reason);
  addLog(state, {
    source: '规则引擎',
    level: 'info',
    message: `演示已重置：${reason}。五机归位基地待命（${BASE_POSITION.x}, ${BASE_POSITION.y}），旧轮次事件全部失效，连接保持`,
  });
  return resetMsg;
}

/**
 * 节点（重新）注册上线后调用：若当前有进行中的轮次，补发/重发该节点的本轮任务。
 * 重发沿用同一 commandId/taskId，不产生重复派单记录。
 */
function resumeRoundForNode(state, nodeId) {
  if (!state.disasterActive) return null;
  const node = state.nodes[nodeId];
  if (!node || !node.online) return null;
  const r = state.round;
  const existing = r.roundCommands[nodeId];
  if (existing) {
    if (existing.action === 'deliver' && r.deliveryCompleted) return null;
    if (node.status === 'completed') return null;
    let wsSent = false;
    if (node.ws && node.ws.readyState === 1) {
      try {
        node.ws.send(JSON.stringify(existing));
        wsSent = true;
      } catch (e) {
        /* 等待 HTTP 拉取 */
      }
    }
    const q = state.pendingHttpCommands.get(nodeId) || [];
    if (!q.some((c) => c.commandId === existing.commandId)) enqueuePending(state, nodeId, existing);
    addLog(state, {
      source: '规则引擎',
      level: 'info',
      message: `节点 ${nodeId} 上线，重发本轮任务 ${existing.taskId}（${existing.action}${wsSent ? '，WS 直发' : '，已入 HTTP 待发队列'}），不重复派单`,
    });
    return existing;
  }
  const preset = ROLE_MISSIONS[nodeId];
  if (!preset || nodeId === 'drone_03') return null;
  if (node.status === 'completed') return null;
  const res = sendCommand(state, node, {
    action: preset.action,
    taskName: preset.taskName,
    zone: preset.zone,
    targetPosition: { x: preset.targetPosition.x, y: preset.targetPosition.y },
    reason: pickReason(state, nodeId, preset.reason),
  });
  return res.ok ? res.command : null;
}

/**
 * 生成发给 drone_05 的 fleet_summary。计数来自真实节点，随状态变化而变，不沿用上一轮。
 */
function buildFleetSummary(state) {
  const nodes = NODE_IDS.map((id) => state.nodes[id]);
  const onlineCount = nodes.filter((n) => n.online).length;
  const executingCount = nodes.filter((n) => n.online && n.status === 'executing').length;
  const completedCount = nodes.filter((n) => n.online && n.status === 'completed').length;
  const r = state.round || {};
  const fire = state.markers.fire;
  const relay = state.markers.relay;
  const person = state.markers.person;
  const fireDetected = !!fire;
  const relayActive = !!relay;
  const personFound = !!person;
  const deliveryCompleted = !!r.deliveryCompleted;
  const parts = [];
  parts.push(`当前 ${onlineCount}/5 架无人机在线`);
  if (fireDetected) parts.push(`C 区火情已确认（危险半径 ${fire.radius}）`);
  else if (state.disasterActive) parts.push('C 区火情侦察进行中');
  if (relayActive) parts.push('B 区通信中继已就绪');
  else if (state.disasterActive) parts.push('B 区通信中继部署中');
  if (deliveryCompleted) parts.push('drone_03 已完成 A 区救援物资投送');
  else if (r.deliveryDispatched) parts.push('drone_03 正飞往 A 区投送救援物资');
  else if (personFound) parts.push('A 区已发现被困人员，等待 drone_03 投送物资');
  else if (state.disasterActive) parts.push('A 区人员搜索进行中');
  if (!state.disasterActive) parts.push('系统待命中');
  else if (r.reportPending) parts.push('正在生成救援评估报告');
  else if (state.report) parts.push('救援评估报告已生成');
  const aiSummary = parts.join('，') + '。';
  return makeFleetSummary({
    missionId: state.missionId,
    onlineCount,
    executingCount,
    completedCount,
    personFound,
    fireDetected,
    relayActive,
    deliveryCompleted,
    aiSummary,
    timestamp: Date.now(),
  });
}

module.exports = {
  MIN_BATTERY,
  DELIVERY_TARGET,
  SAFETY_RULES,
  ROLE_MISSIONS,
  checkSafetyGuard,
  recordSafetyIntercept,
  sendCommand,
  dispatchInitialMission,
  isCurrentRoundMsg,
  handleFireDetected,
  handleRelayReady,
  handlePersonFound,
  handleTaskResult,
  handleManualStep,
  resetDemo,
  resumeRoundForNode,
  buildFleetSummary,
  cloneMarkers,
};
