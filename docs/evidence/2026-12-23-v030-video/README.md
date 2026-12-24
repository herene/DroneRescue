# DroneRescue v0.3.0 · 五板真机闭环证据视频（2026-12-23）

> **历史版本提醒（2026-12-24 09:24 更新）**：本视频录制于 **M2 V4 + 旧 M4 Pad + 旧 simfire 素材**的上一版 HAP（2,061,667 B / `6fac…`）。此后 main 已合入 M2 V5、全新控制台 UI 与新搜救人/火情视频，并已在 09:24 将修复后的最终 HAP **15,637,934 B / `16938ee6…3ce9`** 部署到五板（真机截图/任务验证见 `docs/evidence/2026-12-24-v030-v5ui-live/`）。本视频仍是真实五板 v0.3.0 上一版构建的闭环证据，但**不是当前控制台 UI 的真机录屏**。

**状态：PASS**。一轮真实五板闭环首次即通过：5/5 online idle → 真实点击触发 → 3D 轨迹与 fire / person(SOS) / relay 三标记 → 真实报告弹出 → 真实点击收起 → 真实点击 reset → 5/5 online idle 复核。未重试、无失败轮次、无模拟无人机节点。

本目录是**只增文档/证据**的交付物，未改 `app/public/server/ohos-client` 代码、未 commit、未重打 ZIP、未停 D 的 firebench 实验 app、未改任何板端模型服务。Lead 审核后提交即可。

## 1. 交付物

| 交付物 | 路径 | 事实 |
|---|---|---|
| 最终视频 | [`docs/assets/DroneRescue-v0.3.0-five-board-demo-20261223.mp4`](../../assets/DroneRescue-v0.3.0-five-board-demo-20261223.mp4) | **4,333,630 B**；SHA-256 `f3e96dc001a48985b5731c2c511a67725bb407d19a37c480318e23ab471739cf`；**66.80 s**；**1920×1080**；H.264 High / yuv420p / 30 fps；无音轨（静音）；全片解码 exit 0 且 stderr 为空 |
| Poster | [`docs/assets/DroneRescue-v0.3.0-five-board-demo-20261223-poster.jpg`](../../assets/DroneRescue-v0.3.0-five-board-demo-20261223-poster.jpg) | 357,229 B；SHA-256 `5babe76b65df79d7fc4f88891d1fb3bcf54ea768532e120e4ab19f8042353968`；1920×1080；取自正片 3D 标记时刻（23.379 s）并叠字幕带 |
| 录屏清单 | [`recording-manifest.json`](recording-manifest.json) | 215,615 B；`pass=true`；89 条 actions、53 条 stateSamples（≤1s 采样）、20 条截图记录、1822 帧的 `timestampsSec` + `receivedAtMs` 数组；**不含 base64** |
| 录屏脚本 | [`record_v030_demo.mjs`](record_v030_demo.mjs) | Node 24；真实 Chrome headless + CDP `Page.startScreencast` + `Input.dispatchMouseEvent` + hdc `snapshot_display`；可重跑 |
| 合成脚本 | [`build_v030_video.py`](build_v030_video.py) | Python 3.14 + Pillow 12 + `imageio_ffmpeg` 自带 ffmpeg 7.1；生成 slides、concat、poster、校验与 sha 文件 |
| 校验文件 | [`final-video-verification.txt`](final-video-verification.txt)、[`final-video-sha256.txt`](final-video-sha256.txt)、[`video-build-summary.json`](video-build-summary.json) | ffmpeg `-i` 输出、完整解码检查、各段时长、keyframe 选取、poster 参数 |
| 关键帧（正片源帧） | [`keyframes/`](keyframes/) | 4 张，均从真实 screencast 帧原样复制：`01-idle-3d.jpg`（frame 114）、`02-mission-3d-markers.jpg`（frame 596）、`03-report-open.jpg`（frame 849）、`04-reset-3d.jpg`（frame 1330） |
| 真机板图 | [`screenshots/`](screenshots/) | 20 张 hdc `snapshot_display` 原始 1280×800 JPEG（见 §4） |
| 原始 facts | [`facts/`](facts/) | `/api/health` 前后、bm dump 版本、WebGL2 信息、3D debug 快照、报告正文/状态、hdc targets、来源 HAP hash 引用 |
| 校验清单 | [`SHA256SUMS.txt`](SHA256SUMS.txt) | 本目录 43 个文件（除自身）的 SHA-256 |
| 合计 | 本目录 | 约 **3.0 MB**（不含 `docs/assets` 视频与 poster；远低于 20 MB 上限） |

