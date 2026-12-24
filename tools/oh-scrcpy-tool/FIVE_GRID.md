# DroneRescue 五机统一投屏（五宫格）使用说明

`tools/oh-scrcpy-tool/` 是基于 OpenHarmony_Scrcpy RoboPi 版本改造的 DroneRescue 配套工程：把原来一台板一个投屏窗口的方式，改成了一个 PC 端 Tk 窗口中的**五宫格**。它同时查看、点击/拖动操作并录制五块真机的屏幕，窗口标题与每格标签会显示 `drone_01..05`、角色和 RoboPi 设备名。

`media/ui-five-board-mirror.mp4` 就是这个窗口的录屏。投屏工具只是 PC 端的查看/操作窗口：**不是板端 HDMI 直采或实拍，不修改 HAP，也不参与 DroneRescue 的上线判定**（上线仍看 `/api/health` 与 `snapshot.nodes` 的 5/5 online）。

## 1. 环境准备

需要：

- Windows PC；带 Tk 的 Python 3.12；
- 可用的 hdc（DevEco Studio 自带或独立 OpenHarmony 工具链）；
- 已授权、可被 hdc 识别的五块 RoboPi；
- DroneRescue 应用（包名 `com.ache.aeromesh`，EntryAbility）已在板端安装并能启动。

在 `tools/oh-scrcpy-tool/` 目录首次执行：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

仓库不含 `.venv`，换电脑时需要重新创建。要求包括 `av`、`numpy`、`pillow`、`psutil`。

## 2. 配置 `devices.json`

同目录的 `devices.json` 控制 hdc 路径、虚拟屏尺寸、端口和五台设备：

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
    {"nodeId": "drone_03", "hdcId": "USB_SEQ_OR_IP", "networkId": "10.77.0.13:8710"},
    {"nodeId": "drone_04", "hdcId": "10.77.0.14:8710", "networkId": "10.77.0.14:8710"},
    {"nodeId": "drone_05", "hdcId": "10.77.0.15:8710", "networkId": "10.77.0.15:8710"}
  ]
}
```

- `hdc_path`：本机 hdc 路径；也可以设置环境变量 `OHSCRCPY_HDC` 覆盖。
- `auto_map=true`：从每块板的 DroneRescue preferences 读取 `nodeId`，自动映射到 `drone_01..05`。即使 USB 序列号变化或改用网络目标，也不用手改对应关系。`--no-auto` 可关闭。
- `hdcId`：USB 序列号或 `IP:8710`。`networkId` 是可选的网络回退地址：USB 不在时，工具会对它做 TCP 8710 检查，并自动 `hdc tconn <ip>:8710`。
- `headless`：无 HDMI 时使用的虚拟屏尺寸。当前主要使用 720×1280；客户端按实际收到的方向自适应，五格只要出现横屏就按 3 列两行布局。
- `bring_app`：连接前把 DroneRescue 拉回前台，避免停在后台。
- 端口默认 27183–27187，可改 `port_start`。

## 3. 一键启动

在 Windows 资源管理器双击 `start_fivegrid.cmd`，或在 PowerShell 执行：

```powershell
.\start_fivegrid.ps1
```

启动器会：

1. 检查 `hdc list targets`，对配置中的网络目标做自动 `hdc tconn`；
2. 读取各板 DroneRescue 的 `nodeId` 并映射为 `drone_01..05`（USB 目标优先，网络目标回退）；
3. 启动各板 headless holder、分配端口、把 DroneRescue 切前台；
4. 为每个格子建立独立线程，在同一个 Tk 窗口里显示真机投屏，同时显示“已连接 n/5”；
5. 关闭窗口时清理本次会话的 holder、ohscrcpy_server 与端口转发。

如果一块板没插、连不上或 HDC 尚未就绪，只会保留一个“连接不上”的错误格，不影响其它格。缺板时可以补连后按 F5 / “重试失败设备”；全空时会每 10 秒自动重试失败格。

## 4. 窗口操作

- 每格标题显示目标、角色名、RoboPi 设备名和 USB/NET 标记。
- 在画面内单击/拖动 = 真机触控；方向键、回车、返回等映射见客户端键位。
- 点击格子标题或右上角“大屏”按钮：只放大这一格到整窗；窗口标题会提示“返回”/Esc 可回五宫格。
- 每格与顶部有“转横屏/转竖屏”：只是客户端显示旋转（触控坐标会逆变换），不改变板端系统方向或重开 headless。
- `F5` 或“重试失败设备”只重试未连接的格子。每格 8 秒无新帧会标为视频超时，其它格不受影响。
- 关闭五宫格窗口会结束本次启动的所有后台投屏服务和 holder。

## 5. 手动运行与测试

```powershell
# 只解析映射，不改板
.\.venv\Scripts\python.exe multi_launch.py --dry-run

# 使用配置启动（等价于 start_fivegrid）
.\.venv\Scripts\python.exe multi_launch.py --config devices.json --hdc "<hdc path>" --headless 720x1280

# 强制使用 devices.json 的 hdcId，不使用 preferences 自动映射
.\.venv\Scripts\python.exe multi_launch.py --no-auto

# 关闭网络目标自动 tconn
.\.venv\Scripts\python.exe multi_launch.py --no-tconn

# 单元测试（81 项）
.\.venv\Scripts\python.exe -B -m unittest discover -s tests -p "test_*.py"
```

原单窗口 `launch.py`、`Client/main.py` 等仍然保留，单块板调试可按根目录 `README.md` 使用；五个板统一投屏请使用 `multi_launch.py` / `start_fivegrid.*`。

## 6. 目录

```text
tools/oh-scrcpy-tool/
├─ README.md                原单窗口投屏使用说明与构建说明
├─ FIVE_GRID.md             本说明（五机统一投屏）
├─ devices.json             五机 hdc/端口/自动映射配置
├─ start_fivegrid.cmd/.ps1  一键启动入口
├─ multi_launch.py          五机启动器（自动映射、Port、holder、清理）
├─ launch.py                原单窗口启动器
├─ hdc_communicator.py      HDC 会话辅助
├─ xpbdp_bootstrap.py       原平台引导辅助
├─ scrcpyoh_headless_holder 设备端 headless 二进制
├─ Client/                  PC 客户端（五宫格窗口、控制通道、解码）
├─ server/                  设备端采集/编码/控制服务源码与 BUILD.gn
├─ tools/                   设备端构建与原生测试脚本
└─ tests/                   81 项单元测试、原生测试源码与 fixture
```

## 7. 常见问题

- **每格显示“连接不上”**：先看 `hdc list targets`；目标不在列表时运行 `hdc tconn <ip>:8710`，再按 F5。工具启动阶段也会自动尝试网络目标。
- **启动失败/窗口没有画面**：确认设备已授权、DroneRescue 包已安装且能启动；关闭旧的单窗口投屏，不要同时开两个五宫格。
- **某格无新帧**：等 8 秒超时会标超时；按 F5 重试这一格。不要用后台截图判断“黑屏”，请把窗口切到前台看真实显示。
- **没有虚拟环境**：在 `tools/oh-scrcpy-tool/` 重建 `.venv`，执行 `pip install -r requirements.txt`；`start_fivegrid.*` 默认使用同目录 `.venv`。
- **终端或前台切换**：工具默认带 `bring_app`；如果手动切到了别的界面，再运行一次启动器或把 DroneRescue 切回前台。

项目整体定位、功能与数据边界见仓库根目录 [整体工作文档](../../DroneRescue-v0.3.0-整体工作文档.md)；根目录 [README](../../README.md) 也给出了项目级快速入口。
