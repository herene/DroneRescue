# DroneRescue 五机统一投屏（五宫格）使用说明

本工具位于最终工作包的 `tools/oh-scrcpy-tool/`，基于 oH-scrcpy 的 RoboPi 版本改造，已按 DroneRescue 需求做成**一个统一五宫格窗口、一键启动、按 `drone_01..05` 标注**。原单窗口 `launch.py` 保留，可继续单独使用。

## 0. 首次环境准备（Windows）

仓库不携带 `.venv`、日志和缓存。首次使用在本目录执行：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

需要带 Tk 的 Python 3.12、HDC 以及可用的五台 RoboPi。`devices.json` 的 `hdc_path` 指向本机 hdc；路径不同时修改它，或设置环境变量 `OHSCRCPY_HDC`。

## 1. 一键启动

在 Windows 资源管理器进入本目录，双击：

```text
start_fivegrid.cmd
```

或 PowerShell：

```powershell
.\start_fivegrid.ps1
```

它会读取同目录 [devices.json](./devices.json) 并自动：

1. 通过 HDC 查看目标；若配置里的网络板不在 `hdc list targets` 但 **TCP 8710 可连**，自动执行 `hdc tconn <ip>:8710` 重连（不依赖 ICMP ping，见第 9 节）；然后读取各板 DroneRescue preferences 的 `nodeId`，自动映射 `drone_01..05`（USB 序列号优先，旧网络 IP 目标只在没有 USB 时使用）。
2. 对当前 HDC 可见且可用的板起 headless holder（默认 720×1280 虚拟屏），把 DroneRescue 拉回前台（`bring_app` 配置）。**某块板没插、连不上或 HDC 读取失败时只把它保留为占位错误格，不阻止窗口启动**。
3. 分配互不冲突的端口 **27183–27187**，在**同一个 Tk 窗口**中**每格一个独立线程**连接、显示各板真实投屏；每格顶部标注 `drone_01`…`drone_05`、中文角色名、RoboPi 设备名和 USB/NET 标识。只要有一格横屏/混合方向，布局为 3 列两行；全部竖屏时为 5 列一排。首帧到达后按实际显示方向重排一次。**点格子标题或右上角“大屏”按钮可把该格放大到整窗操作；按“返回”或 Esc 回五宫格**（详见第 8 节）。
4. 窗口关闭时，结束本次启动的各板 `ohscrcpy_server` 和 holder，移除端口转发。

**使用前注意**：如果还开着旧的单窗口 `launch.py` 或 `xpbdp` 投屏，请先关闭它的窗口；一键启动会清理目标板上的旧 `ohscrcpy_server`/holder 和端口转发，但不会替用户结束旧 GUI 进程。逐板准备（部署holder等）仍需十几秒；连接阶段已改为**五格并行**，某块板卡住不会拖住其它板。右上角显示“已连接 n/5”，没连上的格黑屏写“连接不上”，可点顶部“重试失败设备”或按 F5。

## 2. 配置 `devices.json`

```json
{
  "hdc_path": "D:\\Huawei\\DevEco Studio\\sdk\\default\\openharmony\\toolchains\\hdc.exe",
  "headless": "720x1280",
  "port_start": 27183,
  "auto_map": true,
  "bring_app": {"bundleName": "com.ache.aeromesh", "abilityName": "EntryAbility"},
  "devices": [
    {"nodeId": "drone_01", "hdcId": "10.77.0.11:8710", "networkId": "10.77.0.11:8710"},
    {"nodeId": "drone_02", "hdcId": "10.77.0.12:8710", "networkId": "10.77.0.12:8710"},
    {"nodeId": "drone_03", "hdcId": "51010144473658414bb200498127ac00", "networkId": "10.77.0.13:8710"},
    {"nodeId": "drone_04", "hdcId": "10.77.0.14:8710", "networkId": "10.77.0.14:8710"},
    {"nodeId": "drone_05", "hdcId": "10.77.0.15:8710", "networkId": "10.77.0.15:8710"}
  ]
}
```

