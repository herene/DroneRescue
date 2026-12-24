# DroneRescue v0.3.0 整体工作文档

**低空智援 · 五机协同应急救援平台**

> **阅读摘要** DroneRescue 是一个面向教学、联调与展示的无人机协同应急救援仿真平台：一台 Windows PC 作为指挥中心，五台 OpenHarmony 端侧任务终端模拟五架不同职责的无人机，A/B/C 三块板接入真实的端侧模型。本文件面向第一次接触项目的读者，介绍最终成品能做什么、系统如何协同、界面与功能、模型与实验结论、工作包的文件结构，以及演示、运行和复现的入口。

## 文档信息与阅读指南

本文件是 DroneRescue v0.3.0 的最终整体工作文档，与主库根目录的同名 Markdown、DOCX 为同一内容。配套的 `README.md` 是首页与快速入口；`presentation/` 是 14 页汇报；`experiments/` 存放两组实验的完整材料。

表 0-1  文档信息

| 项目 | 内容 |
|---|---|
| 文档名称 | DroneRescue v0.3.0 整体工作文档 |
| 项目名称 | DroneRescue · 低空智援——多无人机协同应急救援系统 |
| 对应版本 | v0.3.0 |
| 面向读者 | 第一次接触本项目的评审、开发者、答辩与运维人员 |
| 配套入口 | `README.md`、`presentation/`、`experiments/`、`media/`、`docs/design/` |
| 编制日期 | 2026-12-25 |

**建议阅读顺序。** 先了解全貌读第 1 章；要看系统如何协同读第 2 章；要看最终界面与功能读第 3 章；要评估模型与实验读第 4 章；查文件、演示或运行时直接看第 5–7 章。时间有限时，第 8 章给出了“别人该先读哪些文件”的清单。

> **边界提示** 本项目是教学与工程原型。五块板是任务终端，不连接真实无人机、飞控、GNSS 或相机；M4 的高度、速度、航向与经纬度是预存展示样本，不是传感器读数；人员、火情与中继事件是任务仿真事件。视觉模型是只读观测，Qwen 是只读文本顾问，都不写任务事实。

<!-- TOC -->
## 目录

- 1 项目概览
  - 1.1 项目目标与场景
  - 1.2 最终成品能做什么
  - 1.3 版本变更
  - 1.4 技术栈与运行形态
- 2 系统架构与一次任务流程
  - 2.1 三层架构
  - 2.2 五个角色与端侧配置
  - 2.3 一条消息怎样走
  - 2.4 一次任务流程
  - 2.5 设计要点与安全护栏
  - 2.6 端侧模型怎样接入
- 3 最终成品界面与功能
  - 3.1 PC 指挥大屏 M2
  - 3.2 M4 五机控制台
  - 3.3 五路角色视频
  - 3.4 遥测展示库与显示口径
  - 3.5 端侧模型与模型卡
  - 3.6 报告、复位与值守
- 4 模型与实验
  - 4.1 实验一：单机模型对比（E1）
  - 4.2 实验二：SimFire 端侧火情识别（E2）
- 5 最终工作包文件夹结构
  - 5.1 顶层结构
  - 5.2 每个顶层目录是什么
  - 5.3 新并入的素材与工具
- 6 展示与复现
  - 6.1 打开 14 页 3D 汇报
  - 6.2 三个展示视频
  - 6.3 实验数据与复现入口
  - 6.4 哪些可以当实验结论，哪些只是展示
  - 6.5 五机统一投屏工具（oh-scrcpy-tool）
- 7 运行与部署
  - 7.1 运行前准备
  - 7.2 启动 PC 指挥中心
  - 7.3 安装、启动与更新板端应用
  - 7.4 启动端侧模型服务
  - 7.5 开始第一轮
  - 7.6 五机统一投屏（可选）
- 8 参考阅读与边界
  - 8.1 别人该先读哪些文件
  - 8.2 使用与引用时的硬边界
  - 8.3 最后版本总结
  - 8.4 参考与许可

<!-- /TOC -->

## 1 项目概览

### 1.1 项目目标与场景

DroneRescue 以“山区森林火灾 + 人员失联”为假想场景，让五架无人机的机载任务终端在 PC 指挥中心的统一指挥下协同完成救援：先由火情侦察机确认火情与危险范围，通信中继机恢复信号，人员搜索机发现失联人员，物资运输机随后前往投送，综合协调机汇总全队态势。整个闭环最终生成一份救援评估报告，并可一键复位开始下一轮。

项目解决的不是“飞控”问题，而是**多终端协同、任务调度与端侧智能展示**的问题：五块开发板真实运行 OpenHarmony 应用，通过局域网与 PC 交换 JSON 消息；每块板有自己的角色、任务状态机与界面，同时能看到真实模型推理的只读结果。因此它适合用来展示多机协同、边缘计算、端云分工和 UI/交互设计。

### 1.2 最终成品能做什么

最终成品由 **1 个 PC 指挥中心 + 5 个端侧任务终端 + 3 个端侧模型服务** 组成。用户可操作和观察的能力如下：

表 1-1  最终成品能力一览

| 能力 | 用户能看到 / 做到什么 |
|---|---|
| 五机协同任务 | 在 PC 大屏输入场景并下发；五机按角色执行；火情、人员、中继等事件自动推动后续调度；五机完成后生成报告；可复位重来。 |
| PC 指挥大屏（M2） | 默认进入 V5 全屏 3D 航线专注；可看五机实时航线、任务简报、阶段进度、告警与标记；可切换总览面板或旧 2D；提供任务指令、报告和重置入口；V5.2 提供 45 秒平滑演示编排。 |
| M4 端侧控制台 | 1280×800 横屏，四个工作页签；左遥测、中角色视频、右任务区域地图、下三张信息卡与四个操作键；可切换角色配置、查看模型卡、发现/绑定设备。 |
| 端侧模型 | A 板人员视觉（YOLOv5s RKNN）、B 板火/烟/人视觉（GroundingDINO-tiny-360p）、C 板文本顾问（Qwen3-0.6B-Q8_0）；A/B 每 4 秒自动读帧识别，结果只读；D/E 不加载模型。 |
| 角色视频与遥测显示 | 五路角色显示视频（01–05），每路 12 张 640×360 采样帧；预存遥测展示库按 5 个角色 × 24 条每秒循环，高度/速度/航向/经纬度随角色滚动变化。 |
| 展示与实验材料 | 14 页 3D 汇报 HTML 与逐页讲解稿；3 个演示视频；实验一的 30 张测试图、312 条 trial、PPT/报告；实验二的合成与真实视频结果、标注视频、脚本。 |
| 五机统一投屏（M5 辅助工具） | `tools/oh-scrcpy-tool/`：在一个 Tk 五宫格窗口中同时查看/操作五块真机投屏，每格标注 `drone_01..05` + 角色 + RoboPi 名，右上“已连接 n/5”；支持单格点击/拖动、大屏放大、横竖切换、F5 重试与自动重连。只用于 PC 端查看/展示，不作上线判定；`media/ui-five-board-mirror.mp4` 即其窗口录屏。 |

### 1.3 版本变更

三个版本，各一句话：

表 1-2  版本变更一览

| 版本 | 这一版做了什么 |
|---|---|
| v0.1.0 | 最小可运行的五机协同 demo：PC 后端、大屏与五块 RoboPi 端侧应用跑通注册、任务下发、状态上报、自动投送、报告与复位。 |
| v0.2.0 | 在最小 demo 上加入终端侧 AI 顾问（规则基线、只读顾问面板、规则兜底）与固定翼仿真运动，让 04/05 具备盘旋值守与巡航汇总表现。 |
| v0.3.0 | 接入 A/B/C 三块板的端侧模型，升级 M2 V5/V5.2 全屏 3D 大屏与 M4 新控制台，加入五路角色视频与预存遥测显示，形成最终交付版本。 |

完整的版本记录见根目录 [CHANGELOG.md](./CHANGELOG.md)。

### 1.4 技术栈与运行形态

表 1-3  技术栈

| 层次 | 技术选型 |
|---|---|
| PC 指挥服务（M1） | Node.js ≥18 · Express · ws；JSON over WebSocket，HTTP 降级；监听 `8080`；规则调度、安全护栏与报告生成。 |
| PC 指挥大屏（M2） | 原生 HTML / CSS / JavaScript · Three.js r160 · WebGL2；全部资产本地化，不依赖 CDN 或在线地图。 |
| 端侧应用（M3/M4） | OpenHarmony 6.1.0.35 / API 23 · ArkTS / ArkUI；同一 HAP + 五个角色配置；1280×800 横屏。 |
| 端侧模型 | A：YOLOv5s RKNN（COCO person）；B：GroundingDINO-tiny-360p（fire / smoke / person）；C：Qwen3-0.6B-Q8_0（CPU-only 文本顾问）；D/E 不加载。 |
| 运行形态 | 1 台 Windows PC + 5 台 SysLong RoboPi V1（RK3588，8GB）；PC 与板端在同一局域网；A/B/C 模型在各自板内 loopback 运行。 |
| 辅助展示工具（M5） | Python 3.12 + Tk + HDC：`tools/oh-scrcpy-tool/` 在 PC 上把五块真机投屏汇成一个五宫格窗口，可查看、点击、拖动与大屏操作；不是板端 HDMI 直采。 |

