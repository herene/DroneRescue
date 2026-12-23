'use strict';

/**
 * MockDrone 断线自动重连专项（真实 WebSocket + 真实 server 实例，临时端口）：
 * 执行中被强制断线 → 旧任务/心跳定时器清空 → 120ms 后自动重连 → 服务端 resumeRoundForNode 重发同一 commandId
 * → 模拟机从头重新执行，到 60% 上报 person_found → 服务端正常派单 → 正常完成并停表。
 * 强制断线发生在首次达到 60% 之前，因此 person_found 只在重连后的执行中上报一次；旧定时器不得补发。
 */

const assert = require('assert');
const { createAppServer } = require('../server');
const { MockDrone } = require('../mock_drones');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
async function waitUntil(pred, label, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (pred()) return;
    await sleep(15);
  }
  throw new Error(`等待超时：${label}`);
}

async function main() {
  const savedPort = process.env.PORT;
  process.env.PORT = '0';
  delete process.env.LLM_API_KEY;
  delete process.env.LLM_API_URL;
  const runtime = createAppServer();
  let drone = null;
  try {
    const port = await runtime.start();
    const url = `ws://127.0.0.1:${port}/ws`;
    const events = [];
    drone = new MockDrone('drone_01', {
      url,
      auto: true,
      log: true,
      tickMs: 55,
      heartbeatMs: 120,
      reconnectDelayMs: 120,
      reconnect: true,
      onEvent: (ev) => events.push(ev),
    });
    await drone.connect();
    console.log(`PASS 初始真实 WS 注册成功，port=${port}，heartbeatTimer=${!!drone.heartbeatTimer}`);
    assert.ok(drone.heartbeatTimer, '连接后应有心跳定时器');

    // 让 drone_03 以 HTTP 降级通道在线，便于验证人员发现后仍会走正常派单护栏（本测试不启动 03 客户端）
    runtime.state.nodes.drone_03.online = true;
    runtime.state.nodes.drone_03.lastSeenAt = Date.now();
    runtime.state.nodes.drone_03.transport = 'http';
    const dispatch = runtime.scheduler.dispatchInitialMission(runtime.state, {
      mode: 'rule_fallback',
      summary: '重连专项测试预案',
      taskReasons: {},
      priorities: {},
    });
    const missionId = dispatch.missionId;
    await waitUntil(() => events.some((e) => e.name === 'command') && drone.status === 'executing' && drone.progress > 0 && drone.progress < 100, '收到 command 并进入执行中');
    assert.ok(drone.taskTimer, '执行中应有步进定时器');
    assert.strictEqual(drone.taskId, `task_${dispatch.seq}_01`);
    console.log(`PASS 进入执行中：progress=${drone.progress}%，taskId=${drone.taskId}，taskTimer 存在`);

    const firstWs = drone.ws;
    const firstCommandId = drone.lastCommandId;
    const eventsBeforeDrop = events.length;
    firstWs.terminate(); // 模拟网络中断/进程被杀（非正常 close）
    await waitUntil(() => drone.registered === false, '客户端感知断线');
    assert.strictEqual(drone.taskTimer, null, '断线后旧任务步进定时器必须清空');
    assert.strictEqual(drone.heartbeatTimer, null, '断线后旧心跳定时器必须清空');
    assert.strictEqual(drone.status, 'idle');
    console.log('PASS 强制断线后 taskTimer=null、heartbeatTimer=null，本地任务归位 idle，无旧定时器继续上报');

    await waitUntil(() => drone.registered === true && drone.ws && drone.ws !== firstWs, '120ms 后自动重连并收到 registered', 4000);
    assert.ok(drone.heartbeatTimer, '重连后心跳定时器重新建立');
    console.log('PASS 自动重连成功（新 WebSocket 连接、registered=true、心跳重建）');

    const cmds = () => events.filter((e) => e.name === 'command');
    await waitUntil(() => cmds().length >= 2, '重连后服务端补发同一 command');
    assert.strictEqual(cmds()[1].payload.commandId, firstCommandId, '重连补发应沿用同一 commandId');
    assert.strictEqual(cmds()[1].payload.taskId, drone.taskId);
    assert.strictEqual(cmds()[1].payload.missionId, missionId);
    console.log(`PASS 重连后收到 resumeRoundForNode 重发原命令：commandId=${firstCommandId}、missionId 一致`);

    const personEvents = () => events.filter((e) => e.name === 'person_found');
    await waitUntil(() => personEvents().length >= 1, '重连后从头执行到 60% 并上报 person_found', 5000);
    assert.ok(events.slice(eventsBeforeDrop).some((e) => e.name === 'person_found'), 'person_found 应发生在断线重连之后');
    assert.strictEqual(events.slice(eventsBeforeDrop).filter((e) => e.name === 'fire_detected' || e.name === 'relay_ready').length, 0, 'drone_01 不应发其他角色事件');

    await waitUntil(() => drone.status === 'completed' && drone.progress === 100 && drone.taskTimer === null, '重连后的任务执行完成并停表', 5000);
    assert.strictEqual(events.filter((e) => e.name === 'task_result' && e.payload.result === 'completed').length, 1, '本轮只应上报一次 completed');
    assert.strictEqual(runtime.state.round.deliveryDispatched === true, true, '首次/重复 person_found 已在首报时派发过 03');
    console.log(`PASS 重连后任务完成到 100%：taskTimer=null，task_result completed 共 ${events.filter((e) => e.name === 'task_result').length} 次，person_found 共 ${personEvents().length} 次`);

    await sleep(180);
    assert.strictEqual(drone.registered, true, '完成后连接保持');
    drone.close();
    assert.strictEqual(drone.heartbeatTimer, null);
    assert.strictEqual(drone.taskTimer, null);
    assert.strictEqual(drone.reconnectTimer, null);
    await sleep(320);
    assert.strictEqual(drone.registered, false, '显式 close 后不应自动重连');
    assert.strictEqual(drone.heartbeatTimer, null);
    console.log('PASS 显式 close() 后不重连，心跳/任务/重连定时器全部为空，无定时器泄漏');

    console.log('========== MockDrone 断线重连专项：全部通过 ==========');
  } finally {
    if (drone) drone.close();
    await runtime.stop();
    if (savedPort === undefined) delete process.env.PORT;
    else process.env.PORT = savedPort;
  }
}

main().catch((e) => {
  console.error('MockDrone 重连专项失败：', e && e.stack ? e.stack : e);
  process.exitCode = 1;
});
