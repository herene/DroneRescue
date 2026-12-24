# Changelog

本文件记录 DroneRescue 工程的可交付版本变化。版本规则见 [VERSIONING.md](./VERSIONING.md)。

## [0.3.0] - 2026-12-23/24（模型接入 + M2 V5 + M4 控制台 UI + 新视频）

**三条工作线集成。** 在 v0.2.0 基线上接入真实本地模型 sidecar、合并 M2 3D 动态态势大屏、将 M4 ArkUI 改为横屏无人机 Pad。三条线并行实现后合并到 `feature/v0.3.0-integration`，构建签名并把 0.3.0 装到 A–E 五板；2026-12-24 00:05 再按用户要求本地合入 **M2 V5 全屏 3D 航线专注**、**新搜救/火情视频**与**按 `无人机控制台.png` 完全重做的 M4 控制台 UI**，重新构建签名（五板送修中，未部署）。

### Added / 新增

- **端侧模型服务（A/B/C）**：A `127.0.0.1:19091` YOLOv5s RKNN（COCO person，RKNPU）；B `127.0.0.1:8083` GroundingDINO-tiny-360p HMM（HOUMO xh2a NPU，prompt `fire. flames. smoke. person.`，threshold 0.30）；C `127.0.0.1:19092` Qwen3-0.6B-Q8_0（**实际权重是 Qwen3-0.6B，不是 Qwen3.5-0.8B**，CPU-only）。脚本/证据：`scripts/models/**`、`docs/evidence/2026-12-23-v030-model-services/`。
- **App 模型接入**：`QwenLocalModelBackend` + `LocalAdvisorBootstrap` 仅对 03 transport 注入/预热 Qwen（01/02 不接文本顾问，04/05 永不加载）；新增独立 `VisionClient`/`VisionTypes`/`visionObservation`，01 只接受 YOLO person、02 只接受 DINO person/fire/smoke，只读观测，不写 `person_found`/`fire_detected`/`task_result`。保留 v0.2 `RoleAdvisor` 2500 ms 超时、AiPolicy/AiRules 规则闸门与规则兜底。
- **M4 横屏无人机 Pad**：1280×800 四标签（实时画面 / 任务信息 / 地图定位 / 系统状态）、顶栏 UAV/状态/链路/电量/时钟、模型标签与端侧模型卡、A/B 演示帧只读视觉自检；保留原角色配置、发现绑定、Want/救援卡、本地自测、日志、顾问、固定翼能力面板。`EntryAbility` 设置横屏+全屏，`module.json5` 方向 landscape。
- **演示图传**：将 simfire 的 12 帧合成场景（640×360）打包为循环 JPG 帧与同源 H.264 MP4，UI 明确标注“演示图传 / SIM FEED / 模拟图传·非真实无人机相机”；**没有接真实相机/图传**，真机 C（改版时）实测 1280×800 截图。
- **视觉持续识别**：01/02 默认每 4s 自动轮询一帧演示图（12 帧循环），单飞、页面显示时运行；UI 有“持续识别 ON/OFF”切换，失败后自动重试，不写 `person_found`/`fire_detected`/`task_result`。见 `docs/evidence/2026-12-23-v030-autovision/`。
- **搜救人/火情视频替换**：`console_media/search_feed.mp4`（6,463,068 B，1080p/19.9s）与 `fire_feed.mp4`（4,841,174 B，1080p/14.88s）由 38.6MB/112MB 源压缩；各 12 张 640×360 采样帧替代旧 simfire 帧供 4s 自动识别（01→search、02→fire）。不保留 4K；总 rawfile 素材 12.83MB。细节/哈希见 `docs/evidence/2026-12-23-v030-console-media/`。
- **M4 控制台 UI 改版**：按 `无人机控制台.png` 重做 1280×800 主屏（顶栏、4 tab、左遥测环/高度速度航向位置、中 1080P 实时图像、右 `任务区域地图` 缩略图 + 固定航迹动画、下任务/环境/动态三卡、底部暂停/返航/紧急上报/任务完成四按钮）；配色深蓝黑底/青蓝发光/绿色电量环/橙色呼号与紧急上报。保留配置、模型自检/4s轮询、发现绑定、Want/救援卡、本地自测、日志/顾问等入口。**可见文字清掉“模拟/估算/演示/SIM/逻辑坐标/仿真”**；高度/速度/航向/位置为当前派生读数，风速/温度/预计时间为固定结构值，后续换真实遥测。见 `docs/evidence/2026-12-23-v030-console-ui/`（含静态设计预览，**不是真机截图**）。
- **M2 V5 全屏 3D 航线专注**：V5 14 个 public 文件合入（index/style/app/rescue3d 改动，新增 css/v5.css、js/v5ui.js）；默认全屏 Three.js WebGL2 航线专注、透明机队 HUD、任务指令/告警抽屉、总览恢复 Bento、旧 2D 可切。源码 SHA256SUMS 94/94；真实 Chrome 验证 V5 43/43、附加旧 2D/切回 23/23（隔离 mock）；随后在真实 M1 8080 + 五板上用 mission `m_1798075345012` 验证了全屏 3D 与报告页（`pc-v5-live-idle-3d.png` / `pc-v5-live-report.png`）。未改 server/协议。证据 `docs/evidence/2026-12-23-m2-v5/`、`docs/evidence/2026-12-24-v030-v5ui-live/`。
- **五板同版本与取证视频**：C/D/E 补装当前 HAP（2,061,667 B），五板 `bm dump` 均 `versionName=0.3.0 / versionCode=1000002`，5/5 online；`DroneRescue-v0.3.0-five-board-demo-20261223.mp4` 为真实 Chrome CDP 录屏 + hdc 真机截图（1920×1080 / 66.80 s / 4,333,630 B；真实 missionId `m_1798025525291`，trigger→自动报告 16099 ms，reset 后 5/5 idle）。证据 `docs/evidence/2026-12-23-v030-video/`。
- **M2 V4 3D 动态态势**：在 V3 Bento 大屏上把地图卡升级为 Three.js r160 WebGL2 3D 场景（地图卡右上 2D/3D 切换，旧 2D 保留；`?view=2d` 可强制 2D，WebGL 初始化失败自动回退 2D）；五机模型/轨迹由 `node_update.position` 实时驱动，火情/SOS/中继标记由 `markers` 驱动，跟随/全景/缩放/点击选中；运行资产本地化（无 CDN/在线地图）。V4 12 个 `public/` 文件/哈希与源包一致（源包 SHA256SUMS 61/61）；**无需 server 改动**（仍复用既有 `/ws` 消息，不改协议）。证据 `docs/evidence/2026-12-23-m2-v4/`。

