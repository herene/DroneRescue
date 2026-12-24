# DroneRescue：低空智援——多无人机协同应急救援系统（总架构与工程契约 v2.0）

> 面向 5 人小组｜5 台 SysLong RoboPi V1（RK3588，OpenHarmony 6.1.0.35 / API 23，800×1280 竖屏）+ 1 台 Windows PC｜交付周期：1 天（8 小时）

---

## 一、对原讨论稿的「取其精华、去其糟粕」重构说明

原讨论稿务实克制、故事清晰、展示形态好，但直接按原稿开工会在**评优加分**和**现场联调**上踩硬坑。本总纲保留精华、修正 7 处工程问题：

### 保留的精华
1. **务实仿真定位**：明确声明是应急救援协同仿真系统，不虚报真实飞控、真实 GPS 或未验证的板端 NPU 模型。
2. **「PC 动态大屏 + 5 台真板」展示结构**：PC 浏览器投大屏展示 1000×600 动态 SVG 救援地图，5 块 RoboPi 摆在桌面各自跑 OpenHarmony 应用，全局视野与真机运行一目了然。
3. **山区林火 + 人员失联故事线**：5 架无人机分工清晰，主闭环直观易懂。
4. **板端主动连接 PC**：设备连 `ws://<PC_IP>:8080/ws`，规避局域网设备 IP 漂移问题；先做 1 块板探针，通了再扩到 5 块板。

### 修正的 7 处工程问题（去其糟粕）
1. **补齐 OpenHarmony 分布式加分项（低成本、不拖累主线）**：主通信仍用 WebSocket 连 PC 保 100% 稳定，但新增 `DistributedRelay.ets` 模块，支持在任意两块 RoboPi（如 `drone_01` 与 `drone_03`）之间通过 `distributedDeviceManager` 完成局域网发现绑定，并通过跨设备 `Want` 把「发现被困人员救援卡」直推到物资机屏幕，吃满课程核心分布式特性。
2. **补齐 AI 智能体加分项（PC 端双模、断网无感降级）**：原稿完全砍掉了 AI，等于丢掉三分之一加分。本版在 PC 端 `server/aiAgent.js` 增加轻量级救援指挥智能体（调标准 OpenAI 兼容接口，支持自然语言解析灾情与生成总结报告），**严格包裹在确定性安全规则引擎内**；若无 API Key、断外网或响应超时 3 秒，自动秒切固定规则与模板报告，绝不影响演示。
3. **消灭「一板编一次 HAP」的灾难设计**：原稿通过改源码 `NodeConfig.ets` 区分 5 块板，换一次局域网 IP 就要重编重装 5 次。本版改为**五块板装完全相同的 1 个签名 HAP**，在应用顶部提供「节点角色选择 + PC IP 输入」，并用 OpenHarmony `preferences` 持久化到本地，改 IP、切角色 3 秒完成。
4. **补齐协议缺失的 `reset` 下行与 `missionId` 轮次防串**：新增 `PC -> 设备: reset` 指令，防止 PC 重置后开发板还在发旧进度；所有任务与状态携带 `missionId`，后端直接丢弃旧轮次迟到消息。
5. **让 5 块 RoboPi 全员有戏份、不再划水**：补齐 `drone_02` 的 `fire_detected`（点亮 C 区动态火势警戒圈）、`drone_04` 的 `relay_ready`（点亮 B 区绿色通信中继覆盖圈），以及 `PC -> drone_05` 的 `fleet_summary`（让 5 号板竖屏实时显示全队五机汇总，真正承担“综合协调”角色）。
6. **修复心跳与断线重连竞态**：待命与执行期间统一每 **1.5 秒** 上报 `status` 兼作心跳；服务端离线阈值放宽至 **6 秒** 防 Wi-Fi 抖动误闪；断开事件中严格校验 `if (node.ws === closedWs)`，防止旧连接延迟关闭时误删已重连的新 socket。
7. **重构五人并行分工与独立自测**：引入 `server/mock_drones.js` 虚拟五机脚本，成员 1、2、5 从第 1 小时就能独立跑通全闭环，不用干等开发板；每人认领 1 块主打 RoboPi，职责和代码文件零重叠。

---

## 二、总体系统架构与数据流

