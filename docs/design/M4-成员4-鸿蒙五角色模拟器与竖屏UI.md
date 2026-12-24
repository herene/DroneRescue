# 成员 4 任务书：OpenHarmony 五角色任务模拟器与 800×1280 竖屏 UI

- **认领开发板**：`RoboPi-01`（`drone_01` · 人员搜索无人机）
- **独占文件（严禁修改 `server/`、`public/` 和成员 3 的通信文件）**：
  - `ohos-client/entry/src/main/ets/model/DroneState.ets`
  - `ohos-client/entry/src/main/ets/service/TaskSimulator.ets`
  - `ohos-client/entry/src/main/ets/entryability/EntryAbility.ets`
  - `ohos-client/entry/src/main/ets/pages/Index.ets`
- **唯一协议与接口参考**：`plan-v2/00-DroneRescue-总架构与接口契约.md` 第三、四、五节

---

## 一、核心工程目标（你交付什么算合格）
1. 写一套**五块 RoboPi 通用**的任务模拟器与 800×1280 竖屏 ArkUI 应用：无需改代码重编，打开应用就能在顶部切换 `drone_01` 至 `drone_05` 和修改 PC 局域网 IP。
2. 让 5 个角色各自展现出真实差异化的业务逻辑（绝不是五个一模一样的空白进度条）：
   - `drone_01`（搜索）：飞向 A 区，进度达 60% 时自动触发 `person_found`，并显示「跨设备 Want 直推救援卡给 03 号机」按钮；
   - `drone_02`（侦察）：飞向 C 区，进度达 50% 时自动触发 `fire_detected`；
   - `drone_03`（物资）：基地待命，收到 PC `deliver` 指令或 01 号板跨设备 `Want` 救援卡后，飞向被困人员点并在 100% 时上报投送完成；
   - `drone_04`（中继）：飞向 B 区，进度达 70% 时自动触发 `relay_ready`；
   - `drone_05`（协调）：执行协调巡航，并在主屏中央展示 PC 实时推送的 `fleet_summary`（全队在线数、各关键节点完成状态与 AI 总结），变身**便携副指挥屏**。
3. 针对 RoboPi 实测启用的 **800×1280 竖屏** 做好清晰、大字号、高对比度的深色航空界面排版，摆在演示桌上隔一米远也能一眼看清当前状态和进度条。

---

## 二、逐文件实现规范

### 1. `model/DroneState.ets`
- 导出 `DroneRuntimeState` 接口，汇总界面渲染所需全部字段：
  - `config: NodeConfig`
  - `connected: boolean`、`connText: string`
  - `missionId: string`、`taskId: string`、`taskName: string`
  - `status: DroneStatusValue`（`idle` | `executing` | `completed` | `returning`）
  - `battery: number`（初始 100）、`progress: number`（0–100）
  - `position: Point2D`（基地默认 `{ x: 12, y: 82 }`）、`targetPosition: Point2D`
  - `signalQuality: SignalQuality`
  - `lastCommandText: string`、`lastResultText: string`
  - `fleetSummary: FleetSummaryMessage | undefined`（`drone_05` 专属渲染）
  - `incomingRescueCard: RescueHandoffCard | undefined`（跨设备 `Want` 到达时弹出横幅）
  - `logs: Array<string>`（最近 20 条机载运行日志）
- 导出工厂函数 `createInitialState(config: NodeConfig): DroneRuntimeState`。

### 2. `service/TaskSimulator.ets`
- 导出 `TaskSimulator` 类，依赖成员 3 的 `RescueSocket`：
  - **独立心跳循环（1500ms）**：不管当前是 `idle` 还是 `executing`，只要已连接就每 1.5 秒调用一次 `socket.sendStatus(...)`，确保 PC 端不会因为待命超时把节点误判离线。
  - **`startTask(cmd: CommandMessage)`**：
    - 校验 `cmd.target === currentNodeId`；
    - 清除旧任务定时器，记录 `missionId`、`taskId`、`taskName`、`targetPosition`，重置 `progress = 0` 与本轮事件去重标志（`eventSent = false`），设 `status = 'executing'`；
    - 启动 1000ms 任务步进定时器：
      - 每次步进增加进度（推荐每次 `+10%`，10 秒飞完全程，既能看清地图移动，又不会拖慢 4 分钟演示）；
      - 线性插值更新位置：`x = startX + (targetX - startX) * (progress / 100)`，`y` 同理；
      - 电量缓慢下降（每次 `-1`，最低不低于 30%，防止演示中意外触发低电）；
      - **角色专属事件触发（严格每轮只发一次）**：
        - 若 `role === 'search'` 且 `progress >= 60` 且 `!eventSent`：发 `person_found`（固定 `{ x: 30, y: 45 }`，`peopleCount: 1`），标记 `eventSent = true`；
        - 若 `role === 'scout'` 且 `progress >= 50` 且 `!eventSent`：发 `fire_detected`（`{ x: 75, y: 68 }`，`radius: 14`，`severity: 'high'`），标记 `eventSent = true`；
        - 若 `role === 'relay'` 且 `progress >= 70` 且 `!eventSent`：发 `relay_ready`（`{ x: 58, y: 25 }`，`radius: 18`），切 `signalQuality = 'strong'`，标记 `eventSent = true`；
      - 进度达到 `100` 时：停步进定时器，设 `status = 'completed'`，调用 `socket.sendTaskResult(...)` 并立刻补发一次 `sendStatus`。
  - **`resetToBase(reason: string)`**：
    - 停止步进定时器，重置 `status = 'idle'`、`progress = 0`、`battery = 100`、`position = { x: 12, y: 82 }`、清空 `incomingRescueCard`、记录重置日志并立刻上报一次 `idle` 状态。
  - **单板离线自演练方法 `simulateLocalRun()`**：不连 PC 时也能点一下按钮在本机跑一遍 0% 到 100% 进度，方便前期独立验收界面。

