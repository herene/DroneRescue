# 成员 1 任务书：PC 指挥中心服务端、规则与 AI 双模调度引擎

- **认领开发板**：`RoboPi-05`（`drone_05` · 综合协调无人机）
- **独占文件目录**：`DroneRescue/server/`（以下 6 个文件由你全权负责，严禁修改 `public/` 和 `ohos-client/`）
  - `server/package.json`
  - `server/protocol.js`
  - `server/state.js`
  - `server/scheduler.js`
  - `server/aiAgent.js`
  - `server/server.js`
  - `server/mock_drones.js`（关键提效工具：供全组第 1 小时无真板联调）
- **唯一协议参考**：`plan-v2/00-DroneRescue-总架构与接口契约.md` 第四节

---

## 一、核心工程目标（你交付什么算合格）
1. 启动一个监听 `0.0.0.0:8080` 的 Node.js 服务，同时托管 `public/` 静态网页、WebSocket 路径 `/ws` 以及降级 HTTP 接口（`/api/node/heartbeat`、`/api/node/event`、`/api/health`）。
2. 维护 5 架无人机实时状态、任务轮次 `missionId` 隔离、6 秒心跳离线判定、全事件驱动调度（火情、中继、发现人员自动派 03 投送、投送完成出报告）以及向 `drone_05` 推送 `fleet_summary`。
3. 提供「AI 决策 + 确定性安全规则引擎」双模调度：无外网或超时 3 秒自动无感降级，绝不报错阻塞。
4. 提供 `mock_drones.js`，一条命令启动 5 个虚拟无人机客户端，让成员 2 和成员 5 在第 1 小时不用等开发板就能跑完整套救援演示。

---

## 二、逐文件实现规范（直接照着写）

### 1. `server/protocol.js`
- 导出消息类型常量 `MSG`（严格对齐总契约 15 种 `type` 字符串）。
- 导出 `validateMessage(raw)`：校验 JSON 格式、`type` 合法性、关键字段（如 `register` 必含 `nodeId`/`role`；`status` 必含 `nodeId`/`position.x`/`position.y`）。
- 导出消息构造函数：`makeRegistered`、`makeCommand`、`makeReset`、`makeSnapshot`、`makeNodeUpdate`、`makeEventLog`、`makeFleetSummary`（统一自动补 `timestamp: Date.now()`）。

### 2. `server/state.js`
- 初始化 5 个预设节点槽位（`drone_01` 到 `drone_05`），默认均位于基地 `{ x: 12, y: 82 }`，`online: false`，`status: 'idle'`，`battery: 100`，`progress: 0`。
- 维护全局状态对象：`missionId`、`disasterActive`、`markers: { person, fire, relay }`、`logs`（保留最近 100 条）、`report`、`pendingHttpCommands: Map<nodeId, Array>`（供 HTTP 降级轮询拉取命令）。
- **必须防坑的 Socket 绑定逻辑**：
  - `bindNodeSocket(nodeId, ws)`：若该 `nodeId` 之前已有旧 `ws` 且未关闭，先 `terminate()` 旧连接再绑定新 `ws`。
  - `unbindNodeSocket(nodeId, closedWs)`：**必须判断 `if (node.ws === closedWs)` 才置空**，严禁旧连接延迟关闭时误杀刚重连的新连接。
- **6 秒离线检测**：启动 `setInterval(..., 1000)`，当 `node.online && Date.now() - node.lastSeenAt > 6000` 时标为 `online = false`，写入一条日志并广播 `node_update`。
- **轮次防串**：收到带 `missionId` 的业务事件（`person_found`/`fire_detected`/`relay_ready`/`task_result`）时，若与当前 `state.missionId` 不一致直接丢弃并打 warn 日志。

### 3. `server/scheduler.js`
- **硬性安全护栏函数 `checkSafetyGuard(node, targetPosition)`**：
  - 节点在线检查；
  - 电量检查：`battery < 25` 拒绝派发新任务并写安全拦截日志；
  - 坐标合法性：`x` 和 `y` 必须在 `[0, 100]` 范围内；
  - 防重派检查：同一 `missionId` 下，`drone_03` 投送任务只派发一次。