## 2 系统架构与一次任务流程

### 2.1 三层架构

系统的三层分工很清晰：**PC 指挥中心**负责任务入口、状态汇总与大屏展示；**M1 后端**是唯一的状态与调度中心；**五台 RoboPi** 是任务终端，通过局域网 WebSocket 与 M1 相连，并把各自的模型服务限制在板内 loopback。前端不直接连设备，设备也不互相调用；所有任务事实都经过 M1。

![图 2-1  DroneRescue 三层协同架构：L1 PC 指挥大屏、L2 节点调度中心、L3 五台 RoboPi 端侧终端（展示用结构图）](docs/assets/overall-work/fig-4-1-architecture-3tier.png)

项目内部常用 M1–M5 指代五条工作线，读文件时可以先对应到目录：

表 2-1  五条工作线与目录

| 工作线 | 位置 | 主要职责 |
|---|---|---|
| M1 指挥服务 | `server/` | 节点注册、状态缓存、规则调度、安全护栏、任务事件处理、救援评估报告。 |
| M2 指挥大屏 | `public/` | 3D 态势、五机航线、任务指令、任务指挥台、总览面板、报告与复位。 |
| M3 通信底座 | `ohos-client/entry/src/main/ets/common/`、`service/RescueSocket.ets`、`service/DistributedRelay.ets` | 协议、节点配置、WebSocket 重连、HTTP 降级、设备发现/绑定与救援卡直推。 |
| M4 端侧应用 | `ohos-client/entry/src/main/ets/pages/`、`components/`、`model/`、`service/TaskSimulator.ets` | 五角色控制台、任务状态机、角色视频、遥测展示、模型卡与本地配置。 |
| M5 工具与资料 | `scripts/`、`docs/`、`experiments/`、`presentation/`、`media/` | 模型服务、部署与验证工具，协议与设计资料，实验与展示材料。 |

### 2.2 五个角色与端侧配置

五块板运行同一应用，通过本地配置区分节点与角色；A/B/C 三块板分别加载一种模型服务，D/E 不加载任何模型。

表 2-2  五机角色与端侧模型

| 节点 / 板 | 角色 | 任务与区域 | 端侧模型 | 本机服务 |
|---|---|---|---|---|
| UAV-01 / A | search 人员搜索 | A 区搜救；发现人员后触发物资投送 | YOLOv5s RKNN，仅 person | `127.0.0.1:19091` `/health` · `/detect` |
| UAV-02 / B | scout 火情侦察 | C 区火情侦察与危险范围 | GroundingDINO-tiny-360p：fire / smoke / person | `127.0.0.1:8083` `/health` · `/detect` |
| UAV-03 / C | transport 物资运输 | 按人员位置执行投送 | Qwen3-0.6B-Q8_0 文本顾问 | `127.0.0.1:19092` `/health` · `/api/ask` |
| UAV-04 / D | relay 通信中继 | B 区通信中继 | 无模型 | — |
| UAV-05 / E | coordinate 综合协调 | 基地协同巡航与全队态势汇总 | 无模型 | — |

### 2.3 一条消息怎样走

主线通信只有一条：浏览器和五块板都连接 M1 的 `8080`；浏览器与设备之间不直连。所有业务消息使用统一 JSON：

表 2-3  主链路消息（摘要）

| 方向 | 主要消息 | 作用 |
|---|---|---|
| 设备 → M1 | `register`、`status`、`person_found` / `fire_detected` / `relay_ready`、`task_result` | 注册；约 1.5 s 周期的状态心跳；人员、火情、中继事件；任务结果。 |
| M1 → 设备 | `registered`、`command`、`reset`、`fleet_summary` | 注册确认；任务下发；复位；给 05 的全队摘要（约每 2 s 或状态变化时）。 |
| 浏览器 → M1 | `dashboard_register`、`trigger_disaster`、`reset_demo`、`manual_step` | 订阅大屏；触发任务；复位；演示手动步进。 |
| M1 → 浏览器 | `snapshot`、`node_update`、`event_log` | 初始全量快照；节点增量更新；事件日志。 |

若 WebSocket 不可用，设备可用 `POST /api/node/heartbeat`（状态）与 `POST /api/node/event`（事件）继续业务；健康检查为 `GET /api/health`。协议字段在 `server/protocol.js`、`ohos-client/entry/src/main/ets/common/Protocol.ets` 与 `docs/protocol.md` 中对齐。

### 2.4 一次任务流程

1. **启动与注册**：五板按本地配置连接 `ws://10.77.0.10:8080/ws` 并发 `register`；M1 回 `registered`。M2 打开页面订阅后得到 `snapshot`。
2. **下发指令**：操作员在 M2 点击「任务指令」，确认场景描述并点击「下发协同救援指令」；M1 创建 mission，经规则与安全护栏后向 UAV-01、02、04、05 下发 `command`，UAV-03 待命。
3. **起飞与侦察**：A/B/D/E 按任务执行并持续上报进度、电量与协议位置；B 上报 `fire_detected` 后 C 区出现火情/危险范围标记；D 上报 `relay_ready` 后 B 区中继上线。
4. **发现人员**：A 上报 `person_found`；M1 写入人员标记，并自动向 UAV-03 下发 `deliver`，目标为人员点 (30,45)。
5. **物资投送与完成**：UAV-03 前往目标并投送；各节点上报 `task_result`，进度推进至完成。
6. **报告**：五机完成后，M2 自动弹出「DroneRescue 救援评估报告」，汇总场景、关键节点、五机任务与协同耗时。
7. **复位**：操作员「收起报告」→「重置演示」；M1 清空任务与标记并下发 `reset`，五板回到待命，`mission_idle`，5/5 online。

### 2.5 设计要点与安全护栏

- **状态单一真源**：节点、标记、报告与日志由 M1 持有；浏览器只订阅与触发，设备只注册、上报和执行；M2 刷新页面后会重新拿到全量快照。
- **规则调度优先**：默认由确定性规则引擎生成五机方案；可选 AI 语义解析只做解释与理由说明，结果同样经过安全护栏；没有外网模型也能完整跑通。
- **任务护栏**：目标节点必须在线；电量不得低于 25%；目标坐标 x/y 必须在 [0,100]；同一轮 mission 内 drone_03 的投送只派发一次。
- **通信恢复**：设备约每 1.5 s 发一次状态，M1 超过 6 s 未收到判离线；断线后设备自动重连并重新注册，浏览器重新订阅 `snapshot`；WebSocket 不可用时走 HTTP 降级。
- **模型只读**：A/B 视觉只写展示用的观测结果，C 的 Qwen 建议只写展示状态；它们都不写 `person_found`、`fire_detected`、`relay_ready` 或 `task_result`，也不自动下发命令。

### 2.6 端侧模型怎样接入

A/B 两板每 4 s 从 12 张 640×360 采样帧中轮询一张（12 帧循环），经 `VisionClient` → 本机 sidecar `/detect` → 只读观测；C 板只对 03 transport 提供文本顾问：`RoleAdvisor` 上下文经 `QwenLocalModelBackend` 调 `127.0.0.1:19092/api/ask`，2500 ms 内返回结构化建议，超时或失败由确定性规则兜底。D/E 不加载、不请求任何模型。模型服务是独立进程，与任务状态机解耦，板卡重启后需要手动拉起（没有开机自启）。

## 3 最终成品界面与功能

### 3.1 PC 指挥大屏 M2

M2 是指挥员的主界面。V5 的默认体验是**全屏 3D 航线专注**：中间是五机、合成地形与航线，左侧是任务简报，底部是六阶段进度，右侧是机队 HUD；右上角「任务指令」进入任务指挥台；需要完整信息时可切「总览面板」，也可切回旧 2D。任务进行中，火情、人员、SOS 与中继标记会随事件出现在 3D 场景中。V5.2 在相同界面与几何上提供 45 秒平滑演示编排，适合在汇报中播放。

![图 3-1  M2 全屏 3D 航线专注界面（待命态）：五机、地形与航线，右侧机队 HUD](docs/assets/overall-work/fig-6-1-v5-live-0924.png)

