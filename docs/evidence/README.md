# 验收证据归档说明

本目录用于集中存放 `docs/test-checklist.md` 引用的真机/PC 实测证据。**仓库初始状态没有真实五板验收证据**，不要预放或伪造“通过”截图。

## 命名规范

`<阶段>_<对象>_<YYYYMMDD-HHmm>_<说明>.<扩展名>`

- 阶段：`G0`（环境）、`G1`（单板探针）、`G2`（PC 全闭环）、`G3`（统一 HAP）、`G4`（双板分布式）、`G5`（五板两遍）、`G6`（冻结彩排）
- 对象：`pc`、`board01`…`board05`、`all`
- 示例：
  - `G1_board01_20261223-1145_registered.png`（服务端注册日志截图）
  - `G2_pc_20261223-1300_verify-e2e.txt`（真实后端终端输出，含退出码）
  - `G4_board01-board03_20261223-1530_want-card.mp4`
  - `G5_all_20261223-1700_run1-dashboard.mp4`、`G5_all_20261223-1712_run2-dashboard.mp4`
  - `G6_pc_20261223-1830_fallback-phone.mp4`（手机横拍，PC+五板同框）
  - `G6_pc_20261223-1840_fallback-pc.mp4`（PC 录屏）
- 终端输出保存为 UTF-8 文本或清晰截图；动态效果保存为 mp4；关键事件保留时间戳。
- 不要将 `docs/assets/fallback-demo.mp4`（明确标注“概念仿真·非真机录屏”）复制成上述任何一项。它不能充当真实联调/真机验收证据。

## 证据索引（现场验收时填写）

| 序号 | 清单项 # | 文件名 | 采集时间 | 采集人 | 对应 `missionId` 或现象 | 备注 |
|---:|---:|---|---|---|---|---|
| 1 | | | | | | |
| 2 | | | | | | |
| 3 | | | | | | |

## 当前状态（M5 交付说明）

- **2026-12-23 12:25 最新**：用户授权后已修复 M4 角色胶囊溢出与双板 Want（RoboPi-03）绑定；重编/重签/部署最终 HAP（738,575B，SHA-256 `0C6594F86E4B01A939FDA532D25FF3134ECD7800E9ED821556BA7B3A1FAE8052`）。板 D 已通过 UI 滑动点选隐藏胶囊 `drone_05` 并恢复 `drone_04`；板 A→RoboPi-03 发现、信任、连接码、绑定成功，两轮真实任务直推救援卡且板 C 实收。真实联调录屏 `docs/assets/DroneRescue-real-five-board-demo-20261223.mp4`（75.27s）已产出。最新证据：[`2026-12-23-fixes/README.md`](./2026-12-23-fixes/README.md)；AI 在线需求见 [`docs/AI-online-setup.md`](../AI-online-setup.md)。仍缺 AI 在线外部 Key、单板断网/manual、30 分钟满窗、手机横拍、PPT。
- **2026-12-23 11:58 更新**：M1/M2/M3/M4 已合入；真实 M1 `npm test` 27/27、真实后端 `verify_e2e.js` 6/6、五块真机 `snapshot.nodes` 5/5 online、连续两轮真实五板完整流程通过。全部本机证据在 [`2026-12-23-integration/README.md`](./2026-12-23-integration/README.md) 与同目录文件。
- PC 以太网/防火墙管理员配置、API23 构建、本地测试签名 HAP、五板 deploy 5/5 成功、真实大屏截图和逐板截图均已归档；真实五板流程数据 `live-dashboard-flow-5boards.json`。
- M3 五份源码已按 SHA-256 校验原样合入，M3 单板证据仍在 `docs/evidence/M3/`。M4 角色胶囊溢出（板 D/E 的 `drone_04/05` UI 不可点）及签名范围/双板 Want/AI 在线/30 分钟满窗/备份录屏等限制见 `2026-12-23-integration/README.md` 第 4 节与 `docs/test-checklist.md`；不得把未测写成已测。
- 脚本自测 / 模拟契约服务证据位于 `scripts/tests/e2e/`，只证明工具行为；旧 fake hdc 探针自测已按最终清理移出。真实联调证据已单独归档在 `2026-12-23-integration/`，二者不可混称。
- PPT 与概念仿真演示视频按用户指示暂缓，本轮未生成；`docs/demo-script.md` 为逐页大纲、讲稿与操作口令（其中第 7 页实际录屏/视频素材仍待后续制作，不能用概念素材冒充）。
