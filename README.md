# DroneRescue：低空智援——多无人机协同应急救援系统

> **最终整体工作文档：** [DroneRescue-v0.3.0-整体工作文档.md](./DroneRescue-v0.3.0-整体工作文档.md) · [同内容 DOCX](./DroneRescue-v0.3.0-整体工作文档.docx)

> 课程大作业实施说明｜5 台 SysLong RoboPi V1（RK3588）+ Windows PC｜OpenHarmony 6.1.0.35 / API 23｜开发周期约 1 天
>
> **当前版本：`v0.3.0`（端侧模型接入 + M2 V5 全屏 3D 航线专注 + M4 控制台 UI 改版，2026-12-24 本地构建）**。版本号在 [VERSION](./VERSION)，变更见 [CHANGELOG.md](./CHANGELOG.md)，**分支工作流/各成员主责目录/发布打包命令见 [VERSIONING.md](./VERSIONING.md)**。历史版本：`v0.2.0`（终端智能辅助与固定翼扩展，已部署五板）与 `v0.1.0` 最小可运行 demo。最新实测与限制见 [docs/M5-v0.3.0-集成与部署报告.md](./docs/M5-v0.3.0-集成与部署报告.md)；v0.2.0 见 [docs/M5-v0.2.0-集成与部署报告.md](./docs/M5-v0.2.0-集成与部署报告.md)，v0.1.0 见 [docs/M5-交付与验证报告.md](./docs/M5-交付与验证报告.md)（本文下面第 1–3 节是最初设计说明，部分 IP 示例为占位，实际配置以 VERSIONING/实测报告为准）。
>
> **v0.3.0 新增**：A/B/C 三台板端真实模型 sidecar（A YOLOv5s RKNN person；B GroundingDINO-tiny-360p HMM 火烟人；C 实际 `Qwen3-0.6B-Q8_0` **不是 Qwen3.5-0.8B**、CPU-only），App 只读视觉观测/顾问接入与端侧模型卡（01/02 每 4s 自动轮询，可切换 ON/OFF）；M2 V5 全屏 3D 航线专注大屏（含总览/2D）；M4 按 `无人机控制台.png` 重做的 1280×800 控制台（左遥测/中实时画面/右任务区域地图缩略图+固定航迹动画/下三卡/四按钮）。搜救人、火情视频已替换为 1080p 显示版 + 640×360 采样帧（4K 源不直接上板，资源约 12.83MB）。
>
> **v0.3.0 验证边界（必须读）**：2026-12-24 09:09–09:24 五板已重新连接并部署 **M2 V5 + 新控制台 UI + 新视频**版本：先装 `15,623,971 B`，发现冷启动后任务卡/遥测使用 `@Builder` 值参数导致的旧值问题，修复后重签 **15,637,934 B / SHA-256 `16938ee6…3ce9`** 并重新装到 A–E，五板均 `0.3.0/1000002`、5/5 online。真机验证新 UI、按角色视频、地图缩略图/固定航迹、A/B 模型自动识别；真实任务 `m_1798075345012` 五机全部 completed、报告生成、reset 回 idle。**2026-12-23 19:31 的视频仍是上一版 UI 的历史录屏**，不是新 UI 的视频。Qwen 2500 ms 超时→规则兜底、sidecar 无开机自启等旧限制仍成立。详见 [2026-12-24 真机部署证据](./docs/evidence/2026-12-24-v030-v5ui-live/README.md) 与 [本地构建证据](./docs/evidence/2026-12-24-v030-console-v5/README.md)。
>
> **运行/打包提示**：PC `cd server` → `npm ci` → `npm start` → 浏览器打开 `http://127.0.0.1:8080/`。当前 `releases/` 里的 v0.3.0 ZIP 是更早 UI/素材产物且已过期；本轮按用户要求暂不重打包，等板卡维修回来后用新 HAP 重打。PC 板端地址 `10.77.0.10/24`，应用“指挥中心地址”填 `10.77.0.10:8080`（不是裸 IP，也不是 WLAN 地址）。真机上线只认 `snapshot.nodes` 5/5 online。