**V5.2 平滑演示。** 它在 V5 的线路与事件顺序基础上，把演示时间从约 92 s 压缩到 45 s（整体约 1.99×），事件、飞行时间与固定翼角速度统一缩放；演示结束自动弹出评估报告。演示由 `smooth_demo.mjs` 生成数据，属于**隔离 mock 仿真**，不是真实 M1 任务，也不是真实救援时长。配套读法见 6.2 与 `media/README.md`。

![图 3-2  M2 V5.2 平滑演示：火情 / SOS / 中继三标记同屏，UAV-03 飞往 A 区，五机连续航线（仿真演示）](docs/assets/overall-work/fig-6-2-v52-three-markers.png)

![图 3-3  M2 V5.2 45 秒演示完成后的自动评估报告（仿真演示；报告的逐机工作量沿用旧编排说明，不作为 45 秒逐机时长）](docs/assets/overall-work/fig-6-3-v52-report45.png)

### 3.2 M4 五机控制台

M4 按 `docs/assets/design/无人机控制台.png` 的设计参考重做为 **1280×800 横屏控制台**。顶栏显示呼号、角色、在线状态、电量与时间；四个页签是「实时画面」「任务信息」「地图定位」「系统状态」。主界面左列是电量环与高度、速度、航向、经纬度；中间是按角色播放的显示视频（带 REC、准星和角框）；右侧是任务区域地图缩略图与固定航迹动画；下方是任务信息、环境信息、最新动态三张卡片，以及暂停任务、返航、紧急上报、任务完成四个键。右上「配置」可改节点角色、指挥中心地址与传输方式；系统状态页内还有模型卡、发现/绑定设备和运行日志入口。

![图 3-4  M4 端侧控制台（B / 02 scout 任务执行中）：左遥测、中角色视频、右任务区域地图，底部三卡与四键](docs/assets/overall-work/fig-4-3-m4-final-B-console.jpeg)

**底部四键的实际行为。**「暂停任务」只切换本地显示状态（按钮变为“继续任务”、视频角标改为“已暂停显示”），不改任务状态；「返航」目前显示中性提示、不下发返航命令；「紧急上报」在 01 search 上走救援卡直推（需已绑定且进度 ≥60%），其他角色打开任务信息页并提示；「任务完成」由任务结果上报确认，本地只做提示。每轮结束请用大屏的「收起报告」→「重置演示」，不要用四键代替报告和复位。

### 3.3 五路角色视频

控制台中间的视频不是真实相机图传，而是与角色绑定的**显示素材**。`DemoFeed.ets` 按角色映射到 `console_media` 下的五路视频，未知角色回退到 search。五路视频均为 H.264 / 30 fps；01、02 为 1080p，03–05 为 720p，并提供每角色 12 张 640×360 采样帧。

表 3-1  五路角色视频与模型采样帧

| 角色 / 板 | 显示视频（HAP 内 `console_media/`） | 时长 / 分辨率 | 12 张采样帧 | 用于自动视觉？ |
|---|---|---|---|---|
| search / A | `search_feed.mp4`（来自 01） | 19.90 s / 1920×1080 | `search_000..011.jpg` | 是，A 每 4 s 轮询（12 帧循环） |
| scout / B | `fire_feed.mp4`（来自 02） | 14.87 s / 1920×1080 | `fire_000..011.jpg` | 是，B 每 4 s 轮询（12 帧循环） |
| transport / C | `transport_feed.mp4`（来自 03） | 17.50 s / 1280×720 | `transport_000..011.jpg` | 否，仅视频失败回退显示 |
| relay / D | `relay_feed.mp4`（来自 04） | 30.00 s / 1280×720 | `relay_000..011.jpg` | 否，仅视频失败回退显示 |
| coordinate / E | `coordinate_feed.mp4`（来自 05） | 40.00 s / 1280×720 | `coordinate_000..011.jpg` | 否，仅视频失败回退显示 |

**A/B 的采样帧只用于只读识别，不是任务事实。** 03–05 的视频与帧让“运输/中继/协调”三块板也能看到符合角色的画面，但它们不进入视觉轮询，也不会据此产生人员或火情事件。视频资源、`task_map.jpg` 与遥测库一起位于 `ohos-client/entry/src/main/resources/rawfile/console_media/`；目录内另有早期演示资源 `demo_feed/`。

下面是五块板各自 M4 控制台的真实界面（1280×800），按 UAV-01 → UAV-05 排序。每块板播放与角色对应的 01–05 角色视频，并在顶部显示呼号/角色、左侧显示当前预存遥测；这些是板端 M4 界面的直接截图，不是 PC 投屏窗口的帧。

![图 3-5  UAV-01 人员搜索机（01 search · A 板）——播放 `01.mp4` 角色视频（板内 `search_feed.mp4`）；顶部呼号/角色与左侧预存遥测为 M4 界面实际显示](docs/assets/role-feeds/uav-01-search.jpg)

![图 3-6  UAV-02 火情侦察机（02 scout · B 板）——播放 `02.mp4` 角色视频（板内 `fire_feed.mp4`）；中间为火场侦察素材，顶部显示 UAV-02 / 火情侦察无人机](docs/assets/role-feeds/uav-02-scout.jpg)

![图 3-7  UAV-03 物资运输机（03 transport · C 板）——播放 `03.mp4` 角色视频（板内 `transport_feed.mp4`）；顶部显示 UAV-03 / 物资运输无人机](docs/assets/role-feeds/uav-03-transport.jpg)

![图 3-8  UAV-04 通信中继机（04 relay · D 板）——播放 `04.mp4` 角色视频（板内 `relay_feed.mp4`）；顶部显示 UAV-04 / 通信中继无人机](docs/assets/role-feeds/uav-04-relay.jpg)

![图 3-9  UAV-05 综合协调机（05 coordinate · E 板）——播放 `05.mp4` 角色视频（板内 `coordinate_feed.mp4`）；顶部显示 UAV-05 / 综合协调无人机](docs/assets/role-feeds/uav-05-coordinate.jpg)

### 3.4 遥测展示库与显示口径

M4 顶栏滚动的遥测不是实时传感器，而是 `console_media/telemetry_bank.json` 中的**预存展示样本**：5 个角色 × 24 个样本，共 120 条，每条含 `alt`、`speed`、`heading`、`lat`、`lon`。应用载入后每 1,000 ms 取该角色的下一条样本并循环，高度、速度、航向、经纬度随之变化；例如 search 的 alt 约为 106.0–118.0 m、speed 10.1–11.5 m/s，scout 的 alt 约为 160.1–175.9 m。没有对应样本时，显示才退回旧的进度派生值。

表 3-2  哪些是展示值，哪些是任务状态

| M4 上的显示 | 来源 | 性质 |
|---|---|---|
| 高度、速度、航向、经纬度 | `telemetry_bank.json` 的对应角色样本，每 1 s 循环 | 预存展示样本；不是真实飞控 / GNSS / 传感器读数，也不由协议状态派生。 |
| 电量、进度、任务状态、节点在线 | M1 `snapshot` / `node_update`，设备 `status` | 协议状态；用于调度、报告与在线判断。 |
| 火情 / 人员 / 中继标记、事件、报告 | 设备上报的 `fire_detected` / `person_found` / `relay_ready`、`task_result` | 任务事实；模型候选不写入。 |
| 风速、温度、预计时间 | 固定结构值 | 待接真实接口的结构值。 |
| 中间的角色视频 | `console_media/<role>_feed.mp4` | 角色显示素材；不是真实相机或实时图传。 |

### 3.5 端侧模型与模型卡

M4「系统状态」页的模型卡把端侧模型结果放到操作员面前：A 卡显示 YOLOv5s 的 `person` 候选、分数、框与耗时，B 卡显示 DINO 的 `person` / `fire` / `smoke` 结果与分数，C 卡显示 Qwen3-0.6B 的文本顾问或“规则兜底（非模型输出）”，D/E 不加载模型。

![图 3-10  M4 端侧模型卡：A YOLOv5s-RKNN、B GroundingDINO、C Qwen3-0.6B 文本顾问；D/E 不加载模型](docs/assets/overall-work/fig-4-5-model-cards-0924.jpg)

**使用边界。** A/B 的视觉结果只是只读候选，适合演示“端侧模型已经工作”，不代表真实相机或火场精度；A 的每 4 s 自动轮询可用「持续识别 ON/OFF」切换，也可手动自检；B 的 DINO 在演示帧上会出现橙色锥桶被误判为 fire 的情况，未启用针对合成数据的颜色过滤。C 的实际权重是 `Qwen3-0.6B-Q8_0`，不是 Qwen3.5-0.8B；它只做文本顾问、不参与决策，完整 transport 顾问的耗时会超过 2500 ms 超时阈值，因此界面显示规则兜底是预期行为。模型 sidecar 无开机自启，板卡重启后需重新启动（见第 7 章与 `scripts/models/` 的启动脚本）。

