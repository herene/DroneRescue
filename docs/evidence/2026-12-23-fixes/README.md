# 2026-12-23 12:08–12:25 缺陷修复与真实录屏证据

> 用户授权：12:08 直接修 M4 角色胶囊、双板 Want（RoboPi-03），说明 AI 在线需要什么，并自行录屏。
> 最终 HAP：`ohos-client/entry/build/default/outputs/default/entry-default-signed.hap`，**738,575 字节**，SHA-256 **`0C6594F86E4B01A939FDA532D25FF3134ECD7800E9ED821556BA7B3A1FAE8052`**。
> 最终状态（12:23）：`snapshot.nodes` 5/5 online、角色正确、idle、`missionId=mission_idle`、`aiConfigured=false`；M1 服务继续运行在 8080。

## 1. 代码修复

### 1.1 M4 角色胶囊溢出（`ohos-client/entry/src/main/ets/pages/Index.ets`）

- 问题：节点角色 `Row` 一次横排 5 个胶囊，800×1280 下 `drone_04`/`drone_05` 被裁出屏幕、不可触达；此前只能通过 preferences 注入给 D/E 设置角色。
- 修复：把角色 `Row` 包入 `Scroll()`，设置 `.width('100%')`、`.scrollable(ScrollDirection.Horizontal)`、`.scrollBar(BarState.Off)`。
- 构建/签名/部署：API23 `assembleHap` `BUILD SUCCESSFUL`（0 ArkTS ERROR，仅既有非阻断 WARN）；同一测试签名证书/密钥重签 `sign-app success`、`verify-app success`；`deploy_5boards.ps1` 安装到 5 个真实目标，**5/5 四步全成功**。
- 实机验证（板 D，真实 UI 点击）：
  1. 打开配置，横向滑动角色条：`drone_02`、`drone_03`、`drone_04`、`drone_05` 可见。
  2. 临时 `aa force-stop` 板 E 的 App，板 D 点击隐藏胶囊 `drone_05` → “保存并重连”；应用日志“已写入本机 drone_05”，真实 `snapshot.nodes`：onlineCount=4、`drone_05 online`、`drone_04 offline`。
  3. 板 D 重新滑动点回 `drone_04` → “保存并重连”；应用日志“已写入本机 drone_04”，随后恢复；重新拉起板 E App，最终 `snapshot.nodes` 5/5 online 且角色映射正确。
  - 注：第 2 步期间系统可能仍有板 E 的旧连接余量；服务器最终成功接收 D 的 `drone_05` 注册并显示节点在线，详见截图/health 时序。当前状态已恢复 D=`drone_04`、E=`drone_05`，无遗留改动。

### 1.2 双板 Want（`ohos-client/entry/src/main/ets/service/DistributedRelay.ets`）

- 问题复现：板 A 搜索发现 RoboPi-03（deviceId `3e11827e05d4a10f`），点击“绑定”后界面长停“绑定中…”，对端板 C 不弹信任框，hilog 无 bind 回调；这与之前发现的“只在发现、不能绑定”一致。
- 根因：原 `bindWithManager` 的 `bindParam` 只有 `bindLevel`/`bindType`/`targetPkgName`/`appName`。本机 OpenHarmony API23 SDK `@ohos.distributedDeviceManager.d.ts` 对 `bindTarget` 的说明要求 `appOperation` 与 `customDescription`，且未定义 `bindLevel`。缺这两个字段时设备端信任 UI 未出现（板 C 12:12 日志曾出现 SystemDialog 参数 `appOperationStr:"", customDescriptionStr:"DroneRescue..."` 仅部分显示，后按 SDK 注释补齐），`bindTarget` 回调不回。
- 修复：
  - `bindParam` 补 `appOperation`、`customDescription`，移除未使用的 `BIND_LEVEL_APP`。
  - 增加 **120 秒**绑定超时（系统要先在对端确认信任，再在发起端输入对端显示的 6 位连接码，20 秒会过早超时）；超时/失败会通过原 `onNotice` 显示原因，不再永久卡在“绑定中…”。
- 实机验证（12:12–12:13，最终 HAP 的上一轮 20s 超时版；逻辑相同只最终把超时改 120s 后重部署）：
  - 板 A 通过 UI 发现并点 RoboPi-03 的“绑定”；**板 C 实际弹出系统信任框**：`Fourfire的“AeroMesh”请求访问本机。是否信任此应用？`（显示应用用途 `customDescription`）→ 点击“始终信任”。
  - 板 C 实际弹出 6 位连接码 `939560`；板 A 弹出“连接 RoboPi-03 请输入对端设备上显示的连接码”，使用 hdc UI 输入 `939560` 并回车。
  - 板 A peer 列表 RoboPi-03 行变为 **● 已绑定**；12:15 重装最终 HAP 后重新打开分布式面板仍显示 RoboPi-03 **● 已绑定**，说明绑定状态保留。
