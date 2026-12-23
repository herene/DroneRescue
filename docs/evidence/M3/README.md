# M3 鸿蒙通信底座与分布式直连：M5 合入记录

> **后续进展（2026-12-23 12:25）**：M4 已合入，M5 用本机 API23 SDK 构建完整 `ohos-client`、本地测试签名并安装到 5 块真机；12:08 用户授权后，M5 仅修改 `DistributedRelay.ets` 修复 `bindTarget` 缺 `appOperation`/`customDescription` 导致绑定不弹信任框的问题，并加 120s 超时，随后重编/重签/重部署。原 M3 的其余四份源码哈希不变；`DistributedRelay.ets` 新哈希为 `a5c0048aafe9ea343e8b862a1fd2f22fc9791053d35bdfe60fca78a0378175c1`（下方哈希表为 M3 原始合入基线，不是当前最终哈希）。实机已完成 RoboPi-03 信任+连接码绑定，两轮真实任务中板 A→板 C 直推救援卡实收，录屏 75.27s 已产出。详见 [`../2026-12-23-fixes/README.md`](../2026-12-23-fixes/README.md) 与 [`../2026-12-23-integration/README.md`](../2026-12-23-integration/README.md)。下列 M3 原始证据/限制（含“双板 Want 未验证”）是 11:58 前历史；当前双板 Want 已实测通过。