> 原始 1822 张 JPEG 帧（357,046,324 B）留在 `%TEMP%\drone_v030_video\frames`，**不入库**；manifest 记录了帧时间戳、接收时间和临时目录。丢了帧可在现场重跑 `record_v030_demo.mjs` 重新生成。

## 2. 关键事实（均来自本轮真实读取）

- **五板同版本**：`hdc shell bm dump -n com.ache.aeromesh` 的 `applicationInfo` 实读，A/B/C/D/E 全部 `versionName=0.3.0`、`versionCode=1000002`（详见 [`facts/installed-versions.json`](facts/installed-versions.json)）。
- **同一 HAP 哈希**：`2,061,667 B` / SHA-256 `6fac1b883c06a14ab7d9d7debb2c931a1cd8dd8a8962315a50edf3d5955163f8`，来自 [`../2026-12-23-v030-autovision/signed-hap-sha256.txt`](../2026-12-23-v030-autovision/signed-hap-sha256.txt) 的签名产物记录（本轮复制为 [`facts/source-signed-hap-sha256.txt`](facts/source-signed-hap-sha256.txt)；**本轮未重签、未重打包、未对设备上的 HAP 文件重新计算哈希**，只实读了五板版本号）。
- **录制前后 `/api/health`**：`onlineCount=5`、`onlineNodes=drone_01..drone_05`、`missionId=mission_idle`、`disasterActive=false`（[`facts/health-before.json`](facts/health-before.json)、[`facts/health-after.json`](facts/health-after.json)）。
- **本轮 mission**：`m_1798025525291`；触发 → 报告弹出 **16.109 s**（`cycle.triggerToReportModalMs`）；触发 → reset 确认 **25.026 s**（`cycle.triggerToResetConfirmedMs`）。报告标题「DroneRescue 救援评估报告」，`mode` / `generatedBy = rule_fallback`（规则模板兜底，**非模型输出**），弹窗正文 758 字（[`facts/report-body.txt`](facts/report-body.txt)、[`facts/report-state.json`](facts/report-state.json)）。
- **3D 动态态势（WebGL2）**：CDP 读 `#scene3dCanvas` 的 `webgl2` context：`WebGL 2.0 (OpenGL ES 3.0 Chromium)`；`WEBGL_debug_renderer_info` 给出 `ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)`。ready 后 800 ms 内 `getScene3DState().frames` 从 5 增至 115（+110）。真实 screencast 共 **1822 帧**，时间戳跨度 **40.388 s**（约 45 fps，`everyNthFrame=2`）。详见 [`facts/webgl2.json`](facts/webgl2.json) 与 manifest。
- **3D 标记与轨迹**：`fire` 首次出现 atMs **25031**（触发后 +5.07 s），`person` **26003**（+6.04 s），`relay` **26974**（+7.01 s）；**26975** 时 `state.markers` 与 `getScene3DState().markers` 都显示 fire/person/relay 三者为 true。`facts.scene3d.atMarkers` 抓取时各机 3D `trackPoints` = drone_01 **8** / drone_02 **8** / drone_03 **6** / drone_04 **9** / drone_05 **9**（`facts/scene3d-at-markers.json`）。
- **真实操作**：CDP `Input.dispatchMouseEvent` 共 5 次点击：`#view2DBtn`（切 2D）、`#view3DBtn`（切回 3D）、`#triggerBtn`（触发）、`#reportDismissBtn`（收起报告）、`#resetBtn`（重置）。报告弹窗为本轮页面自动弹出（action `report_modal_auto_visible`，未点 `#reportBtn`）。重置后 Chrome debug state：`missionId=mission_idle`、5 台 online、全部 `status=idle, progress=0`、markers 清空、report 清空（`isIdleState` 通过）。
- **板图是只读快照**：`hdc snapshot_display` 原图；为拍端侧模型卡用 `uitest uiInput click 84/474 79` 切 A/B/C 的“实时画面 / 系统状态”标签（`hdc_tab_click` 9 次），未触发任何任务操作。触发前拍完首轮板图后再次确认页面仍是 idle；reset 后再拍五板 `idle-reset` 并再次确认 idle。
- **3D 渲染环境**：真实 Chrome **159.0.8154.113** `--headless=new`，默认 ANGLE 选用 **AMD Radeon(TM) Graphics · Direct3D11**（硬件加速；没有用 SwiftShader）。只证明真实渲染/功能，**不宣称性能基准**。

