# DroneRescue 五台 RoboPi 身份与有线网络台账

> 最近更新：2026-12-23 12:25（Asia/Shanghai）
> 用途：登记 **物理编号 ↔ 角色 ↔ 设备名 ↔ 有线接口/IP/MAC**，供装机、配置和验收对号。
> **本台账不是上线判定本身**；上线以 `register` 成功后大屏 `dashboard_register` 返回的 `snapshot.nodes` 为准。本文第 3 节记录当次实测结果。

## 1. 最终角色与网络映射（用户 11:25 地址图 + 11:40 确认顺序）

用户提供的最终地址图见证据 [user-provided-final-board-addresses.jpg](./evidence/2026-12-23-integration/user-provided-final-board-addresses.jpg)。用户确认 **板 A→drone_01、B→drone_02、C→drone_03、D→drone_04、E→drone_05**，对应物理编号 01–05 / 负责人不变。

| 物理编号（背面标签） | 现场板标识 | 设备名 `deviceName` | `nodeId` | 角色 `role` / 显示名 | 负责成员 | 有线接口 | 当前 IPv4 | 当次 ARP / 设备 MAC（可能随机化） | 本次 hdc 安装目标 | 当前状态 |
|---|---|---|---|---|---|---|---|---|---|---|
| **01** | 板 A | RoboPi-01 | `drone_01` | `search` 人员搜索无人机 | 成员 4 | `eth1` | `10.77.0.11` | `fa:ba:44:3c:bf:cd` | `10.77.0.11:8710` | ✅ 已装同签名 HAP、已配置并上线 |
| **02** | 板 B | RoboPi-02 | `drone_02` | `scout` 火情侦察无人机 | 成员 2 | `eth1` | `10.77.0.12` | `5e:37:ea:19:5b:7d` | `10.77.0.12:8710` | ✅ 已装同签名 HAP、已配置并上线 |
| **03** | 板 C | RoboPi-03 | `drone_03` | `transport` 物资运输无人机 | 成员 5 | `eth1` | `10.77.0.13` | `1a:d2:d5:24:36:0a` | USB：`51010144473658414bb200498127ac00` | ✅ 已装同签名 HAP、已配置并上线；经 hdc 只读 `ifconfig eth1` 核对 IP/MAC 与板 C 一致 |
| **04** | 板 D | RoboPi-04 | `drone_04` | `relay` 通信中继无人机 | 成员 3 | **`eth0`**（不是 eth1） | `10.77.0.14` | `82:11:c6:2e:f6:bf` | `10.77.0.14:8710` | ✅ 已装同签名 HAP、已配置并上线 |
| **05** | 板 E（第五块） | RoboPi-05 | `drone_05` | `coordinate` 综合协调无人机 | 成员 1 | `eth1` | `10.77.0.15` | `96:52:04:02:75:9e` | `10.77.0.15:8710` | ✅ 已装同签名 HAP、已配置并上线 |

**配置事实（如实记录）**

- 5 块板均通过 `hdc -t <目标> install -r entry-default-signed.hap` 安装同一份本地测试签名 HAP。**最终（12:10 修复版）为 738,575 字节，SHA-256 `0C6594F86E4B01A939FDA532D25FF3134ECD7800E9ED821556BA7B3A1FAE8052`**；初版 740,022 字节（SHA-256 `A01755A8…38C3`）是 11:58 前历史，已被修复版替代。两次均通过脚本完成点亮、30 分钟防熄屏、`aa start`（均最终 5/5 通过；首轮 .12 的拉起遇到一次系统启动并发，重试成功；.14/.15 曾存在旧签名包，卸载旧 `com.ache.aeromesh` 后重装成功）。
- 所有 5 台均授予了 `ohos.permission.DISTRIBUTED_DATASYNC` 运行时权限（弹窗选择“允许”）。
- 板 A/B/C 在应用内配置：A 用默认 `drone_01`，B 选 `drone_02`，C 选 `drone_03`；输入地址均为 **`10.77.0.10:8080`**。初版 11:48 时板 D/E 因角色胶囊被裁切不可点，曾用 preferences 写入并重启完成设置并上线；**12:10 修复版把角色条改为横向 Scroll 后，已实测板 D 通过 UI 滑动并点击隐藏胶囊 `drone_05` 重连，再点击 `drone_04` 恢复中继角色；最终角色仍为 D=`drone_04`、E=`drone_05`，5/5 online**。证据见 `docs/evidence/2026-12-23-fixes/`。
- 板端应用的“指挥中心地址”字段实际要求 **`host:port`**，必须填 `10.77.0.10:8080`；只填裸 IP `10.77.0.10` 时 M3 `buildWsUrl` 会拼成默认 80 端口的 WS 地址而连接失败。这里“板端 PC IP 填 `10.77.0.10`”指网络层 IPv4；在 M4 实际 UI 里的“指挥中心地址”输入值是 `10.77.0.10:8080`。

## 2. PC 指挥中心（有线板端口已由管理员配置）