> 合入时间：2026-12-23（Asia/Shanghai）
> 来源交付：`M3-鸿蒙通信底座与分布式直连.zip`（位于工作区根目录 `F:\work\OpenHarmony\20261223\`，保持原样未改动）
> 来源说明：`M3-鸿蒙通信底座与分布式直连/README.md`；独立验收终版：同包 `验收与派活/04-独立验收结果.md`（已复制为本目录 `M3-独立验收结果.md`）
> 本记录仅说明 M5 的合入动作与边界，不修改、不拔高 M3 的验收结论。

## 1. 已合入主工程的五份源码

目标目录：`ohos-client/entry/src/main/ets/`。按 ZIP 内 `源码/entry/src/main/ets/` 原样复制，未改动任何字节；复制前后 SHA-256 与 M3 `SHA256SUMS.txt` 核对一致。

| 文件（主工程相对路径） | 字节 | SHA-256 | 职责 |
|---|---:|---|---|
| `ohos-client/entry/src/main/ets/common/Protocol.ets` | 4192 | `3a88a081741219f7f225bb5b9bb5ce3f441823a1230038e59624b114e3de96e5` | 消息接口、角色/状态/事件枚举 |
| `ohos-client/entry/src/main/ets/common/NodeConfig.ets` | 4842 | `17a5465e580e7678ed48e114d7d71ff68f174cb28d9d5657c2f91bea327d7301` | 五角色预设、地址拼装、配置结构 |
| `ohos-client/entry/src/main/ets/common/ConfigStore.ets` | 5448 | `67cfd53d80b6944545489b4340ed5bbaf206588b791e4bcdf7932bba55da6de8` | preferences 持久化 |
| `ohos-client/entry/src/main/ets/service/RescueSocket.ets` | 38003 | `6f0918d1161e45761ef08ab2372e3309519ed624942f0aefe83b863315709c3a` | WS 注册/重连/事件与 HTTP 降级 |
| `ohos-client/entry/src/main/ets/service/DistributedRelay.ets` | 27467 | `ad41cf3aa8878b2dd0e21759dec6883b9544ae4b0b67313fd96a3595d091c9f5` | DeviceManager 发现绑定与跨设备 Want 救援卡 |

未合入：ZIP 内的 `可复现验证/` 是 M3 的测试探针（包名 `com.example.ohhelloworld`，测试证书），不是正式产品工程，按 M3 说明**没有**复制到 `ohos-client/`；`参考资料/`、派活书等也没有混入主工程。

## 2. 合入后必须保留的接口/集成约束（给 M4 与后续集成）

M3 实际导出形式是**类（或单例）**，与本项目接口契约的方法名一致，但 M4 调用时需按实际导出写法对接：

- `ConfigStore`：`ConfigStore` 类提供实例方法 `loadConfig(context: common.Context): Promise<NodeConfig>`、`saveConfig(context: common.Context, config: NodeConfig): Promise<void>`；另导出单例 `configStore`（`ConfigStore` 类型）。`NodeConfig` 字段为 `nodeId / role / displayName / deviceName / serverHost / transportMode`（`serverHost` 不含协议前缀，示例 `192.168.100.10:8080`；`transportMode` 为 `'ws' | 'http'`）。
- `RescueSocket`：导出 `RescueSocket` 类（不是默认实例）。M4 需自行创建实例并调用 `connect(config)`、`disconnect()`、`isConnected()`、`sendStatus`、`sendPersonFound`、`sendFireDetected`、`sendRelayReady`、`sendTaskResult`、`onConnectionChange`、`onCommand`、`onReset`、`onFleetSummary`。WS 在收到 `registered(success=true)` 后才算已连接；非主动断开 2500ms 后重连。HTTP 降级由该类内置 1500ms 看门狗和轮询，上层无需改状态机。
- `DistributedRelay`：导出 `DistributedRelay` 类。除契约方法 `init / startDiscover / bindPeer / getPeers / sendRescueCard / onRescueCardReceived / handleIncomingWant` 外，另有 `onNotice(cb: (message: string) => void): void`。
- **动态授权是硬前置**：M3 真机验证中，未授权时创建设备管理器报 `code=201`，模块不崩但 `init` 返回不代表初始化成功。M4 的 `EntryAbility` / 页面必须在首次发现或绑定前注册 `onNotice`，并请求或引导用户授予 `ohos.permission.DISTRIBUTED_DATASYNC`；未授权时不要把空列表误当“附近没有设备”。
- `handleIncomingWant(want)` 应在 `EntryAbility.onCreate` 与 `onNewWant` 中调用，以接收被系统拉起后的 `rescue_handoff` JSON。
- M3 的 WS 下行仅按 `type` 路由；真实后端接入时需按 `missionId` 在 M4/上层过滤旧轮次。HTTP 业务事件失败只告警，不缓存、不自动补发；不可据此承诺“业务事件必达”。

## 3. 可采信的验收证据与尚未验证的边界

**M3 已提供（探针工程内的源码副本与真机证据；详见本目录 `M3-独立验收结果.md` 和原始 ZIP）**：

- `Protocol.ets` / `NodeConfig.ets` / `ConfigStore.ets` / `RescueSocket.ets` / `DistributedRelay.ets` 通过 ArkTS 编译检查（探针工程内同一副本；`CompileArkTS Finished`，0 条 ArkTS 错误；正式整包尚未构建）。
- 单板探针真机验证：ConfigStore 首读/保存/重读/新进程恢复；RescueSocket WS 注册、上下行、心跳、人工断线约 2.5s 重连、服务端停机与恢复；HTTP 降级在停服和恢复窗口的轮询/重注册；DistributedRelay 未授权失败捕获、授权后设备管理器与真实发现去重、停止搜索。
- 另见 ZIP 内 `验证证据/` 原始 hilog、测试服务器日志与编译签名日志，以及 `SHA256SUMS.txt`。

**尚未验证（M5 不得写成已通过）**：

1. 真实**双板**发现绑定、跨设备发送救援卡、对端由系统拉起并接收——M3 仅做单板探针；发现的邻居不一定是本项目节点。
2. 含 M3 + M4 的**正式主工程**（`com.ache.aeromesh`）ArkTS 编译与正式签名整包尚未构建；当前只有探针测试包。
3. 与 M1 真实后端、M2 大屏、M4 五角色模拟器及五板真机全流程联调尚未完成。
4. 运行时授权流程（而非测试探针的 `atm perm` 外部授权）、绑定后的上下线刷新、HTTP 业务事件必达语义未验证。

## 4. 后续合入顺序建议

1. M4 交付后，保留 M3 五份原始文件不覆盖，只合入 M4 自己的 `model/DroneState.ets`、`service/TaskSimulator.ets`、`entryability/EntryAbility.ets`、`pages/Index.ets` 及必要工程配置/资源。
2. 将 M4 的调用与 M3 导出形式对齐（尤其 ConfigStore 单例、RescueSocket/DistributedRelay 实例化、`onNotice` 与动态权限），由 M5/全员在 DevEco Studio 用正式签名构建统一 HAP。
3. 先做 1 板注册探针（正式包），再做 2 板 Want，再做 5 板连续两遍；按 `docs/test-checklist.md` 逐项取证。