## 1. 项目目标

模拟山区森林火灾并伴随人员失联的应急救援场景。五块 RoboPi 分别模拟五架无人机的机载任务终端，通过局域网与 Windows PC 指挥中心双向通信。PC 负责灾情触发、任务调度、状态汇总和动态地图展示；设备端负责接收任务、模拟执行、上报进度和结果。

五个角色：
1. **UAV-01 人员搜索**：搜索 A 区，模拟发现被困人员并上报位置。
2. **UAV-02 火情侦察**：侦察 C 区，报告火情和危险区域。
3. **UAV-03 物资运输**：收到人员位置后执行模拟物资投送。
4. **UAV-04 通信中继**：前往 B 区，模拟恢复通信覆盖。
5. **UAV-05 综合协调**：汇总任务状态并反馈协同进度。

**本项目是仿真系统**：不控制真实无人机，不接入真实飞控、GPS、摄像头或传感器。位置、电量、火情和人员发现均为模拟数据，汇报时必须如实说明。

### 最终演示闭环
1. 五块板运行同一套 OpenHarmony 应用，分别配置不同节点编号。
2. 五个节点连接 PC 并注册，指挥中心显示五个节点在线。
3. PC 点击“发生森林火灾”，服务端向 UAV-01、02、04、05 分配初始任务。
4. 各节点模拟执行并持续上报位置、进度、电量。
5. UAV-01 模拟发现被困人员，发送 `person_found`。
6. PC 收到事件后，自动向 UAV-03 下发物资投送任务。
7. UAV-03 模拟移动和投送，反馈完成。
8. PC 地图和任务报告显示救援流程完成。

## 2. 已知开发条件与边界

| 项目 | 条件 |
|---|---|
| 开发板 | 5 台 SysLong RoboPi V1，RK3588，8GB |
| 系统 | OpenHarmony 6.1.0.35 Release，API 23 |
| 鸿蒙应用 | 五块板都已能运行应用 |
| 网络 | 五块板与 PC 可通过局域网连接 |
| PC | Windows |
| 展示重点 | 动态救援地图 |

RK3588 有 NPU 不代表本项目已验证本地模型部署。本次不依赖 NPU，不做本地大模型、真实飞控、视觉识别、复杂路径规划或在线地图接入。

## 3. 技术架构

```text
Windows PC
┌─────────────────────────────────────────────┐
│ 浏览器：指挥大屏、SVG 动态地图、任务日志      │
│                  │ WebSocket                │
│ Node.js + Express + ws                      │
│ 节点管理 / 状态缓存 / 规则调度 / 消息广播    │
└──────────────────────┬──────────────────────┘
                       │ 局域网
       ┌───────────────┼────────────────┐
   RoboPi-01        RoboPi-02 ...    RoboPi-05
   OpenHarmony 应用（同一工程，不同节点配置）
```

| 模块 | 技术 |
|---|---|
| 开发板 | 现有 OpenHarmony 工程、ArkTS、ArkUI |
| PC 后端 | Node.js、Express、ws |
| 实时通信 | WebSocket、JSON |
| PC 前端 | HTML、CSS、原生 JavaScript |
| 地图 | 本地 SVG，不依赖在线地图 |
| 调度 | JavaScript 固定规则 |
| 任务执行 | 设备端定时器模拟 |

设备主动连接 PC，避免 PC 主动访问板端。服务端监听 `0.0.0.0:8080`。板端连接地址示例：`ws://192.168.1.100:8080/ws`。其中 IP 必须替换成 PC 执行 `ipconfig` 后查到的实际局域网 IPv4 地址，不能填 `localhost`。

## 4. 项目目录