> 口径说明：`cycle.triggerAtMs=19962` 是点击被确认后立即取的 elapsed；`actions` 里 `trigger_confirmed.atMs=20049` 因为还 await 了一次 `readState()`。本文区间秒数用 `cycle` 字段计算。

## 3. 时间线（本地 Asia/Shanghai；对应 manifest `atMs`，t0=2026-12-23T11:31:45.385Z）

| 本地时间 | atMs | 事件 |
|---|---:|---|
| 19:31:45.385 | 0 | run 开始；`/api/health` 读取：5/5 online、mission_idle |
| 19:31:46.1–48.1 | ~2.7 s | A–E `bm dump` 全部 versionName 0.3.0 / versionCode 1000002 |
| 19:31:48.177 | 2793 | Chrome 启动（headless=new）；3453 ms 导航到 `http://127.0.0.1:8080/` |
| 19:31:51.712 | 6327 | dashboard ready：connected、view=3d、online 5、mission_idle；WebGL2 校验；3D frames 5→115 |
| 19:31:53.5–19:32:01.4 | 8119–16366 | hdc 拍摄五板 idle 实景（A/B/C 先切回“实时画面”）；之后仍为 idle |
| 19:32:01.902 | 16517 | **CDP `Page.startScreencast` 开录**（jpeg q82, 1920×1080, everyNthFrame=2） |
| 19:32:03.156 | 17771 | 真实点击 **2D**（view=2d，画面约 1.2 s） |
| 19:32:04.335 | 18950 | 真实点击 **3D**（view=3d） |
| 19:32:05.434 | 20049 | 真实点击 **触发**（`#triggerBtn`，cycle.triggerAtMs=19962）；mission `m_1798025525291` |
| 19:32:10.416 | 25031 | 3D/状态出现 **fire** 标记（触发后 +5.07 s） |
| 19:32:11.388 | 26003 | **person (SOS)** 标记出现（+6.04 s）；`drone_03` 开始 executing |
| 19:32:12.359 | 26974 | **relay** 标记出现（+7.01 s）；26975 三标记同时为 true |
| 19:32:13.957 | 28572 | 轮询观察到 `drone_03` 开始投送（progress 10%） |
| 19:32:21.446 | 36061 | report 状态出现且弹窗自动可见（trigger→report **16099 ms**） |
| 19:32:22.002 | 36617 | 读取报告标题/正文/状态（trigger→modal **16109 ms**） |
| 19:32:23.9–19:32:29.7 | 39500–44348 | 报告弹窗保持期间 hdc 拍 A/B/C 模型卡与 D/E 实时画面（after-report） |
| 19:32:29.785 | 44398 | 真实点击“收起报告”（`#reportDismissBtn`），modal 隐藏 |
| 19:32:30.283 | 44898 | 真实点击 reset 后轮询到 `mission_idle`、5 idle、0% |
| 19:32:30.373 | 44988 | **reset 确认**（trigger→reset **25026 ms**） |
| 19:32:32–19:32:42.2 | 46652–56801 | A/B/C 切回实时画面；hdc 拍五板 reset 后 idle 实景；health 复核 5/5 online idle |
| 19:32:42.412 | 57027 | **`Page.stopScreencast`**；frames=1822，357,046,324 B |
| 19:32:43.3 | 57934 | criteria 全部 true，写 manifest，退出 0 |

更细的 89 条 actions 与 53 条 stateSamples 见 [`recording-manifest.json`](recording-manifest.json)。节点关键状态：触发后 4 台 executing → 约 +10s 时 4 台 completed → +16.1s 时 drone_03 completed 并生成报告；reset 后全部 idle。