- 限制：这里的 `939560` 是一次性连接码，已使用失效；截图保留作为 UI 证据。绑定/信任 UI 为真实系统弹窗，不是 App 自制模拟。

## 2. 真实 Want 交接（最终 HAP，连续两轮）

12:18–12:19 在真实 M1 + 真实 Chrome 大屏 + 5 真实 RoboPi 上通过真实大屏 `triggerBtn` 连续触发两轮：

| 轮次 | missionId | 板 A 点击 Want 时进度 | A 发送日志 | C 接收日志/屏幕 | 结果 |
|---:|---|---:|---|---|---|
| 1 | `m_1797999510317` | 70% | `12:18:38 已发送救援交接卡: type=PERSON_RESCUE_CARD, from=drone_01, to=drone_03, target=d0f49e…b9e` | `12:18:38 收到救援交接卡: type=PERSON_RESCUE_CARD, from=drone_01, to=drone_03, zone=A, peopleCount=1`；板 C 首屏“收到 OpenHarmony 分布式直推救援卡，来自 drone_01，A区发现被困人员(30,45)” | ✅ 两轮均收到 |
| 2 | `m_1797999533627` | 80% | `12:19:02 已发送救援交接卡`（同上） | `12:19:02 收到救援交接卡`（同上） | ✅ |

- 板 C 屏幕日志：“本机已有正式投送任务，救援卡只作提示，不重启、不另派”——说明 Want 不影响 PC 主闭环且没有重复派单。
- 截图：`board-A-push-card-ready.jpeg`（修复前一次实发准备）、`board-A-after-push-final-cycle1.jpeg`、`board-C-handoff-final-cycle1/2.jpeg`。
- 完整筛选日志：`board-A-final-handoff-send.log`、`board-C-final-handoff-receive.log`。

## 3. 真实录屏

- 成品：`docs/assets/DroneRescue-real-five-board-demo-20261223.mp4`，**1920×1080、H.264 High、yuv420p、30fps、75.27s、5,600,495 字节**；SHA-256 `429EAF6DD8DC37B59A8E7EF8F2A5EAA5941A3A309E14D140A8E8676AC3776925`（见 `final-video-sha256.txt`）。封面 `...-poster.jpg`。
- 制作方式：
  1. 在 PC 起真实 headless Chrome（CDP remote debugging），打开真实 M1 的 M2 大屏 `http://127.0.0.1:8080/`。
  2. `record_real_demo.js` 通过 Chrome **Page.startScreencast** 对真实大屏实际渲染录屏，2078 帧带时间戳 JPEG；不是 OS 桌面录屏，也不含模拟节点。
  3. 大屏真实点击 `triggerBtn` 触发两轮任务；当 DOM 中无人机卡片 drone_01 进度 ≥62% 时，脚本用 **hdc `uitest uiInput click`** 点击板 A 的“跨设备直推救援卡给绑定节点”按钮；1.3 秒后用 hdc 抓板 C 屏幕，2.2 秒后抓板 A 屏幕，均存档。
  4. 到报告可用时脚本真实点击“查看救援报告”并停留录屏，再点击“收起报告”和“重置演示”，等 5/5 online/idle 后进入第二轮。
  5. `build_demo_video.py` 用 ffmpeg 将真实录屏帧按原始时间戳编码，并拼接真实数据说明卡（片头 4s、板块标题 8s、UI 修复 6.5s、结果 5.5s）。视频由开头/说明卡（编辑生成）+ 75s 中约 51s 为真实 Chrome 画面与真实截图构成；已在片头/片尾明确标记“真实录屏 · 非概念仿真”。
- `recording-manifest.json`：pass=true；2 cycles（`m_1797999510317`、`m_1797999533627`），每轮 `wantClicked=true`、`cHandoffCaptured=true`、`reportOpened=true`、`resetDone=true`，frameCount=2078，totalElapsedMs=50456。
- 限制：本视频是 **Chrome 大屏实际渲染录屏 + hdc 真实板端抓图合成**，不含真实桌面鼠标指针/OS 任务栏；没有手机横拍五板同框。仍不能替代 checklist 第 14 项的“30 分钟防熄屏满窗 + 手机横拍备份”；真实录屏文件不能冒充手机横拍。