```text
DroneRescue/
├─ README.md
├─ server/
│  ├─ package.json
│  ├─ server.js          # HTTP 页面服务、WebSocket、消息路由
│  ├─ state.js           # 五节点状态缓存
│  ├─ protocol.js        # 消息类型和字段校验
│  └─ scheduler.js       # 灾情任务分配、人员发现后的二次调度
├─ public/
│  ├─ index.html         # PC 指挥中心入口
│  ├─ css/style.css      # 大屏样式
│  ├─ js/
│  │  ├─ app.js          # 页面初始化和按钮事件
│  │  ├─ websocket.js    # 浏览器 WebSocket
│  │  ├─ dashboard.js    # 节点卡片、日志、统计
│  │  └─ map.js          # SVG 地图、图标和路线更新
│  └─ assets/rescue-map.svg
├─ ohos-client/
│  └─ （现有 OpenHarmony 工程放在这里，保留原工程配置）
│     └─ entry/src/main/ets/
│        ├─ pages/Index.ets
│        ├─ common/NodeConfig.ets
│        ├─ common/Protocol.ets
│        ├─ service/RescueSocket.ets
│        ├─ service/TaskSimulator.ets
│        └─ model/DroneState.ets
└─ docs/
   ├─ protocol.md
   └─ demo-script.md
```

**不要为了匹配目录而重建鸿蒙工程。** 保留已有 `build-profile.json5`、`hvigorfile.ts`、`AppScope`、`entry` 等配置，把新增源码放入现有工程相应目录即可。五块板安装同一个应用，通过节点配置区分角色。

## 5. 节点配置与地图坐标

| 节点 ID | role | 显示名称 | 任务 |
|---|---|---|---|
| `drone_01` | `search` | 人员搜索无人机 | 搜索 A 区 |
| `drone_02` | `scout` | 火情侦察无人机 | 侦察 C 区 |
| `drone_03` | `transport` | 物资运输无人机 | 向人员位置投送 |
| `drone_04` | `relay` | 通信中继无人机 | B 区通信中继 |
| `drone_05` | `coordinate` | 综合协调无人机 | 汇总和协调 |

地图位置用 0～100 的相对百分比，不是真实经纬度：

| 地点 | x | y |
|---|---:|---:|
| 基地 | 12 | 82 |
| A 区搜索点 | 25 | 40 |
| B 区通信盲区 | 58 | 25 |
| C 区火情点 | 75 | 68 |
| 被困人员 | 30 | 45 |

节点配置示例：

```typescript
export interface NodeConfig {
  nodeId: string;
  role: string;
  displayName: string;
  serverUrl: string;
}
```

每块板只改变 `nodeId`、`role`、`displayName`，`serverUrl` 指向 PC 实际 IP。

## 6. 通信协议（必须统一）

所有消息使用 JSON，通过同一个 WebSocket `/ws` 通道传输。字段名称大小写必须一致。

### 消息类型

| 方向 | type | 用途 |
|---|---|---|
| 设备→PC | `register` | 节点注册 |
| PC→设备 | `registered` | 注册确认 |
| 设备→PC | `status` | 周期状态上报 |
| PC→设备 | `command` | 任务下发 |
| 设备→PC | `task_result` | 任务结果 |
| 设备→PC | `person_found` | 搜索发现人员 |
| 浏览器→PC | `dashboard_register` | 大屏订阅 |
| PC→浏览器 | `snapshot` | 初始完整状态 |
| PC→浏览器 | `node_update` | 节点状态更新 |
| PC→浏览器 | `event_log` | 事件日志 |
| 浏览器→PC | `trigger_disaster` | 触发灾情 |
| 浏览器→PC | `reset_demo` | 重置演示 |

### 6.1 注册：设备→PC

```json
{
  "type": "register",
  "nodeId": "drone_01",
  "role": "search",
  "deviceName": "RoboPi-01"
}
```

PC 回复：

