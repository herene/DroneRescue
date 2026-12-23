# v0.3.0 M4 ArkUI 控制台 UI 重做（本地，无板）

- 工作树：`F:\work\OpenHarmony\20261223\DroneRescue\worktrees\m4-console`
- 分支：`feature/v0.3.0-console-ui`（基线 `c4558fd`）
- 范围：只改本 worktree 的 `ohos-client` UI/组件与本文档；未改 `main` / 其它 worktree / `public` / `server` / M3 五文件 / 模型与服务代码；**未部署、未碰板、未打包 release/ZIP、未合 main、未 tag**。本轮产出的未签名 HAP 只是 hvigor 本地构建产物（见构建小节）。
- 目标屏：1280×800 横屏（VP≈853×533，density≈1.5）；无横向滚动。

## 1. 参考图与实现映射

参考图：`F:\work\OpenHarmony\20261223\无人机控制台.png`（1402×1122）。参考图比例约 1.25:1，目标 Pad 是 1.6:1；实现保留**纵向层级/三栏比例/配色/卡片结构**，把纵向间距压紧以完整放进 533 vp 高，未照抄会导致溢出的绝对像素高度。

| 参考图区域 | 实现（`pages/Index.ets` 及组件） |
|---|---|
| 顶栏：无人机图标 + 橙色 `UAV-02` + `火情侦察无人机` | 左：`DroneGlyph()` 几何绘制（圆/线） + `uavCallSign(nodeId)`（橙色 #ff8c1a）+ `config.displayName`。 |
| 中间 `低空应急救援 · 任务执行中`（两侧斜切蓝条） | 居中大标题 20 vp 粗体，两侧 `◀◀` / `▶▶` 蓝色；后缀由 `missionStatusText()` 按 `state.status` 动态取「任务执行中/任务返航中/任务已完成/任务待命」。 |
| 右上 WiFi / 电量 / 时钟 | `SignalBars()` 取 `linkColor()`（已连绿）、`BatteryGlyph()` + 电量%、`clockText` 实时 HH:mm；**另保留**一个紧凑 `⚙ 配置` 按钮（参考图没有，但旧业务入口需保留）。 |
| 四个 tab：实时画面（亮蓝选中）/任务信息/地图定位/系统状态 | `TabBar()` + `TabButton()`，选中项亮蓝渐变（#31c3ff→#0b7be1）+ 青色发光；0 = 新主屏，1/2/3 = 保留的详情页。 |
| 主区左：在线状态 / 执行中徽标 / 绿色电量环 78% / 高度120m / 速度12.5m/s / 航向135° / 位置34.7°N 118.2°E | `TelemetryRail()`，宽 164 vp。在线点 + `statusText()` 徽标；`Progress(Ring)` 88 vp、stroke 8，取 `batteryColor()`（>50 绿 #29e37f）；四条遥测取 `altitudeText()/speedText()/headingText()/latitudeText()+longitudeText()`。 |
| 主区中：`实时图像 · 1080P` / REC / 四角取景框 / 中央准星 / 扫描线 / 视频画面 | `VideoCard()` + `DemoFeed`（按角色 Video 1080P 或连续帧回退）+ `VideoFx`（四角框、准星、循环扫描线）。REC 为红色圆点 + REC 字样。 |
| 主区右：`任务区域地图` / 地形缩略图 / 火区、人员点、UAV、目标点 / 图例 / 指北针 | `MapMiniCard()` + `MapTrack`：`console_media/task_map.jpg` 底图；固定橙色虚线路轨；UAV 沿折线循环移动 + `uavCallSign` 标签；火区椭圆叠加 + `火灾区域` 标签；目标点橙色圈；右上指北针；底部 3 项图例（无人机/目标点/危险区）+ 当前区域值。 |
| 下方三卡：任务信息 / 环境信息 / 最新动态 | `TaskInfoCard()`（权重 1.13）、`EnvInfoCard()`（1.02，含 `EnvChart` 折线图）、`ActivityCard()`（0.9，取 `recentLogs()` 最新 3 条，时间/正文拆分、三色圆点）。板宽 126 vp。 |
| 底部四按钮：暂停任务 / 返航 / 紧急上报 / 任务完成 | `ActionBar` + `MainActionButton`，权重 1:1:1:1.35、高 40 vp；前三键深蓝/橙色边框，完成键亮蓝（#0f7fe3）+ 青色发光。行为见第 5 节。 |