### Changed / 变化

- 根 `VERSION` 升为 `0.3.0`；`AppScope/app.json5` 为 `versionName=0.3.0`、`versionCode=1000002`。
- `public/` 更新到 M2 V4（V4 之前的 V3 7 文件基线保留为历史证据）；两处旧资产/小项保留：`public/assets/rescue-map.svg`（旧 M5 静态清单还引用）、`/favicon.ico` 404（非致命，未为它改 V4 字节）。
- 未改 `server/**`、M3 通信五文件。

### Verification / 验证

- **2026-12-24 00:05 本地 HAP**：API23 `assembleHap` BUILD SUCCESSFUL；签名 HAP 15,623,971 B / `1ad242…`，随后于 09:10 前往五板。**09:15 发现并修复冷启动 `@Builder` 值参数导致的旧任务文案/遥测值，09:21 重签并重装最终 HAP 15,637,934 B / SHA-256 `16938ee62844c071c7fe4ced1166b0213dfe7d64e8a55afc575c5f45e8c13ce9` 到 A–E**（均 0.3.0/1000002、5/5 online）。真机截图/任务/报告/reset 见 `docs/evidence/2026-12-24-v030-v5ui-live/`；本地构建证据 `docs/evidence/2026-12-24-v030-console-v5/`。更早五板真机取证用的是 2,061,667 B / `6fac…` 的上一版 UI 构建。
- 测试：v0.3.0 新测 **32/32**；v0.2 AI 回归 **56/56**；v0.2 独立核心 **65/65**。
- M2 V4 真实 Chrome/SwiftShader WebGL2 回归：临时 favicon 204 harness 下 **39/39**；源 harness 原样 **38/39**（唯一失败为 mock 无 `/favicon.ico` 的 404，非 V4 逻辑错误）；真实 M1 8080 的 3D 只读加载通过。V5 现为当前版本：真实 Chrome 159 硬件 ANGLE D3D11 WebGL2，V5 源 harness **43/43**、console issues 0，自写 guard 2D 主流程 **23/23**；隔离 mock，未对真实 M1 触发任务，未上板。
- 真机：A/B/C 均 `versionName=0.3.0 / versionCode=1000002`。A YOLO 自检（演示帧）1 个 person/0.461/355 ms；B DINO 自检 raw 5（2 person、smoke 0.391、2 fire 其中含橙色锥桶误报），约 242 ms；C Qwen `/health` ready，完整 transport 顾问 2500 ms 超时并按设计规则兜底，UI 如实显示。详见 `docs/evidence/2026-12-23-v030-ui-model/` 与 [M5-v0.3.0 集成与部署报告](./docs/M5-v0.3.0-集成与部署报告.md)。
- **最终在线状态（2026-12-24 09:24）：5/5 online，五板均装最终 HAP（15,637,934 B / `16938e…`），版本 0.3.0/1000002。** 09:09 重启 M1 后端；09:20 左右重新拉起 A YOLO/B DINO/C Qwen sidecar；09:22 真实触发 mission `m_1798075345012` 后五机全部 completed/100%，报告自动生成；reset 回 5/5 idle。修后截图确认 B 冷启动即显示 `火情侦察 / C 区`、执行中高度 114m/速度 12.1m/s/航向 77°。证据 `docs/evidence/2026-12-24-v030-v5ui-live/`。旧 19:31 视频仍属上一版 UI 构建（`m_1798025525291`），不作为当前 UI 真机录屏。