```json
{
  "type": "registered",
  "success": true,
  "nodeId": "drone_01",
  "message": "节点注册成功"
}
```

### 6.2 状态上报：设备→PC

建议每秒上报一次：

```json
{
  "type": "status",
  "nodeId": "drone_01",
  "status": "executing",
  "battery": 85,
  "progress": 60,
  "taskId": "task_001",
  "taskName": "搜索 A 区",
  "position": { "x": 25, "y": 40 }
}
```

`status` 使用 `idle`、`executing`、`completed`；`battery` 和 `progress` 为 0～100；位置坐标为 0～100。PC 根据最后一次消息时间判断在线，超过 5 秒无消息标记离线。

### 6.3 任务下发：PC→设备

```json
{
  "type": "command",
  "commandId": "cmd_001",
  "taskId": "task_001",
  "target": "drone_01",
  "action": "search",
  "zone": "A",
  "targetPosition": { "x": 25, "y": 40 }
}
```

### 6.4 发现人员：设备→PC

```json
{
  "type": "person_found",
  "nodeId": "drone_01",
  "zone": "A",
  "position": { "x": 30, "y": 45 },
  "peopleCount": 1
}
```

PC 收到后添加地图人员标记、写入事件日志，并向 `drone_03` 下发 `deliver` 任务。

### 6.5 任务完成：设备→PC

```json
{
  "type": "task_result",
  "nodeId": "drone_03",
  "taskId": "task_003",
  "result": "completed",
  "message": "物资投送完成"
}
```

### 6.6 浏览器注册

```json
{ "type": "dashboard_register" }
```

PC 返回：

```json
{
  "type": "snapshot",
  "nodes": [],
  "disasterActive": false,
  "logs": []
}
```

之后广播 `node_update` 和 `event_log`。浏览器发送 `trigger_disaster` 时，PC 执行调度；发送 `reset_demo` 时清空任务和人员标记，但不关闭设备连接。

### 6.7 断线处理

- 设备断线后每 2～3 秒重连，重连后重新注册。
- PC 以最后一次消息时间判断在线。
- 浏览器也应自动重连。
- 服务端必须丢弃已关闭的旧 WebSocket。
- 若设备端 WebSocket API 调试受阻，降级为 HTTP 轮询；地图仍由 PC 服务端推送到浏览器。

## 7. PC 指挥中心与动态地图

### 页面布局

- 顶部：项目名称、系统时间、服务连接状态。
- 左侧：五个节点状态卡片（在线、角色、当前任务、进度、电量）。
- 中央：动态 SVG 救援地图。
- 右侧：灾情信息、任务列表、统计信息。
- 底部：事件日志、“发生森林火灾”和“重置演示”按钮。

### SVG 地图元素

地图 `public/assets/rescue-map.svg` 包含简化山林、道路/河流、基地、A/B/C 区域。无人机图标和人员标记可由 `map.js` 动态添加。

`map.js` 职责：
1. 加载地图 SVG。
2. 根据 `nodeId` 找到对应无人机图标。
3. 把 `position.x/y` 的 0～100 坐标映射到 SVG 画布。
4. 更新图标位置，使用 CSS transition 平滑移动。
5. 显示任务路线和人员标记。
6. 收到重置消息时清除动态标记并恢复基地位置。

坐标转换示意：

```javascript
function toSvgPoint(position, width, height) {
  return {
    x: position.x / 100 * width,
    y: position.y / 100 * height
  };
}
```

不做真实地图投影和复杂路径规划。地图只需直观表现“从基地到任务区域”的移动。

## 8. OpenHarmony 端实现

### 8.1 网络权限

检查现有 `entry/src/main/module.json5` 是否声明网络权限；如缺失，按当前 API 23 工程模板加入 `ohos.permission.INTERNET`。不要覆盖已有权限数组或重复声明。具体 API 导入路径和回调签名以本机 SDK/API 23 为准。

### 8.2 `RescueSocket.ets`