- `auto_map=true`（默认）：对每个 HDC 目标读取板端 `/data/app/el2/100/base/com.ache.aeromesh/haps/entry/preferences/dronerescue_cfg` 里的 `nodeId`。因此以后**五块板全换 USB**、USB 序列号与现在不同也无须改 `hdcId`，只要五块板已授权、能 `hdc list targets` 并被读到偏好即可。若某个 nodeId 对应多个目标（USB + 网络同时存在），优先 USB 序列号。
- `auto_map=false` 或加 `--no-auto`：严格使用 `devices` 里的 `hdcId`。
- `networkId`（可选，当前已为五块板配置）：该板的网络 HDC 地址。`hdcId` 是 USB 序列号时，USB 拔掉后工具会用 `networkId` 作为回退目标：不在 `hdc list targets` 但 TCP 8710 可达就自动 `hdc tconn`；tconn 后靠 `auto_map` 读 preferences 映射回同一 `nodeId`。若 USB 与网络目标同时存在，仍优先 USB。`drone_03` 的 `networkId` 是 `10.77.0.13:8710`（其 `eth1` 网络地址应为 `10.77.0.13`）。
- `bring_app`：启动投屏后把该应用带回前台；本工具默认把 DroneRescue 的 `EntryAbility` 拉回前台，这样即使已运行在后台也会出现在五宫格里。不需要可删除该字段。
- `headless`：无 HDMI 的 RoboPi 使用虚拟屏。当前实测板端源流既有 800×1280 竖屏、也有 1280×800 横屏（客户端按**每格实际帧尺寸**等比显示并自适应布局）；如无此需求可删掉 `headless`/传空值（需要板子自己有正常 HDMI 显示）。
- `hdc_path` 或环境变量 `OHSCRCPY_HDC` 指向实际 hdc。当前使用 DevEco 自带 hdc（与旧单窗口实例一致）；改路径只改这里，不改代码。
- 改端口只改 `port_start`（五台依次 +0…+4）或命令行 `--port-start`。

## 3. 手动/调试命令

在 `tools/oh-scrcpy-tool` 目录下：

```powershell
# 只解析映射，不启动任何板端进程
.\.venv\Scripts\python.exe multi_launch.py --dry-run

# 等价于一键启动（直接调用 Python）
.\.venv\Scripts\python.exe multi_launch.py --config devices.json --hdc "D:\Huawei\DevEco Studio\sdk\default\openharmony\toolchains\hdc.exe" --headless 720x1280

# 用配置里的 hdc，强制不用 preferences 探测
.\.venv\Scripts\python.exe multi_launch.py --no-auto

# 关闭启动时的自动 hdc tconn（默认开启，通常不需要关）
.\.venv\Scripts\python.exe multi_launch.py --no-tconn
```

## 4. 本次改造内容

新增：

- `multi_launch.py`：五机一键启动器（配置/自动映射/端口分配/headless holder/旧进程清理/退出清理）。
- `Client/main_multi.py` 和 `Client/gui/fleet_window.py`：统一五宫格窗口。复用现有 `VideoDisplay`、`ConnectionManager`、`DeviceController`、`HDCCommandExecutor`、`DeviceManager`、`ServerManager`，没有重写视频编解码/投屏协议。
- `devices.json`、`start_fivegrid.ps1`、`start_fivegrid.cmd`、`FIVE_GRID.md`。
- `tests/test_fleet_plan.py`：8 个纯 Python 配置/自动映射单元测试（含缺板占位、无目标仍生成五格、重复目标隔离）。另有 `tests/test_orientation.py`（旋转/触控反变换/黑边起手）、`tests/test_fleet_force_kill.py`（重试前强制清旧服务）、`tests/test_fleet_large_view.py`（单格大屏布局/返回）和 `tests/test_hdc_tconn.py`（网络 HDC 目标自动 tconn）。

