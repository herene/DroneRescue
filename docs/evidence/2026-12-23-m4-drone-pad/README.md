# DroneRescue M4 · 无人机控制 Pad（横屏 1280×800）

- Timeline: `tree=tree-6157ca8736959a80` / `task=m4-drone-pad`
- 专属 worktree：`F:\work\OpenHarmony\20261223\DroneRescue\worktrees\m4-pad`
- 分支：`feature/m4-drone-pad`（基于 v0.2.0 main `b2ed935`，未合并 main）
- 日期：2026-12-23
- 结论：**API23 hvigor `assembleHap` BUILD SUCCESSFUL；已在 C 板（USB，`51010144473658414bb200498127ac00`）真机安装并截图 1280×800；安装后 C 板（drone_03）仍在线。**

## 1. 改动文件

| 文件 | 说明 |
|---|---|
| `ohos-client/entry/src/main/ets/pages/Index.ets` | 主页面重写：横屏 Pad 顶栏 + 4 标签页 + 卡片化实时画面 + 右侧抽屉（配置 / 发现绑定）。原 v0.2 业务能力全部保留（注册/心跳/任务状态/进度/角色切换/host 配置/发现绑定/Want 救援卡/自检/日志/Advisor/Fleet/fixed-wing）。 |
| `ohos-client/entry/src/main/ets/components/DemoFeed.ets` | 新增：“演示图传”源组件。默认 12 帧图片循环（250 ms/帧，约 4 fps），可切换为 ArkUI `Video` 播放 MP4；出错自动回退帧循环。 |
| `ohos-client/entry/src/main/ets/components/TacticalMap.ets` | 新增：纯 ArkUI 声明的 0–100 逻辑坐标地图（本机/目标/火区/人员点/中继覆盖/基地、路径虚线、图例坐标轴），不依赖地图 SDK / GNSS。 |
| `ohos-client/entry/src/main/ets/entryability/EntryAbility.ets` | 横屏 + 沉浸式全屏：`loadContent` 成功后 `setPreferredOrientation(LANDSCAPE)`、`setWindowLayoutFullScreen(true)`、`setWindowSystemBarEnable([])`；失败只记日志不阻塞。 |
| `ohos-client/entry/src/main/module.json5` | `abilities[0].orientation = "landscape"`（系统级方向声明，与运行时锁定双保险）。 |
| `ohos-client/entry/src/main/resources/rawfile/demo_feed/` | 新增演示资源：`frame_000.jpg`–`frame_011.jpg` + `demo_feed.mp4`（12 帧 ×3 循环，4 fps，640×360，H.264 baseline，176,047 B，约 9s）。 |
| `docs/evidence/2026-12-23-m4-drone-pad/` | 本目录：7 张真机截图（4 个标签页 + 2 个抽屉 + Video 源切换）、构建/签名验证日志、HAP 哈希、图传源清单。 |

未改 `server/**`、`public/**`、M3 通信五文件；未改主仓库/其他 worktree；未合并 main。

## 2. 横屏 Pad 布局结构

顶栏（呼号 `UAV-03` + 角色、状态带“低空应急救援 · 待命”、链路 pill、电量条、时钟、配置按钮）
→ 标签条 `01 实时画面 / 02 任务信息 / 03 地图定位 / 04 系统状态`
→ 标签页主体 → 底部常驻操作栏（`单机本地自测`、`发现 / 绑定设备`、`AI 辅助研判` 或搜索机专属 `跨设备直推救援卡`、`节点配置`）。