建议封装为独立服务，对页面提供：
- `connect(config)`
- `sendRegister()`
- `sendStatus(state)`
- `sendTaskResult(result)`
- `onCommand(callback)`
- `close()`

先写最小 WebSocket 探针，验证当前 SDK 支持的 WebSocket API、事件回调和编译要求，再合入业务代码。开发板连接 PC 的实际局域网 IP，不要使用 `localhost`。

### 8.3 `TaskSimulator.ets`

收到任务后：
1. 状态设为 `executing`。
2. 每秒增加进度。
3. 位置从基地向目标位置移动。
4. 定期上报状态和位置。
5. 进度达到 100% 后上报 `task_result`。
6. UAV-01 搜索任务到达预设进度时，只发送一次 `person_found`。
7. 重置演示后能恢复待命状态。

### 8.4 `Index.ets`

页面显示：节点编号、角色、PC 连接状态、当前任务、任务状态、进度条、模拟电量、当前位置、最近指令和最近结果。设备端页面不需要地图，地图集中在 PC 展示。

## 9. 调度规则与完整剧情

### 灾情触发时

| 节点 | 任务 | 目标 |
|---|---|---|
| UAV-01 | 搜索人员 | A 区 |
| UAV-02 | 侦察火情 | C 区 |
| UAV-03 | 待命 | 基地 |
| UAV-04 | 通信中继 | B 区 |
| UAV-05 | 综合协调 | 基地 |

### 人员发现后

1. PC 校验 `person_found` 来自 UAV-01。
2. 地图出现人员标记。
3. 写入“发现被困人员”事件日志。
4. PC 向 UAV-03 下发 `deliver` 任务，目标坐标为人员位置。
5. UAV-03 模拟移动、投送并上报完成。
6. PC 更新救援报告。

### 演示步骤

| 阶段 | 操作 | 预期画面 |
|---|---|---|
| 1 | 五块板启动 | 五节点在线 |
| 2 | 点击发生森林火灾 | 灾情信息出现 |
| 3 | 自动分配任务 | 搜索/侦察/中继/协调节点执行 |
| 4 | 等待进度更新 | 地图图标移动 |
| 5 | 搜索节点发现人员 | 地图出现人员标记 |
| 6 | PC 自动派遣运输节点 | UAV-03 开始执行 |
| 7 | 运输节点完成投送 | PC 收到完成反馈 |
| 8 | 查看报告 | 展示任务结果 |

## 10. 五人分工

| 成员 | 负责内容 | 交付 |
|---|---|---|
| 1 | PC 后端与调度 | `server/*`、节点管理、命令分发 |
| 2 | 鸿蒙 UI | `Index.ets`、状态展示 |
| 3 | 鸿蒙通信与模拟器 | `RescueSocket.ets`、`TaskSimulator.ets` |
| 4 | PC 前端与地图 | `public/*`、SVG 地图和动态位置 |
| 5 | 集成、测试、汇报 | 五板部署、联调、演示脚本、PPT、录屏 |

所有人先统一第 6 节协议。成员 4 可先用模拟 JSON 做地图，不必等待开发板完成通信。成员 5 负责持续合并和测试。

## 11. 一天（约 8 小时）排期

| 时间 | 目标 | 验收点 |
|---|---|---|
| 0–1 小时 | 网络探针 | 一块板成功连接 PC 并注册 |
| 1–2 小时 | 五节点接入 | PC 显示五个节点在线 |
| 2–3 小时 | 页面骨架 | PC 大屏、开发板任务页可用 |
| 3–4 小时 | 命令和状态 | PC 下发任务，节点回传进度 |
| 4–5 小时 | 动态地图 | 五个图标随位置数据移动 |
| 5–6 小时 | 事件闭环 | 发现人员后自动派遣运输节点 |
| 6–7 小时 | 联调和录屏 | 完整演示至少成功两遍 |
| 7–8 小时 | PPT和彩排 | 汇报完整，备用视频可播放 |