原 `launch.py`、`Client/main.py`、`Client/gui/main_window.py` 等保留未改。最终包不包含 `.venv`、临时日志或 `__pycache__`；保留了设备端二进制 `scrcpyoh_headless_holder` 和 `Client/ohscrcpy_server`。各阶段运行记录见本目录 `evidence/`。

## 5. 初次五机联调实测（2026-12-23 14:17–14:24，历史）

- 环境：桌面 2560×1600（系统缩放 150%）；五板中 `drone_03` 为 USB（`51010144473658414bb200498127ac00`），`drone_01/02/04/05` 当前是网络 HDC 目标。
- **一键启动 `start_fivegrid.cmd` → 实际启动**：自动映射五个 nodeId、头部标注全部正确；五格依次显示五台真机 DroneRescue 界面，右上角 **已连接 5/5**；`drone_03` 标 USB，其余标 NET。
- **不是静态截图拼接**：真实投屏 5 路实时视频（每格 16–27 FPS 解码，帧计数持续增长），画布显示 800×1280 原画面等比缩放。
- **实时联动**：在五宫格运行期间从真实 M1 触发了一次五板真实任务，五格同步显示 `待命→执行中` 进度、03 自动投送、05 汇总数据、全部完成；`/api/health` 仍为 `onlineCount=5`，重置后回归待命。截图 `five-grid-live-progress.png`、`five-grid-live-completed.png` 为窗口实际画面。
- **回归**：原工程测试 + 新增 6 个映射测试，共 **52 tests OK**（`python -m unittest discover -s tests -p "test_*.py"`）。
- 关闭窗口后的清理（第一次直接 `multi_launch` 实跑）：退出码 0；设备端 `ohscrcpy_server`、holder 进程和端口转发均被清理；DroneRescue `/api/health` 仍 5/5 online。

## 6. 限制与排障

- 布局按**实际显示方向**：全部竖屏且逻辑宽度 ≥1500 时一窗五列；只要有一格切到横屏或源流本身是横屏，就使用 3 列两行；小屏同样退化为 3 列，仍是一个窗口。
- 初次一路连接时，服务端启动后第一轮配置等待约 5 秒超时会自动重试一次，随后成功（原工程同样在服务刚启动时重试），不影响最终显示；连接阶段已从顺序等待改为每格独立线程并行。
- 该工具只是 PC 端投屏/查看/可触控窗口，不修改 DroneRescue 的 HAP 或上线判定；上线仍看真实 WebSocket `snapshot.nodes`。
- “所有 5 块 USB 同时投屏”的自动映射单元测试已覆盖（USB 序列号优先、过期 IP 配置仍可映射）；当前机器只有板 C 实际接了 USB，因此实际硬件只实测了 **1 USB + 4 网络 HDC**，没有伪造五根 USB 同时插入的运行结果。
- 关闭窗口后若板端仍有残留进程：`hdc -t <序列号> shell "pkill -f ohscrcpy_server; pkill -f ohscrcpy_headless_holder"`（本工具正常关闭会自动清理）。
- 多开旧单窗口/其它投屏可能导致同一块板冲突；使用统一窗口前先关掉旧窗口。不要同时运行两个统一窗口。
- 打开工具或 headless 重建桌面后，DroneRescue 可能被切到后台；本工具默认 `bring_app` 把它带回前台，已实测。

## 7. 2026-12-23 晚更新：真实拖动、横竖屏切换、单板故障隔离

本次更新针对三条反馈，实测证据在 [`evidence/2026-12-23-five-grid-update/README.md`](./evidence/2026-12-23-five-grid-update/README.md)。

### 7.1 单格鼠标拖动

