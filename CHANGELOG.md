# Changelog

本文件记录 DroneRescue 工程的可交付版本变化。版本规则见 [VERSIONING.md](./VERSIONING.md)。

## [0.2.0] - 2026-12-23（升级候选，未发布）

**终端智能辅助与固定翼扩展。** 这是 `feature/v0.2.0-terminal-ai-advisor` 上的未提交源码候选：已真编译出未签名 HAP，但未签名、未装机，真机运行基线仍是 `v0.1.0`。详见 [v0.2.0 说明](./docs/v0.2.0-终端智能辅助与固定翼扩展.md)。

### Added / 新增

- 终端 AI 六个模块（`model/ai/`）：四类任务的规则基线、提示词、输出策略校验、预留本地运行时与 `RoleAdvisor` 非阻塞顾问。01–03 按任务里程碑请求顾问，默认规则兜底；04/05 永不调用。
- 终端界面只读顾问面板与机体能力面板；明确标注“本地模型接口已预留，当前规则模板兜底（非模型输出）”，不将顾问建议写回任务事实或协议结果。
- 固定翼档案与仿真运动：04 执行/完成后盘旋值守，05 巡航汇总，两者不再像旋翼一样直线飞向目标并悬停；仍保留旧事件、进度阈值和完成载荷。
- 独立验收脚本、证据、评分与复现命令。

### Changed / 变化

- 根 `VERSION` 升为 `0.2.0`；`AppScope/app.json5` 的应用元数据改为 `versionName: 0.2.0`、`versionCode: 1000001`。`entry/oh-package.json5` 的模块包版本保留 `1.0.0`（本机 ohpm SemVer 校验不接受主版本 0，该值不表示对外版本），未改 `module.json5`，界面没有新增应用版本文字。README、版本说明指向新文档；通信五文件、`server/`、`public/` 与已发布 `dist/` 未改。

### Fixed / 候选期发现并修复的问题

- 高危火情建议固定为 `report_fire / high / 14 / growing`；模型建议任何偏离都整份采用规则并标 `conflict`、保留 raw。低证据下模型不能伪造高危告警。
- 四类用户提示对不可信数据统一转义 `< > &` 与行分隔符，字段内的闭合标签不能逃出 `<untrusted_data>` 边界；本地运行时拒绝非字符串（含数组）返回并走规则兜底。
- Want/本地自测完成不再冒充 PC 正式投递；只有 PC 正式确认完成才反馈 `delivery_result`。库存出厂前重算重量、校验模型自报总重（容差 0.0005 kg），非法清单不采信。

### Verification / 验证边界

- 真实 hvigor `CompileArkTS` 成功、`BUILD SUCCESSFUL`；未签名 HAP 1,162,276 字节，SHA-256 `7d95f3b6921a30e8b8b8c6679010678dfee1dd5c7de201490da4e17eb9a3c041`（m4 最终源码构建；独立验收的终态重编哈希见报告）。**未签名，不可当作可安装包。**
- 独立验收终态实测：Node24 六个测试文件共 65/65 通过、退出码 0；独立验收把冻结源码复制到全新 ASCII 目录重编全量 `assembleHap` 退出码 0、34/34 tasks executed、`BUILD SUCCESSFUL in 6 s 806 ms`，无 ERROR、无 SemVer 警告，仅 5 条既有 M3 异常声明警告与无签名提示；其 unsigned HAP 同为 1,162,276 字节，SHA-256 `5f4a9154f30f890786e6436b17f8c9c60c69768f66d6bd770f4de85b4bc8faba`（哈希随构建路径/时间变化，与 m4 产物分别记录）。独立评分 **PASS、98/100、A、OpenDefects=0、releaseReady=false**；详见 [独立验收报告](./docs/verification/v0.2.0/Independent-Acceptance-v0.2.0.md)、[score.json](./docs/verification/v0.2.0/score.json) 与 [最终哈希清单](./docs/verification/v0.2.0/evidence/final-manifest.json)。评分只代表已实际验证的范围，不代表真机验收或发布就绪。
- 未接真实 GGUF、未做任何 NPU/CPU 推理；未装机、未验证真机 UI/权限/分布式 Want/息屏/性能；未提交、未打标签、未重建发布 ZIP，也不包含在 `v0.1.0` 分发包中。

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