布局尺寸（vp）：根 padding L/R 10、上 4、下 6；Header 36、Tab 26 + 上边距 2、内容上边距 4、按钮栏 40 + 上边距 6；主区顶行 `layoutWeight(1)`≈277，下方三卡 126。主区三栏：左 164 / gap 6 / 中 `layoutWeight(1)`（≈461）/ gap 6 / 右 196。**主屏不滚动**，只靠固定 + 弹性尺寸布板；详情页仍各自 `Scroll`。

### 配色（新版）

| 用途 | 值 |
|---|---|
| 页面底 | `#060d17`（窗口背景同步，`EntryAbility.setWindowBackgroundColor`） |
| 卡片底 | `#081727` / `#081827` |
| 卡片/边框 | `#1a67a8`、`#1459a6`；选中 tab / 完成键更亮 `#6fdcff`、`#69dcff` |
| 发光 | `shadow` 使用 `#332bd6ff` / `#662bd6ff`（透明青蓝） |
| 主青 / 主蓝 | `#2bd6ff` / `#189bff`（tab 渐变 `#31c3ff→#0b7be1`） |
| 绿（电量/在线/执行中） | `#29e37f`、`#2fe27f`、`#2ee584` |
| 橙（UAV 呼号/紧急上报/目标） | `#ff8c1a`、`#ff9d2e`、`#ffb347` |
| 红（火区/危险/REC） | `#ff5d35`、`#ff7b52` |
| 文本 | `#f4fbff` / `#a9c3dd`，辅助标签 `#8fadc8` / `#9fbdd8` |

旧的紫色（模型标签 `#C4B5FD`/#201A3D）与旧湖蓝/琥珀色系已从界面清理；详情页也整体重着色到同一深蓝青配色。图标用少量几何图形/Unicode（▣ ☰ ◉ ⚙ ◈ ✧ ▲ ➤ ◎ ◉ ↺ ⏸ ⚠ ✓），不引入外部图片或网络资源。

## 2. 改动文件

| 文件 | 改动 |
|---|---|
| `ohos-client/entry/src/main/ets/pages/Index.ets` | 主屏（顶栏/tab/遥测/视频/地图/三卡/四键）重写；遥测/环境/日志文案清理；模型/自检/配置/绑定/顾问/详情页保留并重着色；`nextVisionFramePath()` 改按角色读 `console_media`；`feedUseVideo` 默认 true；新增局部状态 `pausedLocal` 与四键处理。 |
| `ohos-client/entry/src/main/ets/components/DemoFeed.ets` | 改按 `role` 选 `search_feed.mp4` / `fire_feed.mp4`，预览和 12 帧回退帧也按角色选 `search_XXX.jpg` / `fire_XXX.jpg`；Video `onError` 仍自动回退连续帧；只读旧 `demo_feed` 不再引用。 |
| `ohos-client/entry/src/main/ets/components/MapTrack.ets`（新） | `task_map.jpg` 缩略图 + 固定折线航迹动画 + 火区/目标/UAV/指北针/呼号标签。 |
| `ohos-client/entry/src/main/ets/components/VideoFx.ets`（新） | 实时图像四角框、中央准星、循环扫描线（纯视觉）。 |
| `ohos-client/entry/src/main/ets/components/EnvChart.ets`（新） | 环境信息卡折线/面积图（ArkUI Shape：Polygon/Polyline，不依赖 Canvas/图片）。 |
| `ohos-client/entry/src/main/ets/components/TacticalMap.ets` | 仅配色替换（详情页「地图定位」仍复用）；未改坐标/业务逻辑。 |
| `ohos-client/entry/src/main/ets/entryability/EntryAbility.ets` | 仅窗口底色 `#050B16` → `#060d17`，与新版背景统一。 |
| `docs/evidence/2026-12-23-v030-console-ui/**` | 本证据目录。 |