### 3.6 报告、复位与值守

五机全部完成后，M2 自动弹出「DroneRescue 救援评估报告」：包含本轮场景与五机协同概况、关键节点时间线、五机任务与工作量表、协同耗时与完成率。操作员确认后点「收起报告」，再点顶部「重置演示」，看到回到 `mission_idle`、进度 0%、5/5 online 即完成一轮。交接时应记住：先核对 5/5 在线与角色配置，再下发任务；每轮结束都复位；模型服务重启后要手动拉起。

## 4 模型与实验

项目有两条模型实验线：**实验一**在板 D 单机上比较端侧模型与平台侧方案的人员发现能力；**实验二（SimFire）**用合成场景和真实航拍视频验证端侧火情 / 人员识别。两组材料都已并入 `experiments/`，原始数据、图像、脚本与报告可以直接查阅。

表 4-1  两组实验在包内的位置

| 实验 | 包内目录 | 一句话结论 | 建议先读 |
|---|---|---|---|
| 实验一 · 单机模型对比（E1） | `experiments/01_单机模型对比/` | 同一批 30 张山火图上，端侧 YOLOv5s 的准确率最高；DINO 端到端最快但漏远处小目标；Qwen3 只能做文本复核；平台侧 DSH 更慢且本集有误报。 | `V4单机实验/README.md`、V4 汇报 PPTX、完整实验说明 |
| 实验二 · SimFire 端侧火情识别（E2） | `experiments/02_SimFire_端侧火情识别/` | 合成场景验证了检测→点云→坐标链路；真实航拍视频上 DINO 能持续给出火/烟/人候选，最终角色分工采用 search=YOLOv5s、火/烟=DINO。 | `实验总结.md` |

### 4.1 实验一：单机模型对比（E1）

**问题与设置。** 在同一批 30 张公开山火影像上比较三个端侧模型（YOLOv5s-RKNN、GroundingDINO-tiny-360p、Qwen3-0.6B）与远程 PC DSH 的“人员发现”表现。数据来自 Wikimedia Commons：16 正 / 14 负（初选 6 张负例复看确认远处有人后重标）。**标签是“画面中是否有人”，不是“是否被困”**；正例也包含救援/响应人员。实验在板 D 单机上进行：YOLOv5s 用原厂 demo；DINO 用 `prompt=person`、threshold 0.35；Qwen3 读取 DINO 的文本摘要做规则模板判断；PC DSH 作为平台侧参考，只做 1 次/图。正式试验 300 条（YOLO / DINO / Qwen3 各 90 条；DSH 30 条）+ 12 条预热 = 312 条；端侧为每图 3 次重复，随机顺序、不重试。

表 4-2  实验一主要结果

| 模型 | 模态 / 输入 | case（图级） | trial（次） | 端到端中位 | 主要观察 |
|---|---|---|---|---|---|
| YOLOv5s-RKNN | 端侧视觉，仅 person | **30/30 = 100%** | 90/90 | 1,934.5 ms | 唯一端侧 ≥95%；端到端含原厂 demo 50 次循环，模型单次约 20 ms |
| GroundingDINO | 端侧视觉，tiny-360p，prompt=person | **28/30 = 93.3%** | 84/90 | 559.0 ms | 最快；原生推理约 142 ms；漏 `fire_neg_07`、`fire_neg_12` 两张远处小人物 |
| Qwen3-0.6B | 纯文本，读 DINO 摘要 | 28/30 = 93.3% | 77/90 = 85.6% | 1,553.0 ms | 有效 83/90、`@` 7/90；不能读图，继承 DINO 漏检 |
| PC DSH | 平台侧远程模型（1 次参考） | 28/30 = 93.3% | 28/30 | 9,861.5 ms | 2 张无人火场误报（`fire_neg_03`、`fire_neg_06`）；仅参考 |

![图 4-1  实验一：30 张山火公开影像上的人员发现有/无判断；case 为图级正确数，trial 为三次重复的逐次结果](docs/assets/overall-work/fig-2-1-v4-accuracy.png)

![图 4-2  实验一端到端中位时延（ms）：YOLO 含原厂 demo 50 次循环；Qwen3 为文本复核、不含 DINO 图像推理；DSH 为平台侧参考](docs/assets/overall-work/fig-2-2-v4-latency.png)

**怎么读这些数字。**

- 唯一端侧 ≥95% 的是 YOLOv5s；它的 100% 只在这 30 张公开影像的受控集上成立，不是现场泛化精度。DINO 端到端最快、且原生推理仅约 142 ms，但漏掉两张远处小人物。
- Qwen3-0.6B 是纯文本模型，输入是 DINO 的检测摘要；DINO 漏掉的图它也会漏，因此不能把它当作“视觉纠正”。7/90 次 `@` 退化按失败计；未重试、未投票、未调阈值。
- PC DSH 的 9.9 s 端到端包含远程 bridge / headless / 远端 API 调用；本集 2 张无人火场图被误报为有人，因此它更像“平台侧远程能力的对照”，不是更高精度的替代方案。
- AeroVLA（13.3 GB VLA）只作附录：它输出动作，不是人员分类器，不参与准确率表。结论是任务接口、模态与部署方式决定成败，而不是“参数越大越好”。

**实验一的边界。** 板 D 单机、30 张公开影像、16/14 的受控划分；“有人”≠“受困”；不是 COCO mAP，也不是现场泛化测试；YOLO 的端到端包含 demo 50 次基准循环，与其他模型的时延口径不同；DINO 的正式准确率只对 `prompt=person`，fire/smoke 没有人工真值，不计算准确率；DSH 只有 1 次/图参考。实验 APP 的包名是 `com.ache.firebench`，未改业务 APP 或原厂模型。

**同目录的 V6 设计资料。** `experiments/01_单机模型对比/` 里的 `V6-五机分工与差异化设计.md`、`V6-五机分工配置差异.html` 与两张设计图，是后续“同型不同配”的五机分工设计：01 YOLO 人员视觉、02 DINO 火/烟开放词表、03 文本顾问、04/05 不加载模型。它是**早期设计资料，不是实验结果**：V6 中的 Qwen3.5-0.8B 只是候选、并未落地；最终 v0.3.0 实际使用 Qwen3-0.6B-Q8_0，04/05 零模型与模型只读的约束则沿用下来。

### 4.2 实验二：SimFire 端侧火情识别（E2）

SimFire 分三个阶段，逐步从合成场景走到真实视频与最终角色分工。输入数据、三阶段结果、脚本与总说明都在 `experiments/02_SimFire_端侧火情识别/`。

**阶段 1 · Blender 合成场景。** 用 Blender 5.3.1 合成 12 帧 640×360、2 fps 的场景：两个人物、中央火 + 烟 + 火星、一个橙色安全锥诱饵；虚拟锚点 `(31.230416,121.473701)` 标注为 `simulated_anchor`（不是真实 GNSS）。A 板 RK3588 内置 NPU 跑 RKNN YOLOv5s（COCO80），D 板 XH2A 跑 GroundingDINO-tiny-360p（prompt 含 fire / flames / smoke / person，threshold 0.30）；链路还包含点云、静态地图与地图坐标。

- **YOLOv5s**：person TP12 / FP1 / FN12，precision 0.923、recall **0.50**；只稳定检出右侧 person_2（12/12 帧），左侧人物被误分类；fire/smoke 无法检测（COCO 无类）；demo 50 次平均 30.38 ms；person_2 点云融合 XY 误差平均 0.0118 m。
- **DINO 原始**：fire TP12 / FP12 / FN0（P=0.50，R=1.0）——橙色安全锥每帧被判为 fire；smoke 与 person 均为 12/12、24/24 检出；原始延迟 mean 211.9 ms、P95 230.2 ms。
- **DINO + 合成专用亮火焰核心像素门控（阈值 0.43）**：fire、smoke、person 均 12/12、12/12、24/24，P/R = 1.0；fire 融合 XY 误差 mean 0.351 m / max 0.493 m；延迟 mean 216.2 ms、P95 248.4 ms。**这个 1.0 只对这套合成渲染颜色调过的门控成立，阈值不适用于真实场景。**

![图 4-3  SimFire 合成场景：DINO 加合成专用亮度门控后检出 fire、smoke、person 并给出地图坐标（合成 12 帧，仅用于验证端侧链路）](docs/assets/overall-work/fig-2-3-simfire-synth-dino.jpg)

![图 4-4  SimFire 同一合成帧：RK3588 NPU 的 YOLOv5s 只检出右侧 person_2，左侧橙背心人物漏检，且没有 fire/smoke 类](docs/assets/overall-work/fig-2-4-simfire-synth-yolo.jpg)

