# 2026-12-23 v0.2.0 真机集成与部署证据

> 对应输入：`DroneRescue-v0.2.0.zip`（SHA-256 `09827B3B82F2597465064F87737EB4BF8AB3247BBC0FCA231D5038E4FFC005C2`），候选分支 `feature/v0.2.0-terminal-ai-advisor` 工作树。
> 本次环境：时间 15:30–15:40；PC 以太网 `10.77.0.10/24`；真实 M1 在 8080（未重启、server/public 未改）；五块板 A=`.11`（USB 板 C=`51010144473658414bb200498127ac00`）、B=`.12`、D=`.14`、E=`.15`。
> 结论：v0.2.0 已合入 Git 并构建/本地测试签名，**五块板均安装 0.2.0 并 5/5 online**；连续两轮真实五板任务 + reset 通过；AI 顾问规则兜底/“本角色不加载模型”与固定翼“盘旋值守/巡航汇总”在实机屏幕确认。没有真实本地模型推理，也没有重测真实 Want/断网/30 分钟满窗；不要把候选独立验收的模拟后端断言当真实模型结果。

## 文件清单

| 文件 | 内容 / 结果 |
|---|---|
| `m4-hvigor-v020-build.log` | 本机 API23 hvigor 构建：`CompileArkTS` 成功，`BUILD SUCCESSFUL in 15 s 313 ms`；0 ERROR，既有 M3 WARN + 无 signingConfig |
| `sign-app-v020.log` / `verify-app-v020.log` | 本地测试 CA 签名与验签：`sign-app success`、`verify-app success`（Digest verify true） |
| `final-v020-hap-sha256.txt` | 最终 signed HAP：1,205,201 字节，SHA-256 `4642b406ace61d8ac95afb506fd8079cb3934370eafb5dc77b6e305b218e3d67`；version 0.2.0 / versionCode 1000001 |
| `deploy-fiveboards-v020.log` | `scripts\deploy_5boards.ps1` 实际部署；五个目标（含 USB C）均安装/点亮/防熄屏/拉起成功，汇总 5 通过 0 未通过，exit 0 |
| `installed-versions-v020.txt` | 五板 `bm dump -n com.ache.aeromesh` 均匹配 `"versionName": "0.2.0"` |
| `snapshot-after-v020.json` / `.stderr.txt` | 真实大屏 `dashboard_register` → `snapshot.nodes` 校验 pass=true、onlineCount=5、角色 search/scout/transport/relay/coordinate 正确 |
| `health-after-v020-deploy.json` | `/api/health`: ok、onlineCount=5、onlineNodes 五项、mission_idle、disasterActive=false、aiConfigured=false |
| `live-flow-v020.json` / `.stderr.txt` | 真实五板两轮：`m_1798011235965` 16029ms、`m_1798011251993` 16036ms；fire/relay/person markers `manual:false`；两轮报告非空、reset 后 5 online/5 idle/markers cleared。脚本：`../2026-12-23-integration/live-dashboard-flow-check.js` |
| `board-A-v020-connected.jpeg` | 升级后板 A 首屏：已连接、已加载 0.2.0、AI 辅助研判入口可见 |
| `board-A-advisor-waiting.jpeg` | 板 A 待机：AI 辅助研判“等待研判/未运行模型 本地模型未配置/规则兜底（非模型输出）说明” |
| `board-A-advisor-rule-fallback.jpeg` | 板 A 真实任务进行中：AI 面板“规则兜底（非模型输出）”，原因 `LOCAL_MODEL_RUNTIME_NOT_INTEGRATED`，任务仍正常完成上报；非模型输出 |
| `board-B-connected-v020.jpeg` / `board-C-connected-v020.jpeg` | 板 B/C 升级后待机实屏：已连接、AI 辅助研判等待、可正常接收两轮任务 |
| `board-D-fixed-wing-loiter.jpeg` | 板 D 真实任务完成：状态“盘旋值守”100%，AI 面板“本角色不加载模型”，完成 `task_result` |
| `board-E-fixed-wing-cruise.jpeg` | 板 E 真实任务完成：状态“巡航汇总”100%，全队态势日志更新 |

> 历史/候选原始材料（未改）：`docs/verification/v0.2.0/Independent-Acceptance-v0.2.0.md`、`score.json`、`evidence/`、`docs/v0.2.0-终端智能辅助与固定翼扩展.md`、`scripts/tests/v020-terminal-ai/`。它们记录的是候选阶段 65/65 逻辑测试、unsigned 构建与 `releaseReady=false` 边界，不是本次真机装机的直接证据；本次另有上述真机日志/截图与 [M5 v0.2.0 报告](../../M5-v0.2.0-集成与部署报告.md)。

## 本地复跑（本次实际执行）

- 独立逻辑测试：`node scripts/tests/v020-terminal-ai/independent/run-all.mjs` → **65/65**（ai-rules 11、runtime-advisor 20、policy-prompts 6、terminal-integration 11、airframe-catalog 8、fixed-wing-motion 9；exit 0）。为了满足 harness 的候选目录/临时目录断言，通过 Junction 映射到 `%TEMP%\drone-rescue-v020\DroneRescue-v0.1.0-minimal-demo` 并设置 `DR_REPO`/`DR_TMP`/`DR_SHADOW_DIR`；未改测试与生产源码。
- 实现方自测：`node scripts/tests/v020-terminal-ai/ai/run_tests.mjs` → **56/56**；`node --test scripts/tests/v020-terminal-ai/airframe/airframe.test.mjs` → **30/30**。
- Node 版本 v24.18.0；构建/签名/验证命令与 log 见上表。

## 真机验收边界（如实）

- **通过**：五板同签名 HAP 安装/点亮/防熄屏/拉起；五板应用版本 0.2.0；5/5 online 且角色正确；两轮真实五板闭环 + reset；A 规则兜底顾问面板真机渲染；D/E 固定翼状态展示；B/C 待机 AI 面板显示。
- **未验证/未重测**：真实 GGUF/本地推理、在线 LLM（无 Key）、四机/全量 NPU/CPU 性能、真实 Want 直推 v0.2（M3 未改，本次未重新推卡）、单板断网/manual、真机低电量/越界、30 分钟防熄屏完整窗、手机横拍、v0.2 新录屏。
- **签名**：本地 SDK 测试 CA 签名；不是正式发布证书；证书/私钥未入仓。
- **注意**：板 B/C/D/E 的实屏截图在任务 reset 后拍摄待机/完成日志；A 的规则兜底截图在真实任务进行中拍摄。所有截图来自真实 hdc `snapshot_display`，未做图像伪造。