**第一小时操作：**
1. PC 执行 `ipconfig`，记录局域网 IPv4。
2. 确认五块板和 PC 在同一局域网。
3. Windows 防火墙允许 Node.js 在专用网络监听 TCP 8080。
4. 启动 PC 服务端。
5. 先让一块板连接 `ws://PC_IP:8080/ws`。
6. 收到 `registered` 后再复制到其余四块板。

## 12. Windows PC 启动

安装 Node.js LTS，在 PowerShell 中执行：

```powershell
cd DroneRescue\server
npm install
npm start
```

浏览器访问 `http://localhost:8080`。其他设备使用 PC 局域网 IP。若无法连接，依次检查：是否同一子网、IP 是否正确、服务是否监听 `0.0.0.0`、Windows 防火墙是否放行 TCP 8080、路由器是否开启 AP/客户端隔离。

## 13. 风险与降级

| 风险 | 首选方案 | 降级方案 |
|---|---|---|
| WebSocket API 适配耗时 | 先做 API 23 最小探针 | HTTP 轮询 |
| 五板偶发断线 | 自动重连、心跳、超时离线 | 先确保一板真实通信，其余演示数据明确标注 |
| 地图来不及 | 固定 SVG 背景和图标 | 只显示区域和图标，不画路线 |
| ArkUI 页面耗时 | 极简文本和进度条 | 先保证应用启动、任务状态可见 |
| 调度逻辑出错 | 固定规则和固定剧情 | PC 按钮手动触发下一阶段 |
| AI/API 不可用 | 不放入关键链路 | 删除 AI，不影响验收 |

模拟数据必须标为“仿真/模拟”，不可说成真实传感器测量或真实无人机飞行。

## 14. 验收清单

- [ ] 五块 RoboPi 均启动 OpenHarmony 应用。
- [ ] 五块板分别以不同节点 ID 注册。
- [ ] PC 显示五个在线节点。
- [ ] PC 能向指定节点下发任务。
- [ ] 节点上报进度和位置。
- [ ] 地图显示五架无人机图标。
- [ ] 地图显示 A/B/C 区域。
- [ ] UAV-01 模拟发现被困人员。
- [ ] PC 自动向 UAV-03 派发投送任务。
- [ ] UAV-03 反馈投送完成。
- [ ] PC 显示救援任务报告。
- [ ] 完整流程连续成功演示两遍。

## 15. 12 分钟汇报建议

| 时间 | 内容 |
|---|---|
| 1 分钟 | 背景和救援痛点 |
| 1 分钟 | 项目目标与场景 |
| 2 分钟 | 系统架构和五个角色 |
| 4 分钟 | 现场演示：灾情、协同、地图、发现、投送 |
| 1 分钟 | OpenHarmony 和网络通信实现 |
| 1 分钟 | 课程特点和项目亮点 |
| 1 分钟 | 五人分工 |
| 1 分钟 | 总结、局限和未来展望 |

课程特点：五块设备运行 OpenHarmony；多终端局域网协同；应用场景属于低空无人机应急救援；使用事件驱动规则进行任务调度。大模型、视觉识别和路径规划只作为后续扩展，不作为本次完成条件。

## 16. 开工顺序

1. 集成负责人建立项目目录、确定 PC IP 和 8080 端口。
2. 通信负责人先做一块板的 WebSocket 注册探针。
3. 一板成功后复制配置，让五块板同时上线。
4. 后端、鸿蒙页面、设备通信、PC 地图并行开发。
5. 先完成 PC 下发命令和节点状态反馈。
6. 再完成地图位置更新。
7. 最后打通“发现人员→自动派遣运输→投送完成”。
8. 最后一小时冻结功能，只修 bug、录屏和彩排。

**成功标准：五块真实开发板参与一次可重复、可观察、可解释的协同救援演示，而不是堆砌功能数量。**