```text
                    Windows PC（局域网固定 IP，监听 0.0.0.0:8080）
┌────────────────────────────────────────────────────────────────────────────┐
│  [PC 浏览器大屏 public/]                                                    │
│  · 1000×600 动态 SVG 救援地图（基地/A/B/C 区、5 机图标、航线、火圈、中继圈）  │
│  · 5 机状态卡片、自然语言灾情输入框、AI 救援报告弹窗、事件时间轴             │
│                              ▲  WebSocket (/ws)  ▼                         │
│  [Node.js 服务端 server/]                                                  │
│  · protocol.js（消息校验）  · state.js（五机状态 + missionId + 6s 离线检测） │
│  · scheduler.js（确定性规则引擎 + 安全护栏：电量>=25%、坐标[0,100]、防重派） │
│  · aiAgent.js（可选大模型：自然语言拆任务 + 灾后报告；3s 超时秒级降级）       │
└───────────────────────────────────────▲────────────────────────────────────┘
                                        │ 局域网 Wi-Fi 6 / 千兆网 WebSocket
         ┌──────────────┬───────────────┼───────────────┬──────────────┐
     RoboPi-01      RoboPi-02       RoboPi-03       RoboPi-04      RoboPi-05
    (drone_01)     (drone_02)      (drone_03)      (drone_04)     (drone_05)
     人员搜索        火情侦察        物资运输        通信中继        综合协调
        │                               ▲                              ▲
        └─── [OpenHarmony 分布式直连支线] ─┘       (接收 PC 下发 fleet_summary)
             DeviceManager 发现绑定 + 跨设备 Want 直推被困坐标救援卡（评优亮点）
```

---

## 三、五台 RoboPi 角色、分工与地图坐标系（全组统一，严禁私改）

### 3.1 五台设备与成员认领对照表

| 设备编号 | `nodeId` | `role` | 显示名称 | 核心职责与专属事件 | 认领成员 |
| --- | --- | --- | --- | --- | --- |
| RoboPi-01 | `drone_01` | `search` | 人员搜索无人机 | 搜索 A 区，进度达 60% 时上报 `person_found`（并支持跨设备 Want 直推给 `drone_03`） | 成员 4 |
| RoboPi-02 | `drone_02` | `scout` | 火情侦察无人机 | 侦察 C 区，进度达 50% 时上报 `fire_detected`，触发大屏绘制 C 区火势危险圈 | 成员 2 |
| RoboPi-03 | `drone_03` | `transport` | 物资运输无人机 | 基地待命，收到 PC 下发 `deliver`（或 01 号板 Want 救援卡）后飞往被困点投送并回传 `task_result` | 成员 5 |
| RoboPi-04 | `drone_04` | `relay` | 通信中继无人机 | 前往 B 区盲区，进度达 70% 时上报 `relay_ready`，大屏点亮 B 区绿色中继覆盖圈 | 成员 3 |
| RoboPi-05 | `drone_05` | `coordinate` | 综合协调无人机 | 基地/巡航协同，定时接收 PC 推送的 `fleet_summary`，竖屏实时展示全队五机汇总面板 | 成员 1 |

### 3.2 统一逻辑坐标系（0–100 相对百分比，对应 SVG `1000×600`）

SVG 坐标换算公式固定为：`svgX = (x / 100) * 1000`，`svgY = (y / 100) * 600`。

| 地点标识 | `zone` | `x` | `y` | 说明 |
| --- | --- | ---: | ---: | --- |
| 救援基地 | `BASE` | 12 | 82 | 5 架机初始起飞与重置归位点 |
| A 区搜索中心 | `A` | 25 | 40 | `drone_01` 初始目标点 |
| 被困人员坐标 | `A` | 30 | 45 | `drone_01` 发现点，也是 `drone_03` 投送目标点 |
| B 区通信盲区 | `B` | 58 | 25 | `drone_04` 悬停中继点，覆盖半径 `radius = 18` |
| C 区火情核心 | `C` | 75 | 68 | `drone_02` 侦察点，火势半径 `radius = 14` |
| 综合协调巡航点 | `BASE` | 22 | 76 | `drone_05` 升空观测点 |

---

## 四、统一通信协议契约（唯一真源，字段大小写严禁改动）

所有消息走单一路径 `ws://<PC_IP>:8080/ws`（JSON UTF-8 文本）。每条消息**必须**包含 `type` 和 `timestamp`（毫秒时间戳）。

### 4.1 消息总清单（共 15 种）

