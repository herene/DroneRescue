# v0.3.0 M2 V5 + 控制台 UI 五板部署验证（2026-12-24 09:09–09:24）

## 0. 结论

五块板重新上线后已部署最新 v0.3.0 HAP 并验证：**5/5 online、五板均 0.3.0/1000002**。先部署的 `15,623,971 B / 1ad242…` 发现冷启动后“任务信息/高度速度”停留初始 search 值；已修成 **`15,637,934 B / SHA-256 16938ee62844c071c7fe4ced1166b0213dfe7d64e8a55afc575c5f45e8c13ce9`** 并重新部署 A–E。最终版本真机验证通过。

## 1. 部署与设备

- 09:09 重新启动本机 M1 PC 后端 `server/server.js`（先前停止，8080 无监听）；09:10 五板陆续 register，`onlineCount=5`，`mission_idle`。
- 五板 TCP hdc 目标：A `.11`、B `.12`、C `.13`、D `.14`、E `.15`（均 `:8710`）。
- HAP：`hdc install -r` 成功到 A–E，`aa start`；`bm dump` 全部 `versionCode 1000002 / versionName 0.3.0`。
- A/B/C 端侧模型 sidecar 在板子维修重启后重新拉起并 `/health` 200：A YOLO pid **6844**（19091）、B DINO pid **5937**（8083，load_s≈3.73）、C Qwen pid **6226**（19092）；D/E 不加载模型。模型服务同前，无开机自启。

## 2. 冷启动 bug 与修复（重要）

第一版 UI（HAP 15,623,971）安装后，B/C 主屏的任务信息卡在**冷启动后仍显示初始 `search` 的“人员搜救 / A 区 / 搜救人员并回报”**（B 头部/系统状态已是 scout），高度速度在任务完成后仍 0。切到其它 tab 再回来才刷新为正确值。

原因：ArkUI `@Builder` 的**按值字符串参数**缓存了初始值；`TaskInfoRow(..., this.xxxLabel())`、`TelemetryRow(..., this.altitudeText())`、`BatteryGlyph(this.batteryColor())` 等状态依赖函数结果作为参数传入，不会随 `@State st` 更新重建。

本轮已在源码修复并重新构建/签名：

- `TaskInfoCard` 四行改为内联 Row，直接读取 `this.taskTypeLabel()/zoneText()/taskGoalLabel()/estimatedText()`；
- `TelemetryRow(..., kind)` 在 builder 内读 `this.altitudeText()/speedText()/headingText()`；
- `BatteryGlyph` 内部读 `this.batteryColor()`；
- `MainActionButton` 的暂停/继续文案在 builder 内按 `this.pausedLocal` 计算。

验证（见截图/日志）：

- B **冷启动 10 秒后**即显示 `火情侦察 / C 区 / 侦察火情并上报`（`final_B.jpeg` 与 B 主屏；修复前 `B_cold_correct.jpeg` 显示错误，仅留作对照）。
- 任务执行中 90% 时 B 显示 `高度 114 m / 速度 12.1 m/s / 航向 77° / 进度 90%`（`B-mission-90pct-fixed.jpeg`）。
- 点“暂停任务”后按钮变“继续任务”、角标“已暂停显示”和 Toast 出现（`B-paused-toggle.jpeg`）；随后点回继续。

## 3. 真机/真实后端验证

- **任务闭环**：修后真实触发 mission **`m_1798075345012`**（09:22:25 触发）；约 8s 后 `/api/health` 和 snapshot 确认五节点均 `completed / 100%`、`report.title=DroneRescue 救援评估报告`，随后 reset 成功回 `mission_idle`，5/5 online。截图：`pc-v5-live-report.png`。 (首个修前 mission `m_1798074998522` 已 reset；不作为最终验收。)
- **M2 V5 live**：真实 M1 8080 页面（Chrome 159 headless + 本机 GPU ANGLE / Direct3D11）`pc-v5-live-idle-3d.png` 显示 5/5 在线、全屏 3D、五机；`pc-v5-live-report.png` 显示报告。V5 结构与 43/43 验证见 `docs/evidence/2026-12-23-m2-v5/`。
- **新控制台 UI**：`final_A/B/C/D/E.jpeg` 为修后五板主屏（1280×800 真机 `snapshot_display`）。A/B/C 分别正确显示 01 search/02 scout/03 transport 的任务类型/区域/目标；B 视频为火情源文件，A 为搜救人源文件；右侧 `任务区域地图` 使用 V5 地形 albedo 缩略图 + 固定航迹/UAV 圆形动画；主屏无“模拟/估算/SIM”字样。
- **端侧模型**：`final_A_model.jpeg`（YOLO，持续识别 ON·每4s，当前帧 0 候选）、`final_B_model.jpeg`（DINO，自动得到 3 候选且 smoke/fire 分数可见，使用新 fire 采样帧）、`final_C_model.jpeg`（Qwen 模型页 idle）；A/B server.log 的 `POST /detect` 持续累计数百次，说明自动轮询仍在跑。D/E 无模型。
- 旧“v0.3.0 五板视频”仍是 **上一版 UI**；本轮只补部署验证，无新视频、无新 ZIP。

## 4. 文件

- `final_A.jpeg`..`final_E.jpeg`：五板最终主屏；`final_A_model.jpeg`/`final_B_model.jpeg`/`final_C_model.jpeg`：模型页。
- `B-mission-90pct-fixed.jpeg`、`B-paused-toggle.jpeg`：动态值和暂停按钮修复验证。
- `pc-v5-live-idle-3d.png`、`pc-v5-live-report.png`：真实 M1 上的 M2 V5 页面。
- `hvigor-build-reactfix.log`、`sign-app-reactfix.log`、`verify-app-reactfix.log`、`signed-hap-sha256.txt`、`installed-versions.txt`、`health-final.json`、`snapshot-final.json`。

## 5. 限制

- 仍无开机自启：板子再次重启后 A/B/C 的 Python sidecar 需要重跑 start 脚本（本轮已手动重新拉起）。
- Qwen 0.6B CPU 2500ms 超时→规则兜底仍成立；本轮 idle 时 C 模型卡未触发完整问答。
- 新 UI 的 1080p 视频硬解/持续识别在真机上本轮看到正常播放与检测持续（YOLO/DINO 日志/模型页），但未做性能基准；A 的 search 视频人物是小目标，YOLO 当前帧 0 候选属画面目标太小/当前采样帧，不以此否定整段召回。
- 未重打 ZIP；`releases/DroneRescue-v0.3.0-local-models-pad.zip` 已过期，最终 HAP 目前只在本机 build outputs。