### Known limits / 限制

- Qwen3-0.6B 在 C 是 CPU-only：短问约 5.3–5.9 s；完整顾问 prompt（1068 prompt tokens）服务端约 102.79 s，2500 ms 必然超时→规则兜底，超时后服务端还忙约 100 s。未擅自放宽超时/改安全闸门；后续需用户确认改 03 超时/异步或优化运行时，才能让 03 稳定展示 Qwen 顾问输出。
- YOLO/DINO 只在合成演示帧/`bus.jpg` smoke；按用户口径识别精度不是本轮验收重点；DINO raw 有橙色锥桶 fire 误报，未启用合成过拟合的颜色过滤；无真实相机/真实火场精度数据。
- 服务无开机自启/守护；本次五板维修重启后，A/B/C sidecar 是重新手工拉起的（09:20）。板子再次重启后仍需重跑 start 脚本。

## [0.2.0] - 2026-12-23（已签名并部署五块真机）

**终端智能辅助与固定翼扩展。** 由 `DroneRescue-v0.2.0.zip` 源码候选合入：本地提交 `66b7c48`（`feature/v0.2.0-terminal-ai-advisor`），已合并入 `develop`/`main` 并打标签 `v0.2.0`。已用本机 API23 SDK 构建并本地测试签名，部署到五块对应 RoboPi，`snapshot.nodes` 5/5 online，连续两轮真实任务 + reset 通过。详见 [v0.2.0 功能说明](./docs/v0.2.0-终端智能辅助与固定翼扩展.md) 与 [v0.2.0 集成与部署报告](./docs/M5-v0.2.0-集成与部署报告.md)。

### Added / 新增