| 序号 | 方向 | `type` | 说明 |
| ---: | --- | --- | --- |
| 1 | 设备 → PC | `register` | 节点上线注册 |
| 2 | PC → 设备 | `registered` | 注册确认与当前 `missionId` |
| 3 | 设备 → PC | `status` | 周期心跳与状态上报（固定每 1.5 秒） |
| 4 | PC → 设备 | `command` | 下发具体任务（`search` / `scout` / `deliver` / `relay` / `coordinate`） |
| 5 | PC → 设备 | `reset` | 强制设备停止当前任务、清空状态并回到基地待命 |
| 6 | 设备 → PC | `person_found` | `drone_01` 发现被困人员（每轮限发 1 次） |
| 7 | 设备 → PC | `fire_detected` | `drone_02` 发现火情与危险半径（每轮限发 1 次） |
| 8 | 设备 → PC | `relay_ready` | `drone_04` 在 B 区完成通信中继部署（每轮限发 1 次） |
| 9 | 设备 → PC | `task_result` | 节点完成任务上报 |
| 10 | PC → `drone_05` | `fleet_summary` | 向综合协调节点推送全队汇总（每 2 秒或状态变化时） |
| 11 | 浏览器 → PC | `dashboard_register` | 大屏订阅注册 |
| 12 | PC → 浏览器 | `snapshot` | 大屏连接或重置后下发全量快照 |
| 13 | PC → 浏览器 | `node_update` | 节点增量更新（附带告警/覆盖圈状态） |
| 14 | PC → 浏览器 | `event_log` | 实时事件日志推送（含来源标签：规则引擎 / AI 智能体 / 设备） |
| 15 | 浏览器 → PC | `trigger_disaster` / `reset_demo` / `manual_step` | 大屏操作指令（触发灾情含可选自然语言、重置、手动兜底推进） |

### 4.2 核心 JSON 结构样例（逐字段锁死）

#### 1. 设备注册（`register` / `registered`）
```json
{
  "type": "register",
  "nodeId": "drone_01",
  "role": "search",
  "displayName": "人员搜索无人机",
  "deviceName": "RoboPi-01",
  "timestamp": 1734912000000
}
```
```json
{
  "type": "registered",
  "success": true,
  "nodeId": "drone_01",
  "missionId": "mission_idle",
  "message": "节点注册成功",
  "timestamp": 1734912000050
}
```

#### 2. 周期心跳与状态上报（`status`，每 1.5 秒）
```json
{
  "type": "status",
  "nodeId": "drone_01",
  "missionId": "m_1734912010",
  "status": "executing",
  "battery": 88,
  "progress": 60,
  "taskId": "task_001",
  "taskName": "搜索 A 区人员",
  "position": { "x": 25, "y": 40 },
  "signalQuality": "strong",
  "timestamp": 1734912020000
}
```
- `status` 枚举严格限定：`idle` | `executing` | `completed` | `returning`。
- `signalQuality` 枚举：`weak` | `normal` | `strong`（B 区中继就绪后全局切为 `strong`）。

#### 3. 下发任务（`command`）与重置（`reset`）
```json
{
  "type": "command",
  "commandId": "cmd_001",
  "missionId": "m_1734912010",
  "taskId": "task_001",
  "target": "drone_01",
  "action": "search",
  "taskName": "搜索 A 区人员",
  "zone": "A",
  "targetPosition": { "x": 25, "y": 40 },
  "reason": "规则/AI 调度：A 区疑似有人员失联",
  "timestamp": 1734912010000
}
```
```json
{
  "type": "reset",
  "missionId": "mission_idle",
  "reason": "指挥中心重置演示",
  "timestamp": 1734912999000
}
```

#### 4. 三类专项事件（`person_found` / `fire_detected` / `relay_ready`）
```json
{
  "type": "person_found",
  "nodeId": "drone_01",
  "missionId": "m_1734912010",
  "zone": "A",
  "position": { "x": 30, "y": 45 },
  "peopleCount": 1,
  "confidence": 0.91,
  "timestamp": 1734912030000
}
```
```json
{
  "type": "fire_detected",
  "nodeId": "drone_02",
  "missionId": "m_1734912010",
  "zone": "C",
  "position": { "x": 75, "y": 68 },
  "radius": 14,
  "severity": "high",
  "timestamp": 1734912025000
}
```
```json
{
  "type": "relay_ready",
  "nodeId": "drone_04",
  "missionId": "m_1734912010",
  "zone": "B",
  "position": { "x": 58, "y": 25 },
  "radius": 18,
  "timestamp": 1734912035000
}
```

