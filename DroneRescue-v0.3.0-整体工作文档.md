# DroneRescue v0.3.0 整体工作文档

**最终版本总览 · 实验目录 · 文件夹架构 · 验证与限制**

> **阅读摘要** 本文件是 DroneRescue「低空智援」多无人机协同应急救援平台 v0.3.0 的最终整体工作文档。它记录最终版本坐标与构建/设备时间线、E1–E12 实验目录、整个工作区与主库文件夹架构、系统数据流与操作要点、M2 V5.2 与三份新增展示材料的边界，并给出验证矩阵、最终版本总结和证据索引。文档以 `main @ 6c74309`（2026-12-24）为版本状态基线；`VERSION` 仍为 0.3.0，`v0.3.0` 标签仍停在 `f6c1bb6`，`main` 已在其后继续前进。

## 文档信息与阅读指引

本文件是 DroneRescue 低空智援平台 v0.3.0 的最终交付总文档，可用于评审、答辩、交接和后续维护。事实来源为 2026-12-24 23:31 的材料审计与随后核对的主库 git 状态；对审计时点之后的唯一变化（清理提交 `6c74309`）单列说明。

表 0-1  文档信息

| 项目 | 内容 |
|---|---|
| 文档名称 | DroneRescue 低空智援 · v0.3.0 整体工作文档 |
| 文档定位 | v0.3.0 最终交付总文档（评审、答辩、交接共用） |
| 版本基线 | main @ 6c74309（2026-12-24 23:35）· VERSION 0.3.0 · tag v0.3.0 → f6c1bb6 |
| 事实快照 | 材料审计截至 2026-12-24 23:31（当时 main=7cf9f42）；定稿时 main=6c74309，仅多一个清理提交 |
| 编成日期 | 2026-12-24（Asia/Shanghai） |
| 同内容格式 | `DroneRescue-v0.3.0-整体工作文档.md` 与同名 `.docx`；DOCX 由同一 Markdown 内容源生成 |
| 图片资产 | `docs/assets/overall-work/` 共 19 张；正文按章编号：图 2-1～2-7、4-1～4-5、5-1、6-1～6-6 |
| 证据等级 | [F] 文件/git/ffmpeg 直接读取；[L] lead 设备侧审计；[S] 二手数字；[C] 展示材料，不能当验收证据 |

**如何阅读。** 评审与答辩请按 **第 1 章 → 第 2 章 → 第 3 章 → 第 6 章 → 第 7 章** 的顺序；运维与交接请读 **第 4 章 → 第 5 章**，并先读 1.4 与 7.3 的边界；核查与复核请使用 **第 8 章** 的证据索引与 **附录 B** 的核验命令。

**证据等级约定。** [F] 表示本次从文件、git 或 ffmpeg 直接复核；[L] 表示来自 lead 的 2026-12-24 设备侧审计（相关 HAP 已被后续构建覆盖，磁盘与仓库中无法再复核）；[S] 表示来自他人总结的二手数字（原始包不在工作区）；[C] 表示展示或候选材料，不能当验收证据。

> **验证边界（必须保留）** 本项目是教学、联调与演练平台。五块 RoboPi 是任务终端，不控制真实无人机，不接真实飞控、GNSS 或相机。M4 的高度/速度/航向/经纬度为 `telemetry_bank.json` 的预存展示样本（5 个角色 × 24 条，每 1 s 循环），不是真实飞控/GNSS/传感器读数，也不再是“协议状态派生”；风速/温度/预计时间仍为固定结构值。A/B 视觉结果为只读候选，C 的 Qwen3-0.6B-Q8_0 为文本顾问，均不写任务事实。真实视频实验没有人工 GT；V5.2、web 录屏、动画为仿真或 mock；不存在一个“最终五板统一 HAP”。

<!-- TOC -->
## 目录

- 第 1 章 最终版本总览
  - 1.1 项目定位与一句话结论
  - 1.2 版本坐标：VERSION、tag 与 main
  - 1.3 v0.3.0 最终版本的形成
  - 1.4 构建与设备状态时间线
  - 1.5 最终版本交付内容
  - 1.6 诚实口径：能说什么、不能说什么
  - 1.7 本次最终收尾：审计与清理
- 第 2 章 实验目录（E1–E12）
  - 2.1 实验目录总览
  - 2.2 E1 · V3 单机：端侧 YOLOv5s 与平台 PC DSH
  - 2.3 E2 · V4 单机：山火场景三端侧模型人员发现对比
  - 2.4 E3 · V5 单机：去掉 Qwen 任务规则后的对照
  - 2.5 E4 · V6 五机分工设计稿（设计，不是实验）
  - 2.6 E5 · SimFire 阶段 1：Blender 合成场景
  - 2.7 E6 · SimFire 阶段 2：真实视频 + DINO
  - 2.8 E7 · SimFire 阶段 3：YOLO 搜索 + DINO 火情
  - 2.9 E8 · M2 指挥大屏：V3 → V5.2
  - 2.10 E9 · M3 通信底座与分布式直连
  - 2.11 E10 · M4 端侧模型：自检 → 每 4 s 轮询 → 五板模型页
  - 2.12 E11 · v0.3.0 五板闭环：两代部署
  - 2.13 E12 · 既有证据目录索引
- 第 3 章 整个文件夹架构说明
  - 3.1 工作区顶层（ROOT）
  - 3.2 工程容器 DroneRescue
  - 3.3 主库目录树
  - 3.4 主库各目录职责
  - 3.5 docs/evidence 证据目录
  - 3.6 用户新增材料包与源视频
  - 3.7 HAP 内 console_media 与遥测资产
  - 3.8 本文档新增的图片资产
- 第 4 章 系统架构与数据流
  - 4.1 分层架构与模块职责
  - 4.2 五机角色与端侧模型
  - 4.3 数据流总图
  - 4.4 协议消息与一次任务的时序
  - 4.5 断线、重连与降级
  - 4.6 端侧模型只读闭环
  - 4.7 端侧媒体与遥测口径
  - 4.8 安全护栏与数据边界
- 第 5 章 平台操作与管理
  - 5.1 运行环境与上线判据
  - 5.2 启动 M1 与确认 5/5 在线
  - 5.3 节点配置与角色管理
  - 5.4 发布任务与过程监控
  - 5.5 端侧模型日常管理
  - 5.6 报告、复位与值守要点
  - 5.7 运行检查表
- 第 6 章 M2 V5.2 与展示材料
  - 6.1 从 V5 到 V5.2：真实 M1 与隔离 mock
  - 6.2 V5.2 的压缩方法与验证结果
  - 6.3 三个新增视频：规格与性质
  - 6.4 14 页汇报与 V6 设计稿的纠偏
  - 6.5 展示材料使用规范
- 第 7 章 验证矩阵与最终版本总结
  - 7.1 自动化回归与验收矩阵
  - 7.2 已证实的结论
  - 7.3 不可外推的结论
  - 7.4 待决项与后续建议
  - 7.5 最终版本总结
- 第 8 章 证据与图版索引
  - 8.1 仓库证据目录索引
  - 8.2 图版来源与边界索引
  - 8.3 外部材料与底稿索引
  - 8.4 本文档资产清单
- 附录 A 术语表
- 附录 B 核验命令与文档复现

<!-- /TOC -->

## 第 1 章 最终版本总览

v0.3.0 是 DroneRescue 从“最小可运行五板 demo”和“终端 AI 顾问”继续向前的一版：A/B/C 三块板接入真实端侧模型，M2 大屏升级为 V5 全屏 3D 航线专注并在收尾时合入 V5.2，M4 控制台重做为 1280×800 新界面，搜救/火情媒体与遥测展示在 12-24 上午更新。本章先给出最终版本的坐标、时间线、交付内容与诚实口径，再说明本次收尾的清理。

### 1.1 项目定位与一句话结论

DroneRescue 采用“PC 指挥中心 + 五台 OpenHarmony 端侧任务终端”的轻量架构。PC 上的 M1 负责节点注册、状态缓存、任务调度与报告；M2 是指挥大屏；五块 RoboPi V1 上的 M4 接收任务、执行任务状态机并展示端侧模型观测；M1…M5 是项目的五条交付线。

**一句话结论：** v0.3.0 的代码与证据在 `main @ 6c74309` 已收口到可复核状态——**09:24 五板同版部署（HAP 15,637,934 B / `16938ee6…`）与真实 mission `m_1798075345012` 的五机闭环，是最后有仓库记录的同版实机验收**；其后 `main` 增加了 01–05 五路角色显示视频、预存遥测展示库、V5.2 mock 演示与清理提交，形成了 33,381,075 B 的本地构建产物，但没有再形成“五板统一安装”的最终验收，也没有新 tag、没有重打最终分发 ZIP。

### 1.2 版本坐标：VERSION、tag 与 main

表 1-1  版本坐标（定稿时核对）

| 项目 | 值 |
|---|---|
| `VERSION` | 仍为 `0.3.0`；没有版本号 bump，没有 v0.3.1 |
| `v0.3.0` tag | annotated tag（tag object 前缀 `71fcd752`）→ 提交 `f6c1bb67837a3df8f5651fdb02c25fc591befd14`（2026-12-24 09:26:40） |
| 当前 `main` | `6c74309ac624117c9fd94324619f9bb24aa20fab`（2026-12-24 23:35:08，清理提交）；其后为 `7cf9f42`（23:30:40，合入 V5.2） |
| main 相对 tag | main 已多出 7 个提交：6 个功能/合并提交 + 1 个清理提交（见 1.3） |
| `develop`、`feature/m1`…`feature/m5` 主线 | 仍为 `f6c1bb6`；`feature/m2-v52-final` 为 `8bf6755`（内容已通过 `7cf9f42` 进入 main）；其余历史功能分支与 worktree 快照未随最终收口移动 |
| 发布 ZIP | 最新仍是 `releases/DroneRescue-v0.3.0-v5-console-ui.zip`（155,686,198 B，09:36），早于 10:54 之后的所有改动；**已过期、未重打** |
| 旧文档同步状态 | `README.md`、`CHANGELOG.md`、`docs/M5-v0.3.0-集成与部署报告.md` 没有随 tag 之后的提交全部更新；本文按审计口径校正，不盲抄旧数字 |

**结论：** `v0.3.0` 标签不等于最终 `main`；引用“最终代码状态”时必须写 `main @ 6c74309`（或至少 `main @ 7cf9f42` 的 V5.2 合并状态），引用“发布标签”时才写 `f6c1bb6`。旧文档中的“main = develop = feature/m1…m5 同步在 f6c1bb6”已不成立。

### 1.3 v0.3.0 最终版本的形成

v0.3.0 交付基线在 09:26 打上 `v0.3.0` 标签后，又在 12-24 当天继续合入了以下改动：

表 1-2  tag 之后进入 main 的提交

| 提交 | 时间（12-24） | 内容 |
|---|---|---|
| `c9a8002` | 10:54:25 | `feat(v0.3.0): use role-specific 03/04/05 console feed videos`：`DemoFeed.ets`、`Index.ets` 与 transport/relay/coordinate 三路视频及各 12 帧，共 41 个文件 |
| `b193432` | 11:05:14 | `feat(v0.3.0): animate console telemetry from preloaded per-role bank`：`Index.ets` 与 `telemetry_bank.json`（869 行） |
| `f26b3e2` | 11:26:37 | `feat(v0.3.0): replace scout display video with 02.mp4`：`fire_feed.mp4` 4,841,174 → 4,864,396 B |
| `b22d55d` | 11:34:57 | `feat(v0.3.0): replace search display video with 01.mp4`：`search_feed.mp4` 6,463,068 → 6,459,668 B |
| `8bf6755` | 23:26:58 | `merge(m2): integrate V5.2 45s smooth routes with verification evidence`（V5.2 分支合并） |
| `7cf9f42` | 23:30:40 | `merge(m2): integrate final V5.2 smooth-route delivery`：V5.2 进入 main |
| `6c74309` | 23:35:08 | `chore(v0.3.0): remove probe tests and obsolete troubleshooting artifacts`：清理 11 个探针/旧排故文件并同步 5 处文档引用（见 1.7） |

**这些提交改变了什么：** `ohos-client` 增加了按角色映射的五路显示视频与 60 张采样帧，遥测显示改读预存遥测库；`public/js/rescue3d.js` 在 `8bf6755`/`7cf9f42` 中改动 +9/−7（V5.2 45 s 演示）；新增 `docs/evidence/2026-12-24-m2-v5.2/**` 16 个文件；`server/**`、`ohos-client/**` 在 V5.2 与清理中均未再改。ohos-client 自 `b22d55d` 起未再变化。

### 1.4 构建与设备状态时间线

表 1-3  HAP 与设备状态时间线（按时间，避免“一个最终 HAP”的误写）

| 时间 | 产物 / 设备 | 字节 / SHA-256 / 版本 | 说明 |
|---|---|---|---|
| 12-23 19:31 | 上一版 UI（V4 + 旧 Pad + 旧 simfire）HAP | 2,061,667 B / `6fac1b88…63f8` | 五板同版本 0.3.0/1000002 且 5/5 online；当天旧 UI 录屏 66.80 s 属于这一版，不是当前控制台 |
| 12-24 00:06 | 本地 V5 + 新控制台首构建 | 15,623,971 B / `1ad242…8c7d3c` | 仅本地构建记录；09:10 装板后发现冷启动旧值 |
| 12-24 09:24 | 修 cold-start 后 HAP | **15,637,934 B / SHA-256 `16938ee62844c071c7fe4ced1166b0213dfe7d64e8a55afc575c5f45e8c13ce9`** | **最后一次有仓库 README 记录的“五板同装同一 HAP”**：A–E 全 0.3.0/1000002，5/5 online，真实 mission `m_1798075345012` → 五机 completed/100% → 报告 → reset |
| 之后（lead 设备审计 [L]） | “上次全五板安装”的 HAP | 33,360,603 B / SHA-256 前缀 `5dcd4eb0…` | C/D/E 仍是这一版，显示 03–05 720p 专属视频；该 HAP 已被后续构建覆盖，不在磁盘/仓库，本次无法复核 |
| 12-24 11:34:41 | 当前 main 的本地构建输出 `ohos-client/entry/build/default/outputs/default/entry-default-signed.hap` | **33,381,075 B / SHA-256 `60DA81AB0A76E26DB6A76FC451F195E3A2069F5ECB909B0494B4D454CAB8E3A8`**；unsigned 33,333,113 B / `2E17BDF9…` | 对应源码 `b22d55d` 的 ohos-client（至 `7cf9f42` 未再改）；包含 01/02 换源与遥测库；为本地测试 CA 签名，不是正式发布证书 |
| 之后（lead 设备审计 [L]） | 单独补装 | A = `60da81…`（即 main 当前 signed HAP，33,381,075 B）；B = `dc0c6a…`（对应构建产物未留存，字节数未知）；C/D/E = 33,360,603 B / `5dcd4eb0…` | **最终没有“一个统一 HAP 装齐五板”的收口**；五板都仍报 0.3.0/1000002 的口径来自 lead，当前在线数未独立查询 |
| 23:31 审计时点 | 设备/服务状态 | — | `hdc list targets` 无目标、M1 server 未运行；最后已知 online 为 11:34 之前操作时点。**不能写“现在在线/当前 5/5”。** |

**发布 ZIP 的边界。** 最新分发包 `DroneRescue-v0.3.0-v5-console-ui.zip`（155,686,198 B，SHA-256 `9a7d69fe45d7e3b6d76445a765ab0112ce3b205f81e94756f76c21f2f53de0b7`）产出于 09:36，早于 10:54 之后的视频/遥测改动、也早于 V5.2 与清理；其 HAP 是 15.6 MB 那一代，**已过期且未重打**。`DroneRescue-v0.3.0-local-models-pad.zip`（43,008,838 B）更早、同样过期。当前 main 的本地构建目录与 `releases/` 中的旧 ZIP 是两回事，不能互相替代。

### 1.5 最终版本交付内容

表 1-4  五条交付线的最终状态

| 交付线 | 最终状态（main @ 6c74309） | 主要验证 / 证据 |
|---|---|---|
| M1 指挥服务 | Node.js + Express + ws，本地 8080；状态缓存/规则调度/安全护栏/报告；server 未被 V5.2 或清理改动 | `npm test` 27/27；`verify_e2e.js` 对真实 M1（模拟五节点）6/6 |
| M2 指挥大屏 | V5 全屏 3D 航线专注已并入；收尾合入 V5.2 45 s 平滑演示（仅 `public/js/rescue3d.js` +9/−7）；09:24 真实 M1 live 为 V5，非 V5.2 | V5 43/43 + 旧 2D 23/23；V5.2 合并后 21/21 + 旧 V5 43/43；`docs/evidence/2026-12-24-m2-v5.2/` |
| M3 通信底座 | `Protocol.ets`、`NodeConfig.ets`、`ConfigStore.ets`、`RescueSocket.ets`、`DistributedRelay.ets` 五文件在库；v0.3.0 未改协议 | M3 独立验收“通过（限 M3 五份交付物及派活单约定的单板+模拟范围）”，Rubric 20/25；后续真实绑定与 Want 实收见 fixes/integration |
| M4 端侧应用 | 同一 HAP + 五角色本地配置；新控制台 UI；A=YOLOv5s RKNN、B=GroundingDINO-tiny-360p、C=Qwen3-0.6B-Q8_0（文本顾问）、D/E 不加载模型；A/B 每 4 s 只读轮询 | 09:24 五板同版部署与 mission `m_1798075345012`；v0.3.0 回归 32/32；`docs/evidence/2026-12-24-v030-v5ui-live/` |
| M5 集成交付 | tag `v0.3.0` → `f6c1bb6`；main → `6c74309`；VERSION 0.3.0；无新 tag、无重打 ZIP；清理 11 个历史探针/旧排故文件 | 本文件、`CHANGELOG.md`、`docs/M5-v0.3.0-集成与部署报告.md`、`docs/evidence/` 各目录 |

### 1.6 诚实口径：能说什么、不能说什么

表 1-5  常见旧口径与最终口径