- **实时画面**（默认页）：左侧遥测轨（在线状态 / 待命 pill、电量环形进度、`高度·模拟`、`速度·模拟`、`航向·估算`、`位置·逻辑`、`链路信号`、AI 状态 chip、数据口径说明）；中间大视频卡（顶部 `实时画面 · 演示图传 · SIM FEED` + `● REC`、底部 `模拟图传 · 非真实无人机相机 · simfire 演示帧循环`，中央取景参考线）；右侧任务区域逻辑地图 + 图例 + 全队态势 mini；视频下方 `任务信息` mini 卡（任务名 / 状态 / 进度条 / 任务 ID / 目标点 / 最新指令）与 `最新动态` mini 卡（最近 3 条日志，点击进系统日志）。
- **任务信息**：任务详情卡（任务名、进度、任务 ID、所属任务、区域、当前位置/目标、链路电量、最新指令/结果）+ 原 `AdvisorPanel`（AI 辅助研判只读旁路：状态、模式/模型、rule_fallback 提示与原因、decision/advice/summary/rule 基线、conflict、evidence、warnings、prompt 版本与耗时），一字未删。
- **地图定位**：大号逻辑地图（520 px 版）+ 本机定位卡（逻辑坐标/目标/区域/状态/链路；“经纬度 / 海拔：未接入 GNSS 或飞控（协议无此字段）”）+ 原 `FleetPanel` 全队态势（在线/执行中/已完成、人员/火情/中继/投送四灯、AI 协调摘要）。
- **系统状态**：链路/节点/指挥中心/信号/AI 状态 + “编辑节点配置 / 发现绑定设备”入口 + `演示图传源` 切换（帧循环 / Video 组件·MP4）+ 原 `LogsArea` 完整日志 List + 全队态势 + 固定翼 `AirframePanel`（任务舱能力、飞行阶段、轨迹仿真、使用边界、基础平台/任务舱能力目录——仅 relay/coordinate 角色显示）。
- **右侧抽屉**：节点配置（5 角色列表、host TextInput、WebSocket/HTTP 降级、保存并重连、校验提示与当前连接）；发现/绑定设备（开始/停止搜索、Peer 列表、已绑定/绑定按钮）。`incomingRescueCard` 仍显示为顶部琥珀色横幅（含来源、区域、坐标、人数、note）。
- 状态驱动：所有数值来自 `DroneRuntimeState`（`stateListener` 回写 `this.st`）；`TaskSimulator` 所有公有方法调用方式不变。

### 数据口径（不伪装真实遥测）

- 真实字段：`status / progress / battery / position / targetPosition / signalQuality / taskId / taskName / missionId / lastCommandText / lastResultText / fleetSummary / advisor / logs / connected / connText`。
- 推算项（界面明确标注）：`高度 · 模拟`（执行中 60→120 m 随 progress 推算，返航 55 m，其余 0）；`速度 · 模拟`（执行中 8.0→12.5 m/s、返航 9.5、其余 0）；`航向 · 估算`（当前位置→目标点的方位角，重合为 `—`）。遥测轨底部与任务详情卡均有“非飞控真实遥测”的说明。
- 位置是协议 0–100 **逻辑坐标**（非 GNSS）；任务详情/本机定位卡写明“未接入 GNSS 或飞控（协议无此字段）”。地图上的火区 (75,68,r14)、人员点 (30,45)、中继点 (58,25,r18)、基地 (12,82) 来自 `DroneState` 协议场景常量，标注为“逻辑示意 / 场景常量，非实时探测结果或真实地理地图”。
- `任务区域` 取角色默认口径（search/transport→A，scout→C，relay→B，coordinate→全队协调）并带“（角色默认）”字样，不冒充 PC 指令字段。

## 3. 横屏设置方式（实际生效）

1. `entry/src/main/module.json5` → `abilities[0].orientation = "landscape"`（系统在启动时按横屏布局，实测截图 `1280×800`）。
2. `EntryAbility.onWindowStageCreate` 的 `loadContent` 成功回调里（必须晚于页面加载：在 `onWindowStageCreate` 里过早调用 `setWindowBackgroundColor` 会抛 `This window state is abnormal`，且会中断后续调用）：
   - `mainWindow.setPreferredOrientation(window.Orientation.LANDSCAPE)`
   - `mainWindow.setWindowLayoutFullScreen(true)`
   - `mainWindow.setWindowSystemBarEnable([])`（隐藏系统状态栏/导航栏，得到整屏 1280×800；日志 `landscape immersive window ready`）