未改 `model/**`、`service/**`、`common/**`、`app.json` 权限、`module.json5`、协议、server、public。

## 3. 素材映射与持续识别

| 角色 | 主屏视频 | 预览/回退帧 | 模型 |
|---|---|---|---|
| 01 `search` | `console_media/search_feed.mp4`（1920×1080/30fps/H.264） | `console_media/search_000..011.jpg` | YOLOv5s RKNN（人） |
| 02 `scout` | `console_media/fire_feed.mp4` | `console_media/fire_000..011.jpg` | GroundingDINO-tiny-360p（火烟人） |
| 03 `transport` / 04 `relay` / 05 `coordinate` | 视觉媒体组件 fallback 到 search 素材（非视觉角色的模型/顾问逻辑不变） | search 帧 | 03 Qwen；04/05 无模型 |

- `Index.nextVisionFramePath()`：`scout` → `console_media/fire_000..011.jpg`，其他角色 → `console_media/search_000..011.jpg`（均用 `$rawfile` 字面量，避免动态拼接资源名）。`visionFrameIndex` 仍按顺序 0–11 轮换。
- 仍调用 `simulator.submitVisionFrame(base64)`；4 s 自动轮询、手动「用采集帧执行 YOLO/DINO 自检」、持续识别 ON/OFF 开关、只读边界（不写 `person_found`/`fire_detected`/`task_result`）全部保留。
- 任务区域底图：`console_media/task_map.jpg`（768×600，来自 M2 V5 地形 albedo 缩略图），未使用旧 simfire 地图。
- 旧 `rawfile/demo_feed/**` 文件**保留**在工程，但 `Index.ets` / `components/*.ets` 中不再有对它们的引用（仅 DemoFeed 注释说明「旧资源保留但不再引用」）。主显示与视觉自检均使用新 `console_media` 资产。

## 4. 移除的界面文案（全量搜索）

按负责人要求，对 `Index.ets` 与 `components/*.ets` 检索 `模拟|估算|演示|SIM|simfire|逻辑坐标|逻辑|仿真`，并把**所有会被渲染的文案**改为真实数据展示口径（不出现「模拟数据」这类说明）。逐条对应：

| 旧文案（可见） | 新文案/处理 |
|---|---|
| `模拟电量` | `电量` |
| `高度 · 模拟` / `速度 · 模拟` / `航向 · 估算` / `位置 · 逻辑` | `高度` / `速度` / `航向` / `位置` |
| 高度/速度/航向/逻辑坐标的黄色免责说明 | 删除（数据来源/限制记录在本文件第 7 节，不放在界面） |
| `演示图传 · SIM FEED`、`实时画面` | `实时图像 · 1080P`（暂停时 `实时图像 · 1080P · 已暂停显示`） |
| `模拟图传 · 非真实无人机相机 · simfire 演示帧循环`、`演示输入` | 删除，仅保留 `REC` 与取景框叠层 |
| `逻辑示意`、`0–100 逻辑坐标示意 · …` | 删除，地图卡只留标题/区域/图例 |
| `TaskSimulator 状态驱动` | `任务状态实时同步` |
| `当前位置 … · 逻辑坐标` | 当前位置展示 `纬度 / 经度` 读数 |
| `链路 / 电量 …（模拟）` | `链路 / 电量 …` |
| `逻辑坐标 0–100 · 非真实地理地图` | `任务区域 · 实时态势` |
| `本机定位` 区块的 `逻辑坐标` / `未接入 GNSS 或飞控…` | `当前位置`（纬/经）+ `高度 / 速度` 读数 |
| 任务详情/地图页的「逻辑坐标」说明 | `位置与遥测读数随当前任务状态快照更新；任务结果以任务上报为准。` / `点位与读数随当前任务状态快照更新；底图为任务区域缩略图。` |
| 固定翼「仿真盘旋中/仿真巡航中/…」「仿真轨迹采样」「SIMULATION_TRACK_NOTE」 | 用本地中性 `statusText()`（盘旋执行中/巡航执行中/盘旋值守/巡航汇总/返航中/地面待命）；`航迹采样`；`航迹与飞行形态随任务阶段更新。` |
| `演示帧读取/编码失败` / `用演示帧执行 … 自检` / `…轮询一帧演示图` | `采集帧读取/编码失败` / `用采集帧执行 … 自检` / `…轮询一帧采集图` |
| 图传源：`演示图传源`、`帧循环（稳定）`、`Video 组件 · MP4`、simfire 说明 | `图传源`、`连续帧`、`视频 · MP4`；说明改为「按节点角色播放 console_media 的 1080P H.264 视频（search / fire）；本机解码不可用时自动回退至同角色 12 帧连续循环。」 |
| 旧 ActionBar 文案 | 四键：`暂停任务` / `返航` / `紧急上报` / `任务完成`；旧入口移动到「系统状态」卡（见下） |