- 在真实窗口里用 Win32 鼠标在 `drone_04` 画面上按住并拖动：板端页面真实滚动，客户端日志出现新的 `设备输入 输入统计`（含设备 ACK），证明 `DOWN → MOVE → UP` 经常驻控制通道实时注入，不再只是点击。
- 鼠标现在在**整块画布**（含上下/左右黑边）按下都会开始手势，黑边坐标自动夹到显示画面边缘，避免“从黑边起手拖不动”。
- 针对一种会表现为“已连接但不动”的真实现场：板端显示分辨率变化时 `ohscrcpy_server` 重建采集可能停止出新帧而 TCP 仍保持；`FleetSlot` 增加 **8 秒无新帧 watchdog**，只把该格标为“连接不上 · 视频流超时（请点击重试）”，不再悄悄卡成静态画面。

### 7.2 横竖屏切换（客户端显示方向）

- 每格标题栏有 `转横屏` / `转竖屏` 按钮（按**当前实际显示方向**决定下一个方向）；顶部有 `全部转横屏` / `全部转竖屏`。切换只改变本工具的显示画面方向与触控坐标映射，**不改变设备系统方向、不重启 headless、不改源流分辨率**。
- 横屏源流（1280×800）和竖屏源流（800×1280）都支持；横屏时画面放大，布局自动切 3 列两行；全部转竖屏则切回 5 列一排。旋转后触控坐标按逆变换映射回设备原始坐标（0/90/180/270 有单测），拖动在旋转后仍可操作。
- 说明：这是**客户端旋转**。如果一块竖屏 App 被切到横屏显示，会如实旋转 90°（UI 文字侧倒），不会让 App 自己重排成横屏布局；要恢复自然方向按同格按钮/全局按钮或重启工具。

### 7.3 单板故障隔离与重试

- 启动器在缺目标时不再抛错退出，仍给 `drone_01..05` 五个占位与端口；缺失格黑屏显示“连接不上 + 未找到可用 HDC 目标…”，其它格按可用目标照常启动。连接改为**每格独立线程**。
- 运行时单格服务退出/视频流断开只影响该格：黑屏“连接不上 · 视频流中断”，其它格继续出帧；顶部“重试失败设备”（F5）只重试未连接且不在重试中的格。实测：在 4 路正常时结束 `drone_01` 的 scrcpy 服务 → 3/5 且仅该格报错；点击重试后恢复 4/5。实测 `kill -STOP` 暂停 `drone_02` 服务 → 8 秒后仅该格变成“视频流超时”，其余 3 路继续渲染。
- 重试前如果发现本板旧服务因卡死/暂停没被 TERM 杀掉，会 `pidof ohscrcpy_server` 后按 PID `kill -9`（只在本板）；`multi_launch` 启动/退出清理也补了 TERM 后的 KILL 兜底。该场景另有单元测试。
- 当时回归: `python -m unittest discover -s tests -p "test_*.py"` → **Ran 64 tests / OK**（后续加入大屏功能的测试后为 70 项，见第 8 节）。

### 7.4 当前实测环境说明

- 2026-12-23 18:27–18:35 该机 `hdc list targets` 为 A/B/D 三个网络 + C 的 USB，drone_05 的 `10.77.0.15:8710` 一直不在 = 初始缺板场景；`/api/health` 当时 `onlineCount=3`（A/B/D 在线，C 仅 HDC 可达、DroneRescue 应用离线）。18:36 后 B 也从 HDC 掉线，最终窗口为 A/C/D 三路（3/5）与 B/E 两个黑屏错误格，独立显示正常。硬件现场变化不是工具伪造五格连接。

## 8. 2026-12-23 18:46 后更新：小屏选中放大（大屏操作）

针对“某个小的屏幕选中，可以显示全部大屏的操作，不然太小看不清”的反馈：