| 字段 | 最终实测值 | 说明 |
|---|---|---|
| PC 主机名 | `TIAN` / `Tian` | 本机只读查询 |
| 板端通信口 | **`以太网`**（Realtek PCIe GbE Family Controller，Index 2） | 接交换机；`setup_firewall.ps1 -InterfaceAlias '以太网'` |
| PC 以太网 MAC | `9C-2D-CD-37-1A-43` | 仅 PC 网卡，不是 RoboPi |
| **PC 以太网 IPv4** | **`10.77.0.10/24`**，`Manual`，`Preferred` | **2026-12-23 11:26 已由管理员实际应用**；配置前曾为 APIPA `169.254.241.231/16`（历史记录见第 4 节） |
| PC 以太网默认网关 | **空（未配置）** | `Get-NetIPConfiguration -InterfaceAlias '以太网'` 的 IPv4DefaultGateway 为空；仅 WLAN 保留默认路由 |
| PC 以太网路由 | `10.77.0.0/24` 直连，链路 Up 1 Gbps | 管理员设置后本机 `ping 10.77.0.11`–`.15` 全部回复 TTL=64，ARP 表 MAC 与用户提供的当次值一致 |
| **板端目标 URL** | **`ws://10.77.0.10:8080/ws`** | M4 应用“指挥中心地址”填 `10.77.0.10:8080` |
| 防火墙规则 | `DroneRescue-TCP-8080`：Enabled=True，Inbound，Allow，TCP 8080，Profile=Any | 2026-12-23 11:27 由管理员运行 `setup_firewall.ps1` 创建并复查通过 |
| WLAN（仅上网、不作板端地址） | DHCP，随热点变化：记录时 `10.13.78.104/24`，运行中另见 `10.157.48.182/24`；SSID `HJY Find X9 Pro` | **仅互联网访问**，不承载板端通信；不得写入板端“指挥中心地址” |

`setup_firewall.ps1` 在管理员配置完成后再次运行（exit 0）输出：`[通过] 网卡 '以太网' 已配置为 10.77.0.10/24`、统一地址 `ws://10.77.0.10:8080/ws`、`[完成] 入站规则 'DroneRescue-TCP-8080' 已就绪`。配置前 APIPA 状态也实测过：脚本显式告警 169.254.241.231/16、不输出 `ws://169.254.*`，指定 `-InterfaceAlias 'WLAN'` 时明确拒绝。证据见 [clean evidence](evidence/2026-12-23-integration/README.md)。

## 3. 上线与五板联调的实测结果（只看 WebSocket/snapshot）

**上线判定唯一口径**：正式应用经 WebSocket `register` 注册成功，指挥端发送 `dashboard_register` 后收到的 `snapshot.nodes` 中**恰有 5 个节点 `online === true`** 且 `nodeId`/`role` 正确，才算五机上线。`ping` 通、交换机链路亮、ARP 有 MAC、`hdc list targets` 数量都**不能作为**上线证据；`hdc` 仅用于装机与只读诊断。

- **11:48 实测 5/5 online**：`dashboard_register` 返回 `snapshot.nodes` 中 `drone_01`–`drone_05` 全部 `online:true`，角色依次 `search/scout/transport/relay/coordinate`，`deviceName` 为 `RoboPi-01`–`05`，`onlineCount=5`；证据 [live-snapshot-5of5.json](./evidence/2026-12-23-integration/live-snapshot-5of5.json) 与 [health-after-two-live-cycles.json](./evidence/2026-12-23-integration/health-after-two-live-cycles.json)。
- **11:50–11:51 连续两轮真实五板完整流程通过**：由大屏客户端对真实 M1 服务端触发灾情，未模拟任何无人机。两轮均：
  - `fire_detected` / `relay_ready` / `person_found` 标记为设备真实上报（`manual:false`），大屏收到 fire/relay/person 三个标记及正确坐标/半径；
  - M1 自动向 `drone_03` 派发投送到 `(30,45)`；
  - 5 个真实节点全部到 100% `completed`，大屏收到非空救援评估报告（`rule_fallback`，因未配置 LLM Key）；
  - `reset_demo` 后 `snapshot` 显示 5/5 `online`、5 台全 `idle`、三个 marker 全部清空，`missionId=mission_idle`。
  - 第 1 轮 `m_1797997826237`，第 2 轮 `m_1797997842262`，各约 16.0 秒。证据 [live-dashboard-flow-5boards.json](./evidence/2026-12-23-integration/live-dashboard-flow-5boards.json)（脚本 [live-dashboard-flow-check.js](./evidence/2026-12-23-integration/live-dashboard-flow-check.js)）。**这不是 M1 单机模拟器，也不是 `verify_e2e.js` 的模拟节点。**