## 4. 真机板图（20 张 hdc `snapshot_display` 原始 JPEG，1280×800）

| 阶段 | 文件 |
|---|---|
| 待命（录制前；全五板“实时画面”，待命 0%、模拟电量 100%） | `board-A-idle-realtime.jpeg` … `board-E-idle-realtime.jpeg` |
| 执行中（触发后） | `board-A-system-yolo-online.jpeg`（执行中，**持续识别 ON·每 4s**，候选 1 / 耗时 355 ms）、`board-B-system-dino-online.jpeg`（执行中，持续识别 ON·每 4s）、`board-D-realtime-mission.jpeg`（中继执行中 60%）、`board-E-realtime-mission.jpeg` |
| C 的 Qwen 规则兜底（`drone_03` 开始投送后等约 2.7 s 截） | **`board-C-system-qwen-fallback.jpeg`**：状态 chip “规则兜底（非模型输出）”，原因“本地模型响应超时（超过 2500ms），已取消并采用规则兜底”，并明确“规则结论不是模型输出” |
| 报告后（弹窗期间） | `board-A-system-yolo-after-report.jpeg`（已完成；YOLOv5s RKNN，person 候选 0.274，耗时 375 ms，640×360，“只读候选观测：不写 person_found / fire_detected / task_result”）、`board-B-system-dino-after-report.jpeg`（已完成；GroundingDINO-tiny-360p，候选 5 / 耗时 200 ms；person/smoke/fire）、`board-C-system-qwen-after-report.jpeg`、`board-D-realtime-after-report.jpeg`（“盘旋值守” 100%，本角色不加载端侧模型）、`board-E-realtime-after-report.jpeg`（“巡航汇总” 100%，在线 5/5） |
| reset 后（全五板“实时画面”，待命 0%） | `board-A-reset-realtime.jpeg` … `board-E-reset-realtime.jpeg` |

所有板图是 hdc 抓取的真实设备屏幕；其中“实时画面”为 **simfire 合成的演示图传（SIM FEED，640×360）**，**不是真实无人机相机画面**。板端“AI 研判”里 `rule_fallback` 是 PC 规则模板兜底；C 的 Qwen 超时后也是规则结论，**不是模型输出**。端侧视觉只读观测，不改任务事实。

## 5. 视频结构（66.80 s，1920×1080，H.264/yuv420p/30fps，静音）

| 段 | 成片时间 | 内容 |
|---|---|---|
| 片头说明卡 | 0.0–4.2 s | v0.3.0 / 5 板同 HAP / 5-5 online / 来源与边界（simfire 演示图传；模型只读；真实 Chrome 录屏 + hdc 真机截图） |
| 五板同版本 montage | 4.2–9.4 s | 5 张**真实 hdc idle 截图**，五板 `0.3.0 / 1000002` |
| 真实 CDP 主录屏 | 9.4–51.0 s | Chrome 大屏 3D 默认视图→真实点击 2D→真实点击回 3D→触发→3D 轨迹/三标记→报告弹出→收起→reset→mission_idle，全部来自真实 screencast 帧（1822 帧，时长按 Chrome 帧时间戳） |
| A/B 端侧视觉 | 51.0–56.2 s | hdc 真机截图：A YOLOv5s RKNN / B GroundingDINO-tiny-360p，持续识别 ON·每 4s，只读候选 |
| C/D/E 角色卡 | 56.2–61.8 s | C Qwen 2500 ms 超时→规则兜底（非模型输出）；D/E 本角色不加载端侧模型、实时画面（演示图传） |
| 结果卡 | 61.8–66.8 s | missionId、16.1 s 报告 / 25.0 s reset、3D 三标记时序与 trackPoints、五板版本、边界 |

关键帧（从实际 screencast 帧原样复制，frame 序号即临时帧文件名 1-based；manifest 数组下标 = 序号-1）：

