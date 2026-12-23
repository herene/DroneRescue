# Changelog

本文件记录 DroneRescue 工程的可交付版本变化。版本规则见 [VERSIONING.md](./VERSIONING.md)。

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