#### 5. 任务完成（`task_result`）与综合协调汇总（`fleet_summary`）
```json
{
  "type": "task_result",
  "nodeId": "drone_03",
  "missionId": "m_1734912010",
  "taskId": "task_003",
  "result": "completed",
  "message": "急救与饮水物资已精准投送至被困人员点",
  "timestamp": 1734912060000
}
```
```json
{
  "type": "fleet_summary",
  "missionId": "m_1734912010",
  "onlineCount": 5,
  "executingCount": 3,
  "completedCount": 2,
  "personFound": true,
  "fireDetected": true,
  "relayActive": true,
  "deliveryCompleted": false,
  "aiSummary": "当前 5 机在线，B 区中继已恢复，UAV-03 正前往 A 区投送物资。",
  "timestamp": 1734912040000
}
```

#### 6. 浏览器下行快照（`snapshot`）与上行指令（`trigger_disaster` / `manual_step`）
```json
{
  "type": "snapshot",
  "missionId": "m_1734912010",
  "disasterActive": true,
  "aiMode": "hybrid",
  "nodes": [],
  "markers": {
    "person": null,
    "fire": null,
    "relay": null
  },
  "report": null,
  "logs": [],
  "timestamp": 1734912010500
}
```
```json
{
  "type": "trigger_disaster",
  "scenarioText": "山区 C 区突发森林火灾，A 区疑似有徒步人员失联，B 区信号中断",
  "useAi": true,
  "timestamp": 1734912010000
}
```
```json
{
  "type": "manual_step",
  "step": "person_found",
  "timestamp": 1734912050000
}
```
- `manual_step` 枚举：`fire_detected` | `relay_ready` | `person_found` | `delivery_done`（演示兜底按钮，单块板断线时可由指挥员手动触发下一步，保证汇报不冷场）。

### 4.3 降级 HTTP 接口（当板端 WebSocket 受阻时 10 分钟切换）
- `POST /api/node/heartbeat`：Body 为 `status` JSON，Response 返回 `{ ok: true, commands: [...] }`（顺带拉取待执行 `command` 或 `reset`）。
- `POST /api/node/event`：Body 为 `register` / `person_found` / `fire_detected` / `relay_ready` / `task_result` JSON。
- `GET /api/health`：返回服务端版本、当前局域网 IP 提示与在线节点数。

### 4.4 OpenHarmony 跨设备 `Want` 救援卡片协议（分布式加分项）
- 包名与入口：`bundleName: "com.ache.aeromesh"`，`abilityName: "EntryAbility"`。
- `want.parameters['rescue_handoff']` 为 JSON 字符串：
```json
{
  "handoffType": "PERSON_RESCUE_CARD",
  "fromNodeId": "drone_01",
  "toNodeId": "drone_03",
  "zone": "A",
  "position": { "x": 30, "y": 45 },
  "peopleCount": 1,
  "note": "A 区发现被困人员，请立即准备物资投送",
  "timestamp": 1734912030000
}
```

---

## 五、统一项目目录与文件所有权红线（严禁越界修改）