| 文件 | 源帧 | receivedAtMs | 内容 |
|---|---:|---:|---|
| `keyframes/01-idle-3d.jpg` | frame_000114 | 19455 | 3D idle（真实 2D→3D 点击后、触发前；mission_idle，五机基地） |
| `keyframes/02-mission-3d-markers.jpg` | frame_000596 | 30509 | 执行中 3D 轨迹 + fire/person/relay 三标记同屏（截图时刻 drone_03 30%） |
| `keyframes/03-report-open.jpg` | frame_000849 | 36365 | 报告弹窗打开（DroneRescue 救援评估报告，规则模版生成，总耗时 16.0 秒） |
| `keyframes/04-reset-3d.jpg` | frame_001330 | 46482 | reset 后 3D 基地：mission_idle，0/5 任务，五机 ON-LINE，0% |

主录屏时间戳细节：1822 帧从 `receivedAtMs=16658` 到 `57010`；`timestampsSec` 相邻间隔中位数 0.018 s、p99 0.042 s、最大 0.273 s（hdc 操作以异步子进程执行，未阻塞 CDP 帧接收）。`build_v030_video.py` 用相邻 Chrome 时间戳作为每帧 duration；concat 输入另加最后一帧 0.6 s（预期 40.988 s），实际输出 main part 41.6 s（**多 0.612 s，ffmpeg concat→30fps 的时间量化**，不影响顺序与内容）。总成片 66.80 s 在要求 50–90 s 内。

## 6. 复现

前置：Windows；Node 24（当前 v24.18.0）；系统 Chrome `C:\Program Files\Google\Chrome\Application\chrome.exe`（159.0.8154.113）；hdc `D:\OH61\ohos-toolchains-6.1.0.31\windows\toolchains\hdc.exe`；M1 已在 `http://127.0.0.1:8080/` 服务（v2.0.0）且五板在线 idle；五板前台为 `com.ache.aeromesh` 横屏。Python 3.14 + Pillow 12.3.0 + `imageio_ffmpeg`（ffmpeg 7.1 自带二进制）；字体 `C:\Windows\Fonts\msyh*.ttc`。

```powershell
cd F:\work\OpenHarmony\20261223\DroneRescue\DroneRescue

# 1) 录制一轮真实闭环（约 58 s；会真实触发/重置任务、真实点 UI；期间别操作大屏和板子）
node docs\evidence\2026-12-23-v030-video\record_v030_demo.mjs
#   → 写 recording-manifest.json / screenshots/ / facts/；frames 进 %TEMP%\drone_v030_video\frames（约 357 MB）
#   可选：--out <dir> --frames <dir> --chrome <exe> --hdc <exe> --url <url> --smoke（只 preflight+录 2.5s，不触发）
#   注意：record 会先清空本目录 screenshots/ 与 keyframes/（保留旧的需先备份）；默认输出就是本目录。

# 2) 合成最终视频 + poster + 校验（约 1–2 分钟）
python docs\evidence\2026-12-23-v030-video\build_v030_video.py
#   若 frames 不在默认位置：--frames <dir>；默认读 manifest.capture.screencastFramesDirTemp
#   → docs\assets\DroneRescue-v0.3.0-five-board-demo-20261223.mp4 / -poster.jpg
#   → keyframes/*.jpg、final-video-verification.txt、final-video-sha256.txt、video-build-summary.json
```

- 复现驱动：Chrome headless 启动后 CDP 打开 `http://127.0.0.1:8080/`（默认 3D 视图），`Emulation.setDeviceMetricsOverride 1920×1080 DPR1`；`Page.enable`/`Runtime.enable`；`Page.startScreencast`（jpeg quality 82, max 1920×1080, everyNthFrame 2）；每帧 `Page.screencastFrameAck`。真实点击用 `Input.dispatchMouseEvent`（mouseMoved/mousePressed/mouseReleased）。
- `record_v030_demo.mjs` 的 hdc 调用：`-t <ip:8710> shell bm dump -n com.ache.aeromesh`（版本）、`shell snapshot_display -f /data/local/tmp/dr-v030-video-<name>.jpeg` + `file recv`（板图）、`shell uitest uiInput click 84 79` / `474 79`（仅切标签）。板端 `uitest` 坐标来自实测布局（实时画面 text bounds 中心 84,79；系统状态 474,79）。
- 本轮环境快照：`facts/hdc-targets.txt` 5 个目标 `10.77.0.11–.15:8710`；`facts/installed-versions.json`；`facts/webgl2.json`。
- **D 的 firebench**：录制开始前约 19:30 发现 D 前台是 `com.ache.firebench`（竖屏 800×1280，正式试验 15/312），DroneRescue 在 BACKGROUND；按 lead 之前做法只执行了 `hdc -t 10.77.0.14:8710 shell aa start -a EntryAbility -b com.ache.aeromesh` 把 DroneRescue 调回前台，**没有 kill/停 firebench**（`aa dump` 显示 firebench:BACKGROUND）；之后 D 的四张 hdc 截图都是横屏 DroneRescue。录制期间未再出现 firebench。
- 本轮未调用任何模型 `/api/ask`、未重启 sidecar、未改节点配置；没有停止 D 的 firebench。