**阶段 2 · 真实视频 + DINO。** 输入是两段用户提供的航拍视频：`search_feed`（1920×1080 / 30 fps / 597 帧 / 19.9 s，森林中一个很小的人）与 `fire_feed`（1920×1080 / 30 fps / 446 帧 / 14.87 s，明火 + 浓烟）。按 5 fps 抽帧，得到 search 100 个样本、fire 75 个样本；DINO 输入 640×360，平均约 220 ms/次。search 用中心裁切 x=640..1280、y=360..720（人相对全帧约放大 3×）+ `person.` + 阈值 0.20 + 最高分框 IoU 跟踪；fire 用 `fire. thick smoke.` + 阈值 0.20，每帧取各类最高分一框。

- **search**：**86/100** 个样本有 person 框（覆盖 2.8–19.8 s），平均置信度 0.617（0.293–0.933），平均 222.7 ms / P95 268.5 ms。
- **fire**：**75/75** 个样本有 FIRE 框、**75/75** 个样本有 SMOKE 框（覆盖 0–14.8 s），FIRE 平均置信度 0.459、SMOKE 0.606；平均 223.4 ms / P95 260.9 ms。
- **没有人工 GT**：这些数字只能叫“检出覆盖”，不是准确率或召回率。5 fps 抽帧后的 30 fps 标注视频是回放，不是 30 fps 全量实时推理；只输出 2D 框，没有相机标定、深度或 3D 坐标。本阶段 DINO 在 **D 板 XH2A**；最终 scout 是把同类 DINO 服务放在 **B 板**。

![图 4-5  SimFire 真实航拍火场 + DINO：FIRE 0.54 / SMOKE 0.67（`fire. thick smoke.`，5 fps 抽帧；真实视频无人工 GT，仅表示有框覆盖）](docs/assets/overall-work/fig-2-5-simfire-real-fire-dino.jpg)

![图 4-6  SimFire 真实搜索 + DINO 中心放大与 IoU 跟踪：PERSON 0.86（最终角色分工未采用这条路线，仅作为速度/覆盖对照）](docs/assets/overall-work/fig-2-6-simfire-real-search-dino.jpg)

**阶段 3 · YOLOv5s 搜索 + DINO 火情。** 最终角色分工采用 search = YOLOv5s、火/烟 = DINO。A 板 RK3588 NPU 上的 YOLOv5s 在整个画面、640×360 与 96/128 裁剪上都没有输出，最后改为 192×192 中心裁剪（原图 x=864..1055、y=444..635）再放大到 640×640（人约 3.33×）；COCO80 只保留 person，demo 自带阈值未调。

- YOLOv5s 的 search 检出覆盖为 **42/100** 个样本（9.8–19.8 s；前 9.8 s 无框是真实漏检，9.8 s 后仍有 9 个空输出），平均置信度 0.471；demo 50 次平均 **32.39 ms/图**（约 32 ms）。
- 与 DINO 相比：YOLO 快约 7×（32 ms vs 约 223 ms），但在这种极小目标上覆盖更低（42/100 vs 86/100）、且需要裁剪放大；最终仍按“搜索用 YOLO、火/烟用 DINO”分工。最终录屏 `screen_record_search_yolo_fire_dino.mp4` 为 1920×1080 / 15 fps / 58 s。

![图 4-7  SimFire 真实搜索 + RK3588 NPU YOLOv5s：PERSON 0.31（须 192×192 中心裁剪放大到 640×640 才检出；42/100 为有框覆盖，不是准确率）](docs/assets/overall-work/fig-2-7-simfire-real-search-yolo.jpg)

**实验二的边界。** 合成场景只有 12 帧、固定相机、风格化渲染；DINO 的 P/R=1.0 依赖只对合成颜色调的门控，不能当作真实火检精度；YOLOv5s 是 COCO80 人员检测器，不能当火检模型。真实视频无人工 GT，所有 86/100、42/100、75/75 都是检出覆盖，不能写成准确率/召回率；5 fps 抽帧不是实时；2D 框没有 3D 坐标；stage 2 的 D 板结果不等于最终 B 板；这些结论用于课程与工程原型，不是现场精度认证。

## 5 最终工作包文件夹结构

### 5.1 顶层结构

下面是最终工作包的目录树（为便于阅读，`docs/` 内的开发归档与 `presentation/` 里的逐文件清单做了折叠；实际项均已随包提供）。根目录同时保留 `presentation/`、`experiments/`、`media/` 三块新增材料、`docs/design/` 原始设计资料与 `tools/` 辅助展示工程，读者不需要到包外找文件。

```text
DroneRescue/
├─ README.md                       项目首页与快速入口
├─ CHANGELOG.md                    三个版本的简洁变更记录
├─ VERSION  VERSIONING.md          当前版本号与版本说明
├─ DroneRescue-v0.3.0-整体工作文档.md / .docx
├─ server/                         M1 · PC 指挥后端（Node.js + Express + ws）
│  ├─ server.js  scheduler.js  state.js  protocol.js  aiAgent.js  mock_drones.js
│  └─ tests/                       后端自动化测试
├─ public/                         M2 · PC 指挥大屏（HTML / CSS / JS + Three.js r160）
│  ├─ index.html
│  └─ css/  js/  assets/           页面样式、交互脚本与本地 3D 地形资源
├─ ohos-client/                    M4/M3 · OpenHarmony 端侧应用（ArkTS / ArkUI）
│  ├─ AppScope/  build-profile.json5  hvigorfile.ts
│  └─ entry/src/main/
│     ├─ ets/                      pages、components、service、model、common 等
│     ├─ resources/rawfile/console_media/   五路视频、60 帧、task_map、telemetry_bank
│     └─ resources/rawfile/demo_feed/       早期演示图传资源
├─ scripts/                        M5 · 端侧模型服务、部署与验证工具
│  ├─ models/                      A/B/C 模型 sidecar 源码、启动脚本与部署工具
│  ├─ tests/                       e2e、v020-terminal-ai、v030-local-models 等回归
│  └─ verify_e2e.js  deploy_5boards.ps1  package_release.py  setup_firewall.ps1
├─ tools/oh-scrcpy-tool/           M5 · 辅助工程：PC 端五机统一投屏（五宫格窗口）
│  ├─ README.md  FIVE_GRID.md       工具说明与五机统一投屏使用说明
│  ├─ devices.json                  hdc 路径与五个 nodeId 的 hdcId/networkId 配置
│  ├─ start_fivegrid.cmd / .ps1     一键启动五宫格
│  ├─ multi_launch.py  Client/  server/  tests/
│  └─ evidence/                     五机窗口截图与运行记录
├─ docs/                           协议、演示/测试说明、设计资料与文档配图
│  ├─ protocol.md  demo-script.md  test-checklist.md
│  ├─ design/                      原始总体架构、M1–M5 任务书、硬件配置、早期 PPTX
│  └─ assets/                      design/（设计参考图）、overall-work/（本文配图）、录屏
├─ experiments/                    两组核心实验（入口：README.md）
│  ├─ README.md
│  ├─ 01_单机模型对比/
│  │  ├─ README.md                 实验一入口
│  │  ├─ V4单机实验/               README、PPTX、完整说明、数据、测试图像、证据、代码
│  │  └─ V6-*                      五机分工设计稿、配置差异 HTML、两张设计图
│  └─ 02_SimFire_端侧火情识别/
│     ├─ 实验总结.md               三阶段实验的统一总结
│     ├─ 01_Blender合成场景/       合成输入、YOLO / DINO 结果、点云与地图
│     ├─ 02_真实视频_DINO/         真实视频 DINO 结果、标注视频与预览
│     ├─ 03_真实视频_YOLOv5s搜索_DINO火情/
│     ├─ 原始输入/  scripts/  logs_关键运行记录/
├─ presentation/                   14 页 3D 汇报（HTML、讲解稿、图片/视频/图标/GIF）
├─ media/                          三个展示视频（README.md 说明各自性质）
├─ dist/                           预构建安装包：DroneRescue-v0.3.0-signed.hap
└─ .gitignore  .gitattributes
```

### 5.2 每个顶层目录是什么

表 5-1  顶层目录 / 文件与阅读入口