```text
DroneRescue/
├─ server/                         # 【成员 1 独占】
│  ├─ package.json
│  ├─ server.js                    # Express + ws + HTTP 降级接口 + 广播
│  ├─ protocol.js                  # 15 种消息校验 + 工厂函数
│  ├─ state.js                     # 五机状态、6 秒超时检测、missionId 管理
│  ├─ scheduler.js                 # 确定性规则调度 + 安全护栏（电量/边界/防重）
│  ├─ aiAgent.js                   # 可选大模型调度与报告（3 秒超时自动降级）
│  └─ mock_drones.js               # 5 机虚拟仿真客户端（供 M1/M2/M5 独立联调）
├─ public/                         # 【成员 2 独占】
│  ├─ index.html
│  ├─ css/style.css
│  ├─ assets/rescue-map.svg
│  └─ js/
│     ├─ websocket.js              # 自动重连 WebSocket 客户端
│     ├─ map.js                    # 坐标映射、5 机图标平滑移动、航线、火圈/中继圈/人员标
│     ├─ dashboard.js              # 5 机状态卡、事件日志、AI 报告面板、演示兜底按钮
│     └─ app.js                    # 入口编排
├─ ohos-client/                    # OpenHarmony 6.1 / API 23 统一工程（5 块板共用同一 HAP）
│  └─ entry/src/main/ets/
│     ├─ common/
│     │  ├─ Protocol.ets           # 【成员 3 独占】与第 4 节完全对齐的 ArkTS 类型
│     │  ├─ NodeConfig.ets         # 【成员 3 独占】5 角色默认预设与配置结构
│     │  └─ ConfigStore.ets        # 【成员 3 独占】Preferences 本地持久化（免重编改 IP/角色）
│     ├─ service/
│     │  ├─ RescueSocket.ets       # 【成员 3 独占】WebSocket 客户端 + 重连 + HTTP 降级
│     │  └─ DistributedRelay.ets   # 【成员 3 独占】DeviceManager 发现绑定 + 跨设备 Want 直推
│     ├─ model/
│     │  └─ DroneState.ets         # 【成员 4 独占】单机 UI 状态模型与汇总模型
│     ├─ service/
│     │  └─ TaskSimulator.ets      # 【成员 4 独占】五角色差异化任务执行与定时器模拟
│     ├─ entryability/
│     │  └─ EntryAbility.ets       # 【成员 4 独占】冷热启动接 Want + 运行时权限申请
│     └─ pages/
│        └─ Index.ets              # 【成员 4 独占】800×1280 竖屏任务终端 UI
├─ scripts/                        # 【成员 5 独占】
│  ├─ setup_firewall.ps1           # Windows 防火墙放行 TCP 8080 + 打印 PC IP
│  ├─ deploy_5boards.ps1           # hdc 批量装机、点亮屏幕、30 分钟防熄屏
│  └─ verify_e2e.js                # 全链路自动化冒烟验收脚本
└─ docs/                           # 【成员 5 独占】
   ├─ demo-script.md               # 12 分钟汇报逐页 PPT 大纲与现场操作口令
   └─ test-checklist.md            # 五板真机验收记录表
```

### 成员 3 与成员 4 之间的 ArkTS 接口契约（严禁私改签名）
1. `ConfigStore`（成员 3 导出，成员 4 调用）：
   - `loadConfig(context: common.Context): Promise<NodeConfig>`
   - `saveConfig(context: common.Context, config: NodeConfig): Promise<void>`
2. `RescueSocket`（成员 3 导出，成员 4 调用）：
   - `connect(config: NodeConfig): void`
   - `disconnect(): void`
   - `isConnected(): boolean`
   - `sendStatus(payload: StatusMessage): void`
   - `sendPersonFound(payload: PersonFoundMessage): void`
   - `sendFireDetected(payload: FireDetectedMessage): void`
   - `sendRelayReady(payload: RelayReadyMessage): void`
   - `sendTaskResult(payload: TaskResultMessage): void`
   - `onConnectionChange(cb: (connected: boolean, info: string) => void): void`
   - `onCommand(cb: (cmd: CommandMessage) => void): void`
   - `onReset(cb: (msg: ResetMessage) => void): void`
   - `onFleetSummary(cb: (summary: FleetSummaryMessage) => void): void`
3. `DistributedRelay`（成员 3 导出，成员 4 调用）：
   - `init(context: common.UIAbilityContext): void`
   - `startDiscover(): void`
   - `bindPeer(deviceId: string): Promise<void>`
   - `getPeers(): Array<PeerInfo>`
   - `sendRescueCard(targetNetworkId: string, card: RescueHandoffCard): Promise<boolean>`
   - `onRescueCardReceived(cb: (card: RescueHandoffCard) => void): void`
   - `handleIncomingWant(want: Want): void`（供 `EntryAbility.onCreate` 和 `onNewWant` 调用）

---

## 六、1 天（8 小时）工程排期与硬同步点