## 4. 构建/部署/最终状态

- 最终构建日志：`m4-hvigor-api23-build-fixes.log`（BUILD SUCCESSFUL，12:14:53 的构建输出见 final-signed-hap 时间）。
- 签名/验签：`sign-app-fixes.log`（sign-app success）、`verify-app-fixes.log`（Digest verify true、verify-app success）。
- 最终 HAP：`final-signed-hap-sha256.txt`（738575 字节 / `0C6594…8052`）。
- 最终部署日志：`deploy-fiveboards-fixed-hap.log`（5/5 四步全成功）。
- 最终只读健康与快照：`health-after-fixes.json`、`live-snapshot-after-fixes.json`（pass=true，5 online，角色正确，idle）。

## 5. 证据文件清单

| 文件 | 内容 |
|---|---|
| `m4-hvigor-api23-build-fixes.log` | 修复版 API23 构建 BUILD SUCCESSFUL |
| `sign-app-fixes.log` / `verify-app-fixes.log` | 修复版重新签名/验签成功 |
| `deploy-fiveboards-fixed-hap.log` | 修复版部署 5/5 全成功 |
| `final-signed-hap-sha256.txt` | 最终 HAP 大小/哈希/构建时间 |
| `board-D-role-chips-scrolled.jpeg` | 修复后板 D 角色条滑动到 drone_04/05 |
| `board-D-select-drone_05.jpeg` | 板 D 点选隐藏胶囊 drone_05 后，UAV-05 并写入成功 |
| `board-D-drone_05-connected.jpeg` | 板 D 以 drone_05 在线、汇总在线 4（板 E 已停） |
| `board-D-restored-drone_04.jpeg` | 板 D 点回 drone_04，日志显示由 05→04 并重连 |
| `board-C-trust-prompt.jpeg` | 板 C 真实系统信任提示（显示 DroneRescue 用途说明） |
| `board-C-connection-code.jpeg` | 板 C 显示一次性连接码 939560 |
| `board-A-bound-roboPi-03.jpeg` | 板 A 输入连接码后 RoboPi-03 显示 ● 已绑定 |
| `board-A-bound-after-reinstall.jpeg` | 最终 HAP 重装后绑定仍保留 |
| `board-A-push-card-ready.jpeg` | 12:14 上一轮构建第一轮 70% 的 Want 按钮激活态（Want 逻辑相同，后仅把超时改为 120s） |
| `board-A-push-card-sent.jpeg` | 12:14 首次成功直推的板 A 日志截图（旧构建，逻辑同） |
| `board-A-after-push-final-cycle1.jpeg` | 最终 HAP 第一轮点击后：已绑定且日志“救援卡已直推至 RoboPi-03” |
| `board-C-handoff-received.jpeg` | 12:14 首次板 C 真实收到卡片 |
| `board-C-handoff-final-cycle1.jpeg` / `...cycle2.jpeg` | 最终 HAP 连续两轮板 C 实际收到卡片 |
| `board-A-after-push-final-cycle2.jpeg` | 最终 HAP 第二轮点击后 |
| `board-A-final-handoff-send.log` / `board-C-final-handoff-receive.log` | 最终两轮 hilog 筛选（12:18:38、12:19:02） |
| `recording-manifest.json` | 真实录屏清单：动作时间线、2078 帧、2 轮 pass |
| `recording-manifest.json` 内嵌入帧摘要；完整帧只存临时目录（不提交 525MB） | — |
| `record_real_demo.js` / `build_demo_video.py` | 录屏编排脚本 / 视频合成脚本 |
| `final-video-sha256.txt` | 最终 MP4 哈希/大小 |
| `live-snapshot-after-fixes.json` / `health-after-fixes.json` | 最终 5/5 online、idle、角色正确、aiConfigured=false |
| `validate-delivery-final-fixes.txt` | 静态/证据校验 36/36 |

## 6. 仍未完成/限制

- **AI 在线模式**：无用户 API Key，无本地 LLM 服务；见 `docs/AI-online-setup.md`，当前 `aiConfigured=false`，真实报告为离线 `rule_fallback`。
- 单板断网 6s 离线/重连/manual、真机低电量/越界注入、1280×720 投影/低电量视觉、30 分钟防熄屏满窗观察、手机横拍 PC+五板同框备份未完成。
- 最终 HAP 仍是本地 OpenHarmony SDK 测试 CA 签名，不是正式发布证书。
- `local.properties` 指向本机 SDK 路径；私钥/临时签名材料未入仓。
- PPT 仍按用户之前指示暂缓；本轮真实联调视频已先完成。