### 3. `entryability/EntryAbility.ets`
- 在 `onCreate(want, launchParam)` 中：
  - 设置深色模式或固定窗口背景 `#0B1320`；
  - 调用 `distributedRelay.init(this.context)` 并调用 `distributedRelay.handleIncomingWant(want)`；
  - 使用 `@kit.AbilityKit` 的 `abilityAccessCtrl.createAtManager().requestPermissionsFromUser(this.context, ['ohos.permission.DISTRIBUTED_DATASYNC'])` 申请分布式权限（放在 try/catch 内，拒绝也不阻塞主界面加载）。
- 在 `onNewWant(want, launchParam)` 中：
  - 再次调用 `distributedRelay.handleIncomingWant(want)`，确保应用在后台或已打开时也能即时弹出另一块板推来的跨设备救援卡。

### 4. `pages/Index.ets`（专为 800×1280 竖屏设计的五合一终端界面）
自上而下分 5 个固定结构区（使用 `Column` + 底部 `List` 滚动，绝不超出 800 宽度）：
1. **顶部身份与连接状态区**：
   - 大号显示当前节点号与角色名（如 `UAV-01 · 人员搜索无人机`，字号 26fp 加粗），右侧胶囊灯显示 `已连指挥中心`（绿）或 `未连接/重连中`（红）。
   - 折叠式配置栏（点「配置」展开/收起，防止演示时误触）：5 个节点号单选胶囊（`drone_01`–`drone_05`）、PC 地址输入框（`192.168.x.x:8080`）、传输模式切换（`WS` / `HTTP 降级`）、「保存并重连」按钮。
2. **跨设备救援卡横幅（条件渲染 `if (this.incomingRescueCard)`）**：
   - 醒目橙红边框高亮卡片，显示「收到 OpenHarmony 分布式直推救援卡：来自 drone_01，A 区发现被困人员 (30, 45)」，方便评委一眼看见跨设备 `Want` 效果。
3. **核心任务与遥测仪表卡片**：
   - 当前任务名称、大号状态标签（待命/执行中/已完成）、粗线条进度条（带百分比大字）、三格关键指标（模拟电量 %、当前坐标 `(x, y)`、信号质量）。
   - 若当前角色为 `drone_05`（综合协调）：在此处额外渲染**全队五机态势汇总卡**（在线数、人员/火情/中继/投送 4 个状态灯、AI 协调摘要）。
4. **快捷操作区**：
   - `drone_01` 显示「分布式直推救援卡给已绑定节点」按钮（触发 `distributedRelay.sendRescueCard`）；
   - 所有角色均提供「分布式发现/绑定」弹窗或折叠面板按钮（调用 `distributedRelay.startDiscover()` 与 `bindPeer()`），以及「单机本地自测」按钮（开发阶段自查，演示时可忽略）。
5. **底部运行日志区**：
   - `Scroll` / `List` 展示最近 20 条带时间戳的指令接收、事件上报、重连记录。

---

## 三、分时节奏与独立自测验收

1. **0–1 小时**：先搭好 `DroneState.ets` 和 `Index.ets` 竖屏静态骨架（先用假数据看 DevEco 预览器效果，调好 800×1280 字号与配色）。
2. **1–2.5 小时**：写完 `TaskSimulator.ets` 和 `EntryAbility.ets`，通过「单机本地自测」按钮在预览器里自己验通 5 个角色各自的行为差异。
3. **2.5–4 小时**：对接成员 3 交来的 `ConfigStore`、`RescueSocket`、`DistributedRelay`，把 `RoboPi-01` 连上成员 1 的 PC 服务端跑完一轮真实闭环。
4. **独立自测清单**：
   - 依次在界面顶部切换 `drone_01` 到 `drone_05` 五个角色，确认角色名、专属面板（05 汇总卡、01 直推按钮）全部正确切换。
   - 在 `RoboPi-01` 真机 800×1280 竖屏上确认无文字截断、无横向溢出、按钮触控区大于等于 44vp。
   - 连上 PC 后连续点击「触发灾情 -> 等待完成 -> 重置演示 -> 再次触发灾情」，确认进度条、位置和事件去重标志全部干净归零，不漏发也不连发两次 `person_found`。
