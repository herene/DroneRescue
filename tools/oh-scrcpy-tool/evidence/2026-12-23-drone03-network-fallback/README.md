# 2026-12-23 晚：拔掉 drone_03 的 USB 后，网络回退（`networkId`）实测恢复五格

> 用户反馈：“我把 USB 拔了，现在也不行，还是看不见 03，但是能 ping 通，你排一下。”
> 最终结果：补上 `drone_03` 的网络回退地址后，19:14 网络恢复可达时点“重试失败设备”，日志自动 `tconn 10.77.0.13:8710` 成功并解码 drone_03 的第一帧；19:15:15 窗口 **已连接 5/5**，五路真实视频，`/api/health` 也 5/5。全量测试 **78 项通过**。

## 1. 问题：USB 配置板没有网络回退候选

原来 `devices.json` 里 `drone_03` 只有：

```json
{"nodeId": "drone_03", "hdcId": "51010144473658414bb200498127ac00"}
```

USB 拔掉后 hdc 目标消失，即使 `10.77.0.13` 网络恢复可达，启动器也没有网络候选可 `tconn`；`build_device_plan` 缺目标时还把 `deviceId` 回退成 USB 串号，所以点“重试失败设备”永远拿 USB 串号去安装，看到的就是“未找到可用 HDC 目标”/“服务端安装失败”。

## 2. 现场排查（19:09–19:14）

| 检查 | 结果 |
|---|---|
| `hdc list targets` | `.11/.12/.14/.15`；没有 USB 串号、没有 `.13` |
| `/api/health` | `onlineCount=4`（01/02/04/05），不含 03 |
| 19:09–19:13 PC `ping 10.77.0.13` | 4 次中 3 次超时、1 条 `Destination host unreachable` |
| PC → `10.77.0.13:8710` | 3 次 TCP 均 `TimeoutError`（约 1.2 秒） |
| ARP/邻居表 `.13` | `Incomplete / 00-00-00-00-00-00`，全表找不到 C 网口 MAC `1a:d2:d5:24:36:0a` |
| 10.77.0.0/24 扫描 | ping 只有 PC `.10` + `.11/.12/.14/.15`；8710 只开这 4 台 |
| `hdc tconn 10.77.0.13:8710` | 5 秒超时，目标列表不变 |
| 旧 WLAN 地址 `192.168.0.144` | ping、TCP 8710/8080 都超时 |
| **19:14:02 之后重新检查** | **`ping 10.77.0.13` True、TCP 8710 open**（网络此时恢复/抖动回来） |

所以当时 **从 PC 到 `.13` 在 IPv4/ARP/TCP 层确实不通，不是工具跳过它**；而在 19:14 它恢复可达后，旧配置仍然不会尝试 `.13`（因为没有 `networkId` 候选）。详细快照见 `diagnosis-drone03-network.txt`；它反映的是 19:09–19:13 时段，19:14 的恢复情况见下文。

## 3. 代码修复

- `devices.json` 为每个 nodeId 增加可选 `networkId`。`drone_03` 的网络回退为 `10.77.0.13:8710`，其他板为其现有网络地址。
- `multi_launch.ensure_network_targets` 同时检查 `hdcId` 与 `networkId`：USB 串号会跳过；`networkId` 不在 `hdc list targets` 但 TCP 8710 可达时自动 `hdc tconn`，然后重新读取 targets；tconn 后 `auto_map` 读板端 prefs 映射回 `drone_03`。
- `build_device_plan`：USB hdcId 不存在但配置了 `networkId` 时，`deviceId` 保留网络回退地址（`available=false` 隔离占位），所以窗口运行中点“重试失败设备”也会尝试网络 `tconn`；选择目标时 USB 仍优先于网络。
- `FleetSlot._ensure_hdc_target()`：每次连接/重试都检查本格目标；网络地址不在列表但 TCP 可达就自动 tconn，恢复后徽标更新为 `NET`。
- `--dry-run` 输出包含 `networkId`；`--no-tconn` 可关闭启动时自动重连。