- 终端 AI 六个模块（`model/ai/`）：四类任务的规则基线、提示词、输出策略校验、预留本地运行时与 `RoleAdvisor` 非阻塞顾问。01–03 按任务里程碑请求顾问，默认规则兜底；04/05 永不调用。
- 终端界面只读顾问面板与机体能力面板；明确标注“本地模型接口已预留，当前规则模板兜底（非模型输出）”，不将顾问建议写回任务事实或协议结果。
- 固定翼档案与仿真运动：04 执行/完成后盘旋值守，05 巡航汇总，两者不再像旋翼一样直线飞向目标并悬停；仍保留旧事件、进度阈值和完成载荷。
- 独立验收脚本、证据、评分与复现命令。

### Changed / 变化

- 根 `VERSION` 升为 `0.2.0`；`AppScope/app.json5` 的应用元数据改为 `versionName: 0.2.0`、`versionCode: 1000001`。`entry/oh-package.json5` 的模块包版本保留 `1.0.0`（本机 ohpm SemVer 校验不接受主版本 0，该值不表示对外版本），未改 `module.json5`，界面没有新增应用版本文字。README、版本说明指向新文档；通信五文件、`server/`、`public/` 与已发布 `dist/` 未改。

### Fixed / 候选期发现并修复的问题（已包含在发布版）

- 高危火情建议固定为 `report_fire / high / 14 / growing`；模型建议任何偏离都整份采用规则并标 `conflict`、保留 raw。低证据下模型不能伪造高危告警。
- 四类用户提示对不可信数据统一转义 `< > &` 与行分隔符，字段内的闭合标签不能逃出 `<untrusted_data>` 边界；本地运行时拒绝非字符串（含数组）返回并走规则兜底。
- Want/本地自测完成不再冒充 PC 正式投递；只有 PC 正式确认完成才反馈 `delivery_result`。库存出厂前重算重量、校验模型自报总重（容差 0.0005 kg），非法清单不采信。

### Verification / 验证边界

- **M5 发布构建（15:30–15:32）**：真实 hvigor `CompileArkTS` 成功、`BUILD SUCCESSFUL in 15 s 313 ms`；unsigned HAP 1,162,276 字节，SHA-256 `6d1886b1490facc4b38f179a11af2014086107e0f0778e5e49e80f5e8635964e`。用本地测试 CA 重签后 `entry-default-signed.hap` **1,205,201 字节，SHA-256 `4642b406ace61d8ac95afb506fd8079cb3934370eafb5dc77b6e305b218e3d67`**，`verify-app success`。仍是本地测试 CA 签名，**不是正式发布证书**。
- **M5 真机部署与验证**：`deploy_5boards.ps1` 对五个真实目标 **5/5 四步全成功**；`bm dump` 五板均 `versionName: 0.2.0` / `versionCode: 1000001`；真实 `snapshot.nodes` 5/5 online、角色正确。真实五板连续两轮流程（`m_1798011235965` 16029ms、`m_1798011251993` 16036ms）均收到真实 fire/relay/person（`manual:false`）、5/5 完成、非空报告、reset 后 5 online/5 idle/markers 清空。实机屏幕确认：板 A 顾问面板显示“规则兜底（非模型输出）/本地模型未配置”；板 D 显示“盘旋值守”、板 E 显示“巡航汇总”；板 D/E 面板显示“本角色不加载模型”。证据见 `docs/evidence/2026-12-23-v020-integration/`。
- **独立验收（候选阶段）**：独立验收终态实测 Node24 六个测试文件 **65/65 通过**、退出码 0；独立全量 `assembleHap` 退出码 0、34/34 tasks executed、`BUILD SUCCESSFUL in 6 s 806 ms`，无 ERROR、无 SemVer 警告，仅既有 M3 异常声明警告与无签名提示；独立评分 **PASS、98/100、A、OpenDefects=0、releaseReady=false**（其 `releaseReady=false` 指候选阶段未签名未装机）。详见 [独立验收报告](./docs/verification/v0.2.0/Independent-Acceptance-v0.2.0.md)、[score.json](./docs/verification/v0.2.0/score.json) 与 [最终哈希清单](./docs/verification/v0.2.0/evidence/final-manifest.json)。M5 本地复跑独立逻辑测试同为 65/65，并另跑实现方 AI 测试 56/56、固定翼测试 30/30。
- **仍未包含/未验证**：未接真实 GGUF、未做 NPU/CPU 真实推理；未配置在线云端 LLM Key，报告仍是 `rule_fallback`；固定翼只是界面/遥测仿真，不宣称实装飞控或通信中继；v0.2 未重新录制真实视频、未重新实测真实 Want 直推（M3 通信/分布式五文件未改，候选测试覆盖 Want 完成守卫）与单板断网/30 分钟防熄屏/性能。打包 ZIP 不包含签名私钥或本机 `local.properties`。