| 时间段 | 成员 1（PC 后端） | 成员 2（PC 大屏） | 成员 3（鸿蒙通信/分布式） | 成员 4（鸿蒙模拟/UI） | 成员 5（集成/部署/汇报） | 全组同步闸门 |
| --- | --- | --- | --- | --- | --- | --- |
| **0–1h** | 跑起 `server.js` + `state.js` + `protocol.js` + `mock_drones.js` | 搭好三栏布局与 `rescue-map.svg` 坐标映射 | 跑通 **1 块 RoboPi WebSocket 注册探针** | 写好 `DroneState.ets` 与 `Index.ets` 竖屏静态骨架 | 配好局域网 IP、放行 8080、写好 `deploy_5boards.ps1` | **闸门 1（1h 末）**：1 块真板在 PC 控制台打印 `registered` |
| **1–2.5h** | 完成 `scheduler.js` 安全规则与全事件闭环 | 用 `mock_drones.js` 跑通 5 机移动、火圈、中继圈、人员标 | 完成 `ConfigStore.ets` + `RescueSocket.ets` 重连与降级 | 完成 `TaskSimulator.ets` 五角色差异化模拟 | 写好 `verify_e2e.js`，用模拟脚本验通 PC 全流程 | **闸门 2（2.5h 末）**：PC 前后端脱离真板已 100% 跑通全剧情 |
| **2.5–4h** | 完成 `aiAgent.js`（可选大模型 + 3s 降级报告） | 补齐自然语言输入框、AI 报告弹窗与兜底按钮 | 完成 `DistributedRelay.ets`（双板发现 + Want 救援卡） | 对接成员 3 接口，完成单板真机联调与角色热切换 | 合并成员 3、4 代码编出统一签名 HAP | **闸门 3（4h 末）**：1 份统一 HAP 编译通过并能在 1 块板跑完一轮 |
| **4–5.5h** | 修复联调发现的状态/并发问题，冻结后端 | 优化大屏视觉细节与地图动效，冻结前端 | 协助排查 5 板 Wi-Fi 重连与双板 Want 互信 | 微调 800×1280 竖屏字号与状态提示，冻结 UI | 一键刷入全部 5 块 RoboPi，跑通 5 板完整演示 | **闸门 4（5.5h 末）**：5 块真机同屏在线并完整跑通 1 遍 |
| **5.5–7h** | 配合压测并整理后端架构图素材 | 截取高清大屏效果图 | 配合验证双板 Want 演示环节并整理通信素材 | 配合拍摄 5 块板桌面同步运行视频 | **连续跑通 2 遍并录好高清兜底视频** + 整合 PPT | **闸门 5（7h 末）**：演示视频可独立播放，代码彻底冻结 |
| **7–8h** | 核对汇报中自己负责的技术页 | 核对演示大屏与效果页 | 核对 OpenHarmony 通信与分布式页 | 核对端侧模拟与界面页 | 组织 2 遍 12 分钟计时彩排（控在 10.5–11.5 分钟） | **闸门 6（8h 末）**：全员封板，准备上台 |

---

## 七、分级风险与降级预案（工程兜底）

| 风险场景 | 触发判定 | 立即执行的降级措施 |
| --- | --- | --- |
| 板端 API 23 WebSocket 调不通 | 第 1.5 小时仍未收到 `registered` | 成员 3 立即切到 `RescueSocket.ets` 内置的 HTTP 1.5 秒轮询模式（调 `/api/node/heartbeat`），上层 `TaskSimulator` 和 `Index.ets` 一行代码不改 |
| 会场无外网或大模型超时 | API 超过 3 秒无返回或报错 | `aiAgent.js` 自动无缝降级为内置中文语义解析与模板救援报告，大屏显示「离线规则引擎兜底运行」 |
| OpenHarmony 跨设备 `Want` 互信在会场 Wi-Fi 被路由器隔离 | 演示前发现 `discoverSuccess` 搜不到设备 | 改连手机个人热点，或跳过现场双板互信、直接切录好的双板 Want 视频片段，PC 五板 WebSocket 主闭环不受影响 |
| 某 1 块 RoboPi 现场偶发死机/断网 | 大屏某节点变红离线 | PC 端点击「手动推进下一阶段（`manual_step`）」兜底，或用 `mock_drones.js --only drone_0X` 顶替该单节点（汇报时如实说明） |

---

## 八、12 分钟汇报结构建议（严格对齐大作业 7 项要求）

1. **项目背景与目标（1.5 分钟）**：山区林火伴人员失联痛点 + 五机分工目标 + 如实说明仿真边界。
2. **设计与实现（2.5 分钟）**：PC+五板架构、统一协议与安全护栏、一包五板免重编机制、OpenHarmony 分布式直连 + PC 双模 AI 智能体。
3. **课程特点满足情况（1 分钟）**：对照展示「鸿蒙特性 + 航空场景 + AI 智能体」三项全覆盖证据。
4. **效果展示（4 分钟）**：现场演示或播放录屏（五板上线 -> 自然语言触发灾情 -> 02 报火情/04 建中继/01 发现人员 -> 01 跨设备 Want 直推 03 + PC 自动派单投送 -> 生成救援评估报告）。
5. **组内分工情况（1 分钟）**：五人五板认领表与并行工程方法。
6. **培训心得与展望（1 分钟）**：从理论到真机踩坑的收获，以及后续接入 RK3588 NPU 视觉检测与真实飞控的演进方向。
7. **缓冲余量（1 分钟）**：确保全程落在 11 分钟以内，绝不超时。