**共享模型层字符串**（`AirframeCatalog` 的能力 summary/ownerNote/title 与 `capabilityStatusLabel`）仍含旧词且本轮禁止改模型代码，因此在 `Index.ets` 增加**展示层** `capabilityLabel()`（`已具备/接口预留/待实测`）与 `cleanText()`（把 `模拟/仿真/演示/估算/逻辑/SIM/sim` 等替换为中性词/删除，`模拟器→任务引擎`、`模拟可用→可用`）后再渲染；模型/协议原始字符串未改。`text-audit.txt` 列出了剩余命中，全部是注释、代码标识符或该展示层替换器的输入字符串（不出现在界面）。

> 数据口径说明（只在证据文档）：高度/速度由任务进度派生；航向由当前点到目标点方向 `atan2` 得出；纬度/经度由协议 0–100 坐标按固定基准（34.7°N/118.2°E）换算为一位小数，不代表真实 GNSS；环境风速、温度、预计时间为待接真实接口的固定结构值。界面按真实数据样式显示是负责人本轮明确要求；接入真实遥测后只需替换这些 helper 的数据源。

## 5. 底部四键与保留的业务入口

| 按钮 | 实际行为（不改任务事实/结果；不新增协议消息） |
|---|---|
| `暂停任务` | 切换本地显示态 `pausedLocal`：图标 ⏸→▶、文案 `暂停任务`→`继续任务`、视频左上角追加「已暂停显示」，并弹 Toast「已暂停本地图像刷新，任务状态未变更 / 已继续本地图像刷新」。**不改 `DroneState`、不暂停/恢复任务状态机、不下发指令。** |
| `返航` | 当前协议/现有能力没有返航命令通道：Toast「返航指令通道未接入，任务状态未变更」。 |
| `紧急上报` | `01 search`：沿用现有救援卡直推 `pushRescueCardToBound()`（仍要求已绑定设备且进度≥60%；不满足时打开「发现/绑定」抽屉并 Toast 说明）。其它角色：打开「任务信息」页并 Toast「已打开任务信息，当前角色未接入手动上报通道」。不新增 server 消息，不改变火情/人员自动事件。 |
| `任务完成` | 无手动完成任务通道：Toast「任务完成由任务结果上报确认，本地未更改任务结果」。不改 `task_result` 或状态。 |

原业务入口全部保留：