| 路径 | 是什么 | 从哪里看起 |
|---|---|---|
| `README.md` | 项目首页：一句话介绍、最终功能、版本一览、目录树、快速开始与全部入口链接 | 打开仓库先看它 |
| `DroneRescue-v0.3.0-整体工作文档.md` / `.docx` | 本文档；两个格式内容一致 | 第一次了解项目读第 1–4 章 |
| `server/` | M1 PC 后方服务：节点注册、状态、调度、护栏、报告；`npm start` 即启动 | 第 7 章；`server/server.js`、`server/scheduler.js` |
| `public/` | M2 PC 大屏：V5 全屏 3D 航线专注、总览、任务指挥台、报告与复位 | 第 3.1 节；`public/index.html`、`public/js/` |
| `ohos-client/` | M4/M3 OpenHarmony 工程：五角色控制台、任务状态机、角色视频与遥测显示 | 第 3.2–3.5 节；`entry/src/main/ets/pages/Index.ets` |
| `scripts/` | M5 工具：端侧模型服务与启动脚本、五板部署、E2E 与回归 | `scripts/models/`、`scripts/tests/` |
| `tools/oh-scrcpy-tool/` | M5 辅助工程与展示工具：PC 端一个 Tk 窗口同时投屏/操作五块真机屏幕（五宫格），含一键启动、`devices.json` 配置、客户端/服务端、单元测试与说明 | `tools/oh-scrcpy-tool/FIVE_GRID.md`；第 6.5、7.6 节 |
| `docs/` | 产品相关文档：协议、演示/测试说明、原始设计资料与配图 | `docs/protocol.md`、`docs/design/README.md` |
| `experiments/` | 实验一（V4 单机模型对比 + V6 设计）与实验二（SimFire 三阶段） | `experiments/README.md`；第 4 章 |
| `presentation/` | 14 页 3D 汇报 HTML、逐页讲解稿、图片/视频/图标/GIF/Three.js | `presentation/README.md`；第 6.1 节 |
| `media/` | 三个展示视频与说明 | `media/README.md`；第 6.2 节 |
| `dist/` | 预构建端侧安装包 `DroneRescue-v0.3.0-signed.hap` 与安装说明 | `dist/README.md`；第 7.3 节 |
| `CHANGELOG.md`、`VERSION`、`VERSIONING.md` | 版本变更、当前版本号与简短版本说明 | 需要确认版本时看 |

### 5.3 新并入的素材与工具

- **`experiments/`**：`01_单机模型对比/` 有 V4 单机实验（README、PPTX、完整说明、30 张测试图像与许可、312 条 trial 数据、运行截图、实验 APP/服务源码）与 4 个 V6 设计文件；`02_SimFire_端侧火情识别/` 有 `实验总结.md`、三阶段结果目录、`原始输入/`、16 个脚本与运行日志。入口：`experiments/README.md`。
- **`presentation/`**：14 页 3D 汇报 HTML、逐页讲解稿，以及 `images/` 12 张、`videos/` 5 段、`icons/` 5 个、6 个 GIF、`three.min.js` 与 1 段生成式视频；全部相对路径，保持目录完整即可离线打开。
- **`media/`**：三个展示视频——五机统一投屏录屏、V5.2 smooth_demo 浏览器录屏、3D 艺术化仿真动画；`media/README.md` 有规格与性质，它们不属于实验数据。
- **`docs/design/`**：早期总体架构、课题说明、M1–M5 任务书、RoboPi 硬件配置与早期 PPTX，是原始设计资料（含早期竖屏等已被替换的设想），最终以本文档与当前代码为准。`docs/assets/design/无人机控制台.png` 是 M4 新控制台设计参考。
- **`tools/oh-scrcpy-tool/`**：额外的 M5 辅助工程与展示工具，基于 OpenHarmony_Scrcpy 的 RoboPi 版本改造为 DroneRescue 五机统一投屏：`multi_launch.py` 启动器、`Client/` 客户端、`server/` 与测试、`devices.json`、`start_fivegrid.cmd/.ps1`、`FIVE_GRID.md` 与说明，以及窗口截图/运行记录目录。它和 `scripts/` 的区别是：`scripts/` 服务于模型部署、五板部署与回归，`tools/` 是 PC 端的投屏查看/操作与录屏工具，不修改 HAP、不参与上线判定；`media/ui-five-board-mirror.mp4` 正是这个工具窗口的录屏。详见 6.5。

## 6 展示与复现

### 6.1 打开 14 页 3D 汇报

用 Chrome 或 Edge 直接打开 `presentation/dronerescue_editorial_aerospace_3d.html`，并保持整个 `presentation/` 目录完整（`images/`、`videos/`、`icons/`、`three.min.js` 都在同目录，以相对路径加载，不需要联网）。用 ← / → 或空格翻页，也可在地址后加 `?act=0`…`?act=13` 直接打开对应页。`presentation/DroneRescue-14页3D汇报逐页讲解稿.md` 是配套的逐页文案。汇报用于讲述项目，个别设计期表述（如早期 Qwen3.5 候选、旧版界面/数字）应以本文档与当前成品为准。

### 6.2 三个展示视频

表 6-1  `media/` 里的三个视频

| 文件 | 时长 / 分辨率 | 内容与性质 |
|---|---|---|
| `ui-five-board-mirror.mp4` | 22.33 s / 2556×1522 / 30 fps | `tools/oh-scrcpy-tool` 的五机统一投屏窗口录屏：drone_01–05 同时显示，A/B/C 格可看到模型页，含窗口边框与解码 FPS 统计。它是 PC 投屏工具画面，不是板端 HDMI 直采或实拍；工具启动见 6.5。 |
| `web-platform-demo.mp4` | 35.50 s / 2556×1348 / 30 fps | M2 V5.2 的 `smooth_demo` 浏览器录屏：Bento 总览、全屏 3D 航线专注、三标记、五机连续轨迹；右上有 `SIMULATION 合成地形·仿真遥测`，任务号带 `_4`。属于隔离 mock 演示，画面只到 45 s 编排的约 60%，不是真实 M1 任务。 |
| `project-simulation-demo.mp4` | 46.00 s / 1920×1080 / 30 fps | 3D 艺术化仿真动画：开场、集群起飞、火情侦察、人员搜救、物资投送与收尾；全片角标 `SIMULATION`，片尾明确“非真机实录、非实际投放”“隔离仿真后端”。纯展示，不是实测。 |

![图 6-1  PC 五机统一投屏录屏（五宫格、已连接 5/5、各角色不同视频源；投屏工具画面，非板端直采或实拍）](docs/assets/overall-work/fig-6-4-ui-fivegrid-video-frame.jpg)

![图 6-2  M2 V5.2 smooth_demo 浏览器录屏：全屏 3D 航线专注、三标记与五机连续航线（任务号带 `_4`、右上 SIMULATION；隔离 mock 演示，只到约 60%）](docs/assets/overall-work/fig-6-5-web-3d-focus-video-frame.jpg)

![图 6-3  3D 艺术化仿真动画「物资投送」段落（全片角标 SIMULATION；非真机实录、非实际投放）](docs/assets/overall-work/fig-6-6-animation-delivery-video-frame.jpg)

### 6.3 实验数据与复现入口

- **实验一（V4 单机）**：先读 `experiments/01_单机模型对比/V4单机实验/README.md`，再读 `山火场景三端侧模型人员发现对比实验.pptx`（11 页）与同名 `.md`（完整说明）。原始数据在 `数据/`：`analysis_summary.json`（统计汇总）、`all_trials.csv`（312 条 trial）、`official_trials.csv`、`dino_raw.json`（DINO 原始输出）、`模型与配置.md`；30 张图在 `测试图像/`（含 `图片来源与许可.md`）；运行截图与图集在 `证据/`；复现用脚本与服务在 `代码/实验服务/`，端侧 APP 的 ArkTS 源码在 `代码/端侧山火多模型APP/`。
- **实验二（SimFire）**：先读 `experiments/02_SimFire_端侧火情识别/实验总结.md`，其中 §1 是环境与工具链、§2–§4 是三个阶段、§8 是复现入口。原始数据与结果在 `01_Blender合成场景/results_*/`、`02_真实视频_DINO/*_detections.json`、`03_真实视频_YOLOv5s搜索_DINO火情/*_detections.json`；标注视频和最终 58 s 并排录屏也在 `02/`、`03/`；16 个脚本在 `scripts/`（例如 `generate_scene.py`、`run_pipeline.py`、`finalize_real_results.py`、`render_real_videos.py`、`run_yolo_search_real.py`）。DINO 需要先在 D 板起 HTTP 服务，YOLO 搜索需把 192×192 裁剪图经 hdc 交给 A 板 demo，具体命令见总结 §8 与脚本注释。
- **模型服务入口**：A/B/C 的 sidecar 源码、启动与部署脚本在 `scripts/models/`（含各自服务脚本与说明）。

### 6.4 哪些可以当实验结论，哪些只是展示

第 4 章与 `experiments/` 中的 30 张受控图、300 条正式试验、合成 12 帧与真实视频的检测结果，是实验数据。`presentation/` 里的汇报素材、`media/` 的三个视频、V5.2 的 `smooth_demo` 结果与 `/docs` 下的早期设计稿用于介绍和演示，不能当作精度、召回率或真实救援时长的依据；`tools/oh-scrcpy-tool` 的投屏窗口与 `media/ui-five-board-mirror.mp4` 是查看/操作与展示工具，也不是实验数据。

