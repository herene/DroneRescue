# v0.3.0 最终集成证据（2026-12-23）

完整结论与限制见 [M5-v0.3.0 集成与部署报告](../../M5-v0.3.0-集成与部署报告.md)。本目录保留最终提交的客观快照：

- `hvigor-build-v030.log`：合并后最终 API23 `assembleHap` 日志（`BUILD SUCCESSFUL in 16 s 46 ms`）。
- `sign-app.log` / `verify-app.log` / `signed-hap-sha256.txt`：初版（持续识别之前）的本地测试 CA 签名/校验；初版 HAP 2,051,126 B，SHA-256 `a5bd26119baa0a529b45633c2d6199b9cb1bb2c2f79d27bb81fa8dd25114d843`。**当前最终 HAP 是 2,061,667 B / `6fac1b883c06a14ab7d9d7debb2c931a1cd8dd8a8962315a50edf3d5955163f8`，证据见 `../2026-12-23-v030-autovision/`。**
- `installed-versions.txt`：A/B/C 均读到 `versionName=0.3.0 / versionCode=1000002`（C 在意外重启前已装好，重启后 `bm dump` 仍为 0.3.0）。
- `model-services-health.txt`：A/B/C 三名模型 sidecar 的最终 `/health` 均 ready。
- `health-final.json` / `snapshot-final.json`：最终 M1 `/api/health` 与真实 WebSocket `snapshot`；`onlineCount=3`、在线 `drone_01, drone_02, drone_04`，其余节点 offline。

三条子线/模块证据：

- 模型服务：[model-services](../2026-12-23-v030-model-services/README.md)（A/B/C 部署、YOLO/DINO/Qwen smoke、D 只读包来源、脚本）。
- 模型 App：[model-app](../2026-12-23-v030-model-app/README.md)（Qwen backend/bootstrap、VisionClient、测试与真实 HTTP smoke）。
- 模型 UI：[ui-model](../2026-12-23-v030-ui-model/README.md)（Pad 模型卡、A/B 视觉自检与 C Qwen 规则兜底真机截图）。
- M2 V3：[m2-v3](../2026-12-23-m2-v3/README.md)（真实 Chrome/临时 M1 验证、截图、协议形状）。
- M2 V4 3D 动态态势（随后追加合入 v0.3.0）：[m2-v4](../2026-12-23-m2-v4/README.md)（V4 12 文件哈希、WebGL2 39/39 / 原样 38/39 favicon 说明、真实 8080 只读 3D 截图）。`public/` 以 V4 为准，V3 证据保留为历史。
- M4 Pad：[m4-drone-pad](../2026-12-23-m4-drone-pad/README.md)（横屏改版、演示图传、构建/签名/真机截图）。

**状态限制**：C 在本轮中意外重启后 eth1 虽 carrier=1、IP=10.77.0.13，但 PC/同网段 ping 与 TCP 不通；E 从约 16:49 起不在 hdc 目标；D 按用户要求未触碰，仍为 v0.2.0。故本证据不声称 5/5 online，也没有 v0.3.0 五板完整任务闭环。C 的 Qwen sidecar 已重启（pid 2639）且 loopback `/health` 200，但 C 的 App/M1 连接离线。

**V4 追加备注（18:57）**：`public/` 已更新到 M2 V4（3D 动态态势）；OHOS HAP 未变，仍为上述签名哈希。旧 `releases/DroneRescue-v0.3.0-local-models-pad.zip` 是 V4 合入前产物，已过期；按用户要求本轮未重新打包，待板端中断排查结束后再重打。

**持续识别追加备注（19:15）**：01/02 视觉自检改为默认 4s 自动轮询，HAP 重签为 `6fac1b88…63f8` 并已装 A/B；初版 `a5bd…` 与旧 ZIP 都已过期。板端 sidecar 仍无开机自启，用户重启后需运行 start 脚本。

**五板最终取证补充（19:31–19:32）**：用户排查后 C/E 恢复，C/D/E 已补装当前 HAP；最终五板均 0.3.0/1000002、`/api/health` 5/5 online。真实 Chrome + 真实 8080 + M2 V4 录到一轮完整闭环 `m_1798025525291`（trigger→报告 16,099 ms，reset 后 5/5 idle）；视频 `docs/assets/DroneRescue-v0.3.0-five-board-demo-20261223.mp4`，证据 `docs/evidence/2026-12-23-v030-video/`。18:22 的 3/5 在线仅为历史快照。
