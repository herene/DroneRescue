# 2026-12-23 晚：`ping` 通但五宫格大量“连接不上”的排查与自动 HDC tconn 重连

> 用户反馈：“我感觉 ping 都能 ping 通，为什么都显示不出来呢？”
> 结论：**`ping` 只能说明 IP 层/部分 TCP 服务可达，不等于 `hdc list targets` 里有这个 HDC 目标。** 网络 HDC 会话会从目标列表消失；旧工具只看 `list targets`，不会自动 `hdc tconn`，旧“重试失败设备”也只会报“服务端安装失败”。
> 工具路径：`F:\work\OpenHarmony\20261223\oh-scrcpy-tool`。

## 1. 现场诊断（18:57–19:00）

| 检查 | 结果 |
|---|---|
| `/api/health` | `onlineCount=2`，`onlineNodes=["drone_04","drone_05"]` |
| `hdc list targets` | 只有 `10.77.0.14:8710` |
| ICMP ping | `.11=False`、`.12=False`、`.14=True`、`.15=True` |
| TCP 8710 连接 | `.11=True (31ms)`、`.12=超时`、`.14=True`、`.15=True` |
| 手工 `hdc tconn 10.77.0.15:8710` | `Connect OK`，`list targets` 立刻多出 `.15:8710` |
| 手工 `hdc tconn 10.77.0.11:8710` | `Connect OK`（尽管 ICMP ping 为 False） |

关键矛盾现场：**drone_05 的 ping 通、DroneRescue 健康检查也在线，但 `hdc list targets` 没有它**，因此旧工具在这一格显示“未找到可用 HDC 目标”。用户点击“重试失败设备”后，旧重试没有先 `tconn`，直接走安装，看到的就是“服务端安装失败”。另外 `.11` 的 ICMP 不通但 TCP 8710 可连，说明 **不能拿 ping 当作 HDC 可用的判据**。

## 2. 修复

- `multi_launch.py` 新增 `network_host_port` / `tcp_reachable` / `ensure_network_targets`：
  - 启动时先 `hdc list targets`；对 `devices.json` 中配置的网络 `hdcId`，如果不在目标列表里但 **TCP 8710 可达**，自动执行 `hdc tconn <id>`，然后重新读取目标列表。
  - 不依赖 ICMP；TCP 不可达直接跳过（不会让启动挂 30 秒）。`tconn` 子进程有 6 秒超时；失败仍保留该格“连接不上”的隔离占位。
  - 新增 `--no-tconn` 可关闭自动重连（默认开启）。`--dry-run` 也会先尝试恢复 HDC 目标，因此看到的是实际启动会用到的 5 格计划。
- `Client/gui/fleet_window.py` 的 `FleetSlot` 新增 `_ensure_hdc_target()`：**每次后台连接/重试**都会先检查本格网络目标是否在 `hdc list targets` 中；缺失且 TCP 可达就自动 tconn，恢复后把标题栏徽标更新为 `NET`。这样运行中丢 HDC 会话时，顶部“重试失败设备”/F5 也能恢复，不用重启整个窗口。
- 回归测试新增 `tests/test_hdc_tconn.py` 5 条：解析目标、TCP 可达才 tconn、超时不中止、运行中重试自动 tconn、已在列表时不重复 tconn。全量 **Ran 75 tests / OK**。

## 3. 实测：清掉全部网络 HDC 会话再启动

1. 关闭旧窗口后，用 `hdc tconn <ip> -remove` 移除了 `.11/.14/.15` 三个网络会话，`hdc list targets` 变成 **`[Empty]`**。
2. 重新执行 `start_fivegrid.cmd`。启动日志自动出现：
   ```
   [hdc] 10.77.0.11:8710 不在 HDC 目标列表，但 TCP 8710 可达；自动 hdc tconn 重连…
   [hdc] tconn 10.77.0.11:8710: rc=0 Connect OK
   …（.12/.14/.15 同理）
   [hdc] 自动 tconn 后新增目标: 10.77.0.11:8710, 10.77.0.12:8710, 10.77.0.14:8710, 10.77.0.15:8710
   ```
   `list targets` 恢复 4 个网络目标；自动映射为 `drone_01/02/04/05` 四格有目标，`drone_03`（USB 序列号 `51010144473658414bb200498127ac00`）仍无目标 → 对应黑屏“连接不上”。
3. 启动完成：窗口右上 **已连接 4/5**，四格均为真实实时视频（01/02 为 1280×800 横屏，04/05 为 800×1280 竖屏，布局 3 列两行）。证据 `five-grid-auto-tconn-4of5.png`。`/api/health` 同期 `onlineCount=4`，`onlineNodes=[drone_01,drone_02,drone_04,drone_05]`。
4. 中间 Dry-run 证据（先移除 .11/.15，再运行 `multi_launch.py --dry-run`）：自动重连 .11、.15；当时 .12 TCP 不可达被安全跳过；退出码 0；计划仍然 5 个 nodeId，其中 01/04/05 `available=true`，02/03 `available=false`。

## 4. 证据文件

| 文件 | 说明 |
|---|---|
| `dryrun-after-target-loss.log` | 删除 `.11/.15` HDC 会话后 `multi_launch.py --dry-run` 的真实输出：TCP 探活 → 自动 tconn → 新增目标 → 5 格计划。 |
| `startup-auto-tconn.log` | 清空全部网络 HDC 会话后 `start_fivegrid.cmd` 的真实启动日志：自动 tconn 4 台，准备 01/02/04/05，跳过 USB 缺失的 03。 |
| `five-grid-auto-tconn-4of5.png` | 自动恢复后窗口截图：4 路真实视频（01/02 横屏、04/05 竖屏）+ drone_03 黑屏“连接不上 / 未找到可用 HDC 目标（USB 序列号）”，右上 4/5。 |
| `hdc-targets-after-auto-tconn.txt` | 恢复后的 `hdc list targets`：4 个网络目标。 |
| `health-after-auto-tconn.json` | 恢复后的 `/api/health`：onlineCount=4、onlineNodes=01/02/04/05。 |
| `unittest-75cases.log` | 最终完整测试输出：`Ran 75 tests / OK`。 |

## 5. 之后遇到“能 ping 但不显示”怎么判断

1. 在工具目录或任意终端运行 `hdc list targets`，看目标在不在。
2. 如果某网络 IP `ping` 通或 TCP 8710 可连但不在列表里，直接运行 `hdc tconn <ip>:8710`（或直接重新双击 `start_fivegrid.cmd`，新版会自动重连）。
3. `ping` 不通也不代表板子不能用：本现场 `.11` 就是 ICMP 不通但 TCP 8710 通，`hdc tconn` 成功。反过来，`ping` 通但 HDC 会话丢失时会显示“连接不上”——这是本轮修复的场景。
4. `/api/health` 的 node 在线是 DroneRescue 的 WebSocket 层，**不是** HDC 层：板子可能应用在线但 HDC 目标丢失。三层（ping / HDC / DroneRescue WebSocket）需要分别看。
5. USB 板（如 drone_03）不在 `hdc list targets` 时，网络 tconn 无法恢复它，需要检查 USB 数据线/授权；工具会如实保留该格黑屏“连接不上”。