## [0.1.0] - 2026-12-23

**最小可运行 demo 基线**（标签 `v0.1.0`，分支 `main`、`develop` 与 `feature/m1…m5` 的公共起点）。

### Added / 已包含

- M1：`server/` PC 后端（Express + ws），五节点注册/心跳/任务调度/规则 AI 降级/报告/复位，`npm test` 27/27。
- M2：`public/` 指挥大屏（SVG 地图、五机卡片、事件时间线、救援评估报告、重置）。
- M3：`ohos-client` 通信底座与分布式 Want（WebSocket 重连、ConfigStore、DeviceManager 发现/绑定/接收救援卡）。
- M4：`ohos-client` 竖屏应用（角色配置、任务模拟器、状态/日志、全队态势汇总）。
- M5：运维与验收脚本（防火墙、五板部署、真实后端 E2E、静态/证据校验）、部署与验收文档、真实联调录屏。
- 五块 RoboPi 真机（A=drone_01 search、B=drone_02 scout、C=drone_03 transport、D=drone_04 relay、E=drone_05 coordinate）实测 `snapshot.nodes` 5/5 online。
- 连续两轮真实五板任务 + `reset_demo`；真实设备 fire/relay/person（`manual:false`）、03 自动投送、非空报告。
- 板 A → RoboPi-03（板 C）分布式 Want：发现、对端信任、连接码绑定；两轮真实救援卡直推实收。
- 证据与视频：`docs/evidence/2026-12-23-integration/`、`docs/evidence/2026-12-23-fixes/`、`docs/assets/DroneRescue-real-five-board-demo-20261223.mp4`。

### Fixed / 相对早期交付的修复

- M4 角色胶囊溢出：`Index.ets` 角色条改为横向 `Scroll()`，800×1280 下可滑动选择 `drone_04` / `drone_05`。
- M3 `bindTarget`：补全 API23 要求的 `appOperation` / `customDescription`，移除误用的 `bindLevel`，增加 120s 超时；解决点击绑定后卡在“绑定中…”且对端不弹信任框的问题。
- 本地测试签名 HAP（API23）可安装到五块板；最终 HAP 以 `dist/DroneRescue-v0.1.0-minimal-demo/entry-default-signed.hap` 随分发 ZIP 提供（不纳入 Git）。

### Verification / 基线的已知验证边界

- PC 网络：`以太网` 静态 `10.77.0.10/24`、默认网关留空、防火墙 TCP 8080 已创建（由管理员操作）；WLAN 不作板端地址。
- 真实后端 `verify_e2e.js` 6/6（模拟五节点连真实 M1）；真实五板流程独立走大屏客户端；M5 校验脚本静态/证据自检通过。
- **未包含/未验证**：AI 在线外呼（缺用户 API Key）、单板断网/manual 全流程、真机低电量/越界注入、30 分钟防熄屏完整观察窗、手机横拍备份、PPT；真实联调视频已产出但不等于手机横拍。
- HAP 为本地 OpenHarmony SDK 测试 CA 签名，**不是正式发布证书**。`local.properties`、私钥、证书包不纳入 Git；请按 [docs/AI-online-setup.md](./docs/AI-online-setup.md) 与 [VERSIONING.md](./VERSIONING.md) 配置。