## 7. facts 与 manifest 字段

- [`facts/health-before.json`](facts/health-before.json) / [`health-after.json`](facts/health-after.json)：`/api/health` 原始返回 + `fetchedAt`（录制前后均 `onlineCount=5, missionId=mission_idle, disasterActive=false, aiConfigured=false, version=2.0.0`）。
- [`facts/installed-versions.json`](facts/installed-versions.json)：A–E `bm dump` 解析结果（`versionName=0.3.0, versionCode=1000002` + installTime/updateTime）。
- [`facts/webgl2.json`](facts/webgl2.json)：canvas 尺寸、context 是否 WebGL2、version、unmaskedRenderer、drawingBuffer、初始 3D debug state。
- [`facts/scene3d-initial.json`](facts/scene3d-initial.json) / [`scene3d-at-markers.json`](facts/scene3d-at-markers.json) / [`scene3d-at-report.json`](facts/scene3d-at-report.json) / [`scene3d-after-reset.json`](facts/scene3d-after-reset.json)：`window.__droneRescueDebug.getScene3DState()` 的只读快照（`renderer:"WebGL 2.0 (OpenGL ES 3.0 Chromium)"`、`frames`、`time`、`markers`、每机 `trackPoints`/`status`/`visual`/`screen`）。
- [`facts/report-state.json`](facts/report-state.json) / [`facts/report-body.txt`](facts/report-body.txt)：`getState().report` 原始对象与 `#reportBody.innerText`（758 字）。
- `manifest.capture`：Chrome 版本、CDP 方法、视口、帧临时目录；`manifest.frames`：`count=1822`、`timestampsSec`、`receivedAtMs`、`totalBytes`；`manifest.cycles[0]`：missionId、triggerAtMs 19962、reportPresentAtMs 36061、reportModalAtMs 36071、reportDismissedAtMs 44398、resetClickedAtMs 44807、resetConfirmedAtMs 44988 及三个耗时；`manifest.actions`：89 条；`manifest.stateSamples`：53 条（每 ≤1s 或状态变化时）；`manifest.consoleErrors=[]`，`stats.stateReadErrors=0`。
- 所有 criteria（`manifest.facts.criteria`）均 true：`versionsAllFive030, healthBefore5OnlineIdle, healthAfter5OnlineIdle, reportPresent, reportOpened, reportDismissed, resetConfirmedIdle, markers3dObserved, webgl2, screencastFrames, boardScreenshots, qwenFallbackShotCaptured, allFiveBoardsScreenshots`。

## 8. 限制与如实说明