### 6.5 五机统一投屏工具（oh-scrcpy-tool）

`tools/oh-scrcpy-tool/` 是项目额外做的 M5 辅助工程：把 OpenHarmony_Scrcpy 的 RoboPi 单机投屏版本改造为一个统一的 PC **五宫格窗口**，用来同时查看、点击/拖动操作并录制五块真机屏幕；`media/ui-five-board-mirror.mp4` 正是这个窗口的录屏。它只是 PC 端的查看/操作工具：不修改 HAP，也不参与 DroneRescue 的上线判定（上线仍看 M1 `/api/health` 与 `snapshot.nodes` 的 5/5 online）；画面不是板端 HDMI 直采或实拍。

**能做什么。** 启动时会通过 HDC 查看目标（网络板不在目标列表时会做 TCP 8710 探活并自动 `hdc tconn`），读取各板 DroneRescue preferences 里的 `nodeId` 自动映射 `drone_01..05`；随后为各板启动 headless holder、把 DroneRescue 拉回前台，并在**同一个 Tk 窗口**中为每格独立线程连接、显示真机投屏。每格顶部标注 `drone_01`…`drone_05`、中文角色、RoboPi 设备名与 USB/NET 标识，右上角显示“已连接 n/5”。点击/拖动格子可操作对应真机；点击格子标题或“大屏”可把该格放大到整窗，按“返回”或 Esc 回五宫格；支持每格/全部“转横屏”“转竖屏”、F5/“重试失败设备”和自动重连（每 10 秒；仅在没有已连接格时重试失败格）。缺板或单板故障时只保留该格错误占位，不影响其它格；关闭窗口会结束本次启动的 holder/server 并移除端口转发。

**启动步骤。**

**第 1 步 · 前置。** 带 Tk 的 Python 3.12、HDC，以及五台在 USB 或网络 HDC 下可达的 RoboPi；先关闭旧的单窗口投屏或其它同板投屏窗口。

**第 2 步 · 安装依赖。** 在 `tools/oh-scrcpy-tool/` 创建虚拟环境并安装依赖：