- **四个核心调度函数**：
  1. `dispatchInitialMission(state, customPlan)`：生成新 `missionId = 'm_' + Date.now()`，置 `disasterActive = true`，给 `drone_01` 派 A 区 `search`、给 `drone_02` 派 C 区 `scout`、给 `drone_04` 派 B 区 `relay`、给 `drone_05` 派基地巡航 `coordinate`，`drone_03` 留基地待命。
  2. `handleFireDetected(state, msg)`：更新 `markers.fire`，写高危日志，广播大屏。
  3. `handleRelayReady(state, msg)`：更新 `markers.relay`，写中继建立日志，广播大屏。
  4. `handlePersonFound(state, msg)`：校验发送者为 `drone_01`（或来自 `manual_step`），更新 `markers.person`，通过 `checkSafetyGuard` 后向 `drone_03` 下发 `action: 'deliver'` 到 `msg.position`。
  5. `handleTaskResult(state, msg)`：当 `drone_03` 上报 `completed` 时，触发生成最终救援报告并广播 `snapshot`。
- 导出 `buildFleetSummary(state)`：生成发给 `drone_05` 的 `fleet_summary` JSON。

### 4. `server/aiAgent.js`
- 读取环境变量 `LLM_API_URL`、`LLM_API_KEY`、`LLM_MODEL`（默认关闭或空 Key 时走离线模式，绝不崩溃）。
- 导出 `async planWithAi(scenarioText, nodes)`：
  - 若配置了 Key 且前端 `useAi === true`，使用 Node 18+ 原生 `fetch` + `AbortController`（**严格 3000 毫秒超时**）请求大模型，要求返回 JSON 理由和优先级说明；
  - 超时或无 Key 时，执行本地中文关键词解析（识别“火”“盲区”“失联”“优先”等词），返回 `{ mode: 'rule_fallback' | 'llm', summary, taskReasons }`。
- 导出 `async generateRescueReport(state)`：任务结束后生成包含「灾情概述、五机协同耗时、关键节点事件、安全规则执行情况」的评估报告（同样 3 秒超时自动降级到结构化模板）。

### 5. `server/server.js`
- Express 托管 `../public` 静态目录，解析 `express.json()`。
- 挂载 `WebSocketServer({ server, path: '/ws' })`。
- 区分两类客户端：发 `register` 的归入设备映射，发 `dashboard_register` 的归入浏览器 `Set`。
- 收到浏览器 `trigger_disaster` -> 调 `aiAgent.planWithAi` -> 调 `scheduler.dispatchInitialMission` -> 给各板发 `command`（在线 ws 直发，同时入 `pendingHttpCommands` 供降级拉取）-> 广播大屏 `snapshot`。
- 收到浏览器 `reset_demo` -> 重置 `state`（**不关闭 5 块板的 WebSocket**）-> 向所有在线设备广播 `reset` -> 广播大屏 `snapshot`。
- 收到浏览器 `manual_step` -> 直接触发对应的 `fire_detected` / `relay_ready` / `person_found` / `delivery_done` 逻辑，作为现场演示兜底开关。
- 每 2 秒向 `drone_05`（若在线）发送一次 `fleet_summary`。
- 启动时自动扫描本机非回环 IPv4 并在控制台醒目打印 `ws://<本机IP>:8080/ws`，方便全组复制。

### 6. `server/mock_drones.js`
- 支持命令行参数：`node mock_drones.js`（启动全部 5 台模拟机）或 `node mock_drones.js --only drone_03`（单顶某台故障板）。
- 完整模拟 `register`、1.5 秒 `status`、收到 `command` 后按 1 秒步进移动坐标并触发 `fire_detected` / `relay_ready` / `person_found` / `task_result`、收到 `reset` 立刻归位。

---

## 三、分时节奏与独立自测验收

1. **0–1 小时（最高优先）**：写完 `package.json`、`protocol.js`、`state.js`、`server.js` 基础版，立刻启动并通知成员 3 做第一块 RoboPi 探针连接。
2. **1–2.5 小时**：写完 `scheduler.js` 和 `mock_drones.js`，通知成员 2 和成员 5 开始全闭环联调。
3. **2.5–4 小时**：补完 `aiAgent.js` 双模与 HTTP 降级接口。
4. **独立自测命令**（不用等任何人，你自己跑通才算交工）：
   - 终端 1：`cd server && npm install && npm start`
   - 终端 2：`curl http://127.0.0.1:8080/api/health` 返回 `200` 且含本机 IP。
   - 终端 3：`node mock_drones.js`，确认 5 台虚拟节点在服务端控制台全部注册成功、无报错退出。
   - 核对断线重连：强制杀掉再重启 `mock_drones.js`，确认旧连接不会误删新在线状态。