1. **静音视频**：没有音轨；没有伪造旁白或音效。
2. **演示图传不是相机画面**：M4 实时画面叠加“演示图传 · SIM FEED”/“模拟图传·非真实无人机相机·simfire 演示帧循环”，是 simfire 合成演示输入（640×360）。视频片头/板图卡也明确标注。
3. **3D 是战术态势可视化**：地形/高度/姿态是 V4 的示意性可视，不是飞控、气动或真实任务地点；仅证明 M2 V4 WebGL2 功能与真实标记/轨迹来自 M1 协议数据。
4. **模型边界**：A YOLOv5s RKNN 与 B GroundingDINO-tiny-360p 是端侧**只读候选观测**（持续识别 ON·每 4s），不写 person_found / fire_detected / task_result；C Qwen3-0.6B Q8 只接 03 transport 旁路，单次 2500 ms，超时/失败即规则兜底——截图为“规则兜底（非模型输出）”，**不能当成模型输出**；D/E 不加载端侧模型。超时后 C 的 Qwen 服务端单飞仍可能 busy 一段时间（历史已知限制，本轮未改服务）。
5. **每轮仅 1 轮**：本轮录制 1 轮，首次即通过，无失败重试。视频只含这一轮。
6. **版本哈希来源**：HAP 大小/SHA 来自上一份 autovision 签名产物记录（已复制到 facts），本轮实读的是五板 `bm dump` 的 versionName/versionCode，未在板端重新计算已安装 HAP 文件哈希。
7. **渲染性能不宣称基准**：Chrome headless 使用 AMD Radeon 的 D3D11 ANGLE 硬件加速；`scene3d.frames` 800ms +110、screencast 1822 帧/40.388s，仅为真实运行的观察值。3D 通过真实 Chrome 渲染，不是合成画面，但 headless 与真机桌面 GPU 表现可能不同。
8. **时间量化**：主录屏帧时间戳跨度 40.388 s，ffmpeg concat→30fps 输出 main part 41.6 s（+0.612 s）；成片总长 66.80 s。事件绝对时间以 manifest 的 `atMs`/ISO 为准，视频用于展示顺序和真实画面。
9. **板图切换标签**：hdc 截图使用 `uitest uiInput click` 切 A/B/C 的“实时画面/系统状态”标签（共 9 次），这是 UI 视图切换、不是任务状态修改；在首轮板图后及 reset 后都验证过页面仍为 idle，最终 reset 也通过。
10. **D 的 firebench**：如 §6，录制前发现 D 前台 firebench，用 `aa start` 把 DroneRescue 调回前台（未停 firebench、未 kill）；D 的截图均拍到 DroneRescue。若复跑时 firebench 又到前台，需要同样先切回（或等其后台）。
11. **未完成项**：无（本轮要求的视频、poster、manifest、facts、脚本、README、sha 全部产出；未做 commit，等 lead 审核）。
12. **C 运行日志中的历史行**：`board-C-system-qwen-fallback.jpeg` 右侧运行日志保留了录制前 19:26:50 的 “WebSocket 错误 … 等待自动重连” 历史行（19:26:53 已重新连接）；录制期间五板均 online、`/api/health` 前后 5/5，非本轮错误。

## 9. 本轮新增文件（git 未提交）

```
docs/assets/DroneRescue-v0.3.0-five-board-demo-20261223.mp4
docs/assets/DroneRescue-v0.3.0-five-board-demo-20261223-poster.jpg
docs/evidence/2026-12-23-v030-video/README.md
docs/evidence/2026-12-23-v030-video/recording-manifest.json
docs/evidence/2026-12-23-v030-video/record_v030_demo.mjs
docs/evidence/2026-12-23-v030-video/build_v030_video.py
docs/evidence/2026-12-23-v030-video/final-video-sha256.txt
docs/evidence/2026-12-23-v030-video/final-video-verification.txt
docs/evidence/2026-12-23-v030-video/video-build-summary.json
docs/evidence/2026-12-23-v030-video/keyframes/{01-idle-3d,02-mission-3d-markers,03-report-open,04-reset-3d}.jpg
docs/evidence/2026-12-23-v030-video/screenshots/board-{A..E}-{idle-realtime,system-yolo-online,system-dino-online,realtime-mission,system-qwen-fallback,system-qwen-after-report,system-yolo-after-report,system-dino-after-report,realtime-after-report,reset-realtime}.jpeg（实为 20 个具体文件，见 §4）
docs/evidence/2026-12-23-v030-video/facts/{hdc-targets.txt,health-before.json,health-after.json,installed-versions.json,webgl2.json,scene3d-initial.json,scene3d-at-markers.json,scene3d-at-report.json,scene3d-after-reset.json,report-state.json,report-body.txt,source-signed-hap-sha256.txt}
```

（`git status --short` 本轮只显示上述 `docs/evidence/2026-12-23-v030-video/` 目录与两个 `docs/assets/DroneRescue-v0.3.0-*` 新文件；没有修改任何已有文件。）