```powershell
cd tools\oh-scrcpy-tool
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

**第 3 步 · 配置 devices.json。** 把 `hdc_path` 指向本机 `hdc.exe`（也可以设置环境变量 `OHSCRCPY_HDC`）；检查五个设备的 `hdcId` 与 `networkId`。`auto_map=true` 时工具读取 preferences 的 `nodeId` 自动匹配，换了 USB 序列号也不需要改代码；`networkId` 用于 USB 拔掉后的网络回退。设备示例：

```json
{
  "hdc_path": "<本机 hdc.exe 的路径>",
  "headless": "720x1280",
  "port_start": 27183,
  "auto_map": true,
  "bring_app": {"bundleName": "com.ache.aeromesh", "abilityName": "EntryAbility"},
  "devices": [
    {"nodeId": "drone_01", "hdcId": "10.77.0.11:8710", "networkId": "10.77.0.11:8710"},
    {"nodeId": "drone_02", "hdcId": "10.77.0.12:8710", "networkId": "10.77.0.12:8710"},
    {"nodeId": "drone_03", "hdcId": "<板 C 的 USB 序列号>", "networkId": "10.77.0.13:8710"},
    {"nodeId": "drone_04", "hdcId": "10.77.0.14:8710", "networkId": "10.77.0.14:8710"},
    {"nodeId": "drone_05", "hdcId": "10.77.0.15:8710", "networkId": "10.77.0.15:8710"}
  ]
}
```

**第 4 步 · 启动。** 双击 `start_fivegrid.cmd`，或在 PowerShell 中运行：

```powershell
.\start_fivegrid.ps1
```

**第 5 步 · 确认窗口。** 等各板完成 holder 准备和首帧连接后，应看到五宫格窗口、每格标题与 `已连接 5/5`。调试时可运行 `.\.venv\Scripts\python.exe multi_launch.py --dry-run` 只解析映射；`--no-auto` 可严格按 `devices.json` 的 `hdcId` 连接，`--no-tconn` 可关闭启动时的自动 tconn。更多字段与排障见 `tools/oh-scrcpy-tool/FIVE_GRID.md`。

![图 6-4  五机统一投屏窗口（Tk 五宫格）：五格真机投屏，每格标 drone_01–05 + 角色 + RoboPi 名，右上“已连接 5/5”；PC 端投屏查看/操作画面，非板端 HDMI 直采或实拍](docs/assets/overall-work/fig-6-4-fivegrid-window.png)

**使用边界。** 这些格子显示的是经 HDC/Scrcpy 传输的真机屏幕，不是对真实无人机或板端 HDMI 的信号采集；窗口里还有解码帧率等工具统计。工具只负责查看/操作，不能当作 DroneRescue 的在线或任务验收。它自带 `tests/` 单元测试（全量 81 项通过）与 `evidence/` 窗口截图/运行记录；原工程许可在 `tools/oh-scrcpy-tool/LICENSE`（Apache-2.0）。

## 7 运行与部署

### 7.1 运行前准备

- **硬件与系统**：1 台 Windows PC（Node.js ≥18、Chrome/Edge 支持 WebGL2）与 5 台 SysLong RoboPi V1（RK3588，8GB，OpenHarmony 6.1.0.35 / API 23）。
- **网络**：PC 以太网地址 `10.77.0.10/24`，五板依次 `10.77.0.11–10.77.0.15`；M1 默认监听 `0.0.0.0:8080`，板端“指挥中心地址”填 `10.77.0.10:8080`（host:port，不是裸 IP，也不要用 WLAN 地址）。
- **端侧应用**：同一 HAP，`versionName 0.3.0 / versionCode 1000002`，包名 `com.ache.aeromesh`，1280×800 横屏；预构建件在 `dist/DroneRescue-v0.3.0-signed.hap`，由本地测试 CA 签名（不是正式发布证书）。

### 7.2 启动 PC 指挥中心

```powershell
cd server
npm ci
npm start
# 浏览器打开 http://127.0.0.1:8080/
# 健康检查 http://127.0.0.1:8080/api/health
```

M1 启动后，浏览器访问本机 8080 即可打开 M2 大屏；`public/` 由 M1 静态托管，不需要单独构建前端。`GET /api/health` 中 `onlineCount=5` 且 `onlineNodes=drone_01..drone_05`，即视为五机全部在线。若页面显示 5/5 但 `/api/health` 不一致，以 M1 快照为准。

### 7.3 安装、启动与更新板端应用

先在 PC 上确认 hdc 能看到目标，再按目标安装并启动：

```powershell
hdc list targets
hdc -t 10.77.0.11:8710 install -r dist\DroneRescue-v0.3.0-signed.hap
hdc -t 10.77.0.11:8710 shell "bm dump -n com.ache.aeromesh | grep -E 'versionName|versionCode'"
hdc -t 10.77.0.11:8710 shell "aa start -a EntryAbility -b com.ache.aeromesh"
# 其余四板把目标依次换成 10.77.0.12:8710 ... 10.77.0.15:8710
```

**从源码构建 M4（可选）**：用 DevEco Studio 打开 `ohos-client/`，在 API 23 SDK 下构建 `entry` 模块并签名即可；工程配置与依赖在 `ohos-client/` 内。预构建 HAP 已包含 v0.3.0 的端侧模型接入、五角色媒体与预存遥测展示，一般不需要重新构建。

### 7.4 启动端侧模型服务

A/B/C 的 sidecar 是独立进程，**没有开机自启**：板卡重启后要手动拉起。源码、启动与部署脚本在 `scripts/models/`；A、B、C 的服务地址为 `127.0.0.1:19091`、`127.0.0.1:8083`、`127.0.0.1:19092`。服务就绪后，M4 的模型卡可自检或切「持续识别 ON」。D/E 不加载模型。模型只读，不写任务事实；详细口径见 3.5 与 2.6。

### 7.5 开始第一轮

1. 确认 M1 `/api/health` 显示 5/5 online，M2 右上角也显示 5/5。
2. 在每块板右上「配置」核对角色（A search、B scout、C transport、D relay、E coordinate）；改动后「保存并重连」。
3. 在 M2 点击「任务指令」，确认场景描述并「下发协同救援指令」。
4. 观察五机起飞与事件：B 火情 → C 区危险范围；D 中继；A 发现人员 → C 自动投送；五机完成后报告自动弹出。
5. 「收起报告」→「重置演示」，确认回到 `mission_idle`、5/5 online。

**常见问题速查。**

| 现象 | 先检查 / 处理 |
|---|---|
| M2 或 `/api/health` 不到 5/5 | 检查 PC 上 M1 是否启动、板端「配置」的指挥中心地址（`10.77.0.10:8080`）与 WS/HTTP 模式；五板与 PC 是否同一子网；保存并重连后重新查看 `/api/health`。 |
| 模型卡没有结果或提示服务不可用 | 确认 A/B/C sidecar 已手动启动，`/health` 就绪（19091 / 8083 / 19092）；板卡重启后需要重新拉起；点一次手动自检。 |
| C 的 Qwen 显示“规则兜底（非模型输出）” | 完整顾问超过 2500 ms 超时阈值时的设计行为；见 3.5，不是界面故障。 |
| 五机跑完却没有弹出报告 | 确认五机都是 completed、结果已上报；看 M2 最新动态与节点状态；如状态卡住，重置后用默认场景重跑一轮。 |
| 板卡重启后模型服务消失 | sidecar 没有开机自启；按 `scripts/models/` 的说明重新启动 A/B/C 服务。 |

### 7.6 五机统一投屏（可选）

五机都已在 M1 上显示 5/5 online、并且五块板能在 `hdc list targets` 中看到之后，可以额外启动 PC 端的统一投屏窗口用于查看或录屏：

```powershell
cd tools\oh-scrcpy-tool
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
# 按本机情况修改 devices.json 的 hdc_path 与五个 hdcId/networkId；或设环境变量 OHSCRCPY_HDC
.\start_fivegrid.ps1
```

也可以在资源管理器双击 `start_fivegrid.cmd`。几秒后会出现五宫格窗口，右上显示“已连接 n/5”；正常时同时看到 A–E 五块板各自的 DroneRescue 界面，每格标 `drone_01..05` + 角色 + RoboPi 名。点击/拖动单格可操作真机，点标题或“大屏”可放大，按 Esc/“返回”回五宫格，F5 重试失败格。它只是 PC 投屏工具，**不是板端 HDMI 直采或实拍，也不参与上线判定**；完整说明与配置字段见 6.5 与 `tools/oh-scrcpy-tool/FIVE_GRID.md`。

## 8 参考阅读与边界

### 8.1 别人该先读哪些文件

- **第一次了解项目**：根目录 [README.md](./README.md) → 本文件第 1、3 章 → 第 2 章架构。
- **想看真实界面与功能**：第 3 章 → `media/README.md`（演示视频）→ `presentation/`（14 页汇报 HTML）。
- **想用五机统一投屏 / 录屏**：第 6.5、7.6 节 → `tools/oh-scrcpy-tool/FIVE_GRID.md` 与 `tools/oh-scrcpy-tool/README.md`；`media/ui-five-board-mirror.mp4` 是该窗口的录屏。
- **想评估模型 / 实验**：第 4 章 → `experiments/README.md` → `V4单机实验/README.md` 与 PPTX → `实验总结.md`；再按需查 `数据/`、`scripts/`。
- **想跑起来 / 改代码**：第 7 章 → `server/`（M1）→ `public/`（M2）→ `ohos-client/`（M3/M4）→ `scripts/models/`（A/B/C 模型服务）→ `docs/protocol.md`。
- **想了解早期设计**：`docs/design/README.md`（原始总体架构、任务书、硬件配置、早期 PPTX）与 `experiments/01_单机模型对比/V6-*`；它们是设计资料，不是最终规格。
- **答辩 / 展示**：`presentation/dronerescue_editorial_aerospace_3d.html` 与逐页讲解稿；演示视频在 `media/`。

### 8.2 使用与引用时的硬边界

1. **这是仿真平台，不是真实无人机系统。** 五块 RoboPi 是任务终端；不连接真实飞控、GNSS、相机或传感器。人员、火情、中继事件由任务状态机按演示流程产生。
2. **遥测显示是预存样本。** M4 的高度、速度、航向、经纬度来自 `telemetry_bank.json` 的 5 角色 × 24 条样本、每 1 s 循环；不是真实飞控/GNSS/传感器读数，也不是从协议状态实时计算。电量、进度、任务状态等仍来自协议状态；风速、温度、预计时间是固定结构值。
3. **单机受控集准确率 ≠ 五板 / 现场精度。** 实验一是板 D 单机、30 张公开山火图（16 正/14 负）、标签是“画面中有人”而非“受困”；DINO 仅评估 `prompt=person`；Qwen3 是读 DINO 摘要的纯文本层；DSH 仅 1 次/图参考。A/B 在最终板上只有演示帧/smoke，没有真实相机或火场精度结论。
4. **真实视频没有人工 GT。** SimFire 的 86/100、42/100、75/75 都是“有框覆盖”，不是准确率/召回率；5 fps 抽帧→30 fps 回放不是实时；只输出 2D 框，没有真实 3D 坐标；合成 DINO 的 P/R=1.0 依赖只对合成颜色调的门控，不能用于真实火检；实验中 D 板 DINO 与最终 B 板 scout 不等同。
5. **V5.2 与演示视频不是真机任务。** V5.2 的 45 s 是 `smooth_demo` 生成器 + 隔离 mock 的演示编排，不是真实救援时长或真实航迹；`media/web-platform-demo.mp4` 只录到约 60%，任务号带 `_4`、有 `SIMULATION` 角标；`media/project-simulation-demo.mp4` 是艺术化仿真，片尾明确非真机、非实际投放；`media/ui-five-board-mirror.mp4` 是 PC 投屏工具录屏，不是板端 HDMI。
6. **模型只读，不参与决策。** A/B 的视觉结果与 C 的 Qwen 文本建议只用于展示；它们不写 `person_found`、`fire_detected`、`relay_ready`、`task_result`，也不会自动下发命令。Qwen 实际权重是 Qwen3-0.6B-Q8_0，不是 Qwen3.5-0.8B（后者只在 V6 设计稿中作为候选）；2500 ms 超时后显示规则兜底是设计行为。
7. **模型服务与资料边界。** sidecar 无开机自启，板卡重启后需手动启动；实验一为单机实验 APP，不改业务 APP/原厂模型；`docs/design/` 与 `V6-*` 是原始设计资料，不是最终规格；14 页汇报中个别设计期数字与候选模型表述以本文档为准。
8. **五机统一投屏工具只是 PC 端查看/操作窗口。** `tools/oh-scrcpy-tool/` 通过 HDC/Scrcpy 把五块真机的屏幕汇成一个 Tk 五宫格，不是板端 HDMI 直采或实拍，也不修改 HAP 或任务状态；它不能代替 DroneRescue 的上线判定（仍看 M1 `/api/health` 与 `snapshot.nodes` 的 5/5 online），`media/ui-five-board-mirror.mp4` 只是该窗口的录屏。

### 8.3 最后版本总结

v0.3.0 把前两版的协同底座推进到可展示、可演示、可解释的完整成品：五机在 PC 指挥中心下跑通火情、人员、中继、投送与报告闭环；M2 大屏升级为全屏 3D 航线专注并支持 V5.2 平滑演示；M4 换成 1280×800 新控制台，五路角色视频与每秒变化的预存遥测让每块板都有自己的“任务现场”；A/B/C 三块板接入真实的端侧模型，只读结果进入模型卡，C 的 Qwen3-0.6B 文本顾问与规则兜底如实展示。实验一给出了板 D 单机上各模型的真实取舍，SimFire 给出了端侧火情/人员识别从合成到真实视频的能力与边界。

对外介绍时，建议用一句话收束：**这是一套在真实 OpenHarmony 硬件上运行的“五机协同 + 端侧模型”仿真救援平台；演示的是工程实现与系统协同，不是现场识别精度或真实飞行控制。** 读代码、跑项目、做展示、看实验，都可以从本包内相应的目录直接开始；需要同时查看五块真机屏幕时，`tools/oh-scrcpy-tool/` 的五机统一投屏能把五个窗口汇成一个五宫格。

### 8.4 参考与许可

- Three.js r160 以 MIT 许可随 `public/assets/3d/` 本地打包；其版权头保留在库文件中。
- YOLOv5s、GroundingDINO、Qwen3 等模型及其权重遵循各自上游许可；模型源码/部署脚本与说明在 `scripts/models/` 与各实验目录中，使用前请核对上游许可。
- 实验一测试图像来自 Wikimedia Commons，逐图来源与许可见 `experiments/01_单机模型对比/V4单机实验/测试图像/图片来源与许可.md`。
- `presentation/` 中的生成式图片、视频、GIF 与 `media/` 的三个视频为展示素材；`docs/assets/design/无人机控制台.png` 为界面设计参考。第三方素材的使用范围以其原始许可为准。
- `tools/oh-scrcpy-tool/` 基于 OpenHarmony_Scrcpy 的 RoboPi 版本改造，原工程许可见该目录 `LICENSE`（Apache-2.0）；五机统一投屏的改造与使用方法见其 `FIVE_GRID.md`。
