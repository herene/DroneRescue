# Changelog

本文件记录 DroneRescue 工程的可交付版本变化。版本规则见 [VERSIONING.md](./VERSIONING.md)。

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