## 4. 实测：19:14 网络可达后，03 通过网络回退恢复

- **19:12 启动新代码**：`[hdc] 10.77.0.13:8710 不在 HDC 目标列表，TCP 8710 不可达 → 跳过自动 tconn`。窗口 4/5，03 黑屏显示 `未找到可用 HDC 目标 (auto_map=True; configured=USB串号; networkId=10.77.0.13:8710)`，且该格 `deviceId` 已回退为 `.13`。见 `five-grid-03-unreachable-with-networkId.png`。
- **19:14:02 网络恢复后点重试**：第一次尝试时 TCP 仍超时；再次重试时日志出现
  ```
  [19:14:03.980] drone_03 10.77.0.13:8710 不在 HDC 目标列表但 TCP 8710 可达；自动 tconn 重连…
  [19:14:04.333] drone_03 tconn 10.77.0.13:8710: success=True Connect OK
  [19:14:04.735] drone_03 自动 tconn 成功，已进入 HDC 目标列表
  [19:14:13.982] 第一帧图像已解码，连接成功
  ```
  随后 03 显示了板子画面。
- **19:14:18–19:14:39 网络抖动/其他板掉流**：hdc 目标仍在，但 01 断开、02/03 watchdog 无新帧，watchdog 只把对应格置为“连接不上”，其他格继续。再点一次“重试失败设备”，01/02/03 于 19:15:01–02 重新解码第一帧。
- **19:15:15 最终结果**：窗口右上 **已连接 5/5**；01/02/03/04/05 五路实时 FPS 17–23；03 为 `NET` 徽标；`hdc list targets` 五个网络目标（`.11/.12/.13/.14/.15`），`/api/health` `onlineCount=5`、`onlineNodes` 全部五项。证据 `five-grid-all-five-after-network-fallback.png`。
- **测试**：新增 3 条测试（`tests/test_fleet_plan.py` 2 条 USB 拔掉→networkId；`tests/test_hdc_tconn.py` 1 条 networkId 自动 tconn）。全量 `python -m unittest discover -s tests -p "test_*.py"` → **Ran 78 tests / OK**。

## 5. 证据文件

| 文件 | 说明 |
|---|---|
| `five-grid-all-five-after-network-fallback.png` | 19:15:15 最终截图：5/5，drone_03 网络画面恢复，五路实时视频。 |
| `five-grid-03-unreachable-with-networkId.png` | 03 网络当时不可达时的新代码截图：4/5，03 错误里列出 networkId=10.77.0.13:8710。 |
| `dryrun-after-usb-unplug.log` | 网络不可达期的 dry-run：03 保留 `.13` 回退候选；01/02/04/05 available。 |
| `startup-with-networkId.log` | 19:12 新配置启动日志。 |
| `client-log-drone03-recovery.log` / `recovery-log-excerpt.txt` | 从 tconn `.13`、第一帧、短暂掉流到 5/5 的完整/摘录日志。 |
| `diagnosis-drone03-network.txt` | 19:09–19:13 网络不可达的 ping/TCP/ARP/扫描/tconn 快照。 |
| `hdc-targets.txt` / `health.json` | 网络不可达期的 4 目标 / 4 在线快照。 |
| `hdc-targets-after-recovery.txt` / `health-after-recovery.json` | 恢复后的 5 目标 / 5 在线快照。 |
| `unittest-78cases.log` | 全量 78 项测试通过日志。 |

## 6. 注意

- 这台现场的网络会抖动：19:09–19:13 `10.77.0.13` 的 ARP/TCP 8710 确实不通，19:14 恢复。HDC 是否可用仍看 `hdc list targets`/`hdc tconn`，不能只看 ping；如果目标再次丢失且 TCP 8710 可达，点“重试失败设备”/F5 会重新 tconn。
- 若 USB 之后重新插上，`auto_map` 仍优先 USB 序列号（现有逻辑）。
- 网络恢复后如果视频流停在旧帧，8 秒 watchdog 只标该格；再次点“重试失败设备”可只重连未连接的格（19:15 实测 5/5）。