3. 每步独立 catch；失败只 warn 不阻塞。

**密度注意**：C 板屏幕物理分辨率 `800×1280`，横屏后 `1280×800` px；但默认 density 约 1.5，`vp` 可用区域约 `853×533`。最初按 1280×800 vp 写的布局在该板上溢出/被裁切；随后按实测密度整体校准（vp 设计值为 853×533 等效），重新构建、安装后截图 1280×800 完整无裁切（见证据）。如果后续合到 density=1.0 的设备上，这套尺寸会偏小；如需多密度适配，可再引入 density 读取并做响应式缩放（本次未做）。

## 4. 实时视频源（演示输入，非真实相机）

- 来源：`F:\work\OpenHarmony\20261219\simfire\data\frames\frame_000.png … frame_011.png`（640×360，simfire 3D 火/烟/人场景，12 帧）。只读引用，复制转换为 JPEG（quality 86）放入 `rawfile/demo_feed/`，并合成 `demo_feed.mp4`（36 帧 = 12 帧 ×3 循环，4 fps，H.264 baseline，640×360，yuv420p，faststart）。
- 默认：`DemoFeed` 用 `Image` 每 250 ms 切一帧循环（约 4 fps）——**不依赖硬件解码，稳定**；覆盖 `REC`、`实时画面`、`演示图传 · SIM FEED`、`模拟图传 · 非真实无人机相机 · simfire 演示帧循环`、`演示输入` 等明确标注。
- 可替换：`系统状态 → 演示图传源` 可在 `帧循环（稳定）` 与 `Video 组件 · MP4` 之间切换；切到 Video 后由 ArkUI `Video({src:$rawfile('demo_feed/demo_feed.mp4')})` `autoPlay/loop/controls(false)/muted/objectFit(Cover)` 播放，解码失败时自动回退帧循环并显示提示。**本次在 C 板上用 uitest 切到 Video 并截图成功（`m4-video-component-1280x800.jpeg`），hilog 有 `ArkUIVideoCurrentTimeChange` / PlayerListenerStub 播放事件，未出现回退提示。** 默认保留帧循环作为最稳演示源。
- 当前**没有接入真实无人机相机/图传**；接入真实图传时只需替换 `DemoFeed` 的媒体来源（保留外层视频卡与叠层）。rawfile 清单及 SHA-256 见 `demo-feed-manifest.txt`。

## 5. 构建、签名与真机验证

环境：`NODE_HOME=D:\Huawei\DevEco Studio\tools\node`，`JAVA_HOME=D:\Huawei\DevEco Studio\jbr`，hvigor `D:\Huawei\DevEco Studio\tools\hvigor\bin\hvigorw.bat`，`local.properties` 指向 API23 OpenHarmony SDK。

- **构建**：`hvigorw assembleHap --mode module -p product=default -p module=entry@default -p buildMode=debug --no-daemon` → `BUILD SUCCESSFUL`（日志 `m4-hvigor-api23-build.log`；`CompileArkTS` 通过，0 编译错误；仅有原有的 ConfigStore/DistributedRelay “may throw” WARN 及 “No signingConfig found for product default” WARN）。未签名产物 `entry-default-unsigned.hap`。
- **本地测试签名**：沿用 `%TEMP%\drone_m5_signing` 的本地测试 CA 材料（复制到 `%TEMP%\drone_m4_pad_signing`，私钥/密码不写入仓库）：`hap-sign-tool.jar sign-app ... -profileFile verify-profile-v020.p7b -appCertFile app-cert-chain.cer` → `sign-app success`；`verify-app` → `verify-app success`（`verify-app.log`）。**这是本地自签 OpenHarmony 测试 CA，不是华为/竞赛正式发布证书。** 最终 `entry-default-signed.hap`：1,823,133 B，SHA-256 `5BD8289FB9D5FA03706218F8A779E1FA26E30AFB63BE4494352D32931EBB0179`。
- **真机安装**：只操作 C 板 USB 目标 `51010144473658414bb200498127ac00`；`hdc install -r <signed.hap>` 成功，`aa start -a EntryAbility -b com.ache.aeromesh` 成功；**未触 D（10.77.0.14）、未动 A/B/E、未停任何服务**。安装后 C 仍读取原有配置（`drone_03 · transport · RoboPi-03`，host `10.77.0.10:8080`，WebSocket，已连指挥中心；分布绑定 `Fourfire / cef9b7c386b5f5b9d` 仍为已绑定）；server `/api/health` 安装前后均为 `onlineCount=4`，`onlineNodes=[drone_01,drone_02,drone_03,drone_04]`（E 本来就不在线；未把它算作通过）。`health-after-install.json` 为安装后快照。
- **真机截图**（`hdc shell snapshot_display -f ...jpeg`，全部 1280×800，全屏无系统栏）：