- **放大入口**：每格标题栏右侧新增 `大屏` 按钮；**点击格子标题/角色名**也会进入大屏（不会占用画面区域，画面内单击/拖动仍都是真实触控）。五列模式下标题信息改为两行紧凑排（角色 + RoboPi 设备名），让 `大屏` 按钮在 5 列时也能看见。
- **大屏视图**：只把选中的那一个 `FleetSlot` 卡片铺满五宫格窗口（1 列 1 行），其余 4 格暂时隐藏，但都保持原来的连接/重试/watchdog；选中的格继续使用同一个 canvas / `DeviceController` / `ControlChannel`，没有复制或重启视频流。该格按钮由 `大屏` 变 `返回`，窗口标题提示“点‘返回’或按 Esc 回五宫格”。实测 drone_04 画面从 `314×502` 放大到 `490×785`（窗口 1683×996，线性约 1.56×、面积约 2.4×），文字明显可读；再按 `F11` 可切整窗全屏（原功能保留）。
- **大屏下仍可操作**：真实 Win32 鼠标在大屏画面中拖动，板端页面滚动；客户端 `设备输入 输入统计` 出现 16 条 ACK（`ack_median_ms=4.99`）。继续点 `转横屏/转竖屏`、`重试失败设备`、`F5` 都保持原有行为，布局守卫保证大屏状态不被普通重排覆盖。
- **返回**：点大屏标题栏 `返回` 恢复五宫格原布局；**Esc** 也返回（已实测）。注意 `DeviceController` 原先在 canvas 上的通用 `<KeyPress>` 会吞掉按键并发送给设备；现给每个 canvas 更具体的 `<Escape>` / `<F11>` 绑定并返回 `'break'`，所以大屏中的 Esc 用于返回、不再发给板子。
- **测试**：新增 `tests/test_fleet_large_view.py` 6 条假控件状态测试（全竖屏 5 列/混入横屏 3 列；大屏只显示选中格并恢复；切换选中格；按钮文字；Esc 的 `'break'` 与返回/全屏分派）。当时全量 `python -m unittest discover -s tests -p "test_*.py"` → **Ran 70 tests / OK**（后来加入 tconn 测试后共 75，见第 9 节）。
- **实测证据**：[`evidence/2026-12-23-five-grid-large-view/README.md`](./evidence/2026-12-23-five-grid-large-view/README.md)：放大前/大屏/返回后截图、大屏拖动的板端前/后对比图、70 项测试日志。
- **本次硬件限制**：当时仅 `drone_04` 一路在线，另 4 格是缺板错误占位；所以“放大一个格时，隐藏的其他在线格恢复”没有多路在线条件复测，布局切换用状态测试覆盖。大屏显示、拖动、标题点击放大、返回按钮与 Esc 返回均已实测。

## 9. 2026-12-23 19:00 后：`ping` 通但格子显示“连接不上”的修复（自动 HDC tconn）

- **原因**：`ping` 只是 IP 层；网络 HDC 目标必须当前在 `hdc list targets` 里（由 `hdc tconn <ip>:8710` 或 USB 连接建立）。HDC 服务重启/网络会话超时会让目标从列表消失，但板子 ping、TCP、DroneRescue WebSocket 仍在。旧 `multi_launch` 只读 `list targets`，缺目标就直接生成占位；旧“重试失败设备”也只直接重装服务，不会先 tconn，所以会显示“未找到可用 HDC 目标”或点重试后“服务端安装失败”。
- **现场**：18:57–19:00 `/api/health` 有 `drone_04`、`drone_05` 在线，`hdc list targets` 只有 `.14`；`.15` ping 通但不在列表，`.11` ping 不通但 TCP 8710 通。手工 `hdc tconn .15/.11` 都 `Connect OK`。这证明不能用 ping 判断 HDC 是否可用。
- **修复**：`multi_launch` 启动时（包含 `--dry-run`）对配置里的网络 `hdcId` 做 TCP 8710 探活；目标不在列表但 TCP 可达则自动 `hdc tconn`，随后重新读取目标列表。TCP 不可达则安全跳过，不阻塞启动。`FleetSlot._ensure_hdc_target()` 也在每次连接/重试时做同样恢复，并把徽标更新为 `NET`；可用 `--no-tconn` 关闭启动时自动重连。
- **实测**：用 `hdc tconn <ip> -remove` 移除所有网络会话，使 `hdc list targets` 为 `[Empty]`；再运行 `start_fivegrid.cmd`，日志显示自动 tconn 回 `.11/.12/.14/.15` 四台网络板，窗口 4 路真实视频 **已连接 4/5**（只有 USB 的 `drone_03` 无目标黑屏“连接不上”）。同期 `/api/health` 的 `onlineCount=4`。证据见 [`evidence/2026-12-23-hdc-tconn-reconnect/README.md`](./evidence/2026-12-23-hdc-tconn-reconnect/README.md)，包含启动日志、dry-run 日志和截图。
- **测试**：新增 `tests/test_hdc_tconn.py` 5 条，全量 `python -m unittest discover -s tests -p "test_*.py"` → **Ran 75 tests / OK**（后续加入 networkId 测试后共 78，见第 10 节）。
- **排查口诀**：看 `hdc list targets`（HDC 层）→ 不在则试 `hdc tconn <ip>:8710` → 仍不行再查 TCP 8710/板子 HDC 服务；`/api/health` 是 DroneRescue WebSocket 层，不是 HDC 层。

