# 2026-12-23 五机统一投屏（五宫格）改造与实测证据

> 后续 18:20–18:39 的“真实拖动、横竖屏切换、单板故障隔离”更新及证据，见 [`../2026-12-23-five-grid-update/README.md`](../2026-12-23-five-grid-update/README.md)。

> 需求：把 `F:\work\OpenHarmony\20261217\OH-training-2026-12\oh-scrcpy-tool` 复制到 DroneRescue 项目，并在副本中改成一个统一五宫格窗口、一键启动、按 `drone_01..05` 标注。
> 当前目录：`F:\work\OpenHarmony\20261223\oh-scrcpy-tool`（2026-12-23 14:31 按用户要求从 DroneRescue/tools 移到 20261223 根下，独立于 DroneRescue）。新功能主文档：[FIVE_GRID.md](../../FIVE_GRID.md)。

## 1. 结果摘要

- 源工程已复制到独立目录 `oh-scrcpy-tool`（源 Git 提交 `077bc1a`；未复制源 `.git`、临时 pip 目录、旧日志/旧缓存）。
- 新增统一 Tk 五宫格窗口，复用原 `VideoDisplay` / `ConnectionManager` / `DeviceController` 等实时视频和输入组件；一屏 5 列依次显示 `drone_01`…`drone_05`、中文角色、RoboPi 设备名和 USB/NET 标识。
- 一键启动：`oh-scrcpy-tool/start_fivegrid.cmd`（调用 `start_fivegrid.ps1` → `multi_launch.py`）。
- 自动映射：读取每个 HDC 目标上 DroneRescue preferences 的 `nodeId`；优先 USB 序列号（因此未来五块都插 USB 不需要改序列号配置）；本次实机为 **板 03=USB，板 01/02/04/05=网络 HDC**。
- 端口：27183–27187；退出（关闭窗口）自动清理本次起在板上的 `ohscrcpy_server` / headless holder 与端口转发。
- 实测：**5 个视频连接全部建立，右上角“已连接 5/5”，五格均为 DroneRescue 真实运行界面**；真实任务期间五格实时更新（进度、完成、日志），重置后仍 5/5 online。
- 测试：原工程 + 新增 6 个配置/自动映射单元测试，共 **52 tests OK**。工具运行期间 `/api/health` 始终 `onlineCount=5`。

## 2. 证据文件

| 文件 | 说明 |
|---|---|
| `five-grid-connected.png` | 一键启动完成后，用 Win32 `PrintWindow` 直接抓取的统一窗口：5 格实际 DroneRescue 投屏、标签 `drone_01..05`、顶部“已连接 5/5”、每格状态与实时 FPS/帧数。源分辨率 1683×996。 |
| `five-grid-desktop.png` | 桌面实拍（2560×1600，150% 缩放）包含统一窗口与任务栏的截图（测试时桌面还有其他应用） |
| `five-grid-live-progress.png` | 五宫格运行中触发真实五板任务约 7 秒后的画面：5 台均“执行中/已完成”，03 正投送，逐格日志时间戳最新；证明实时视频不是静态截图 |
| `five-grid-live-completed.png` | 同一真实任务全部完成时：5 台都显示已完成/100%，05 全队态势在线 5/执行中 0/已完成 5；之后自动 reset 回待命 |
| `fleet-plan-dryrun.json` | `multi_launch.py --dry-run` 实际解析：5 个 nodeId → 5 个 HDC 目标、USB/NET、端口 27183–27187 |
| `oneclick-launch.log` | 通过 `start_fivegrid.cmd` 一键启动的真实日志（配置、headless PID、`bring app: start ability successfully`、5 路 `连接管理器 连接成功` 等）。首次连接每路有 5 秒配置等待超时后自动重试成功，属原服务端启动预热，最终 5/5。 |
| `unittest-52cases.log` | `python -m unittest discover -s tests -p "test_*.py"` 的结果：Ran 52 tests / OK。新增 `tests/test_fleet_plan.py` 6 项：USB 优先于旧网络配置、五块 USB 自动映射、no-auto、缺失/重复/未知 nodeId。 |
| `health-after-five-grid.json` | 实时任务重置后 `/api/health`：onlineCount=5、onlineNodes 五项、mission_idle、aiConfigured=false。 |
| `fport-after-five-grid.txt` | 工具运行时的 5 条 HDC 端口转发（27183–27187）；关闭窗口后应清空。 |
| `copy-provenance.txt` | 复制来源路径、源 commit、目标路径与新增文件清单。 |