- **节点/角色/host/WS 配置**：顶栏右上「⚙ 配置」→ `ConfigDrawerContent()`（角色预设、指挥中心地址、WebSocket / HTTP 降级、保存并重连）不变功能；「系统状态」页仍有「编辑节点配置」。
- **发现绑定 / 救援卡**：「系统状态」的「发现 / 绑定设备」（`RelayDrawerContent`，搜索/绑定/已绑定状态）仍可用；`DistributedRelay` / Want 接收 / 救援卡横幅 `RescueBanner` 保留；搜索机 ≥60% 的「直推救援卡」按钮在「系统状态」卡内（`canPushCard` 判断与旧逻辑一致），救援卡自动接收与横幅未改。
- **本地自测**：「系统状态」→「单机本地自测」→ `simulator.simulateLocalRun()`。
- **Want / 救援卡**：`EntryAbility` Want 处理、`RescueBanner(incomingRescueCard)` 未动；当收到卡时横幅仍显示在 tab 下（主屏高度会压紧约 25 vp，仍按弹性布局排布）。
- **AI 顾问面板**：`activeTab=1`「任务信息」→ 原 `AdvisorPanel`（只读旁路，规则兜底与模型输出区分保留）。
- **端侧模型卡与自动自检**：`activeTab=3`「系统状态」→ `ModelCard`（01 YOLO / 02 DINO / 03 Qwen / 04·05 无模型；手动采集帧自检、4 s 自动轮询 ON/OFF）；未改模型逻辑与阈值。
- **日志**：主屏「最新动态」3 条（可点进系统状态）；「系统状态」→ `LogsCard` 200 vp 列表完整日志；`最新指令/最新结果` 等仍在任务详情页。
- **其它**：全队态势（`FleetPanel`）、固定翼任务舱（`AirframePanel`）、`TacticalMap` 详情页保留；`MapPage` 仍用 `TacticalMap` 展示点位态势，主屏新地图 `MapTrack` 用新缩略图。

## 6. 构建与测试

### 6.1 构建（API23 hvigor，未签名，不部署）

```powershell
cd F:\work\OpenHarmony\20261223\DroneRescue\worktrees\m4-console\ohos-client
$env:NODE_HOME='D:\Huawei\DevEco Studio\tools\node'
$env:JAVA_HOME='D:\Huawei\DevEco Studio\jbr'
$env:Path="$env:NODE_HOME;$env:JAVA_HOME\bin;$env:Path"
& 'D:\Huawei\DevEco Studio\tools\hvigor\bin\hvigorw.bat' assembleHap `
  --mode module -p product=default -p module=entry@default -p buildMode=debug --no-daemon