## 10. 2026-12-23 19:10 后：drone_03 拔掉 USB 后的网络回退与现场排查

- **问题**：`drone_03` 的 `hdcId` 是 USB 序列号；拔掉 USB 后，即使配置了网络地址，旧启动器也没有网络候选可 `hdc tconn`，`build_device_plan` 缺目标时还会把 `deviceId` 回退成 USB 串号，导致重试永远无法尝试网络。
- **修复**：`devices.json` 为每个 nodeId 增加可选 `networkId`（drone_03 = `10.77.0.13:8710`，else 同现有网络 hdcId）。`ensure_network_targets` 同时检查 `hdcId` 和 `networkId`，USB 串号跳过；网络 ID 不在 `hdc list targets` 但 TCP 8710 可达时自动 `hdc tconn`；`build_device_plan` 在 USB 目标不在时用 `networkId` 作为 `deviceId` 重试候选（仍保留 `available=false` 隔离错误格）。窗口重试时 `FleetSlot._ensure_hdc_target()` 同样会自动 `tconn` 该网络地址。
- **不可达期的现场（19:09–19:13）**：从 PC 10.77.0.10 检查发现 `hdc list targets` 只有 `.11/.12/.14/.15`；`/api/health` onlineCount=4（无 drone_03）；`ping 10.77.0.13` 4 次丢 3 次且有 `Destination host unreachable`；TCP 8710 三次均超时；ARP `.13` 为 Incomplete、全表无板 C MAC `1a:d2:d5:24:36:0a`；10.77.0.0/24 扫描无其他 8710 主机；`hdc tconn 10.77.0.13:8710` 也超时。**当时 PC 到 03 的网络本身不通，不是工具跳过它**；启动打印 `networkId 10.77.0.13 TCP 不可达 → 跳过自动 tconn`，03 错误里列出 `configured=<USB串号>; networkId=10.77.0.13:8710`，`deviceId` 已回退为 `.13`。
- **19:14 网络恢复后的实测**：`ping 10.77.0.13` True、TCP 8710 open。点“重试失败设备”后，日志自动 `hdc tconn 10.77.0.13:8710: Connect OK`（19:14:04），19:14:13 `drone_03 第一帧图像已解码，连接成功`。随后网络抖动使 01/02/03 短暂掉流（watchdog 只标各自格子）；再点一次重试，01/02/03 在 19:15:01–02 重新解码第一帧。**19:15:15 窗口已连接 5/5**，`hdc list targets` 共 5 个网络目标，`/api/health` onlineCount=5。截图：[`evidence/2026-12-23-drone03-network-fallback/README.md`](./evidence/2026-12-23-drone03-network-fallback/README.md) 中的 `five-grid-all-five-after-network-fallback.png`。
- **测试**：单测新增 3 条覆盖 networkId 选择/回退/tconn；全量 `python -m unittest discover -s tests -p "test_*.py"` → **Ran 78 tests / OK**。逐项网络诊断、日志和 5/5 截图均在同目录证据说明中。