| 容易误写 / 旧口径 | 本文采用的最终口径 |
|---|---|
| “最终 HAP 15,637,934 B 已装齐五板” | 15,637,934 B 是 **09:24** 最后一次有记录的五板同版部署；其后 33 MB 级重建只做到 A/B 单装、C/D/E 保留 33,360,603 B；**没有统一最终 HAP** |
| “高度/速度/航向/位置由协议状态派生” | 自 `b193432` 起改为 `telemetry_bank.json` 的预存样本（5 角色 × 24 条，每 1 s 循环）；不是真实飞控/GNSS/传感器读数；协议状态与任务坐标独立，不被改写 |
| “C 用 Qwen3.5 / 本地路径规划” | 实际是 **Qwen3-0.6B-Q8_0** 文本顾问，仅接 03 transport，2500 ms 超时→规则兜底；不做路径规划/导航/决策。Qwen3.5-0.8B 只是 V6 设计稿里未验证的候选 |
| “V4 单机准确率 = 五板/真机准确率 100%/93.3%” | V4/V5 是**板 D 单机**、30 张公开山火图（16 正/14 负）、标签是“画面中有人”而非“受困”；DINO 只正式评估 `prompt=person`；Qwen3 是读取 DINO 摘要的纯文本层；DSH 仅 1 次/图参考 |
| “SimFire 真实视频 DINO 召回 86%/100%” | 真实视频**无人工 GT**；86/100、42/100、75/75 都是检出覆盖，不是准确率/召回率；5 fps 抽帧→30 fps 回放不是实时；只有 2D 框、无 3D 坐标；SimFire 的 DINO 在 D 板，最终 scout 的 DINO 在 B 板 |
| “V5.2 45 秒是真实救援时长/真机验收” | V5.2 是 `smooth_demo.mjs` 生成器 + 隔离 mock 的 45 s 开发仿真编排（V5.1 的 92 s 等比例压缩，约 1.99×）；不是真实 M1/真机验收；报告里 12.2/10.1/20.3/14.1/11.2 s 是旧 V5.1 未压缩值，不能引用 |
| “新增的三个视频是实测证据” | UI 视频是 PC 五宫格投屏工具录屏（含 FPS/解码统计，非板端 HDMI）；web 视频是 V5.2 smooth_demo mock 录屏（任务号带 `_4`、有 SIMULATION 角标、只到约 60%）；动画是艺术仿真（片尾明示非真机/非投放）。三者都只是展示 |
| “媒体 12.83 MB / 旧分发包是最终版” | `console_media` 现为 67 文件、31,169,149 B（5 路视频 + 60 帧 + 地图 + 遥测库）；12.83 MB 只是 tag 时点（仅 01/02）。155.7 MB ZIP 早于后续提交，已过期未重打 |
| “现在五板 5/5 online” | 09:24 有仓库记录的 5/5 online；23:31 审计时 hdc 无 targets、M1 未运行，当前在线数未查询。不能把历史时点写成现在 |

### 1.7 本次最终收尾：审计与清理

本次收尾先对仓库、证据、用户新增材料做了只读审计，再执行最小必要清理。清理提交 `6c74309` 在 main 上删除了 11 个文件，并同步修正 5 处文档引用（共 16 个文件变更：11 删除、5 修改）。**被删除的文件当前已不在库中**，下面仅列名备查，不构成证据链接：

表 1-6  清理删除的 11 个文件

| 分组 | 删除的文件 | 性质 |
|---|---|---|
| `scripts/tests/ops/`（4） | `README.md`、`fake_hdc.cmd`、`fake_hdc.ps1`、`run_tests.ps1` | fake hdc / 本机只读探针自测；自述只证明脚本逻辑，不是真实五板安装验收，也不是产品自动化回归或打包校验硬依赖 |
| `docs/evidence/2026-12-23-integration/`（3） | `ops-selftest-24cases.log`、`deploy-dryrun-before-real.log`、`deploy-fiveboards-attempt1-sign-conflict.log` | 探针结果日志、真机部署前的 DryRun 记录、首次签名冲突排故日志 |
| `docs/evidence/2026-12-23-fixes/`（4） | `board-A-push-card-ready.jpeg`、`board-A-push-card-sent.jpeg`、`board-C-handoff-received.jpeg`、`validate-delivery-final-fixes.txt` | 旧构建的排故中间截图与当时旧版校验输出 |

**保留与边界。** 最终部署证据（`2026-12-24-v030-v5ui-live`、`2026-12-24-v030-console-v5`）、V5/V5.2 证据、M3 验收、最终回归 tests 以及各目录 README 均保留；修复目录中后来真正闭环的 Want 证据与录屏哈希仍保留；`2026-12-23-integration` 中最终成功部署日志保留。清理的效果仅限“不再把 probe 自测与旧排故中间件留在最终树中”，不改变产品代码、回归结论、版本号或任何发布物。它只作用于 `main` 当前树：旧 tag/分支的历史对象仍在，已过期的 `releases` ZIP 未因此重建，不能把清理写成“ZIP 已干净”。

## 第 2 章 实验目录（E1–E12）

本章是全项目实验与验收证据的目录。E1–E7 是模型与感知实验（V3–V6 单机受控实验、SimFire 合成/真实视频），E8–E11 是系统级版本与闭环证据，E12 是既有证据目录盘点。每一项都给出目的、方法/规模、关键指标、结论、限制、路径与证据等级；**单机受控集、真实视频覆盖、mock 演示和五板真机闭环是不同层级的证据，不能拼接成同一句“准确率”。**

### 2.1 实验目录总览

表 2-1  E1–E12 实验目录总览

| 编号 | 主题 | 数据 / 规模 | 一句话结论 | 等级 |
|---|---|---|---|---|
| E1 | V3 单机：端侧 YOLOv5s vs 平台 PC DSH | 30 帧受控集；每条件 90 正式 + 9 预热 | 准确率持平（30/30）；端到端 1.779 s vs 8.162 s，中位加速 4.59× | [S] |
| E2 | V4 单机：山火场景三端侧模型对比 | 板 D；30 图 16 正/14 负；300 正式 + 12 预热 | YOLO 100%；DINO 93.3%；Qwen3 case 93.3%（trial 85.6%）；DSH 93.3% | [F] |
| E3 | V5 单机：去掉 Qwen 任务规则 | 同 30 图；312 条；seed 20261225 | Qwen3-0.6B 退化到 case 40.0% / trial 37.8% | [S] |
| E4 | V6 五机分工设计稿 | 设计文档，不是实验 | “同型不同配”；Qwen3.5-0.8B、DINO 火烟精度均未验证 | [F] |
| E5 | SimFire 阶段 1：Blender 合成场景 | 12 帧 640×360；A 板 YOLO / D 板 DINO | YOLO person recall 0.50、无火烟类；DINO 原始 fire P 0.50，加合成专用门控后 P/R 1.00 | [F] |
| E6 | SimFire 阶段 2：真实视频 + DINO | search 100 样本、fire 75 样本，5 fps；D 板 | DINO 检出覆盖：search 86/100；fire FIRE 75/75、SMOKE 75/75；无 GT | [F] |
| E7 | SimFire 阶段 3：YOLO 搜索 + DINO 火情 | 同两段真实视频；A 板 YOLO / D 板 DINO | YOLO 覆盖 42/100、32.39 ms；DINO 86/100、约 223 ms；最终 search=YOLO | [F] |
| E8 | M2 指挥大屏：V3 → V5.2 | 真实 Chrome 159 + 硬件 WebGL2；V5.2 详见 6.2 | V5 43/43 + 旧 2D 23/23；V5.2 21/21 + 旧 V5 43/43；V5.2 为隔离 mock | [F] |
| E9 | M3 通信底座与分布式直连 | 五份源码；单板 + 模拟独立验收；后续双板/五板 Want | 独立验收“通过（限单板 + 模拟范围）”；后续 A→RoboPi-03 真实绑定与 Want 实收；v0.3.0 未改协议 | [F] |
| E10 | M4 端侧模型接入 | A/B/C 真实模型；2500 ms 超时；真实五板模型页 | A/B 每 4 s 只读轮询；C 超时→规则兜底；D/E 无模型 | [F] |
| E11 | v0.3.0 五板闭环（两代） | 旧 UI 19:31；V5 + 新控制台 09:24 | 09:24 五板同版 15.6 MB / 5/5 online；五机 completed 100% → 报告 → reset | [F] |
| E12 | 既有证据目录索引 | `docs/evidence/` 19 个目录（清理后） | 不是新实验，是证据地图；完整索引见 8.1 | [F] |

### 2.2 E1 · V3 单机：端侧 YOLOv5s 与平台 PC DSH

表 2-2  E1 实验卡（证据等级 [S]）

| 维度 | 内容 |
|---|---|
| 目的 | 比较“端侧人员发现”与“平台侧远程大模型/agent”的准确率、时延与部署链路。 |
| 方法 / 数据 | 30 帧受控集（10 正 / 20 负；V4 文档说明上一版使用巴士图像）。每条件正式 90 条（共 270 条）+ 预热 9 条；端侧 YOLO 包含原厂 demo 50 次循环，PC DSH 走远程 bridge/headless/API。 |
| 关键指标 | YOLOv5s case 30/30、trial 90/90；PC DSH 同样 30/30、90/90；端到端中位 1.779 s vs 8.162 s；配对中位差 6.376 s（95% CI 6.130–6.507 s），中位加速比 4.59×；YOLO 模型单次 20.1 ms；空回环 16 ms。 |
| 结论 | 本受控集准确率持平，优势在时延与部署链路；4.59× 是部署链路加速比，不是“模型能力 4.59 倍”。 |
| 限制 | 只是该 30 帧受控集，不是现场泛化；V3 端到端含 demo 50 次循环；原始 V3 包与原始证据不在工作区，以上为 V6 说明的二手数字。 |
| 路径 / 证据 | `前期模型探测-单机实验\【详细说明】DroneRescue-V6-五机分工与差异化设计(1).md` §4.2（V3 原始文件仅见 §10 的引用链接）。 |

**V3 附带的 Qwen3 文本预研：** 30 个文本三分类用例，规则 + 3 示例，temp=0：**9/30（30%）**，另有 11 个 `@` 重复串。它只是该预研设置下的文本结果，不能和图像准确率比，也不能证明 Qwen3.5-0.8B。

### 2.3 E2 · V4 单机：山火场景三端侧模型人员发现对比

表 2-3  E2 实验卡（证据等级 [F]）

| 维度 | 内容 |
|---|---|
| 目的 | 换成山火/烟尘/救援影像，在**同一批图**上比较三个端侧模型（YOLOv5s、GroundingDINO、Qwen3 文本）与远程 PC DSH。 |
| 方法 / 数据 | 30 张 Wikimedia Commons 公开山火影像，**16 正 / 14 负**（初选 6 张负例复看发现远处人后重标）；标签定义 = “画面中**是否有人**”，**不是“是否受困”**。正式 **300 条**（YOLO 90、DINO 90、Qwen3 90、DSH 30）+ 12 条预热 = 312；端侧 30 图 × 3 次，DSH 30 图 × 1 次参考；随机顺序、不重试。YOLO 原厂 demo；DINO `prompt=person`、threshold 0.35；Qwen3 规则模板；均为独立实验 APP `com.ache.firebench`（板 D 单机）。 |
| 关键指标 | **YOLOv5s-RKNN**：case **30/30=100%**，trial 90/90；端到端中位 1,934.5 ms；模型单次 20.3 ms。<br>**GroundingDINO-tiny-360p**：case **28/30=93.3%**，trial 84/90；端到端中位 559.0 ms；原生推理约 141.5 ms；漏 `fire_neg_07`、`fire_neg_12` 两张远处小人物。<br>**Qwen3-0.6B**（读 DINO 文本摘要）：case 28/30=93.3%，trial 77/90=85.6%，有效 83/90，`@` 7/90；端到端 1,553.0 ms；不能读图、继承 DINO 漏检。<br>**PC DSH**：case 28/30=93.3%，trial 28/30，端到端中位 9,861.5 ms；2 张无人火场误报（`fire_neg_03`、`fire_neg_06`），只 1 次/图。<br>AeroVLA 仅附录：13.3 GB VLA，输出动作，不是人员分类器，未进准确率表。 |
| 结论 | 唯一端侧 ≥95% 是 YOLOv5s；DINO 端到端最快但漏小目标；Qwen3 只能做文本复核、不能纠正视觉漏检；DSH 慢且本集误报。不是“参数大就强”，是任务接口/模态/部署方式决定。 |
| 限制 | 30 张公开影像（不是 COCO/现场）；“有人”≠“受困”；YOLO 端到端含 50 次循环；DINO 正式准确率**只评估 `prompt=person`**，`fire/smoke` 在 `dino_raw` 只有运行记录、无真值不计算准确率；板 D 单机、不是 5 板；未调阈值/未重试；DSH 只 1 次参考。 |
| 路径 / 证据 | 全部在 `前期模型探测-单机实验\V4单机实验(1).zip!V4单机实验/` 内：`山火场景三端侧模型人员发现对比实验.md`、同名 `.pptx`、`README.md`、`数据/analysis_summary.json`、`数据/all_trials.csv`、`证据/`；zip 外不存在同内容目录。 |

![图 2-1  V4 单机对照准确率（板 D 单机；30 张公开山火图，16 正/14 负；标签为“画面中有人”，不是“受困”）](docs/assets/overall-work/fig-2-1-v4-accuracy.png)

**读图与边界。** 图中四个模型不是同一层级的横向基准：YOLOv5s、DINO 是视觉模型，Qwen3-0.6B 是读出 DINO 文本摘要的纯文本层（继承 DINO 的两张漏检），PC DSH 只做 1 次/图参考。DINO 的 93.3% 只对 `prompt=person`；`fire/smoke` 没有真值，不能从这张图推出火检准确率。这是板 D 单机受控集，不能写成五板或现场准确率。

![图 2-2  V4 端到端中位时延（板 D 单机；YOLO 含原厂 demo 50 次循环；Qwen3 为文本复核，不含 DINO 图像推理；DSH 仅 1 次/图参考）](docs/assets/overall-work/fig-2-2-v4-latency.png)

**读图与边界。** 端到端中位：YOLO 1,934 ms、DINO 559 ms、Qwen3 1,553 ms、DSH 9,862 ms；YOLO 模型侧约 20 ms。YOLO 的 1.9 s 包含原厂 demo 的 50 次基准循环（保守测法），Qwen3 的 1.55 s 不含 DINO 图像推理，DSH 是远程 1 次参考——因此它不是“纯模型”横向基准，但能说明部署链路与交互方式对时延的影响。

### 2.4 E3 · V5 单机：去掉 Qwen 任务规则后的对照

表 2-4  E3 实验卡（证据等级 [S]）

| 维度 | 内容 |
|---|---|
| 目的 | 在 V4 同批 30 张图、同标签上，**唯一核心改动**是去掉 Qwen3 的 `person>0 → YES` 规则，改为自然摘要 + 自然提问；检验“文本顾问”是否必须显式任务说明 + 规则兜底。 |
| 方法 / 规模 | 与 V4 同 30 图（16/14），独立 APP `com.ache.firebench5`，重新跑 312 条（12 预热 + 300 正式；YOLO/DINO/Qwen 各 90，DSH 30；seed 20261225），不加 grammar、不重试、不做多数投票。 |
| 关键指标 | Qwen3-0.6B **case 12/30（40.0%）**、trial 34/90（37.8%）、有效 87/90、`@` 3/90、复核阶段 40/87、端到端中位 1,557.5 ms（V4 有规则时 93.3% / 85.6% / 83/83）。其他路径：YOLOv5s 30/30、trial 90/90、1,998.0 ms；DINO 28/30、trial 84/90、592.0 ms（仍漏 07/12）；DSH 30/30、8,823.0 ms、P95 约 30.4 s。 |
| 结论 | V4 的高分来自“DINO 摘要 + 明确文本规则”的组合；缺任务规则时 0.6B 明显退化。**只验证 Qwen3-0.6B，不是 Qwen3.5-0.8B 的结论。** |
| 限制 | 原始 V5 包/原始数据不在工作区（V6 的引用链接存在但文件不到）；数字来自 V6 说明；仍板 D 单机受控集；Qwen3 是文本层，不读图。 |
| 路径 / 证据 | `前期模型探测-单机实验\【详细说明】DroneRescue-V6-五机分工与差异化设计(1).md` §4.5；V5 原始路径只在其 §10 中被引用。 |

### 2.5 E4 · V6 五机分工设计稿（设计，不是实验）

表 2-5  E4 设计稿边界（证据等级 [F]）

| 维度 | 内容 |
|---|---|
| 内容 | 提出“同型不同配”：01 YOLO 人员视觉、02 DINO 火/烟开放词表、03 文本顾问、04/05 不加载任何模型（含本地/远程）；一套 HAP + 五份 profile（`modelProfile`/`capabilityProfile` 是建议，未改代码）。 |
| 关键边界 | 文档明说“V6 是设计文档，不是集成状态”；V3/V4/V5 是单机受控实验、未并入五机主链；V4/V5 是**板 D** 单机证据，目标板 A/B/C 尚需复测；**Qwen3.5-0.8B 未验证**、DINO fire/smoke 准确率待测、flame 未运行；还强调 04/05“不加载、不请求任何模型”的 v0.2 约束。 |
| 与最终的关系 | 最终 v0.3.0 已把 A/B/C 模型接入实际业务 HAP（A/B/C 同名板位），C 实际用的是 **Qwen3-0.6B**，不是 0.8B；V6 的“未集成/候选”不能写成最终状态，但其“同型不同配/04-05 零模型”的设计原则仍成立。 |
| 路径 / 证据 | `前期模型探测-单机实验\【详细说明】DroneRescue-V6-五机分工与差异化设计(1).md`（45,225 B）、`DroneRescue-V6-五机分工配置差异(1).html`（16,749 B）、2 张 V6 设计页 PNG（1418×787、1386×766）。**该目录没有 V6 的 PPTX 文件**，MD 里引用的 PPT 不在包内（目录中的 PPTX 是 V4 实验的）。 |

### 2.6 E5 · SimFire 阶段 1：Blender 合成场景

表 2-6  E5 实验卡（证据等级 [F]）