## 3. 实现文件（工具副本内）

| 文件 | 作用 |
|---|---|
| `multi_launch.py` | 读取 `devices.json` + 自动识别、分配端口、停止旧的板端投屏服务、创建 headless holder、把 DroneRescue 拉前台、启动 `Client/main_multi.py`、退出清理 |
| `Client/main_multi.py` | 统一窗口入口，初始化 logger，读取 `OHSCRCPY_FLEET_CONFIG` |
| `Client/gui/fleet_window.py` | Tk 单窗口五宫格：5 个 FleetSlot，各自 HDC/DeviceManager/ServerManager/ConnectionManager/DeviceController/VideoDisplay；自动连接与状态显示；F11 全屏，单格触控沿用原有控制通道 |
| `devices.json` | 当前五板配置、hdc 路径、headless 尺寸、端口起点、auto_map、bring_app |
| `start_fivegrid.cmd` / `start_fivegrid.ps1` | Windows 一键启动包装 |
| `FIVE_GRID.md` | 用法、配置、限制、实测 |
| `tests/test_fleet_plan.py` | 纯 Python 自动映射/端口/错误处理测试 |

原有 `launch.py` / `Client/main.py` / `Client/gui/main_window.py` 未改。复制时附带 `.venv` 运行时环境（本地忽略、不纳入源码交付）。

## 4. 运行方法回顾

```powershell
# 最简单：双击
F:\work\OpenHarmony\20261223\oh-scrcpy-tool\start_fivegrid.cmd

# 只查看解析，不动设备
cd F:\work\OpenHarmony\20261223\oh-scrcpy-tool
.\.venv\Scripts\python.exe multi_launch.py --dry-run
```

### 后续把五块都换成 USB

1. 五块 USB 数据线接电脑/带供电 USB Hub，依次确认 `hdc list targets` 出现 5 个序列号（hdc 路径见 `devices.json` 的 `hdc_path`，当前为 DevEco 自带 hdc）。
2. 双击 `start_fivegrid.cmd`。`auto_map` 会读取每块板 DroneRescue 配置里的 `nodeId` 并优先使用 USB 序列号；**不需要改 devices.json 的序列号**。如果读取 preferences 失败，可把 5 个 USB 序列号填进 `devices.json`，或加 `--no-auto`。
3. 看到统一窗口“已连接 5/5”即可；关闭窗口自动清理。

## 5. 限制/诚实说明

- 本机**实际物理接线只有板 03 是 USB**，另外四块当前走网络 HDC。因此“自动优先 USB、过期 IP 配置”只由单元测试覆盖，未在本机做“五根 USB 同时插入”的真实硬件验证；当前真实启动验证的是 1 USB + 4 NET。
- 窗口是 **PC 端五机投屏/查看窗口**，不是 USB 屏幕扩展；没有改 DroneRescue 应用/HAP，也不作为上线判定。
- 启动后约需 40–60 秒依次连完五台；原服务启动预热导致每路首次约 5 秒的超时 + 自动重试一次，日志显示 `连接失败，第1次重试...` 随后 `连接管理器 连接成功`，属正常过程。
- 关闭窗口的清理已经用第一次直接 `multi_launch` 实跑验证：设备进程/端口转发被清理，服务端仍 5/5 online。当前展示的统一窗口是第二次通过 `start_fivegrid.cmd` 启动的；用户关闭它后也会走同一清理路径。
- 打开 headless 虚拟屏后 DroneRescue 可能被放后台；本工具默认 `bring_app` 把 DroneRescue 的 EntryAbility 拉回前台（实测 5/5 可见）。若手动关掉该字段，窗口可能显示桌面。
- 不要同时运行旧单窗口 `launch.py` 或第二个统一窗口；启动器会清理所选板上的旧 server/holder，但旧 GUI 进程需用户先关闭，否则其窗口可能断线。
- 五列布局在逻辑屏宽 ≥1500 时启用；更小屏自动 3 列 + 2 行。当前实机桌面 2560×1600（150% 缩放）下为五列，窗口内单格画布约 314×783，实际视频 800×1280 等比显示。

> 迁移说明：`oneclick-launch.log`、`unittest-52cases.log` 及截图是在功能初次验收时（工具尚临时放在 `DroneRescue/tools/oh-scrcpy-tool`）采集的原始证据，内容未改写；当前路径已独立到 `20261223/oh-scrcpy-tool`，脚本全部使用自身相对路径。
