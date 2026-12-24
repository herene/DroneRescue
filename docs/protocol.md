# 通信协议

DroneRescue 的所有业务消息使用统一 JSON：默认走 WebSocket（`ws://<PC>:8080/ws`），HTTP 降级路径为 `POST /api/node/heartbeat` 与 `POST /api/node/event`，健康检查为 `GET /api/health`。本文件为常用消息摘要；字段与完整定义以 `server/protocol.js` 与 `ohos-client/entry/src/main/ets/common/Protocol.ets` 为准。

| 方向 | 主要 type | 作用 |
|---|---|---|
| 设备 → M1 | `register`、`status`、`person_found` / `fire_detected` / `relay_ready`、`task_result` | 注册；约 1.5 s 周期状态心跳；人员、火情、中继事件；任务结果。 |
| M1 → 设备 | `registered`、`command`、`reset`、`fleet_summary` | 注册确认；任务下发；复位；给 05 的全队摘要（约每 2 s 或状态变化时）。 |
| 浏览器 → M1 | `dashboard_register`、`trigger_disaster`、`reset_demo`、`manual_step` | 订阅大屏；触发任务；复位；演示手动步进。 |
| M1 → 浏览器 | `snapshot`、`node_update`、`event_log` | 初始全量快照；节点增量更新；事件日志。 |

关键约束：设备启动后发 `register`，M1 回 `registered`；设备约每 1.5 s 发一次 `status`，M1 超过 6 s 未收到判离线；重连后重新注册并重新订阅 `snapshot`。任务命令 `command` 与 `reset` 由 M1 下发；浏览器只负责展示与触发，不直接连接设备。

更完整的系统架构、任务流程与安全护栏见 [整体工作文档](../DroneRescue-v0.3.0-整体工作文档.md) 第 2 章。