| 维度 | 内容 |
|---|---|
| 目的 | 在 OpenHarmony 板端跑通“检测 → 点云 → 地图坐标/虚拟 WGS84”的完整链路，并比较两类模型在合成小场景的行为。 |
| 方法 / 数据 | Blender 5.3.1 headless 合成 **12 帧 640×360、2 fps、5.5 s**；固定相机，内参 fx=fy=560、cx=320、cy=180；两个人物、中央火 + 烟 + 火星、橙色安全锥诱饵。静态地图 8,870 点，每帧扫描约 9,000 点；火/烟无 LiDAR 回波；虚拟锚点 (31.230416,121.473701)，`status=simulated_anchor`（非真实 GNSS）。A 板 RK3588 内置 NPU 的 RKNN YOLOv5s（COCO80）；D 板 XH2A 的 GroundingDINO-tiny-360p（prompt `fire. flames. smoke. person.`，threshold 0.30）。 |
| 关键指标 | **YOLOv5s**：person TP12/FP1/FN12，precision 0.923、recall **0.50**；只稳定检出右侧 person_2（12/12 帧），左侧被误分类；第 7 帧一个顶部假阳性；**fire/smoke 无法检测（COCO 无类）**；demo 50 次平均 30.38 ms；person_2 点云融合 XY 误差平均 0.0118 m、最大 0.0127 m。<br>**DINO 原始**：fire TP12/FP12/FN0（P=0.50，R=1.0）——橙色安全锥每帧被判 fire；smoke 12/0/0；person 24/0/0；原始延迟 mean 211.9 ms、P95 230.2 ms。<br>**DINO + 合成专用亮火焰核心像素门控（阈值 0.43）**：fire 12/0/0、smoke 12/0/0、person 24/0/0，P/R=1.0；fire 融合 XY 误差 mean 0.351 m / max 0.493 m；person mean 0.0108 m / max 0.0113 m；smoke 无直接 3D 坐标（关联 EV-01）；延迟 mean 216.2 ms、P95 248.4 ms、max 267.3 ms。 |
| 结论 | 端侧 + RGB + 点云 + 坐标链路能闭环；DINO 开放词表能出火/烟/人，但原始会误报橙色安全锥；YOLO 在合成小场景只认出一个人且无火/烟类。 |
| 限制 | 合成风格化场景、12 帧、固定相机，不代表现实；DINO 的 P/R=1.0 是**针对合成渲染颜色调门控后**的结果，阈值仅对合成有效；YOLO 不能当火检；虚拟坐标仅供链路验证。 |
| 路径 / 证据 | `SimFire_实验总结_20261224.zip!SimFire_实验总结_20261224/01_Blender合成场景/`（`results_rknn_yolov5s/`、`results_dino_raw/`、`results_dino_filtered/`、`data/`、`overlays/`）；总说明 `.../实验总结.md` §2。 |

![图 2-3  SimFire 合成场景：DINO 经合成专用亮火焰核心像素门控（阈值 0.43）后的 fire/smoke/person 与地图坐标（D 板 XH2A；仅 12 帧 Blender 合成场景，P/R=1.00 不是真实火检准确率）](docs/assets/overall-work/fig-2-3-simfire-synth-dino.jpg)

![图 2-4  SimFire 同一合成帧：A 板 RK3588 NPU RKNN YOLOv5s 只检出右侧 person_2（0.23），左侧橙背心人物漏检，无 fire/smoke 类（12 帧 person recall 0.50；COCO80 无火烟类）](docs/assets/overall-work/fig-2-4-simfire-synth-yolo.jpg)

**读图与边界。** 图 2-3 的 P/R=1.00 是 DINO 原始结果（fire P=0.50，橙色安全锥每帧被误报）加上**只对合成渲染颜色调过的亮火焰核心像素门控（阈值 0.43）**之后的结果，不能推广为真实火检精度；图 2-4 的 YOLOv5s 是 COCO80 人员检测器，根本不能把“未检出火/烟”当作漏检或准确率。两张图共同说明的是端侧 RGB + 点云 + 坐标链路可以跑通，以及“开放词表 + 合成专用后处理”的适用边界。

### 2.7 E6 · SimFire 阶段 2：真实视频 + DINO

表 2-7  E6 实验卡（证据等级 [F]）

| 维度 | 内容 |
|---|---|
| 目的 | 用真实航拍视频验证 XH2A DINO 的开放词表火/烟/人连续输出。 |
| 方法 / 数据 | 两段用户视频 `search_feed.mp4`（1920×1080/30 fps/597 帧/19.9 s，航拍森林中一个很小的人）与 `fire_feed.mp4`（1920×1080/30 fps/446 帧/14.87 s，明火 + 浓烟）。**5 fps 抽帧**：search 100 样本、fire 75 样本；DINO 输入 640×360；平均约 220 ms/次。search 用中心裁切 x=640..1280,y=360..720（1:1 像素、人相对全帧约 3×）+ `person.` + 阈值 0.20（显示最低 0.25）+ 最高分框 IoU 跟踪（允许 2 样本短暂丢失）取最长连续轨迹；fire 用 `fire. thick smoke.` 阈值 0.20（显示最低 0.30），每帧取各类最高分一框。 |
| 关键指标 | search **86/100 样本有框**（2.8–19.8 s），平均置信度 0.617（0.293–0.933），elapsed mean 222.7 ms / P95 268.5 ms；fire **75/75 有 FIRE 框**、**75/75 有 SMOKE 框**（0–14.8 s 全程），FIRE 平均 0.459（0.337–0.589）、SMOKE 平均 0.606（0.359–0.796），mean 223.4 ms / P95 260.9 ms。 |
| 结论 | DINO 可在真实航拍上持续给出火/烟和人候选；极小人员需中心放大；开放词表路线有意义，但会有低置信/重叠候选，由阈值和跟踪处理。 |
| 限制 | **真实视频没有人工 GT**，所有“86/100、75/75”是检出覆盖，**不是准确率/召回率**；5 fps → 30 fps 回放不是实时；仅 2D 框，无相机标定/深度/点云，不给 3D 坐标；DINO 的 fire/smoke 未做独立真值评测。该阶段用 **D 板** DINO；最终 v0.3.0 的 scout 是 **B 板**。 |
| 路径 / 证据 | `SimFire_.../02_真实视频_DINO/`（`search_feed_dino_detections.json`、`fire_feed_dino_detections.json`、两段 annotated.mp4、两张 preview.jpg）；脚本 `scripts/finalize_real_results.py`、`render_real_videos.py`。 |

![图 2-5  SimFire 真实航拍火场 + D 板 DINO：FIRE 0.54 / SMOKE 0.67（10.00 s 预览帧；5 fps 抽帧→30 fps 回放；真实视频无 GT，75/75 为检出覆盖不是准确率）](docs/assets/overall-work/fig-2-5-simfire-real-fire-dino.jpg)

![图 2-6  SimFire 真实搜索 + D 板 DINO 中心放大 + IoU 跟踪：PERSON 0.86（实验二中间路线；86/100 为检出覆盖；无 GT；最终 search 改用 A 板 YOLO）](docs/assets/overall-work/fig-2-6-simfire-real-search-dino.jpg)

**读图与边界。** 两张图都来自真实视频抽帧，但“有框”不等于“框对了”：没有人工 GT，所以只能报告检出覆盖与置信度分布，不能算准确率、召回率或 mAP。图 2-6 的 DINO 搜索是中间路线，最终角色分工选的是 A 板 YOLOv5s 搜索；DINO 的 223 ms 与 YOLO 的 32 ms 是不同模型/输入尺度下的实测，不能直接等同“实时帧率”。

### 2.8 E7 · SimFire 阶段 3：YOLO 搜索 + DINO 火情

表 2-8  E7 实验卡（证据等级 [F]）