| 文件 | 内容 |
|---|---|
| `m4-live-1280x800.jpeg` | 默认“实时画面”标签页：遥测轨 + 演示图传视频卡 + 逻辑地图 + 任务信息/最新动态 + 操作栏 |
| `m4-tab-task.jpeg` | “任务信息”标签页：任务详情 + AI 辅助研判（待命/idle 状态） |
| `m4-tab-map.jpeg` | “地图定位”标签页：大逻辑地图 + 本机定位 + 全队态势（等待推送） |
| `m4-tab-system.jpeg` | “系统状态”标签页：系统信息 + 完整日志 + 图传源切换 |
| `m4-drawer-config.jpeg` | 右侧节点配置抽屉（5 角色、host、WebSocket/HTTP、保存并重连） |
| `m4-drawer-dist.jpeg` | 右侧发现/绑定抽屉（已绑定设备列表来自真实历史绑定） |
| `m4-video-component-1280x800.jpeg` | 切到 ArkUI `Video` 播放 MP4 后的“实时画面”（Player 事件见 hilog；无回退提示） |
| `m4-hvigor-api23-build.log` / `verify-app.log` / `signed-hap-sha256.txt` / `demo-feed-manifest.txt` / `hdc-targets.txt` / `display-after.txt` / `hilog-landscape.txt` / `health-after-install.json` | 构建/签名/目标/分辨率/横屏日志/在线快照 |

（截图用 `uitest uiInput click` 切换标签页/抽屉；未修改 C 的节点角色、未改 host、未改绑定数据。）

## 6. 已知限制 / 未验证项

- **无真实图传/飞控/GNSS**：视频为 simfire 演示帧或同源 MP4（UI 明示“模拟图传/演示输入”）；高度、速度、航向为按任务进度/目标方向推算的仿真估算，已明确标注；经纬度/海拔显示“未接入”。
- 真机验证时 C 处于 `待命 0%`（`mission_idle`）状态，**未在 C 上发起真实任务**（避免干扰联调/演示与其它板）；因此“执行中/返航/已完成”及 incoming rescue 横幅的版式没有截图回归，但它们复用同一份 `DroneRuntimeState` 的条件渲染（原 v0.2 逻辑未改）。
- `fleetSummary` 在 C 上为 `undefined`（现状为仅 coordinate/被推送时存在），实时画面右下显示“等待推送”，完整 `FleetPanel` 在有 summary 时显示（原逻辑保留）；未能在这一轮触发它。
- 密度适配：按该批板卡实际 density≈1.5 校准（vp 853×533）；未在 density=1.0 设备/模拟器复验。若要求跨密度自适应，需要追加 density 响应式处理。
- 本机 hvigor 未配置 signingConfig（沿用 v0.2 做法，外部测试证书签名）；未生成正式发布签名。未做性能/长时间运行/旋转恢复的额外测试。
- 没有修改 `server/**`、`public/**`、M3 五文件；没有改 main 分支，没有合并。