## 11. 2026-12-24 早：设备重启后全部“投屏服务启动失败或超时”的时序修复

- **现象**：重启设备后打开窗口，五格都是 OFF、0/5，错误为“未找到可用 HDC 目标”；点“重试失败设备”后五格变成“投屏服务启动失败或超时”。同时五台都能 ping 通、TCP 8710 通。
- **原因（日志证实）**：重启使 PC 的 HDC 网络目标列表清空。08:59 窗口启动时五格都按缺目标占位；09:00:09 重试时 `tconn` 对五台都返回 `success=True`，但紧接着的 `hdc list targets` 还没有它们（HDC 目标列表刷新有延迟/设备 HDC 尚未就绪）。旧代码没有停，继续安装/启动投屏服务，5 秒后自然超时 → 被误报成“投屏服务启动失败或超时”。09:02 目标出现后，同一重试立刻五路首帧成功。
- **修复**：
  1. `FleetSlot._ensure_hdc_target()` 返回 bool；`connect_blocking()` 在目标未出现在 `list targets` 时直接抛 `HDC 目标尚未就绪…（请稍后重试）`，不再继续 install/start server；`tconn` 后对 `list targets` 轮询最多 8 次×0.3 秒。
  2. 目标已出现在 `list targets` 时，重试也会把 OFF 徽标改成 `NET`、`hdcKind` 改为 network。
  3. 新增 `_auto_retry_tick`：每 10 秒检查；仅当 **已连接=0 且无活动连接线程** 时自动重试所有失败格（不改错误文字；任一格连上后不再自动重试其它失败格，避免在别的会话操作板子时反复 tconn）。
  4. 手动“重试失败设备”/F5 仍保留。
- **自动恢复实测（09:13–09:14，协调规则生效前完成）**：移除所有网络 tconn 会话使 `hdc list targets` 为 `[Empty]`，用 `--no-tconn` 启动新代码（启动阶段确实看不到目标，窗口 0/5）；09:13:53 自动重试，09:13:55–56 五格自动 `tconn` 成功，09:14:02–09 五路 `第一帧图像已解码，连接成功`；09:14:54 health onlineCount=5。证据：[`evidence/2026-12-24-reboot-recovery/README.md`](./evidence/2026-12-24-reboot-recovery/README.md)。
- **截图注意**：窗口在后台/最小化时用 `PrintWindow` 可截到旧的/局部画面（曾因此误以为画面黑或只画了一条），把窗口拉到前台用桌面截屏才是完整视频；后台 PrintWindow 不能作为“没画面”的证据。
- **协调规则（用户 09:17）**：两个会话共用五块板；纯截图/日志可并行；装 HAP、重启 App、点 UI、触发/重置、tconn、起停投屏服务必须串行。投屏会话在部署会话操作板子期间只做本地测试/只读，09:16–09:28 关闭了窗口、停止板端操作；09:15 的一次视频断开发生在该并发期间，不作为本工具 bug。
- **部署结束后的最终真机验证（09:29–09:30）**：用户确认部署会话结束后，最新代码窗口（PID 21416）日志 09:28:42 四路首帧、09:28:48 第五路成功；09:30 前台桌面截图显示 **已连接 5/5**，五格都是新版 v0.3 UI 的实时画面（5 个 NET 徽标），`hdc list targets` 5 个网络目标、`/api/health` onlineCount=5、ping/TCP 8710 均通。修复在部署后的新 UI 上复验通过。证据：`evidence/2026-12-24-reboot-recovery/desktop-final-after-deployment.png`、`client-log-final-after-deployment.log`。
- 全量测试：**Ran 81 tests / OK**。