- **真实大屏截图**：`dashboard-real-5online-1920x1080.png` 为真实 Chrome + 真实 M1 服务端 + 5 块真机在线时抓取，页面文本含 `已连接`、`5 / 5 在线`，5 张状态卡均“待命/电量 100/信号 中”。证据位于 same evidence 目录。
- 各板实机屏幕：`board-A-connected.jpeg` … `board-E-connected.jpeg`，均显示“已连接指挥中心”或对应角色登录成功；板 E 显示“全队态势更新：在线 5，执行中 0，已完成 0”。
- **真实后端协议 E2E**（在接入物理板之前、同一 M1 服务端 8080 上由 `verify_e2e.js` 模拟 5 节点执行）通过 6/6，stdout 精确 `ALL 6 E2E CHECKS PASSED`，见 `e2e-real.stdout.txt`/`e2e-real.stderr.txt`/`e2e-real.exit.txt`。真实五板完整流程使用上面的独立 live check，不与物理板争用节点连接。

## 4. 已知缺陷、限制与待确认

1. **【已解决】M4 UI 角色胶囊裁切**：原 `Index.ets` 节点角色 Row 在 800px 下把 `drone_04`/`drone_05` 裁出屏幕。12:10 修复为 `Scroll()` + `.scrollable(ScrollDirection.Horizontal)` 后重编/重签/重部署，板 D 实测滑动可见并可点击隐藏胶囊，完成 `drone_04→drone_05→drone_04` 的 UI 切换与真实重连；已不再需要 preferences 绕过（当前配置/绑定在重装后仍保留）。
2. **板端地址字段需带端口**：M3 `NodeConfig.serverHost` 是 `host:port`；`buildWsUrl` 不会自动补 8080。实际 UI 输入 `10.77.0.10` 会连 80 端口失败，正确输入 `10.77.0.10:8080`。文档已注明；如果产品要求用户只填裸 IP，需 M3/M4 后续修改代码。
3. **签名范围**：本次 `entry-default-signed.hap` 是用 OpenHarmony SDK 自带测试 CA/本地生成的 `drone-rescue-app` release profile 签名并 `verify-app success`，可安装到当前开发板；不等同于华为/竞赛正式发布证书或线上应用商店签名。
4. **AI 在线模式未验证**：当前未配置 `LLM_API_URL`/`LLM_API_KEY`/`LLM_MODEL`，本机也无本地 LLM 服务；真实流程报告均为 `rule_fallback`。需要用户提供可用的 OpenAI 兼容 URL/Key/模型（3 秒内响应），具体要求与启动方式见 `docs/AI-online-setup.md`。
5. **【已解决】双板 Want 绑定卡住**：API23 `bindTarget` 的 `bindParam` 必须包含 `appOperation` 和 `customDescription`（原先缺这两个字段、只传了 `bindLevel`，对端信任弹窗未出现、回调不来）。12:12 修复 `DistributedRelay.ets` 并加 120 秒超时后：板 A 发现 RoboPi-03 → 板 C“始终信任”并显示连接码 `939560` → 板 A 输入 → 对端显示“● 已绑定”；重装后仍显示已绑定。12:18/12:19 两轮真实任务中，板 A 均直推救援卡、板 C 实际收到（`PERSON_RESCUE_CARD`），本地已有正式投送任务，只提示不另派。checklist 第 9 项更新为通过；证据见 `docs/evidence/2026-12-23-fixes/`。
6. **30 分钟防熄屏**：已执行 `power-shell timeout -o 1800000` 且命令成功，但尚未等到 30 分钟完整观察窗口；不要提前写成已验证满 30 分钟。
7. **MAC 随机化**：所列 `.11`–`.15` MAC 为当次 ARP/设备值，可能重启/重连后变化；稳定身份以物理编号/标签为准。板 D 的有线口是 `eth0`，不是 `eth1`，排障时勿套用 `eth1`。
8. **历史状态**：管理员配置前 `以太网`曾为 APIPA `169.254.241.231/16`；`setup_firewall.ps1 -InterfaceAlias '以太网'` 对该状态会明确提示/告警，脚本已通过 24 项 fake hdc 自测（其中 APIPA 与非管理员分支在配置前实测；配置后因环境条件跳过，不伪称当前仍 APIPA）。WLAN `10.13.78.104`（后为 `10.157.48.182`）只是上网热点，**从未也应继续不**作为板端地址。
9. **真实联调录屏**：12:18–12:19 已录 75.27s 真实 MP4（`docs/assets/DroneRescue-real-five-board-demo-20261223.mp4`），源为真实 Chrome CDP `Page.startScreencast` + hdc 板 A/C/D 实时截图；不是 OS 桌面带鼠标录屏，也不是概念仿真。手机横拍 PC+五板同框备份仍未拍，PPT 仍暂缓。

## 5. 证据与相关文档

- 本次完整证据索引：[docs/evidence/2026-12-23-integration/README.md](./evidence/2026-12-23-integration/README.md)
- 修复与录屏证据：[docs/evidence/2026-12-23-fixes/README.md](./evidence/2026-12-23-fixes/README.md)
- 验收表：[docs/test-checklist.md](./test-checklist.md)
- 逐页汇报脚本：[docs/demo-script.md](./demo-script.md)
- 运维脚本自测：[scripts/tests/ops/README.md](../scripts/tests/ops/README.md)
- 协议真后端 E2E 脚本：[scripts/verify_e2e.js](../scripts/verify_e2e.js)
- M3 合入记录：[docs/evidence/M3/README.md](./evidence/M3/README.md)