| 维度 | 内容 |
|---|---|
| 目的 | 按项目角色分工（search=YOLO，scout/fire=DINO）组合真实视频结果并录制 58 s 展示。 |
| 方法 / 数据 | search 用 A 板 RK3588 内置 NPU RKNN YOLOv5s；全帧 / 640×360 / 96 / 128 裁剪均无输出，最后取 **192×192 中心裁剪（原图 x=864..1055,y=444..635）→ 放大 640×640（人约 3.33×）**；COCO80 只保留 person，demo 自带阈值，未调。fire 仍用 D 板 DINO 的 75/75 结果。 |
| 关键指标 | search YOLO **42/100 样本有框**（9.8–19.8 s；前 9.8 s 无框为真实漏检，9.8 s 后仍有 9 个空输出）；置信度平均 **0.471**（0.163–0.875）；demo 50 次平均 **32.39 ms/图**（30.15–35.04）；fire 同 E6（DINO FIRE 75/75、SMOKE 75/75）。最终桌面录屏 `screen_record_search_yolo_fire_dino.mp4` 1920×1080/15 fps/**58 s**。 |
| 结论 | YOLO 快约 7×（32 ms vs 223 ms），但在这个极小目标上检出覆盖明显低于 DINO 中心放大（42/100 从 9.8 s 起 vs 86/100 从 2.8 s 起）；速度/资源与小目标召回有明确取舍。最终角色分工采用 search=YOLO、火/烟=DINO。 |
| 限制 | 无 GT，只是覆盖；5 fps 抽帧；YOLO 需放大才能检出；不是 30 fps 全量实时；YOLO stage 3 的 video 用 `search_feed_yolo_annotated.mp4`，与旧 `backup_...` DINO-search 版分开（旧版本不在本包）。 |
| 路径 / 证据 | `SimFire_.../03_真实视频_YOLOv5s搜索_DINO火情/`（`search_feed_yolo_preview.jpg`、`search_feed_yolo_detections.json`、`screen_record_search_yolo_fire_dino.mp4`、`search_feed_yolo_annotated.mp4`、`fire_feed_dino_annotated.mp4`）；`实验总结.md` §4。 |

![图 2-7  SimFire 真实搜索 + A 板 RK3588 NPU YOLOv5s：PERSON 0.31（16.00 s 预览帧；192×192 中心裁剪放大到 640×640 才检出；42/100 为检出覆盖，无 GT，5 fps 抽帧）](docs/assets/overall-work/fig-2-7-simfire-real-search-yolo.jpg)

**读图与边界。** 这张图对应最终角色分工里的 search=YOLO。它在 9.8 s 前完全没有框（真实漏检），9.8 s 后仍有 9 个空输出；因此 42/100 只能说明这段视频上的检出覆盖，不能写成“准确率 42%”。YOLO 32.39 ms/图 的模型侧速度与 DINO 约 223 ms 的速度差，是“快但更依赖放大/裁剪”的取舍。

### 2.9 E8 · M2 指挥大屏：V3 → V5.2

表 2-9  E8 版本演进（证据等级 [F]）

| 版本 | 内容与验证 |
|---|---|
| V3（12-23） | 动态 SVG + 固定翼符号等；源包与 evidence-v3 保留在 V5.2 大包内作为历史（16 张图/证据）；`docs/evidence/2026-12-23-m2-v3/` 有真实 M1 live 流程截图（01–06）。 |
| V4（3D 动态态势） | Three.js r160 WebGL2；地图卡可切 3D；节点/轨迹/火情/SOS/中继与实时 state 绑定；源包 SHA256SUMS 61/61；真实 Chrome/SwiftShader 回归 39/39（原样 38/39，唯一失败为 mock 缺 favicon 404）；真实 M1 8080 只读加载通过；`docs/evidence/2026-12-23-m2-v4/README.md`。 |
| V5（全屏 3D 航线专注） | 14 个 public 文件；输入包 103,961,572 B，SHA256SUMS 94/94；合并后真实 Chrome 159 + 硬件 ANGLE D3D11 WebGL2：源 harness 43/43 断言、console 0、12 张截图；旧 2D guard 23/23。默认全屏 3D + 透明 HUD，旧 2D 可切。**隔离 mock，不是 V5 真机验收**；真实 M1 live 在 09:24 另证。 |
| V5.1（92 s 平滑演示） | 92 s 平滑演示生成器；历史源文档/原始 V5.1 ZIP 不在工作区；V5.2 说明称其默认 92.0 s，V5.2 保留同一几何/事件顺序，仅把时间整体压到 45 s（[S]）。 |
| V5.2（45 s 平滑演示，当前 main） | 输入包 114,264,469 B / SHA-256 `34829cf7…f4887b`；包内 SHA256SUMS 105/105 一致；public 14/14 raw 一致，相对 V5 只改 `public/js/rescue3d.js`（+9/−7）；`DEMO_MS=45000`，`TIMELINE_SCALE=45000/92000≈0.48913`；合并后重跑 **PASS 21 assertions；samples 458；console issues 0；6 screenshots**；旧 V5 43/43 回归仍 PASS。详细指标与边界见 6.2。 |

**结论与边界。** V3→V4→V5 证明大屏从动态 SVG 走到了全屏 3D 航线专注，V5 的 43/43 与 23/23 是真实 Chrome 回归；V5.2 则是在 V5 几何/事件顺序不变的条件下做的 45 s 开发仿真编排，属于隔离 mock 的演示生成器，不是真实 M1/真机性能验证。合并证据在 `docs/evidence/2026-12-24-m2-v5.2/README.md`；源包为 `M2-成员2-PC指挥大屏与3D航线专注-交付包_V5.2.zip`。

### 2.10 E9 · M3 通信底座与分布式直连

表 2-10  E9 验收与边界（证据等级 [F]）

| 维度 | 内容 |
|---|---|
| 目的 | WS 主链路/HTTP 降级、ConfigStore、设备发现绑定、跨设备 Want 救援卡；把 M3 五份源码纳入正式工程。 |
| 交付物 | `Protocol.ets`、`NodeConfig.ets`、`ConfigStore.ets`、`RescueSocket.ets`、`DistributedRelay.ets` 五文件；单板探针 + 回环测试替身 + 真机 hilog。 |
| 独立验收 | `docs/evidence/M3/M3-独立验收结果.md` 二次独立验收：五文件原始范围最终 **“通过（限 M3 五份交付物及派活单约定的单板+模拟范围）”**，Rubric 20/25（分数是成熟度，不是通过门槛）。 |
| 关键事实 | WS 注册/上下行/心跳（约 1.5 s）在；服务端掐断/停服后约 **2.5 s** 重连重注册；HTTP 降级心跳约 1.5 s，停服后约 **16.56 s** 的连续故障窗口里每 1.5 s 重试，恢复只通知一次 true、缓存状态续发；授权前 `DISTRIBUTED_DATASYNC` code=201，授权后单板发现 **9 个邻居**（去重、`bound:false`、networkId 空），停止搜索正常。独立验收当时双板真实绑定/跨设备 Want 仍未验证。 |
| 后续闭验证 | 随后（12:08 用户授权后）修 `bindTarget` 缺 `appOperation`/`customDescription` + 120 s 超时，A→RoboPi-03 完成真实信任 + 连接码绑定；在真实五板两轮中 Want 救援卡直推实收（`2026-12-23-fixes/README.md`、`2026-12-23-integration/README.md`）。v0.1.0/v0.2.0 的 5 板真实流程包含此能力；**v0.3.0 通信五文件/协议未改**。 |
| 限制 | M3 独立验收不是双板；“通过”不等于双板实际交付或正式发版（报告原文）；HTTP 事件上行是 fire-and-forget（失败只告警，不缓存/不自动补发，P2-3 保留）；双板绑定是后续 fixes 证据；未做性能/30 分钟观察等。 |
| 路径 / 证据 | `docs/evidence/M3/README.md`、`docs/evidence/M3/M3-独立验收结果.md`、`docs/evidence/2026-12-23-fixes/README.md`、`docs/evidence/2026-12-23-integration/README.md`。 |

### 2.11 E10 · M4 端侧模型：自检 → 每 4 s 轮询 → 五板模型页

表 2-11  E10 端侧模型证据（证据等级 [F]）

| 维度 | 内容 |
|---|---|
| 目的 | 把 A/B/C 的端侧模型接入 M4 系统状态卡；验证只读边界与 Qwen 超时回退。 |
| 2026-12-23 真机自检 | A YOLO 演示帧 `person 0.461 / 1 候选 / 355 ms`；B DINO `5 raw`（2 person、smoke 0.391、fire 0.391+0.374）/242 ms，其中一个 fire 是橙色锥桶误报（未开颜色过滤）；C Qwen3-0.6B-Q8 在 2500 ms 超时 → `rule_fallback`，屏幕显示“规则兜底（非模型输出）”。服务端快照确认 `missionId=mission_idle`、无 markers/report，A/B 自检不写 `person_found/fire_detected/task_result`。该轮 C 网络离线（本地自测），`onlineCount=3` 是当时快照（非最终状态）。`docs/evidence/2026-12-23-v030-ui-model/README.md`。 |
| 自动轮询（autovision） | 01/02 默认每 **4 s** 轮询，早期用 `demo_feed/frame_000..011.jpg` 12 帧循环（后续 `c9a8002` 改为角色对应 `console_media` 帧）；自动请求单飞、失败后继续重试，页面 ON/OFF；03/04/05 不调用视觉。真机 B 仅切系统状态页即显示自检完成 5 候选/200 ms，A 显示 0 候选/387 ms（当帧），服务端日志连续 `POST /detect 200`。限制：仍只吃演示图传帧、无真实相机、不是实时 fps、不产生自动告警；sidecar 无开机自启。`docs/evidence/2026-12-23-v030-autovision/README.md`。 |
| 09:24 五板最终模型页 | A `final_A_model.jpeg`（YOLO 持续识别 ON，每 4 s，当前帧 0 候选）；B `final_B_model.jpeg`（DINO，自动 3 候选，smoke/fire 分数可见，新 fire 采样帧）；C `final_C_model.jpeg`（Qwen idle）；A/B `POST /detect` 持续累计数百次；D/E 无模型。`docs/evidence/2026-12-24-v030-v5ui-live/README.md`。 |
| 服务与边界 | A YOLOv5s RKNN（COCO person）；B GroundingDINO-tiny-360p（prompt `fire. flames. smoke. person.`，threshold 0.30，板 B XH2A）；C 实际 **Qwen3-0.6B-Q8_0**（CPU-only，非 Qwen3.5-0.8B）；短问 38 字符/32 tokens 约 5.3–5.9 s，完整 transport 顾问 1,068 prompt tokens 服务端 **102.79 s**、峰值 RSS≈1.74 GB，2500 ms 必然超时 → 规则兜底（不是模型输出）；04/05 不加载/不请求模型。没有真实相机/火场精度，YOLO/DINO 只做合成/演示帧 smoke；DINO 有橙色锥桶 fire 误报。 |
| 路径 / 证据 | `docs/evidence/2026-12-23-v030-ui-model/`、`2026-12-23-v030-autovision/`、`2026-12-24-v030-v5ui-live/`、`docs/M5-v0.3.0-集成与部署报告.md` §服务。 |

### 2.12 E11 · v0.3.0 五板闭环：两代部署

表 2-12  E11 两代五板闭环（证据等级 [F]）

| 维度 | 内容 |
|---|---|
| 旧 UI 真机闭环（12-23 19:31） | HAP 2,061,667 B / `6fac1b88…`；真实 Chrome 159 + 硬件 ANGLE D3D11 WebGL2 + 真实 M1 8080 + 五板 0.3.0/1000002；mission **`m_1798025525291`**，trigger→report **16,099 ms**（cycle 16.109 s），trigger→reset confirmed 25.026 s；五板真实事件（fire/person/relay，`manual:false`），报告 `rule_fallback`；录屏 66.80 s / 1920×1080 / H.264 / 30 fps / 4,333,630 B；1822 帧 CDP screencast（约 45 fps），20 张 hdc 真机截图。**是真实五板但属于上一版 UI/旧 simfire 素材，不是当前控制台录屏。** `docs/evidence/2026-12-23-v030-video/README.md`。 |
| V5 + 新控制台最终部署验证（12-24 09:24） | HAP **15,637,934 B / `16938ee6…`** 装 A–E，5/5 online、均 0.3.0/1000002；09:09 重启 M1；09:20 左右重新拉起 A YOLO/B DINO/C Qwen；真实 mission **`m_1798075345012`**（09:22:25 触发）约 8 s 后五节点 completed/100%、报告标题「DroneRescue 救援评估报告」；reset 回 `mission_idle`、5/5 online。冷启动修复：B 10 s 内显示 `火情侦察/C 区`，执行中 90% 显示 `高度 114 m / 速度 12.1 m/s / 航向 77°`；暂停/继续按钮本地显示态正常。A/B/C 模型卡与 server.log 持续识别；旧 19:31 视频仍是旧 UI。`docs/evidence/2026-12-24-v030-v5ui-live/README.md`。 |
| 09:24 之后 | 见 1.2/1.4：33,360,603 B（`5dcd4eb0…`，lead [L]）、33,381,075 B（`60da81…`，main 当前构建），A/B 单独补装（B 为 `dc0c6a…`），C/D/E 保留 33,360,603；**没有新的仓库闭环证据/视频**，没有统一最终 HAP。 |
| 回归 / 不变量 | v0.3.0 新测 32/32；v0.2 AI 56/56；v0.2 独立核心 65/65；M1 `npm test` 27/27；`verify_e2e.js` 对真实 M1（**模拟五节点**）6/6；M2 V5 43/43、V5.2 21/21 + 旧 V5 43/43；M3 独立验收 20/25 单板范围通过。详见第 7 章。 |

### 2.13 E12 · 既有证据目录索引

E12 不是一组新实验，而是对 `docs/evidence/` 的证据地图盘点。清理后仓库共有 **19 个**证据目录（tracked）；按交付线分组如下，逐目录的主题、关键结论与边界见 8.1。

表 2-13  E12 证据目录分组

| 分组 | 目录（相对 `docs/evidence/`） |
|---|---|
| 集成 / 修复 / v0.2（3） | `2026-12-23-integration/`、`2026-12-23-fixes/`、`2026-12-23-v020-integration/` |
| M2 大屏（4） | `2026-12-23-m2-v3/`、`2026-12-23-m2-v4/`、`2026-12-23-m2-v5/`、`2026-12-24-m2-v5.2/` |
| M3（1） | `M3/` |
| M4 / 模型 / 媒体 / 旧 UI（5） | `2026-12-23-m4-drone-pad/`、`2026-12-23-v030-autovision/`、`2026-12-23-v030-console-media/`、`2026-12-23-v030-console-ui/`、`2026-12-23-v030-video/` |
| v0.3.0 首轮集成与模型（4） | `2026-12-23-v030-integration/`、`2026-12-23-v030-model-app/`、`2026-12-23-v030-model-services/`、`2026-12-23-v030-ui-model/` |
| 最终构建与部署（2） | `2026-12-24-v030-console-v5/`、`2026-12-24-v030-v5ui-live/` |

**边界。** 全表合计 3+4+1+5+4+2 = 19 个目录。`docs/verification/v0.2.0/` 不在 `docs/evidence/` 下，但属于 v0.2.0 独立验收证据（PASS 98/100、65/65、34/34 hvigor tasks），见 8.1 注。

## 第 3 章 整个文件夹架构说明

本章从工作区顶层 `F:\work\OpenHarmony\20261223`（ROOT）开始，逐层说明工程容器、git 主库、用户新增材料包、HAP 内置媒体与本文档资产。理解这张目录地图，可以避免把“主库 tracked 文件”“主库外材料包”“未被 git 跟踪的构建产物”“旧发布 ZIP”混为一谈。

### 3.1 工作区顶层（ROOT）

表 3-1  ROOT 顶层目录与文件

| 路径 | 性质 / 用途 | 关键信息 |
|---|---|---|
| `DroneRescue\` | 工程容器（不是 git 根）：含主库 `DroneRescue\DroneRescue`、`worktrees\`、`workdoc-build\`、`releases\` | 见 3.2 |
| `oh-scrcpy-tool\` | OpenHarmony_Scrcpy 投屏工具（带五宫格改造、`.venv`、客户端/服务端、测试/证据），**工具，不是正式产品代码** | `README.md`、`FIVE_GRID.md`、`start_fivegrid.cmd`；用于五机统一投屏/录屏；`屏幕录制 UI.mp4` 的画面即此工具 |
| `.hvigor\` | Hvigor 构建缓存（工作区根） | 非交付 |
| `00-DroneRescue-总架构与接口契约.md`、`M1-…md`…`M5-…md` | 原始总体架构/接口契约 v2.0（12-23）与五条线任务书、分工 | 当时写 800×1280 竖屏等，**已被最终 1280×800 横屏取代**；只作历史契约，不是最终验收报告 |
| `DroneRescue：低空智援——多无人机协同应急救援系统.md`、`RoboPi硬件配置.md`、`展示大作业.pptx`、`无人机控制台.png` | 课程大作业实施说明、硬件实测、旧展示 PPT（12-23）、M4 UI 参考图（1402×1122） | 设计/背景材料 |
| `01.mp4`…`05.mp4` | **当前角色显示素材的原始上传版** | 30 fps；01/02 为 1080p，03–05 为 720p；与 `console_media` 内重编码文件对应（见 3.7），不是板上实际播放文件 |
| `汇报-第四小组.zip` | 用户新增展示材料：14 页 3D 汇报 HTML + 逐页讲解稿 + 图片/视频/GIF | 82,725,483 B；35 项；解压 85,885,453 B；见 3.6、6.4 |
| `前期模型探测-单机实验\` | 用户新增：V4 单机 zip、V4 实验 PPTX、V6 设计说明 MD/HTML、2 张 V6 设计页 PNG | 6 个文件、24,912,123 B；见 3.6、2.3–2.5 |
| `SimFire_实验总结_20261224.zip` | 用户新增：Blender 合成 + 真实视频 DINO / YOLO 实验 | 103,090,288 B；127 项；解压 104,484,302 B；见 2.6–2.8 |
| `M2-成员2-PC指挥大屏与3D航线专注-交付包_V5.2.zip` | 用户新增：V5.2 45 s 平滑演示 + V5.1/V5/V4 历史说明 + evidence + public | 114,264,469 B；106 项；已合入 main；见 2.9、6.2 |
| `屏幕录制 UI.mp4`、`屏幕录制-web平台.mp4`、`项目仿真演示动画.mp4` | 用户新增的三个视频 | 见 3.6、6.3；均非代码/证据归档，属于展示材料 |

### 3.2 工程容器 DroneRescue

表 3-2  `ROOT\DroneRescue\` 的四个子目录

| 路径 | 作用 |
|---|---|
| `DroneRescue\` | **主仓库（git 根）**，main = `6c74309`；含产品源码、回归、证据与文档；本次新增的整体文档与 `docs/assets/overall-work/` 也在此（未提交，由 lead 统一处理） |
| `worktrees\` | 10 个 worktree：`integration`、`m2-v3`、`m2-v4`、`m2-v5`、`m2-v52`、`m4-console`、`m4-pad`、`model`、`model-services`、`ui-model`；是旧分组/功能开发阶段快照，不作为发布物。`m2-v52` 对应 `feature/m2-v52-final`（`8bf6755`，内容已进 main） |
| `workdoc-build\` | 旧整体工作文档的可复盘生成目录：`build_docx.py`、`build.pdf`、旧版资产、`toc-pages.json`；以及本次的 `materials-audit.md`、`cleanup-audit.md`、`extracted-materials\`、`build_overall.py`、新文档 PDF 复核件。**该目录不在版本控制内** |
| `releases\` | 发布归档：v0.1.0（18,226,646 B）、v0.2.0（19,996,618 B）、v0.3.0-local-models-pad（43,008,838 B，旧）的 ZIP；最新 `DroneRescue-v0.3.0-v5-console-ui.zip`（155,686,198 B，09:36，**已过期未重打**）；以及旧整体工作文档 docx（8,482,364 B，10:07）与 PDF（4,272,413 B，10:08）。**`releases\` 的 ZIP 与主库当前构建目录不是同一个东西** |

### 3.3 主库目录树

截至材料审计，主库 tracked 文件 588 个（其中 docs 367、ohos-client 129、scripts 60、public 15、server 11、根文件 6）。清理后 `scripts/tests` 仍有 e2e / m5 / v020-terminal-ai / v030-local-models 四组回归，不会变成空目录。下图为结构概要（省略了逐文件清单）：

```text
DroneRescue/                          # git 根：main @ 6c74309
├─ server/                            # M1 后端：Node.js + Express + ws
│  ├─ server.js  scheduler.js  state.js  protocol.js  aiAgent.js  mock_drones.js
│  └─ tests/                          # M1 自动化测试（27/27）
├─ public/                            # M2 指挥大屏：原生 HTML/CSS/JS + Three.js r160
│  ├─ index.html
│  └─ css/  js/  assets/              # v5.css、rescue3d.js 等
├─ ohos-client/                       # M4/M3 OpenHarmony 工程：ArkTS / ArkUI
│  ├─ AppScope/  build-profile.json5  hvigorfile.ts  README.md
│  └─ entry/src/main/
│     ├─ ets/pages/Index.ets          # 控制台主页面
│     ├─ ets/components/DemoFeed.ets  # 角色→视频/帧映射
│     ├─ ets/service/                 # RescueSocket、TaskSimulator、DistributedRelay
│     ├─ ets/common/                  # Protocol、NodeConfig、ConfigStore
│     ├─ ets/model/                   # vision、ai、airframe
│     └─ resources/rawfile/
│        ├─ console_media/            # 67 文件：5 视频 + 60 帧 + task_map + 遥测库
│        └─ demo_feed/                # 早期演示图传资源
├─ scripts/                           # M5 工具链
│  ├─ verify_e2e.js  deploy_5boards.ps1  setup_firewall.ps1  package_release.py
│  ├─ models/                         # A/B/C sidecar 源码与部署工具（14 文件）
│  └─ tests/                          # e2e / m5 / v020-terminal-ai / v030-local-models
├─ docs/
│  ├─ evidence/                       # 19 个证据目录（见 8.1）
│  ├─ verification/v0.2.0/            # v0.2.0 独立验收
│  ├─ assets/                         # 录屏/poster + 本次新增 overall-work/
│  ├─ protocol.md  test-checklist.md  demo-script.md  board-inventory.md
│  └─ M5-v0.3.0-集成与部署报告.md 等
├─ README.md  CHANGELOG.md  VERSION  VERSIONING.md
└─ .gitignore  .gitattributes
```

### 3.4 主库各目录职责

表 3-3  主库目录职责与规模

| 路径 | 职责 | 关键内容 / 规模（审计时） |
|---|---|---|
| `server/` | M1 指挥服务：Express + ws、状态/调度/护栏/报告、可选 AI 语义 | 11 个 tracked 文件；`server.js`、`scheduler.js`、`state.js`、`protocol.js`、`aiAgent.js`、`mock_drones.js` 与 `tests/` |
| `public/` | M2 大屏：V5 全屏 3D 航线专注、总览/旧 2D、任务指令、报告；本地资产、无 CDN | 15 个 tracked 文件：`index.html`、2 个 CSS、6 个 JS、3D 资产 4 个、SVG、地形图 |
| `ohos-client/` | M4 端侧应用 + M3 通信底座：ArkTS 28 个源文件（pages/components/service/common/model/entryability）、AppScope、资源与工程配置 | 129 个 tracked 文件；`console_media` 67 个资源（见 3.7）；另有 `demo_feed` 13 个早期演示资源 |
| `scripts/` | M5 工具链：E2E、部署、防火墙、打包、模型 sidecar、回归 | 60 个 tracked 文件：`tests` 42、`models` 14、顶层 4（`deploy_5boards.ps1`、`package_release.py`、`setup_firewall.ps1`、`verify_e2e.js`） |
| `docs/` | 协议、测试、演练、报告、验收、证据、截图与录屏 | 367 个 tracked 文件：`evidence` 341、`verification` 13、`assets` 4、顶层 9；证据 19 个目录 |
| 根文件 | `README.md`、`CHANGELOG.md`、`VERSION`、`VERSIONING.md`、`.gitignore`、`.gitattributes` | 6 个 tracked 文件；版本/发布/工作流说明 |

**未被 git 跟踪但真实存在的东西。** `ohos-client/entry/build/`（审计约 107 MB、217 个文件）是本地构建产物，含当前 signed/unsigned HAP；`ohos-client/.hvigor/`、`server/node_modules/`、`scripts/tests/e2e/node_modules/`、`ohos-client/local.properties` 均被 `.gitignore` 忽略、不进入 tracked clone。`package_release.py` 打包时会从 build 目录取 HAP 放入 `dist/`，所以**不要删 `entry/build` 中的 HAP**，否则无法本地打包；它们也不会构成“打包泄漏”。

### 3.5 docs/evidence 证据目录

`docs/evidence/` 共 19 个目录、341 个 tracked 文件，按交付线分为：集成/修复/v0.2、M2 大屏、M3、M4/模型/媒体/旧 UI、v0.3.0 首轮集成与模型、最终构建与部署（分组表见 2.13；逐目录索引见 8.1）。每个目录以自身 `README.md` 为入口；`docs/evidence/README.md` 是总入口，但**没有及时纳入 2026-12-24 的新目录**，所以本文件以实际目录和各自 README 为准。`docs/verification/v0.2.0/` 是独立的 v0.2.0 验收材料，不在 `docs/evidence/` 下。

### 3.6 用户新增材料包与源视频

表 3-4  主库之外的四大新增材料包与三个新视频

| 材料 | 规模 | 内容 / 用途 | 边界与注意 |
|---|---|---|---|
| `汇报-第四小组.zip` | 82,725,483 B / 35 项；解压 85,885,453 B | 单文件 14 页 3D 交互汇报 HTML（277,794 B，`?act=0..13`）、逐页讲解稿（16,982 B）、`videos/` 5 段演示 + 1 段 Gemini 生成视频、`images/` 12 张 + logo、6 个 GIF、5 个 SVG 图标、`three.min.js` | 展示/讲述参考，不是验收证据；讲解稿基线自称 `main @ f6c1bb6`，第 7 页 `Qwen3.5 / 本地路径规划` 与事实不符，第 5/12 页 15.6 MB / 155.7 MB / 12.83 MB 为旧数（见 6.4） |
| `前期模型探测-单机实验\` | 24,912,123 B / 6 个文件 | `V4单机实验(1).zip`（24,144,490 B / 383 项：30 张测试图 + 许可、312 条原始数据、证据、实验 APP `firebench` 源码、实验服务等）；V4 实验 PPTX（472,304 B，11 页）；V6 设计 MD（45,225 B）与 HTML（16,749 B）；2 张 V6 设计总表 PNG（1418×787、1386×766） | V4 是板 D 单机受控实验；V6 是设计稿（Qwen3.5-0.8B 未验证）；**目录中没有 V6 的 PPTX**（PPTX 是 V4 的）。V4 zip 内 `dsh_home_fire\sessions\...` 路径超 Windows MAX_PATH，整包解压可能 `WinError 206`，可按需单取文件，不是数据损坏 |
| `SimFire_实验总结_20261224.zip` | 103,090,288 B / 127 项；解压 104,484,302 B | `实验总结.md`（23,919 B）；`01_Blender合成场景/`（12 帧 PNG、相机/GT、点云/扫描、`results_rknn_yolov5s/`、`results_dino_raw/`、`results_dino_filtered/`）；`02_真实视频_DINO/`；`03_真实视频_YOLOv5s搜索_DINO火情/`；`原始输入/`；`scripts/` 16 个；`logs_关键运行记录/` 11 个；`manifest.sha256.txt` | 早期单板/双板实验包，不是最终五板业务；“search 用 DINO”是中间路线，最终 search=YOLO；`原始输入/` 的 search_feed 6,463,068 B、fire_feed 4,841,174 B 是 tag 时点的旧 01/02 素材，**不是**最终 `console_media` 的 6,459,668 / 4,864,396 B；SimFire 中 DINO 在 D 板，最终 scout 在 B 板 |
| `M2-成员2-PC指挥大屏与3D航线专注-交付包_V5.2.zip` | 114,264,469 B / 106 项 | 根 `SHA256SUMS.txt`（105 项）；V4/V4.1/V5/V5.1/V5.2 说明 md；`M2-开发与验证/`（mock、`smooth_demo.mjs`、tests、evidence[v2–v5]、`evidence-smooth/` 6 图 + JSON）；`public/` 14 个最终前端文件；内嵌 `DroneRescue-3D场景输入包_v1.zip`（18,559,724 B） | public 与 evidence 已通过 `8bf6755`/`7cf9f42` 进入 main；V5.2 是隔离 mock 的 45 s 演示生成器，不是真机/真实 M1 验收（见 6.2） |
| `屏幕录制 UI.mp4` | 46,239,733 B / 22.33 s | 2556×1522（DAR 1278:761）、30 fps、H.264 Main yuv420p、AAC LC stereo 48 kHz 192 kb/s；PC「DroneRescue · 五机统一投屏」五宫格（drone_01…05），右上「已连接 5/5」，10/20 s 的 A/B/C 格为模型页，叠加 PC 终端解码 FPS 日志 | PC 投屏工具回显的五机界面录屏，**不是板端 HDMI 直采、不是实拍**；无版本号/HAP 哈希 overlay，不能单独证明各板 HAP 哈希；含 FPS/解码统计文字（见 6.3 图 6-4） |
| `屏幕录制-web平台.mp4` | 65,533,537 B / 35.50 s | 2556×1348（DAR 639:337）、30 fps、H.264 Main yuv420p、AAC LC stereo 48 kHz 192 kb/s；1/8/16/24/32 s：Bento 待命→任务中→全屏 3D 航线专注→三标记（约 60%）→回 Bento 未完成 | V5.2 `smooth_demo` 的隔离 mock 浏览器录屏：任务号 `m_1798082623808_4` 带 `_4`（smooth_demo serial 模式，真实 scheduler 为 `m_${now}` 无后缀），右上有 `SIMULATION 合成地形·仿真遥测`；**35.5 s 只到 45 s 演示约 60%**，不是真实 M1/五板，也不是完整闭环；画面时钟不是救援用时（见 6.3 图 6-5） |
| `项目仿真演示动画.mp4` | 55,551,021 B / 46.00 s | 1920×1080、30 fps、H.264 High yuv420p/bt709、AAC LC stereo 48 kHz 257 kb/s；片头、集群起飞（T+00:08:00）、火情侦察（16 s）、人员搜救（24 s）、物资投送（32 s）、结尾「五机协同·闭环完成」；全片角标 `SIMULATION · 仿真演示` | 纯 3D 艺术化仿真；片尾明示“地形/天气为合成数据 · 非真机实录、非实际投放”“固定翼机种标识与投放画面仅用于演示”“隔离仿真后端与合成环境驱动……不代表真实大模型调用或五机真机验收”。仅可作封面/引子/展示（见 6.3 图 6-6） |

**源视频的位置。** 顶层 `01.mp4`…`05.mp4` 是当前角色显示素材的原始上传版（30 fps；01/02 1080p、03–05 720p），不是板上直接播放的文件；嵌入 HAP 的 `console_media\*_feed.mp4` 经过重编码，更小。逐路对应与验证值见 3.7。

### 3.7 HAP 内 console_media 与遥测资产

`ohos-client/entry/src/main/resources/rawfile/console_media/` 共 **67 个文件、31,169,149 B**：5 路视频、60 张采样帧、1 张任务地图、1 个遥测库。5 路视频全部为 H.264 Constrained Baseline / yuv420p / 30 fps / 无音轨（`ffmpeg -i` 只见 Stream #0:0 视频流）。

表 3-5  五路源视频 → HAP 内重编码视频

| 源文件（ROOT） | 角色 / HAP 内文件 | 原始字节 → HAP 内字节 | HAP 内时长 | HAP 内分辨率 |
|---|---|---|---|---|
| `01.mp4` | search / `search_feed.mp4` | 15,922,539 → 6,459,668 | 19.90 s | 1920×1080 |
| `02.mp4` | scout / `fire_feed.mp4` | 13,956,002 → 4,864,396 | 14.87 s | 1920×1080 |
| `03.mp4` | transport / `transport_feed.mp4` | 3,682,954 → 4,079,283 | 17.50 s | 1280×720 |
| `04.mp4` | relay / `relay_feed.mp4` | 5,865,312 → 3,647,082 | 30.00 s | 1280×720 |
| `05.mp4` | coordinate / `coordinate_feed.mp4` | 8,045,314 → 7,873,537 | 40.00 s | 1280×720 |
| 合计 | — | — | — | 5 路视频合计 **26,923,966 B** |

**其余资产。** 5 个角色 × 12 张 = **60 张 640×360 JPEG**（`<role>_000..011.jpg`），合计 **4,127,490 B**；`task_map.jpg` **99,486 B**；`telemetry_bank.json` **18,207 B**。四项相加：26,923,966 + 4,227,490（帧 + 地图）+ 18,207 = **31,169,149 B**。此外 `rawfile/demo_feed/` 还有早期演示资源（`demo_feed.mp4` + `frame_000..011.jpg`），不在这 67 个文件之内。

**角色映射与视觉边界。** `DemoFeed.ets` 按 `role` 映射：search→`search_feed.mp4`/`search_000..011.jpg`，scout→`fire_feed.mp4`/`fire_000..011.jpg`，transport→`transport_feed.mp4`/`transport_000..011.jpg`，relay→`relay_feed.mp4`/`relay_000..011.jpg`，coordinate→`coordinate_feed.mp4`/`coordinate_000..011.jpg`，其他/未知角色回退 search。**只有 01/02 进入每 4 s 的视觉自动轮询**；03–05 的帧只用于视频失败回退/显示，不调用视觉。`telemetry_bank.json` 为 `profiles: [{role, samples:[...]}]`，5 个角色 × 24 个样本 = **120 条**，字段为 `alt/speed/heading/lat/lon`；`Index.ets` 每 1,000 ms 取下一帧循环，显示文本优先读库，无样本时才退回旧的进度派生；注释明确“任务状态与协议坐标保持独立、不被改写”。这不是真实传感器/飞控遥测，也不是从协议状态派生。

### 3.8 本文档新增的图片资产

本文档在 `docs/assets/overall-work/` 新增 **19 张图**（约 9.9 MB），Markdown 以相对路径引用，DOCX 实际嵌入同一批文件：

- **15 张来自 `workdoc-build/extracted-materials/`（m01–m15）**：用户新增材料/既有证据的复制或按原视频抽帧，来源与限制见 8.2。
- **2 张旧证据拼图**：`five_boards_main.jpg`（A–E 五板主屏 09:24，1920×880）与 `m4_model_grid.jpg`（A/B/C 模型卡 09:24，2560×1680）——正文标为图 4-2、图 4-5，并注明是 09:24 的 15,637,934 B HAP 时点，其后 03–05 视频/遥测已变化。
- **2 张沿用的技术示意图**：`diagram_dataflow.png`（端—边—中心数据流，图 4-4）与 `diagram_operation_flow.png`（操作六步路径，图 5-1）。示意图的消息名、端口与操作名与最终版本一致；图中不含被推翻的遥测口径。

图号与文件的完整对应见 8.2；图片以外，仓库根目录下新增同名 `.md` 与 `.docx` 两份交付文档，`workdoc-build/build_overall.py` 为可复现生成脚本。

## 第 4 章 系统架构与数据流

本章给出“系统由什么构成、消息怎样走、哪些是协议事实、哪些只是显示或模型旁路”。详细实验与验收见第 2 章与第 7 章；本章的架构与操作口径沿用旧总文档中仍准确的部分，并按材料审计更新版本、遥测与 V5.2 口径。

### 4.1 分层架构与模块职责

系统采用“PC 指挥中心 + 五台 OpenHarmony 端侧终端 + 本机模型 sidecar”的三层协作：PC 上的 M1 是唯一的状态和调度中心，M2 通过 WebSocket 订阅它；五块板通过 M3 的通信底座注册、上报、接收命令；A/B/C 模型只在板内 loopback 运行，作为只读观测或顾问旁路接入。技术路线优先保证**状态单一真源、协议统一、模型隔离、离线可跑**。

表 4-1  五层技术架构与模块职责

| 层次 | 模块 / 位置 | 关键技术 | 职责 |
|---|---|---|---|
| 指挥展示层 | M2 · `public/` | HTML / CSS / 原生 JS · Three.js r160 · WebGL2 | V5 全屏 3D 航线专注、总览面板、任务指令、报告、复位；本地资产、无 CDN；V5.2 为演示生成器 |
| 指挥服务层 | M1 · `server/` | Node.js ≥18 · Express · ws · JSON | 节点注册/状态缓存/规则调度/安全护栏/报告生成；默认使用规则引擎 |
| 边缘接入与运行时 | M3/M4 · `ohos-client/` | ArkTS / ArkUI / OpenHarmony 6.1.0.35 API 23 | RescueSocket 连接/重连；ConfigStore 配置；TaskSimulator 状态机；Media/UI/模型卡 |
| 端侧模型层 | A/B/C 板 localhost sidecar | YOLOv5s RKNN · GroundingDINO-tiny-360p · Qwen3-0.6B-Q8_0 CPU | A/B 视觉只读候选；C 文本顾问；健康检查与耗时观测；不写任务事实 |
| 资产与证据层 | rawfile · `docs/evidence` · `scripts` | 本地图片/视频/帧 · JSON 事实 · SHA-256 | 角色显示视频、640×360 采样帧、任务地图缩略图、预存遥测展示库；部署证据与回滚线索 |

![图 4-1  三层协同架构：L1 PC 指挥大屏、L2 节点调度中心、L3 五台 RoboPi（14 页汇报 HTML 第 4 页渲染截图，仅作架构示意，不是测量结果；汇报包基线早于最终 main）](docs/assets/overall-work/fig-4-1-architecture-3tier.png)

**读图与边界。** 图 4-1 来自 `汇报-第四小组.zip` 第 4 页（`?act=3`）的渲染截图，是展示用的结构图而非实测结果；图中的小字（15 类协议、6 s 断线、3 s 超时、01→03 Want 等）是设计口径，具体以 4.4 和 M3 证据为准。

### 4.2 五机角色与端侧模型

表 4-2  五个角色、任务区域与端侧模型（v0.3.0）

| 节点 / 板 | 角色 | 任务与区域 | 端侧模型 | 本机服务 |
|---|---|---|---|---|
| UAV-01 / A | search 人员搜索 | A 区搜救；发现人员后触发物资投送 | YOLOv5s RKNN，仅 person | `127.0.0.1:19091` `/health` · `/detect` |
| UAV-02 / B | scout 火情侦察 | C 区火情侦察与危险半径 | GroundingDINO-tiny-360p：fire / smoke / person | `127.0.0.1:8083` `/health` · `/detect` |
| UAV-03 / C | transport 物资运输 | 按人员位置执行投送 | Qwen3-0.6B-Q8_0 文本顾问 | `127.0.0.1:19092` `/health` · `/api/ask` |
| UAV-04 / D | relay 通信中继 | B 区通信中继 | 无模型 | — |
| UAV-05 / E | coordinate 综合协调 | 基地协同巡航与全队态势汇总 | 无模型 | — |

五块板运行同一 HAP、同一 versionName 0.3.0 / versionCode 1000002，通过本地配置区分 `nodeId` 与 `role`。图 4-2 是 09:24 的 A–E 五板主屏拼图，图 4-3 是同一时点的 B 板控制台细节（09:22 截图）：它们展示“同一 HAP + 不同角色显示”的真实界面，但都属于 15,637,934 B HAP 时点——其后 03–05 有了各自 720p 专属视频，遥测显示改读预存库，所以图上的视频与读数不是 11:34 后 main 的最终显示状态。

![图 4-2  A–E 五板主屏（09:24 的 15,637,934 B HAP 真机截图；其后 c9a8002 给 03–05 加专属 720p 视频、b193432 将遥测改为预存库，本图不是 11:34 后最终显示状态）](docs/assets/overall-work/fig-4-2-five-boards-0924.jpg)

![图 4-3  M4 新控制台 · B / 02 scout 任务执行中 90%（2026-12-24 09:22，09:24 的 15,637,934 B HAP 时点；该读数早于 b193432 遥测库，之后高度/速度/航向/经纬度由预存样本每秒循环）](docs/assets/overall-work/fig-4-3-m4-final-B-console.jpeg)

**读图。** 图 4-2 中五板同报 0.3.0 / 1000002、5/5 online；A–E 的角色、任务区、视频与模型卡按角色不同。图 4-3 中 B 板左列遥测为 09:22 冷启动修复验证值（高度 114 m、速度 12.1 m/s、航向 77°、进度 90%），右列是任务区域地图缩略图与固定航迹动画；底部四键只有本地显示意义（见 5.6）。两份图只能证明 09:24 的界面与时点状态，不能证明 11:34 后的遥测读数或 V5.2 live 性能。

### 4.3 数据流总图

主线通信只有一条：设备与浏览器都连接 M1 的 8080 WebSocket；所有业务消息是 JSON。浏览器只负责展示与发起 trigger/reset；设备只负责注册、状态上报、执行命令和上报事件；M1 负责状态一致性与规则。A/B/C 的模型调用全部走板内 loopback，不进入主链路。

![图 4-4  端—边—中心数据传输总图（技术示意图：JSON over WebSocket /ws；HTTP 降级；本机模型 loopback；消息名、端口与模型口径取自最终仓库）](docs/assets/overall-work/fig-4-4-dataflow.png)

**读图。** 上方 PC 内是 M2 ↔ M1 的浏览器/后端链路；中间 LAN 是设备与 M1 的双向 JSON 链路（`register`、`status`、`command`、`reset`、事件与 `task_result`）；下方五板内是 App 运行时，A/B/C 底部是本机模型 sidecar（紫色为 loopback），D/E 无模型。图下注明 M3 侧向能力（RescueSocket、ConfigStore、DistributedRelay/Want）。这是一张示意图，不是测量图；状态事实以 M1 的 `snapshot`/`node_update` 与最终快照为准。

### 4.4 协议消息与一次任务的时序

表 4-3  主数据链路消息类型（与旧总文档一致，v0.3.0 未改协议）

| 方向 | type | 作用 / 关键字段 |
|---|---|---|
| 设备 → M1 | `register` | 注册：nodeId、role、displayName、deviceName；M1 回复 registered |
| M1 → 设备 | `registered` | 注册确认；之后 WS 绑定该 nodeId，只接受该节点的状态与事件 |
| 设备 → M1 | `status` | 1.5 s 周期状态：missionId、status、battery、progress、position、taskName 等 |
| M1 → 设备 | `command` | 任务下发：missionId、taskId、action、zone、targetPosition；含安全护栏检查 |
| M1 → 设备 | `reset` | 复位到基地/待命；不关闭连接 |
| 设备 → M1 | `person_found` / `fire_detected` / `relay_ready` | 任务事件：人员、火情、通信中继；更新标记与日志并触发后续调度 |
| 设备 → M1 | `task_result` | 任务结果：taskId、result、message；计入报告 |
| M1 → 05 | `fleet_summary` | 全队摘要（约每 2 s 或状态变化）；05 综合协调角色使用 |
| 浏览器 → M1 | `dashboard_register` | 订阅指挥大屏状态 |
| M1 → 浏览器 | `snapshot` / `node_update` / `event_log` | 初始全量快照、节点更新、事件日志 |
| 浏览器 → M1 | `trigger_disaster` / `reset_demo` / `manual_step` | 触发任务、复位、演示手动步进 |

所有消息共用同一 JSON 约定，字段名大小写一致。通信层允许 HTTP 降级：`POST /api/node/heartbeat`（status）与 `POST /api/node/event`（事件）使用同一批消息；服务端健康检查为 `GET /api/health`。

**一次任务的时序（正常流程）：**

1. **注册**：五板 App 启动后按本地配置连接 `ws://10.77.0.10:8080/ws`，发 `register`；M1 回 `registered` 并开始广播。
2. **订阅**：M2 打开页面发 `dashboard_register`，立即得到 `snapshot`（nodes / markers / report / logs）；此后收到 `node_update`、`event_log`。
3. **触发**：操作员输入场景并点击「下发协同救援指令」，浏览器发 `trigger_disaster`；M1 创建 mission，经规则/护栏后向 UAV-01、02、04、05 下发 `command`；UAV-03 待命。
4. **火情与中继**：B 上报 `fire_detected` → M1 在 C 区记录火情/危险半径；D 上报 `relay_ready` → B 区中继上线；两者更新 M2 标记。
5. **发现人员**：A 上报 `person_found`；M1 写人员标记与事件日志，并向 UAV-03 下发 `deliver`，目标位置为人员点（30,45）。
6. **执行与完成**：五板持续用 `status` 更新进度/电量/协议位置；各节点上报 `task_result`。
7. **报告**：五机全部完成后生成「救援评估报告」，M2 自动弹出；报告含关键节点时间线、五机任务与工作量表、协同耗时。
8. **复位**：操作员「收起报告」→「重置演示」→ M2 发 `reset_demo`；M1 下发 `reset` 并清空标记/任务，五板回到基地待命，`mission_idle`，5/5 online。

> **注意口径**：这里的 `status`/`position` 是协议状态与任务网格坐标（如 x/y 在 [0,100]），用于调度与地图标记；M4 顶栏显示的高度/速度/航向/经纬度是 `telemetry_bank.json` 的展示样本（见 4.7），两者相互独立。`status` 中的进度、电量、任务状态仍是任务事实来源。

### 4.5 断线、重连与降级

- **心跳与在线**：设备每 1.5 s 发一次 `status`，M1 超过 6 s 未收到判离线；`onlineCount` 与 `snapshot.nodes` 是上线口径。
- **断线重连**：设备断线后自动重连并重新 `register`；浏览器断线后重新订阅 `snapshot`；服务端丢弃旧连接迟到消息。M3 独立验收实测：服务端掐断/停服后约 2.5 s 重连重注册。
- **传输降级**：默认 WebSocket；不可用时 HTTP 心跳/事件路径保持业务；两者共用同一 JSON 协议与状态机。HTTP 降级在约 16.56 s 连续故障窗口内每 1.5 s 重试，恢复只通知一次 true、缓存状态续发；HTTP 事件上行是 fire-and-forget（P2-3 保留，失败不缓存/不补发）。
- **浏览器触发与恢复**：`reset_demo` 只清任务和标记，不关闭设备连接；复位后应核对 `missionId=mission_idle`、`disasterActive=false`、5/5 online。

### 4.6 端侧模型只读闭环

A/B 两板按 4 s 轮询 12 张 640×360 采样帧：App 读取 `console_media` 中角色对应帧并转 base64 → `simulator.submitVisionFrame` → `VisionClient` → 本机 sidecar 的 `/detect` → `VisionObservation` 只读展示。C 板的 Qwen 只接 03 transport：`RoleAdvisor` 上下文 → `LocalAdvisorBootstrap` / `QwenLocalModelBackend` → `127.0.0.1:19092/api/ask`；2500 ms 内返回结构化建议，超时/失败由确定性规则兜底。D/E 不加载、不请求任何模型；03–05 的视频/帧不参与视觉。

**为什么这样分区：** 模型推理占用 CPU/NPU 且可能超时，与任务状态机解耦可以避免模型卡顿影响调度；本机 loopback 也避免把模型服务暴露到局域网。视觉候选和 Qwen 建议都不写任务事件/结果，因此模型输出再逼真也不会改变 `person_found`、`task_result` 或调度决策。Qwen 实测的短问答约 5.3–5.9 s，完整 transport 顾问服务端约 102.79 s、峰值 RSS ≈1.74 GB，所以 2500 ms 在完整顾问上必然超时并显示规则兜底（见 E10）。

![图 4-5  端侧模型卡 A YOLO / B DINO / C Qwen（09:24 的 15,637,934 B HAP 真机截图；C 为 Qwen3-0.6B-Q8_0，D/E 不加载模型；其后 03–05 视频与遥测库已更新，本图是该时点的布局与只读口径证据）](docs/assets/overall-work/fig-4-5-model-cards-0924.jpg)

**读图。** A/B 卡展示视觉只读观测（标签、分数、框、耗时）以及“持续识别 ON · 每 4 s”与手动自检；C 卡展示 Qwen3-0.6B 文本顾问（仅 03 transport）；右下说明 D/E 不加载模型。模型结果不写 `person_found`/`fire_detected`/`task_result`。图 4-5 仍是 09:24 的布局与模型口径证据，不是 33 MB 级 HAP 的截图。

### 4.7 端侧媒体与遥测口径

b193432 之后，M4 的高度/速度/航向/经纬度显示改为读取 `telemetry_bank.json` 的预存样本：5 个角色 × 24 个样本、120 条、每条 `alt/speed/heading/lat/lon`，载入后每 1,000 ms 取下一帧循环。例如 search 的 alt 106.0–118.0 m、speed 10.1–11.5 m/s；scout 的 alt 160.1–175.9 m。样本只驱动显示文本；协议状态与坐标不被改写，任务状态机也不读它。旧文档的“协议状态派生”已过时，不能再写。

表 4-4  M4 显示项的数据来源与口径

| 显示项 | 来源（b193432 之后） | 是否真实传感器 / 协议事实 |
|---|---|---|
| 高度、速度、航向、经纬度 | `telemetry_bank.json` 的对应角色样本，每 1 s 循环 | 否；预存展示样本，不是真实飞控/GNSS/传感器读数，也不是协议状态派生 |
| 电量、进度、任务状态、节点在线 | M1 的 `snapshot` / `node_update`、设备 `status` | 是协议状态；用于调度、报告与上线判断 |
| 火情/人员/中继标记、事件、报告 | 设备上报的 `fire_detected` / `person_found` / `relay_ready`、`task_result` | 是任务事实；模型候选不写入 |
| 风速、温度、预计时间 | 固定结构值 | 否；待接真实接口的结构值 |
| 视频画面 | `console_media/<role>_feed.mp4`（01/02 为 1080p，03–05 为 720p） | 否；角色展示素材，不是真实相机/实时图传 |
| A/B 模型候选、C 文本顾问 | 板内 sidecar 的 `/detect`、`/api/ask` | 否；只读观测/顾问，不构成任务事实 |

**媒体边界。** 主屏播放的是角色显示视频；A/B 模型轮询的是 640×360 采样帧；03–05 的 12 帧只用于视频失败回退/显示。主屏右侧地图是 V5 地形合成缩略图，固定航迹为演示动画；任务点位/全队态势仍来自协议状态。源视频、输出文件 SHA-256、帧清单保存在 `docs/evidence/2026-12-23-v030-console-media/`（该目录是 01/02 时点，后续 03–05 与遥测库的变化没有新的独立证据目录，只在代码提交中）。

### 4.8 安全护栏与数据边界

- **调度护栏**：目标节点必须在线；电量不得低于 25%；目标坐标 x/y 必须在 [0,100]；同一 mission 轮次内 drone_03 投送任务只派一次。
- **AI 只做语义辅助**：可选 LLM/AI 协同规划只做语义解析与任务理由说明，所有命令同样经过护栏；无 Key 时规则引擎可独立完成。
- **模型只读**：A/B 视觉只写 `visionObservation`，C 的 Qwen 只写 `advisor` 展示；不改 `person_found`、`fire_detected`、`relay_ready`、`task_result`。
- **数据边界**：项目不接真实飞控/GNSS/相机；高度/速度/航向/经纬度是预存展示样本，风速/温度/预计时间是结构值；任务坐标/进度/电量/事件来自协议状态。后续接入真实遥测时替换对应数据源，不改协议和调度结构。
- **无外网依赖**：地图、Three.js、视频/帧、字体全部本地资产；命令与状态只在局域网和本机 loopback；API Key、签名材料不上传、不入库。

## 第 5 章 平台操作与管理

本章是值班手册：从 PC 启动、五板接入、角色配置、任务发布、过程监控、端侧模型查看，到报告与复位。操作口径沿用旧总文档中仍被最终代码验证的部分，并按审计校正了“最终 HAP”（不存在统一件）与遥测/媒体口径。下面的真实界面与操作步骤在 09:24 的 V5 + 新控制台 live 上验证；当前 main 虽含 V5.2，但 V5.2 合入后**没有**再跑真实 8080 的 live 操作，因此不要把 V5.2 mock 当作操作验收。

### 5.1 运行环境与上线判据

表 5-1  平台运行环境与网络配置

| 项目 | 当前配置（v0.3.0） |
|---|---|
| PC 与浏览器 | Windows PC · Node.js ≥18 · 浏览器需支持 WebGL2（Chrome/Chromium） |
| PC 网络 | 以太网静态地址 10.77.0.10/24；WLAN 地址不作为板端指挥中心地址 |
| 板端硬件 | 5 × SysLong RoboPi V1（RK3588，8GB）· OpenHarmony 6.1.0.35 / API 23 |
| 板端应用 | 同一工程与包名 `com.ache.aeromesh` · versionName 0.3.0 · versionCode 1000002 · 1280×800 横屏；**收尾时没有统一的最终 HAP，逐板哈希见 1.4** |
| 通信 | `ws://10.77.0.10:8080/ws`（默认 WebSocket）· HTTP 降级可用 · 监听 `:8080` |
| 上线口径 | M1 `/api/health`：`onlineCount=5`、`onlineNodes=drone_01..drone_05`；markers/report 由任务轮次产生 |

**运行前准备：**

1. **网络与地址**：PC 与五板处于同一子网；PC 以太网固定为 10.77.0.10/24，板端依次为 10.77.0.11–15。
2. **命令通道**：hdc 只用于安装与启动，不作为在线证据；审计时点 `hdc list targets` 为空，实际值班时以操作时查询为准。
3. **M1 后端**：`server` 目录执行 `npm ci`、`npm start`，确认 `http://127.0.0.1:8080/api/health` 返回 200。
4. **端侧模型**：A YOLO、B DINO、C Qwen sidecar 启动；A/B/C 的 `/health` 返回 ready；D/E 不加载模型；sidecar 无开机自启。
5. **界面口径**：M2 首页显示 5/5 在线；M4 进入 1280×800 横屏控制台，右上角「配置」可查看本机角色。

> **取证提示**：审计时 M1 server 未运行、hdc 无 targets；上述是操作步骤，不代表“此刻已在线”。最后有仓库记录的 5/5 online 是 09:24（15,637,934 B HAP）。

### 5.2 启动 M1 与确认 5/5 在线

先在 PC 上启动 M1 后端。一个可直接照抄的最小启动序列如下：

```powershell
cd DroneRescue\server
npm ci
npm start
# 浏览器打开：http://127.0.0.1:8080/
# 健康检查：http://127.0.0.1:8080/api/health
# 期望：onlineCount=5 · onlineNodes=drone_01..drone_05 · missionId=mission_idle
```

需要重新装机或确认版本时，在 PC 终端对每个 hdc 目标执行安装与启动（重复五次，IP 依次替换）。截至收尾，**当前 main 的本地构建产物**在 `ohos-client\entry\build\default\outputs\default\entry-default-signed.hap`（33,381,075 B / `60DA81AB…E3A8`）；它没有在收尾时被统一装齐五板。

```powershell
hdc list targets
# 期望（操作时）：10.77.0.11:8710 ... 10.77.0.15:8710
$hap = 'ohos-client\entry\build\default\outputs\default\entry-default-signed.hap'
hdc -t 10.77.0.11:8710 install -r $hap
hdc -t 10.77.0.11:8710 shell "aa start -a EntryAbility -b com.ache.aeromesh"
hdc -t 10.77.0.11:8710 shell "bm dump -n com.ache.aeromesh | grep -E 'versionName|versionCode'"
# 期望 versionName 0.3.0 / versionCode 1000002
```

上线判定只看 M1 的节点快照与 `/api/health`：**5/5 online** 表示五个节点都已注册且心跳新鲜；仅 hdc target 可见或仅 M4 显示在线，都不能替代指挥中心的口径。若个别节点未出现，优先核对 M4 的「配置」地址、本机 WS/HTTP 模式和五板是否在同一子网。

> **上线三看** 看 PC `/api/health` 的 onlineCount；看 M2 右上/机队栏的 5/5；看 A–E 五个节点号与板卡标签一一对应。三者一致后，才开始下发任务。

### 5.3 节点配置与角色管理

每块板在本地保存自己的 `nodeId`、`role`、`displayName`、`deviceName`、`serverHost` 与 `transportMode`。在 M4 任意页面点击右上角「配置」，打开“节点配置”抽屉：选择节点角色预设、填写指挥中心地址、选择 WebSocket（默认）或 HTTP 降级，点击「保存并重连」后即持久化并重新注册。

表 5-2  M4 节点配置项与取值

| 配置项 | 最终版取值 / 操作要点 |
|---|---|
| 节点角色预设 | drone_01 search＝人员搜索；drone_02 scout＝火情侦察；drone_03 transport＝物资运输；drone_04 relay＝通信中继；drone_05 coordinate＝综合协调 |
| 节点 ID / 角色 | A→drone_01/search；B→drone_02/scout；C→drone_03/transport；D→drone_04/relay；E→drone_05/coordinate |
| 指挥中心地址 | 10.77.0.10:8080（是 host:port，不是裸 IP；不要填 PC 的 WLAN 地址） |
| 传输方式 | WebSocket（默认）或 HTTP 降级；两者使用同一套 JSON 业务消息 |
| 保存并重连 | 保存当前配置并重新建立连接；回到 M2 再核对 5/5 与本机角色显示 |
| 发现 / 绑定设备 | 系统状态页 →「发现 / 绑定设备」抽屉；用于 M3 的救援卡直推，不影响主任务链路 |

角色配置必须与板卡编号一致。改错角色或两台板使用同一角色，会让任务下发与状态归属错位。若只是改指挥中心地址，同样保存并重连后观察 M2 是否仍保持 5/5；「HTTP 降级」用于 WebSocket 不可用时保持业务。

### 5.4 发布任务与过程监控

在 M2 的 V5 全屏 3D 航线专注界面中，右上角「任务指令」是任务入口。进入“任务指挥台”后，确认场景描述（默认示例：“山区 C 区突发森林火灾，A 区疑似有徒步人员失联，B 区信号中断。”），点击「下发协同救援指令」。当前部署未配置外网 LLM 时，AI 协同规划关闭或规则解析均不阻塞：M1 使用确定性规则引擎生成五机方案，通过安全护栏后逐条下发 `command`。

表 5-3  M2 V5 任务发布与过程监控步骤

| 阶段 | 操作 | 观察 / 判定 |
|---|---|---|
| 进入大屏 | 打开 `http://127.0.0.1:8080/`；默认全屏 3D 航线专注 | 右上 5/5 在线；五机与当前位置；任务待命 |
| 输入与下发 | 「任务指令」→ 场景描述 →「下发协同救援指令」 | 出现 missionId；底部阶段条从“待命”进入“起飞升空” |
| 监控主屏 | 看简报/协同进度、阶段条、右栏机队实时航线、关键告警 | A/B/D/E 起飞；进度、电量、AGL、航线更新 |
| 事件推进 | 等待自动事件或按演示脚本 | B 火情 → C 区危险半径/火情标记；D → B 区中继；A → 发现 1 人 |
| 自动投送 | M1 收到 `person_found` 后自动向 drone_03 派发 `deliver` | UAV-03 从待命转执行；目标为发现点 (30,45) |
| 过程视图 | 需要完整信息时点「总览面板」；返回点「返回航线专注」 | 总览七面板/3D 不丢状态；返回仍保持 markers 与进度 |
| 收尾 | 五机完成后打开报告；「收起报告」→ 顶部「重置演示」 | 5 机 completed / 100%；报告生成；reset 后 5/5 idle |

任务过程中，**任务状态、进度、标记与事件**由 M1 的 `snapshot` / `node_update` 驱动，主屏不需要手动刷新；**M4 顶栏的高度/速度/航向/经纬度**自 b193432 起来自预存遥测库（见 4.7），不是协议状态。需要看局部时可用「全景」「跟随」与「＋/－」控制 3D 视角；需要看单机遥测时，在右侧机队栏点选任一 UAV，展开该机任务、电量、链路、航迹信息（其中顶栏遥测读数为展示样本）。

### 5.5 端侧模型日常管理

模型不是平台的“主控”：A/B 视觉模型是只读观测，C 的 Qwen 是只读顾问。日常只需要在 M4 的「系统状态」页查看模型卡，在模型进程未启动时把 sidecar 拉起来；不要改任务事件或结果。

表 5-4  端侧模型分工与日常操作

| 角色 | 模型 / 输入 | 本机服务与操作 | 结果进入 |
|---|---|---|---|
| 01 search / A | YOLOv5s RKNN（仅 person）；12 张 640×360 采样帧 `search_000..011.jpg` | `127.0.0.1:19091`；`用采集帧执行 YOLO 自检`；`持续识别 ON · 每 4s` | VisionObservation / 系统模型卡 |
| 02 scout / B | GroundingDINO-tiny-360p（fire / smoke / person）；12 张 `fire_000..011.jpg` | `127.0.0.1:8083`；`用采集帧执行 DINO 自检`；`持续识别 ON · 每 4s` | VisionObservation / 系统模型卡 |
| 03 transport / C | Qwen3-0.6B-Q8_0；RoleAdvisor 上下文与 2500 ms 超时 | `127.0.0.1:19092`；AI 辅助研判/顾问面板；超时 → 规则兜底 | AdvisorDisplayState / AI 辅助研判 |
| 04 / 05 | 不加载模型 | 无 sidecar；角色只做中继 / 协调；03–05 的帧不调用视觉 | — |

模型 sidecar 是独立进程，**没有开机自启**。板子重新上电后，进入对应板执行 `scripts/models/board/` 下的启动脚本（yolo / dino / qwen 的 `*_start.sh`），或从已部署的 `/data/local/tmp/dr-models/` 目录启动；A/B/C 的 `/health` 返回 ready 即可。APP 持续识别默认 ON、每 4 s 轮询；可以在模型卡切换 ON/OFF，也可以点手动自检看当前采集帧的候选、分数和耗时。03–05 只有视频/回退帧，不进入自动视觉；C 的 Qwen 只接 03 transport，Qwen 超时/失败时显示规则兜底（不是模型输出）。

> **模型使用边界** 视觉候选只写 `visionObservation`；Qwen 建议只写 `advisor` 展示。它们都不写 `person_found`、`fire_detected`、`relay_ready`、`task_result`，也不会自动下发命令。

### 5.6 报告、复位与值守要点

五机全部完成后，M2 会自动弹出「DroneRescue 救援评估报告」。报告包含本轮场景与五机协同概况、关键节点时间线、五机任务与工作量表、协同耗时和完成率。操作员确认报告后点「收起报告」，再点顶部「重置演示」，看到 5/5 online 且回到 `mission_idle` / 0% 待命状态，本轮值班才算结束。

表 5-5  底部四键的最终行为与值守边界

| 底部按钮 | 最终版实际行为 | 值班提示 |
|---|---|---|
| 暂停任务 | 只切换本地显示：按钮变“继续任务”，视频角标改为“已暂停显示”，弹 Toast；不改任务状态 | 不是任务暂停/恢复指令；再点一次恢复显示 |
| 返航 | 当前无后端返航命令通道：显示中性 Toast，不改任务状态 | 如需重新开始，用顶部“重置演示” |
| 紧急上报 | 01 search：走现有救援卡直推（需已绑定且进度 ≥60%）；其他角色打开任务信息页并提示 | 不新建火情/人员事件；事件仍由任务/角色状态机产生 |
| 任务完成 | 任务完成由任务结果上报确认；本地只做中性提示 | 不要用此键代替报告/复位 |

- **每轮结束都复位**：核对 `/api/health` 的 `missionId=mission_idle`、`disasterActive=false`、`onlineCount=5`。
- **系统状态页**：保存设备配置、发现/绑定、单机本地自测、AI 辅助研判、模型卡和完整日志；主屏下方“最新动态”只展示最近几条。
- **跨设备救援卡**：M3 的 DistributedRelay / Want 为侧向能力；主任务链路不依赖它。发现/绑定结果与当前状态以系统状态页为准。

### 5.7 运行检查表

表 5-6  平台运行检查表

| # | 检查项 | 通过判据 |
|---|---|---|
| 1 | M1 后端与网页 | `http://127.0.0.1:8080/` 正常；`/api/health` 200 |
| 2 | 五板版本 | 逐板记录实际 HAP 哈希与 `versionName=0.3.0 / versionCode=1000002`；注意收尾时未再统一装齐五板（1.4） |
| 3 | 角色映射 | A–E 分别 search/scout/transport/relay/coordinate；M4 顶栏角色名正确 |
| 4 | 在线与网络 | M2 5/5 online；地址 10.77.0.10:8080；WS 正常（或 HTTP 降级保持业务） |
| 5 | 模型服务 | A/B/C 的 19091/8083/19092 health ready；D/E 无模型；sidecar 无自启已确认 |
| 6 | 任务闭环 | 一轮 mission：五机 completed 100%；报告生成；状态与标记一致 |
| 7 | 复位 | 重置演示后 `mission_idle` 且 5/5 online；五机回待命、进度 0% |
| 8 | 显示口径 | 知道高度/速度/航向/经纬度是预存展示样本；不把遥测或模型候选当任务事实 |

> **交接先记住三件事** 先核对版本与 5/5 online，再执行操作；每轮结束“收起报告 → 重置演示”并确认 mission_idle；模型 sidecar 无开机自启，板卡重启后要重新启动。

![图 5-1  平台操作六步路径：启动 M1 → 五板接入 → 配置角色与模型 → 发布任务 → 过程监控 → 报告复位（技术示意图，不是实测界面；消息名、端口与操作名与最终版本一致）](docs/assets/overall-work/fig-5-1-operation-flow.png)

## 第 6 章 M2 V5.2 与展示材料

本章专门处理收尾时新纳入的 M2 V5.2、三个新增视频与 14 页汇报材料。它们容易被误当作“最终真机验证”或“实测视频”，因此逐项给出性质、规格、可用结论与不可用结论。

### 6.1 从 V5 到 V5.2：真实 M1 与隔离 mock

V5 是 2026-12-24 09:24 真实 M1 8080 上验证过的大屏：真实 Chrome 159 + 硬件 ANGLE D3D11 WebGL2、5/5 online；V5 的 harness 43/43 断言与旧 2D 23/23 均为隔离 mock 回归，**真实 M1 live 的页面证据另见 09:24 的 `pc-v5-live-idle-3d.png` 等**。V5.2 则是在 V5 基础上做的 45 s 平滑演示编排，走 `smooth_demo.mjs` 生成器 + 隔离 mock，不是真实 M1 任务，也不是真机/板卡验收。

![图 6-1  M2 V5 全屏 3D 航线专注待命（真实 M1 8080 + Chrome 159 + 硬件 WebGL2，2026-12-24 09:24；V5 非 V5.2；当时 HAP 15,637,934 B / 16938ee6…；本页未触发新任务）](docs/assets/overall-work/fig-6-1-v5-live-0924.png)

**读图与边界。** 图 6-1 是 V5（不是 V5.2）在真实 M1 上的待命 3D 页面：右上 5/5 online、“待命”与 0% 进度，五机与地形航线；它证明 M1↔M2 真实链路与 V5 页面可用。但 09:24 之后 main 又有视频/遥测改动与 V5.2 合并，且 V5.2 没有真实 8080 复测，所以这张图不能用来证明 V5.2 的真实运行。

### 6.2 V5.2 的压缩方法与验证结果

**来源与改动。** V5.2 输入包 `M2-成员2-PC指挥大屏与3D航线专注-交付包_V5.2.zip`：114,264,469 B / SHA-256 `34829cf7…f4887b`；包内 `SHA256SUMS.txt` 105/105 一致；public 14/14 raw 一致；相对 V5 实际只改 `public/js/rescue3d.js`（+9/−7）；`DEMO_MS=45000`，`TIMELINE_SCALE=45000/92000≈0.48913`，事件/飞行时间统一缩放，固定翼绕飞角速度除以倍率。合并路径：`8bf6755`（23:26:58，feature/m2-v52-final）→ `7cf9f42`（23:30:40，main）；`server/**`、`ohos-client/**` 未改。

**验证结果（合并后重跑）。** 真实 Chrome 159 + 硬件 ANGLE D3D11 WebGL2：**PASS 21 assertions；samples 458；console issues 0；6 screenshots**；旧 V5 43/43 回归仍 PASS。报告 `durationMs=45000`、`durationText=45.0 秒`；结束时五机 completed/100%；轨迹点 01 **412** / 02 **415** / 03 **199** / 04 **412** / 05 **415**；进度单步最大 1.04–1.30%，位移 0.72–1.14 逻辑单位（含采样抖动）；UAV-04 约 19.62 s 活动，UAV-05 最远离基地 3,063.7 m，UAV-03 待命约 20.85 s，派发→送达 21.88 s 到 (30,45)。源包原始轮次为 602 采样（21 断言）；合并后重跑 458 采样，都是 PASS；两轮 trackPoints 也有 414/417/200/413/416（源包）与 412/415/199/412/415（合并后）的小差异，属于采样时序，不矛盾。

**限制。** V5.2 是 45 秒开发仿真编排（约 1.99× 视觉提速），不是真实救援时长或真实航迹；`smooth_demo` 是隔离 mock，不是真实 M1/真机/板卡验收；测试用真实 Chrome 159 + 硬件 ANGLE D3D11 WebGL2，SwiftShader 在 20 s ready 超时（不计通过）；未跑真实 8080、server/tests；旧 2D 兼容未重跑；未改 server；打包的 `public/` 仍只交前端。报告“五机任务与工作量”的 12.2/10.1/20.3/14.1/11.2 s 是旧 V5.1 未压缩值，**不可作为 45 s 逐机时长引用**。证据：`docs/evidence/2026-12-24-m2-v5.2/README.md`。

![图 6-2  M2 V5.2 45 s 平滑演示：三标记（火情/SOS/中继）同屏、UAV-03 飞往 A 区中途、五机连续轨迹（smooth_demo.mjs + 隔离 mock 的仿真产物，不是真实 M1/真机验收；45 s 是仿真时钟，不是真实救援时长）](docs/assets/overall-work/fig-6-2-v52-three-markers.png)

![图 6-3  M2 V5.2 45.0 秒自动弹出的评估报告（mock 生成器报告，AI 增强 / mock-ai-model 为模拟内容，不是真实模型调用；截图里逐机 12.2/10.1/20.3/14.1/11.2 s 是旧 V5.1 未压缩值，不可引用；仅总时长 45.0 s 与“仿真时钟”提示可用）](docs/assets/overall-work/fig-6-3-v52-report45.png)

### 6.3 三个新增视频：规格与性质

表 6-1  三个新增视频的规格与性质（ffmpeg 直接读取）

| 视频 | 大小 / 时长 | 分辨率 / 帧率 / 编码 | 音轨 | 性质与关键限制 |
|---|---|---|---|---|
| `屏幕录制 UI.mp4` | 46,239,733 B / 22.33 s | 2556×1522（DAR 1278:761）/ 30 fps / H.264 Main yuv420p | AAC LC stereo 48 kHz，192 kb/s | PC「DroneRescue · 五机统一投屏」五宫格录屏（drone_01…05，已连接 5/5），含终端解码 FPS 日志；**PC 投屏工具回显，不是板端 HDMI/实拍**，无版本哈希 overlay |
| `屏幕录制-web平台.mp4` | 65,533,537 B / 35.50 s | 2556×1348（DAR 639:337）/ 30 fps / H.264 Main yuv420p | AAC LC stereo 48 kHz，192 kb/s | V5.2 `smooth_demo` 的隔离 mock 浏览器录屏：任务号 `m_1798082623808_4` 带 `_4`，右上 `SIMULATION 合成地形·仿真遥测`；**只覆盖 45 s 演示约前 35.5 s（约 60%）**，不是真实 M1/五板 |
| `项目仿真演示动画.mp4` | 55,551,021 B / 46.00 s | 1920×1080 / 30 fps / H.264 High yuv420p / bt709 | AAC LC stereo 48 kHz，257 kb/s | 纯 3D 艺术化仿真（片头、起飞、火情、搜救、投送、闭环）；全片角标 `SIMULATION · 仿真演示`，片尾明示非真机实录、非实际投放、隔离仿真后端；**不能当实测证据** |

**补充说明。** `屏幕录制-web平台.mp4` 的画面里 11:23:43→11:24:09 是当时计算机时钟，不应当作真实救援用时；任务号 `_4` 后缀符合 `smooth_demo.mjs` 的 `m_${Date.now()}_${++missionSerial}`，而真实 scheduler 为 `m_${now}` 无后缀。三个视频都不是仓库证据文件、不是版本产物，未改变 main/tag/VERSION。

![图 6-4  PC 五机统一投屏录屏第 1 s 抽帧：DroneRescue · 五机统一投屏五宫格、已连接 5/5、按角色不同视频源（PC 投屏工具录屏，非板端 HDMI/实拍；无版本哈希叠加，不能单独证明各板 HAP 哈希）](docs/assets/overall-work/fig-6-4-ui-fivegrid-video-frame.jpg)

![图 6-5  V5.2 smooth_demo 浏览器录屏第 24 s 抽帧：全屏 3D 航线专注、三标记与五机连续航线（任务号带 _4、右上 SIMULATION；隔离 mock，只到 45 s 演示约 60%，不是真实 M1/五板任务）](docs/assets/overall-work/fig-6-5-web-3d-focus-video-frame.jpg)

![图 6-6  3D 艺术化仿真「物资投送」段落第 32 s 抽帧（全片角标 SIMULATION；片尾明示地形/天气为合成数据、非真机实录、非实际投放、隔离仿真后端；纯展示，不能当证据）](docs/assets/overall-work/fig-6-6-animation-delivery-video-frame.jpg)

### 6.4 14 页汇报与 V6 设计稿的纠偏

`汇报-第四小组.zip`（82,725,483 B）是 14 页 3D 汇报 HTML + 逐页讲解稿 + 图片/视频/GIF，**可作为展示与讲述参考，不是验收证据**。其中至少有三处口径与最终事实冲突，答辩/引用前必须按右列改正：

表 6-2  14 页汇报中的事实风险与纠偏

| 汇报 / 讲解稿说法（位置） | 最终事实 | 处理建议 |
|---|---|---|
| 第 7 页（`?act=6`）`Qwen3.5`、`本地路径规划` | C 板实际是 `Qwen3-0.6B-Q8_0` 文本顾问，仅接 03 transport；2500 ms 超时 → 规则兜底；不做路径规划/导航/决策。Qwen3.5-0.8B 只是 V6 设计稿里未验证的候选 | 不要原图入正文；讲解时口头纠正为“0.6B 文本顾问” |
| 第 5/12 页 15.6 MB HAP、155.7 MB ZIP、12.83 MB 媒体 | 15.6 MB 是 09:24 历史时点；当前 main 构建为 33,381,075 B，且没有统一最终 HAP；ZIP 155.7 MB 未重打、已过期；`console_media` 现为 31,169,149 B / 67 文件 | 用本文件 1.4、3.7 的数字，或明确标注时点 |
| 讲解稿基线自称 `main @ f6c1bb6` | tag 仍是 `f6c1bb6`，但 main 已是 `6c74309`（含视频/遥测/V5.2/清理） | 不要把 `f6c1bb6` 说成最终 main；需要时写“tag 基线” |
| V6 设计稿的 `Qwen3.5-0.8B`、DINO fire/smoke 精度 | V6 是设计稿（不是集成状态）；最终集成 C=Qwen3-0.6B；DINO 火烟没有独立真值评测；04/05 零模型仍成立 | 可以讲设计原则“同型不同配”，不能讲成已实现/已验证 |

**V6 与 V4 的边界。** `前期模型探测-单机实验\` 中 V4/V5 都是板 D 单机受控实验；V6 是“同型不同配”的设计文档（无 V6 PPTX）。最终 v0.3.0 已把 A/B/C 模型接入实际业务 HAP，但 C 是 Qwen3-0.6B，且没有做 A/B/C 目标板上的精度复测——不能把 V4 板 D 的数字搬到最终五板上。

### 6.5 展示材料使用规范

1. **先标性质再展示。** 真机证据（图 4-2～4-3、4-5、6-1）只能说到 09:24 的 15,637,934 B HAP 时点；V5.2（图 6-2、6-3）与 web 录屏（6-5）必须带“隔离 mock/仿真”标注；动画（6-6）必须带“艺术仿真、非真机/非投放”；投屏录屏（6-4）必须带“PC 投屏工具、非 HDMI/实拍”。
2. **不拼接数字。** 不把 V4（板 D、30 张公开图、有人≠被困）的 100%/93.3% 写成最终五板或现场准确率；不把 SimFire 的 86/100、42/100、75/75 写成准确率/召回率；不把 V5.2 的 45 s 写成真实救援时长。
3. **不用旧版数字。** 12.83 MB 媒体、15.6 MB HAP 五板同版、155.7 MB ZIP 均为历史时点；V5.2 报告的逐机旧时长不可引用。
4. **展示材料与证据分开归档。** 三个新视频、14 页汇报、V6 设计稿与外部四个 zip 都不在主库 evidence 中；引用时给出路径与边界，不把它们当作“已通过验收”的证据。

## 第 7 章 验证矩阵与最终版本总结

### 7.1 自动化回归与验收矩阵

表 7-1  回归、验收与实测矩阵

| 检查项 | 结果 | 范围 / 证据 / 边界 |
|---|---|---|
| v0.3.0 端侧模型接入与 UI 回归 | **32/32** | `scripts/tests/v030-local-models/`（12 文件）；`CHANGELOG.md`、M5 v0.3.0 报告 |
| v0.2 AI 顾问 / 固定翼实现方回归 | **56/56** | `scripts/tests/v020-terminal-ai/`（24 文件）；实现方自测 |
| v0.2 独立验收核心 | **65/65**，PASS 98/100 | `docs/verification/v0.2.0/`（13 文件）；34/34 hvigor tasks |
| M1 服务端自动化 | **27/27** | `server/tests/run_all.js` 等 3 文件 |
| `verify_e2e.js` | **6/6** | 对真实 M1，但为**模拟五节点**；`scripts/verify_e2e.js` |
| M2 V5 harness | **43/43**；旧 2D guard **23/23** | 真实 Chrome 159 + 硬件 ANGLE D3D11 WebGL2；隔离 mock；console 0；12 截图；源包 SHA256SUMS 94/94 |
| M2 V5.2（合并后重跑） | **21/21**（458 samples）+ 旧 V5 **43/43** | 源包轮次 21/21（602 samples）；Chrome 159 + 硬件 WebGL2；console 0；6 截图；SwiftShader 20 s ready 超时不计通过；仅 mock |
| M3 独立验收 | **通过（限 M3 五份交付物及派活单约定的单板+模拟范围）**；Rubric 20/25 | `docs/evidence/M3/M3-独立验收结果.md`；后续双板绑定与五板 Want 实收见 fixes/integration；**不把 20/25 当通过门槛** |
| 09:24 真实五板部署 | mission **`m_1798075345012`**：五节点 completed/100%、报告生成、reset 回 `mission_idle`、5/5 online | HAP **15,637,934 B / `16938ee6…`** 装 A–E；真实 Chrome 159 + 硬件 WebGL2 + 真实 M1 8080；`docs/evidence/2026-12-24-v030-v5ui-live/` |
| 实验类证据 | 见第 2 章 | V3/V4/V5/V6、SimFire E5–E7 不是自动化回归，而是受控实验/设计/验收；其证据等级与边界见第 2 章 |

### 7.2 已证实的结论

1. **代码与证据状态可复核。** `main @ 6c74309` 包含 V5.2 合并与清理提交；`VERSION=0.3.0`；tag `v0.3.0` 仍指向 `f6c1bb6`；无新 tag、无重打 ZIP。主库在清理后工作树 clean（本次文档新增文件除外，由 lead 统一提交）。
2. **最后一次有记录的同版五板部署是 09:24。** HAP 15,637,934 B / `16938ee6…` 装 A–E，5/5 online，真实 mission `m_1798075345012` 五机全部 completed、报告生成、reset 回 idle；这是 v0.3.0 最终实机验收的核心证据。
3. **最终 main 的 ohos-client 已含 01–05 五路角色视频、60 帧与遥测库。** 当前 main 的本地构建产物为 33,381,075 B / `60da81…`，11:34:41 生成；`ohos-client` 自 `b22d55d` 后未再改。V5.2 只改 `public/js/rescue3d.js`。
4. **V5.2 已合入 main 且可重现。** 合并后 21/21（458 samples）、旧 V5 43/43 通过；它是隔离 mock 的 45 s 开发仿真编排，不是真实 M1/真机验收；源包 105/105 校验一致。
5. **M1/M3/M4 的主链路与只读边界成立。** M1 27/27、E2E 6/6（模拟节点）、M3 独立验收 + 后续真实绑定/Want、M4 32/32；A/B 视觉与 C 的 Qwen3-0.6B 均为只读，不写任务事实；D/E 不加载模型。
6. **清理已在 main 落地。** `6c74309` 删除 11 个 fake hdc/只读探针与旧排故文件，并同步 5 处文档引用；最终部署证据、V5/V5.2、M3 验收与最终回归 tests 均保留；不改变产品代码与既有验收结论。
7. **文档交付本身可复核。** 本文件 MD 与 DOCX 来自同一内容源，19 张图均有编号、来源与边界；证据索引（8.1/8.2）可逐项回查。

### 7.3 不可外推的结论

- **不能外推到真实飞行/传感。** 项目不接真实无人机、飞控、GNSS、相机；高度/速度/航向/经纬度是预存展示样本；风速/温度/预计时间为结构值；视觉只吃演示帧，没有真实相机输入。
- **不能外推到现场精度。** V3/V4/V5 是板 D 单机受控小集，V4/V5 仅 30 张公开图、16 正/14 负，标签是“有人”不是“受困”；DINO 只评估 `prompt=person`；A/B 在最终板上只有演示帧 smoke，没有精度验证；DSH 只 1 次/图参考。SimFire 真实视频无人工 GT，86/100、42/100、75/75 都是检出覆盖；5 fps 抽帧回放不是 30 fps 实时；只有 2D 框；合成 DINO 的 P/R=1.0 依赖合成专用颜色门控，D 板结果不等于最终 B 板。
- **不能外推到真实任务时长/真机性能。** V5.2 的 45 s 是开发仿真时钟（V5.1 92 s 压缩约 1.99×），`smooth_demo` 走隔离 mock；报告里逐机 12.2/10.1/20.3/14.1/11.2 s 是旧 V5.1 值；web 录屏只到约 60%；SwiftShader 尝试不算通过；V5.2 未跑真实 8080/server tests，旧 2D 未重跑。
- **不能外推到“最终 HAP/最终 ZIP”。** 09:24 的 15.6 MB 是最后同版五板；之后 33,360,603 B（lead [L]）与 33,381,075 B 的装法不是统一五板；没有统一最终 HAP、没有新 tag；最新 ZIP 155.7 MB 是 09:36 的旧包（含旧 HAP 与旧探针历史），未重打。
- **不能外推到“当前在线”。** 审计时 hdc 无 targets、M1 未运行；最后可查 online 记录是 09:24 的 5/5；不能把历史时点写成现在。
- **不能外推到“Qwen3.5 / 路径规划 / 大模型决策”。** 实际只有 Qwen3-0.6B-Q8_0 文本顾问，仅接 03，2500 ms 超时→规则兜底；Qwen3.5-0.8B 未验证；模型不参与调度、不写任务事实。
- **不能把展示材料当证据。** 14 页汇报、V6 设计稿、三个新增视频、`oh-scrcpy-tool` 投屏录屏都不在主库 evidence 中，不能作为验收/精度/真实用时证据；V6 设计稿与 V4 板 D 的结果也不能写成最终五板运行时。

### 7.4 待决项与后续建议

表 7-2  收尾时仍需 lead 确认或后续处理的事项

| 事项 | 现状（截至审计/定稿） | 建议 |
|---|---|---|
| 33 MB 级 HAP 的完整凭据 | `5dcd4eb0…` 只有前缀，完整 SHA-256 与设备侧原始输出缺失；A/B 单装的设备/命令记录缺失；B 的 `dc0c6a…` 完整 SHA 与字节数未知 | 由 lead 从设备审计记录补全；补不到就保持 [L] 标注，不写成 [F] |
| 当前在线状态 | 23:31 未查 hdc / M1 未运行；最后已知 online 是 11:34 前操作时点 | 需要新状态时现场查询 `/api/health` 与 hdc；文档不写“现在在线” |
| 是否重打最终 ZIP / 给 main 新 tag | 旧 ZIP 155,686,198 B 已过期，仍含旧 HAP 与历史探针对象；main 已领先 tag 7 个提交。`package_release.py` 要求 tag == HEAD；当前交付校验器 `validate_delivery.py` 仍是 v0.2.0 基线（要求 VERSION=0.2.0、HAP `4642…`） | 若发布：先决定新 tag/版本号、更新或绕开旧 validator（不建议静默 `--skip-validator`）、再重建 ZIP；若只做最终工作文档交付，则明确“无最终分发 ZIP”并在 README 校正 |
| 是否再取 33 MB 级 HAP 的真机截图 | 没有 11:34 后 HAP 的静态截图；本文件图 4-2/4-3/4-5 是 09:24 的 15.6 MB HAP 时点 | 如需最终显示状态截图，从实际 33 MB HAP 设备重新采集并更新图注；不伪造或复用旧图冒称新图 |
| V5.2 的定位 | 已入 main，是隔离 mock 的 45 s 演示；未做真实 M1/8080 复测 | 建议在对外材料中明确“主功能/附加演示”的定位；若作为主功能宣传，需要补真实 8080 与真机验证 |
| sidecar 自启与 Qwen 超时 | sidecar 无开机自启；Qwen 完整顾问约 102.79 s，2500 ms 必然超时→规则兜底 | 如需生产可用：做自启/防护、异步或更长超时并重新验证；当前版本如实展示规则兜底 |
| 源包与汇报材料缺口 | V3/V5 原始包不在工作区（仅 V6 引用）；`前期模型探测-单机实验\` 无 V6 PPTX；`docs/evidence/README.md` 未纳入 2026-12-24 新目录 | 另找源包或沿用 [S] 标注；补 V6 PPTX 若需要；文档引用以实际目录为准 |
| 清理的边界 | 清理只作用于 main 当前树；历史 tag/分支对象仍在；旧 ZIP 未重建 | 若要求“干净分发包”，需单独决定快照方式/重建 ZIP（见 cleanup-audit 的说明） |

### 7.5 最终版本总结

v0.3.0 是 DroneRescue 在 v0.1.0“最小可运行五板 demo”、v0.2.0“终端 AI 顾问（规则兜底）+ 固定翼仿真”之后的第三个版本。它把三条线同时推进：端侧——A/B/C 接入真实模型 sidecar（YOLO、DINO、Qwen3-0.6B），A/B 只读轮询、C 文本顾问超时回退；大屏——M2 升级为 V5 全屏 3D 航线专注，并在收尾合入 V5.2 45 s 平滑演示；终端——M4 控制台重做、按角色显示 01–05 地图/视频与预存遥测展示。E1–E11 的实验与验收记录保留了这条演进线的依据与边界。

同时必须带着时点读这份版本：**09:24 的 15,637,934 B HAP 是最后一次有记录的“五板同版”部署**，它完成了真实 mission `m_1798075345012` 的五机闭环；之后 main 的 ohos-client 又有视频换源与遥测库，当前 main 构建为 33,381,075 B，A/B 单独换装、C/D/E 保留 33,360,603 B，**没有统一的最终 HAP，也没有重打最终 ZIP**。tag `v0.3.0` 停在 `f6c1bb6`，`VERSION` 仍为 0.3.0——本文不伪造新 tag，也不把 33 MB 级构建说成五板统一验收。

这份文档的交付判断是：**版本可以收口，口径必须带着时点；结论可以给出，边界必须一起给出。** 可复核的实机结论以 09:24 五板同版部署为锚点，可复核的实验结论以第 2 章的受控集/覆盖/设计边界为准，可复核的 V5.2 结论只限于隔离 mock 的 21/21 与 45 s 演示。剩余缺口（33 MB 级 HAP 的完整凭据、是否重打 tag/ZIP、是否采集新 HAP 截图）已在 7.4 单列给 lead 决定，不在正文中含糊带过。

## 第 8 章 证据与图版索引

### 8.1 仓库证据目录索引

以下 19 个目录是 `git ls-files docs/evidence` 实际存在的目录（清理后）；每个目录的 README 是入口，表中“关键结论/边界”为摘要。

表 8-1  `docs/evidence/` 19 个目录

| 目录 | 主题 / 关键结论 | 备注 / 边界 |
|---|---|---|
| `2026-12-23-integration/` | v0.1.0 首版真实五板两轮（11:50–11:51），每轮约 16.0 s；5/5 online；report `rule_fallback`；M1 27/27、E2E 6/6（模拟五节点）；Want 后续 fixes 解决 | 清理仅删 3 个探针/排故日志，最终成功部署日志等保留 |
| `2026-12-23-fixes/` | `bindTarget` 修复 + A→C（RoboPi-03）Want 两轮实收；角色胶囊修复；v0.1 时代 HAP `0C6594…8052`；真实录屏 | 清理仅删 4 个旧构建截图/旧校验输出，最终修复证据与录屏哈希保留 |
| `2026-12-23-m2-v3/` | M2 V3 真实 M1 8080 大屏 5 状态截图；动态 SVG/固定翼 | 历史版本，已被 V4/V5 取代 |
| `2026-12-23-m2-v4/` | M2 V4 3D 动态态势：39/39（含 favicon 204 harness；原样 38/39）、12 public 文件、61/61 源校验 | 历史版本 |
| `2026-12-23-m2-v5/` | M2 V5 全屏 3D：43/43、23/23、94/94、隔离 mock；12 图 | V5 harness 是正式验收复跑证据，不是一次性探针 |
| `2026-12-23-m4-drone-pad/` | M4 横屏 Pad 初版：1280×800 四 tab、真机截图、HAP hash | 旧 Pad，被新控制台取代 |
| `2026-12-23-v020-integration/` | v0.2 真机两轮（16,029 / 16,036 ms）、固定翼、`rule_fallback`、独立验收 65/65 | v0.2 基线 |
| `2026-12-23-v030-integration/` | v0.3 首轮集成（旧 3/5 online 是历史快照）；最终 19:31 5/5；v0.3 tests 32/32、56/56、65/65 | 旧 UI 阶段的集成记录 |
| `2026-12-23-v030-console-media/` | 新搜救/火情视频与 640×360 采样帧来源、规格、SHA-256 | 仅 01/02 时点，不含后续 03–05 与遥测库 |
| `2026-12-23-v030-console-ui/` | 新控制台 UI 设计/实现；本地首构建 15,623,971 B；文本清理边界；静态预览（非真机） | 本地构建证据 |
| `2026-12-23-v030-autovision/` | 4 s 自动视觉轮询修复（A/B 真机）；sidecar 无开机自启 | 采样帧后改为角色 `console_media` 帧 |
| `2026-12-23-v030-ui-model/` | A/B/C 模型卡自检与 Qwen 2500 ms 兜底 UI（C 当时离线，onlineCount=3 为当时快照） | 最早模型卡证据 |
| `2026-12-23-v030-model-app/` | App 模型接入：QwenLocalModelBackend、VisionClient、只读边界、测试 32/32 | M4 模型接入 |
| `2026-12-23-v030-model-services/` | A/B/C sidecar 的 health/smoke/错误日志/Qwen 长 prompt；Qwen3-0.6B 实测、C CPU-only | 最终模型服务唯一实测档案 |
| `2026-12-23-v030-video/` | 旧 UI 真实五板闭环视频 66.8 s、20 张板图、mission `m_1798025525291` | 旧 UI 历史录屏，不是当前界面 |
| `2026-12-24-v030-console-v5/` | 00:06 本地 V5 + 新 UI 首构建（15,623,971 / `1ad242…`） | 未上板 |
| `2026-12-24-v030-v5ui-live/` | **09:24 五板最终 V5 + 新控制台部署；15,637,934 / `16938ee6…`；mission `m_1798075345012`；5/5；final A–E 截图** | 最后同版实机验收；其后媒体/遥测已变 |
| `2026-12-24-m2-v5.2/` | V5.2 合并证据：21/21（458 samples）、旧 V5 43/43、6 截图；输入包哈希、105/105；mock | 23:26 后进入 main；V5.2 非真机验收 |
| `M3/` | M3 合入记录 + 独立验收（单板 + 模拟范围通过，20/25）；后续 Want 实收在 fixes | 仅 2 份 Markdown；探针源码未合入主库 |

**注：** 另有 `docs/verification/v0.2.0/`（13 文件）记录 v0.2.0 独立验收：PASS 98/100、65/65、34/34 hvigor tasks，不在 `docs/evidence/` 下。

### 8.2 图版来源与边界索引

表 8-2  本文 19 张图的文件、来源与必带边界（均位于 `docs/assets/overall-work/`）

| 图号 | 资产文件 | 来源 | 必带边界 |
|---|---|---|---|
| 图 2-1 | `fig-2-1-v4-accuracy.png` | m02；V4 实验 PPTX 第 7 页导出 | 板 D 单机；30 图 16 正/14 负；“有人”≠“受困”；DINO 仅 `prompt=person`；Qwen3 为文本层 |
| 图 2-2 | `fig-2-2-v4-latency.png` | m03；V4 实验 PPTX 第 8 页导出 | 板 D 单机；YOLO 含 50 次循环；Qwen3 不含 DINO 视觉；DSH 仅 1 次参考 |
| 图 2-3 | `fig-2-3-simfire-synth-dino.jpg` | m04；SimFire `results_dino_filtered/overlays/frame_004.jpg` | 合成 12 帧；加合成专用 0.43 门控后 P/R=1；D 板；不通用 |
| 图 2-4 | `fig-2-4-simfire-synth-yolo.jpg` | m05；SimFire `results_rknn_yolov5s/overlays/frame_004.jpg` | 合成；RK3588 NPU；person recall 0.50；COCO80 无火烟类 |
| 图 2-5 | `fig-2-5-simfire-real-fire-dino.jpg` | m06；SimFire `02_真实视频_DINO/fire_feed_dino_preview.jpg`（10.00 s） | 真实视频无 GT；75/75 覆盖非准确率；5 fps；D 板；2D 框 |
| 图 2-6 | `fig-2-6-simfire-real-search-dino.jpg` | m08；SimFire `02_真实视频_DINO/search_feed_dino_preview.jpg`（16.00 s） | 中间路线（最终 search=YOLO）；无 GT；86/100 覆盖；5 fps |
| 图 2-7 | `fig-2-7-simfire-real-search-yolo.jpg` | m07；SimFire `03_.../search_feed_yolo_preview.jpg`（16.00 s） | 无 GT；42/100 覆盖；5 fps；YOLO 需 192×192 裁剪放大 |
| 图 4-1 | `fig-4-1-architecture-3tier.png` | m01；14 页汇报 HTML 第 4 页（`?act=3`）截图 | 汇报渲染图，非实测；汇报基线早于最终 main |
| 图 4-2 | `fig-4-2-five-boards-0924.jpg` | 旧 `assets/five_boards_main.jpg`；09:24 五板真机截图拼图 | 15,637,934 B HAP 时点；其后视频/遥测已变 |
| 图 4-3 | `fig-4-3-m4-final-B-console.jpeg` | m15；`v5ui-live/final_B.jpeg`（09:22） | 09:24 HAP 时点；读数是遥测库前值（114 m / 12.1 m/s / 77° / 90%） |
| 图 4-4 | `fig-4-4-dataflow.png` | `workdoc-build/diagram_dataflow.png` 旧技术示意图 | 示意图，非测量；消息/端口口径与最终代码一致 |
| 图 4-5 | `fig-4-5-model-cards-0924.jpg` | 旧 `assets/m4_model_grid.jpg`（2560×1680） | 09:24 HAP 时点；C=Qwen3-0.6B；D/E 无模型 |
| 图 5-1 | `fig-5-1-operation-flow.png` | `workdoc-build/diagram_operation_flow.png` 旧技术示意图 | 操作示意，非实测 |
| 图 6-1 | `fig-6-1-v5-live-0924.png` | m11；`v5ui-live/pc-v5-live-idle-3d.png` | 09:24 真实 M1 的 V5 live，非 V5.2；HAP 15.6 MB；本页未触发新任务 |
| 图 6-2 | `fig-6-2-v52-three-markers.png` | m09；V5.2 包 `evidence-smooth/04_V52_三标记与03飞往A区_1920x1080.png` | `smooth_demo` 隔离 mock；45 s 仿真时钟非真实；21 断言 |
| 图 6-3 | `fig-6-3-v52-report45.png` | m10；V5.2 包 `evidence-smooth/05_V52_45秒演示完成_自动报告_1920x1080.png` | mock 报告；逐机时长为旧 V5.1 值不可引用；仅 45.0 s 与“仿真时钟”提示可用 |
| 图 6-4 | `fig-6-4-ui-fivegrid-video-frame.jpg` | m12；`屏幕录制 UI.mp4` 第 1 s 抽帧 | PC 投屏工具录屏非 HDMI/实拍；无版本哈希；有 FPS/解码统计 |
| 图 6-5 | `fig-6-5-web-3d-focus-video-frame.jpg` | m13；`屏幕录制-web平台.mp4` 第 24 s 抽帧 | `smooth_demo` mock；任务号带 `_4`；35.5 s 约 60%；非真实 M1 |
| 图 6-6 | `fig-6-6-animation-delivery-video-frame.jpg` | m14；`项目仿真演示动画.mp4` 第 32 s 抽帧 | 艺术仿真；`SIMULATION`；片尾非真机/非投放；非证据 |

### 8.3 外部材料与底稿索引

表 8-3  主库外的关键材料与底稿

| 材料 | 是否在 main tracked | 说明 |
|---|---|---|
| `workdoc-build/materials-audit.md` | 否 | 本文件的主要事实底稿（67,388 B，截至 23:31，main 当时 7cf9f42）；所有精确数字与时点的来源 |
| `workdoc-build/cleanup-audit.md` | 否 | 清理只读审计（33,550 B）；建议删除集合、引用同步、打包边界 |
| `workdoc-build/extracted-materials/README.md` + m01…m15 | 否 | 15 张配图候选的来源/结论/限制；本次 15 张全部选入并复制到 `docs/assets/overall-work/` |
| `汇报-第四小组.zip` | 否 | 14 页汇报 HTML + 讲解稿 + 视频/图片/GIF；展示参考，有 6.4 所列纠偏点 |
| `前期模型探测-单机实验\` | 否 | V4 zip、V4 实验 PPTX、V6 设计 MD/HTML、V6 设计 PNG；无 V6 PPTX |
| `SimFire_实验总结_20261224.zip` | 否 | E5–E7 原始证据包（103,090,288 B）；早期单板/双板，不是最终五板业务 |
| `M2-…交付包_V5.2.zip` | 部分（public/evidence 经 `8bf6755`/`7cf9f42` 入 main） | V5.2 45 s 演示源包（114,264,469 B）；原 zip 本身不在 main |
| `屏幕录制 UI.mp4`、`屏幕录制-web平台.mp4`、`项目仿真演示动画.mp4` | 否 | 展示材料；规格与边界见 6.3 |
| `oh-scrcpy-tool\` | 否 | 五宫格投屏工具（约 174.6 MB、1987 文件含 .venv）；工具不是产品；`屏幕录制 UI.mp4` 的窗口即此工具 |
| `workdoc-build/build_overall.py`、`build_overall.pdf`、`toc-pages-overall.json` | 否 | 本文件的 DOCX 生成器与页码复核产物（MD 为内容源） |

### 8.4 本文档资产清单

- **交付文档：** 主库根目录 `DroneRescue-v0.3.0-整体工作文档.md` 与 `DroneRescue-v0.3.0-整体工作文档.docx`；两者内容一致，DOCX 另有封面、页码目录、页眉页脚与表格/图片版式。
- **图片：** `docs/assets/overall-work/` 19 个文件、9,906,606 B；图号与来源见 8.2。正文以相对路径引用，DOCX 实际嵌入全部 19 张。
- **生成器：** `workdoc-build/build_overall.py`（Markdown → DOCX，同一内容源）；`workdoc-build/build_overall.pdf` 与 `toc-pages-overall.json` 用于页码回填与一致性复核。生成器与底稿不在版本控制内。
- **一致性口径：** 标题、段落、表格、图注、图片引用与代码块由同一 Markdown 解析器生成；DOCX 的目录页码由 PDF 复核回填，与 MD 的目录候选列表一一对应。自检结果 PASS：68 个标题、262 个正文段落/列表/callout/题注、43 个内容表（309 个数据行）、5 个代码块、19 张嵌入图片逐项一致（`workdoc-build/consistency-overall.md`）。

## 附录 A 术语表

表 A-1  术语与缩写

| 术语 | 含义 / 在本版本中的位置 |
|---|---|
| M1 / M2 | M1 = PC 后端（`server/`，Express + ws，8080）；M2 = PC 指挥大屏（`public/`，原生 JS + Three.js r160 + WebGL2；V5 全屏航线专注，收尾合入 V5.2 演示） |
| M3 / M4 | M3 = OpenHarmony 通信与分布式底座（RescueSocket / ConfigStore / DistributedRelay 等五文件）；M4 = 端侧应用/控制台 UI（ArkTS/ArkUI） |
| M5 | 集成、测试、部署、文档、版本与发布：`scripts/`、`docs/`、v0.3.0 tag、分发 ZIP |
| HAP / hdc | HAP = OpenHarmony 应用包（`entry-default-signed.hap`）；hdc = 设备连接/安装/启动/截图工具 |
| sidecar | 板内独立模型进程：A YOLOv5s RKNN 19091、B GroundingDINO 8083、C Qwen3-0.6B-Q8_0 19092；无开机自启 |
| V5 / V5.2 | V5 = 全屏 3D 航线专注模式（真实 M1 live 于 09:24 验证）；V5.2 = 45 s 平滑演示编排（`smooth_demo`，隔离 mock） |
| VisionObservation | A/B 视觉候选的唯一输出对象（只读）；系统状态模型卡展示，不写任务事实 |
| RoleAdvisor / AdvisorDisplayState | C 03 transport 的文本顾问与展示状态；2500 ms 超时→规则兜底，不直接下发命令 |
| DistributedRelay / Want | M3 的发现/绑定与救援卡直推能力；后续真实绑定/Want 实收见 fixes/integration；主任务链路不依赖它 |
| mission / mission_idle | 一轮协同任务的轮次 ID 与空闲状态；reset 后回到 `mission_idle`、5/5 online |
| `telemetry_bank.json` | 预存遥测展示库：5 角色 × 24 样本 = 120 条，字段 `alt/speed/heading/lat/lon`，每 1 s 循环；不是真实飞控/GNSS/传感器 |
| `console_media` | rawfile 下 67 文件 / 31,169,149 B：5 路角色视频 + 60 帧 + `task_map.jpg` + `telemetry_bank.json` |
| `TIMELINE_SCALE` | V5.2 时间压缩系数 `45000/92000≈0.48913`；事件/飞行时间统一缩放，固定翼角速度 ÷ 倍率 |
| [F] / [L] / [S] / [C] | 证据等级：文件直接复核 / lead 设备审计 / 二手数字 / 展示或候选材料 |

## 附录 B 核验命令与文档复现

以下命令均为只读核验；`$repo` 可替换为你的主库路径。

```powershell
cd F:\work\OpenHarmony\20261223\DroneRescue\DroneRescue
git rev-parse HEAD
git log --oneline f6c1bb6..HEAD
git status --short
$hap = 'ohos-client\entry\build\default\outputs\default\entry-default-signed.hap'
(Get-Item $hap).Length
(Get-FileHash $hap -Algorithm SHA256).Hash
$cm = 'ohos-client\entry\src\main\resources\rawfile\console_media'
(Get-ChildItem $cm -File).Count
(Get-ChildItem $cm -File | Measure-Object Length -Sum).Sum
(Get-ChildItem docs\evidence -Directory).Count
```

定稿时的期望值：`HEAD=6c74309ac624117c9fd94324619f9bb24aa20fab`；`f6c1bb6..HEAD` 共 7 个提交；HAP **33,381,075 B / `60DA81AB0A76E26DB6A76FC451F195E3A2069F5ECB909B0494B4D454CAB8E3A8`**；`console_media` **67 / 31,169,149**；`docs/evidence` **19** 个目录。`git status --short` 在本次文档新增后会看到未提交的文档与图片（由 lead 统一处理）。

**文档复现。** 内容源是主库根目录的 Markdown；DOCX 由 `DroneRescue\workdoc-build\build_overall.py` 解析同一份 Markdown 生成：

```powershell
$py = 'C:\Users\63558\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe'
& $py ..\workdoc-build\build_overall.py       # 读 MD → 写 DOCX（TOC 条目与页码从 MD 标题 + 页码表生成）
```

若需更新目录页码：先由 `build_overall.py` 生成 DOCX，转为 PDF（`workdoc-build\build_overall.pdf`），用 `paginate_overall.py` 提取每页标题并写入 `toc-pages-overall.json`，再运行一次 `build_overall.py` 回填。最终 DOCX 含 19 张嵌入图片、手动目录（含实际页码）、页眉页脚与为全部表格保留可读边界；MD 与 DOCX 的标题、正文、表格、图注一致，差异仅为封面图形、页码目录与排版样式。