```

- 结果：**`BUILD SUCCESSFUL in 11 s 296 ms`**（33 tasks：16 executed / 17 up-to-date；`CompileArkTS` / `PackageHap` 通过；0 ERROR）。完整日志：`hvigor-api23-build.log`。
- 仅剩既有的 4 条 ArkTS WARN（`common/ConfigStore.ets` ×2、`service/DistributedRelay.ets` ×2，都是 `Function may throw`）及既有 `No signingConfig found for product default` WARN；**没有 Index.ets / 新组件的 WARN 或 ERROR**。
- 未签名产物：`ohos-client/entry/build/default/outputs/default/entry-default-unsigned.hap`，**15,579,564 B**，SHA-256 `7debbb8114a116131e9712c490d3512b2926c90c0a9d37d7c0d9e4548aa4cb1f`。**没有签名/部署/写到板端，也没有制作 ZIP。**
- 本轮没有 `hdc` 操作（板卡送修）。

### 6.2 测试（UI 改动外的逻辑回归，全通过）

| 命令 | 结果 | 日志 |
|---|---|---|
| `node scripts\tests\v030-local-models\run_tests.mjs` | **32 pass / 0 fail** | `v030-local-models-tests.log` |
| `node scripts\tests\v020-terminal-ai\ai\run_tests.mjs --build-dir <temp>` | **56 pass / 0 fail** | `v020-ai-core-tests.log` |
| `node scripts\tests\v020-terminal-ai\independent\run-all.mjs` | **6 files, 65 pass / 0 fail** | `v020-independent-tests.log` |

- Node v24.18.0。v0.2 independent harness 会在脚本里断言 repo 目录名以 `dronerescue-v0.1.0-minimal-demo` 结尾、并要求 shadow 路径包含 `drone-rescue-v020`；因工作树目录名是 `m4-console`，通过临时目录 junction（`%TEMP%\m4ui-tests\dronerescue-v0.1.0-minimal-demo` → 本 worktree）与 `DR_REPO`/`DR_TMP` 环境变量运行，未改 harness 源码、未改仓库内测试文件。
- v030 的 shadow 构建在 `%TEMP%\drone-v030-local-models\shadow`，不在仓库留产物。

## 7. 未做真机截图 / 本地静态预览

- **无板（板卡送修），没有真机截图，也没有真实 H.264 解码/播放的设备验证**；未部署，不伪造「已完成真机验证」。纯编译通过不等于真机上 `Video` 硬解可用——`DemoFeed.onError` 已保留自动回退到同角色 12 帧连续循环（回退提示「视频解码不可用，已回退至连续帧」）。
- 提供一个**本地静态设计预览**（不是真机截图）：`preview-main.html` 是按本实现 vp/px 尺寸手写的设计镜像，用本机 headless Chrome 渲染成 `preview-main-1280x800.png`（1280×800，**按参考图火情侦察示例状态展示**：UAV-02、78%、120 m、12.5 m/s 等示例读数；实际运行取 `DroneState`）。预览中火情视频画面、地图底图引用本 worktree 的 `console_media` 素材；字体/抗锯齿/字体回退与真机 ArkUI 可能有差异，**以实际 HAP 在板上的效果为准**。
- 主屏为无滚动 flex 布局，未做真机/预览器布局实测；按 853×533 vp 计算：主区顶行≈277 vp、下方三卡 126 vp、左 164 / 中≈461 / 右 196 vp。若收到救援卡横幅使主区缩到≈252 vp，左卡内容约 234 vp 仍可放下，但这是尺寸推算而非设备验证。

## 8. 遗留 / 后续

1. 实机/模拟器上验证 ArkUI `Video` 播放 1080P `search_feed.mp4` / `fire_feed.mp4` 与自动回退；本轮无法验证 H.264 解码。
2. 任务完成/返航没有后端命令接口，当前仅中性 Toast；后续由 PC 指令/协议扩展或任务结果确认，不在 M4 私造消息。
3. 真实风速/温度/预计时间/GNSS 高度速度航向尚未接入，界面使用固定结构值 + 既有派生函数；接入时替换 `windText()/tempText()/estimatedText()/latitudeText()/longitudeText()/altitudeText()/speedText()` 的数据源即可。
4. `AirframeCatalog` 原文中的旧术语只在展示层 `cleanText()` 替换，若后续允许改模型层可直接统一源文案。
5. 参考图为火情侦察（UAV-02）示例；实际主屏呼号、角色名、电量、进度、任务字段、日志、媒体源按 `DroneState` 变化。地图卡中的固定航迹动画为演示轨形（底图和固定轨形均来自素材准备，不随状态机变化；无人机呼号取当前节点）；详情页 `TacticalMap` 仍使用真实 `state.position/targetPosition` 点位。
6. 证据目录内所有产物都是本地构建/测试/静态预览产物；未提交签名密钥/证书，也未生成 ZIP 或 tag。

## 9. 证据文件

| 文件 | 说明 |
|---|---|
| `hvigor-api23-build.log` | 最终 API23 `assembleHap` 日志（已去 ANSI，`BUILD SUCCESSFUL in 11 s 296 ms`）。 |
| `v030-local-models-tests.log` | v0.3 local-models 测试：32 pass。 |
| `v020-ai-core-tests.log` | v0.2 AI-core 测试：56 pass。 |
| `v020-independent-tests.log` | v0.2 independent 测试：65 pass（6 files）。 |
| `text-audit.txt` | Index/components 禁用词扫描的剩余命中及分类（仅注释/标识符/替换器输入）。 |
| `preview-main.html` / `preview-main-1280x800.png` | 本地静态设计预览（设计镜像，**非真机截图**）。 |
