# 2026-12-23 五机统一投屏：单格“大屏”放大操作实测证据

> 需求：某个小屏选中后可以放大查看和操作，不然五格里字太小看不清。
> 用法：点格子标题（`drone_0x` / 角色名）或该格右上角 **大屏** 按钮；该格会铺满统一窗口，其他格暂时隐藏，仍是同一个实时 `canvas` 和触控控制器。顶端 `返回` 或 **Esc** 回到五宫格。`F11` 仍可切换整窗全屏。
> 工具目录：`F:\work\OpenHarmony\20261223\oh-scrcpy-tool`；说明见 [`../../FIVE_GRID.md`](../../FIVE_GRID.md)。

## 实测环境

2026-12-23 18:49–18:54（Asia/Shanghai）。当次 `hdc list targets` 只剩 `10.77.0.14:8710`（drone_04）；`/api/health` 为 `onlineCount=1`。窗口仍是完整五格：drone_04 实时视频，其余 4 格（01/02/03/05）黑屏“连接不上”，右上 `已连接 1/5`。该环境正好验证“单格小屏太小 → 放大操作”的路径。

## 实测步骤与结果

1. **放大入口可见**（`five-grid-before-zoom.png`）：五列模式下每格标题栏依次可见 `drone_0x`、两行角色/设备名、**大屏**、`转横屏/转竖屏`、`NET/USB/OFF`；不再因标题太长被挤出。顶部提示：`点标题/大屏放大 · Esc 返回 · F11 全屏 · F5 重试`。
2. **点击 drone_04 的 “大屏” 按钮**：窗口标题变为 `DroneRescue · 大屏 drone_04 | 点“返回”或按 Esc 回五宫格`；grid 从 5 列变为 1 列，只显示 drone_04，卡片横跨整个窗口（见 `five-grid-zoomed-drone04.png`；该格按钮文字由 `大屏` 变为 `返回`）。客户端日志 `设备控制器 显示尺寸` 从 `314x502 ratio:0.3925` 变为 `490x785 ratio:0.61328125`，画面线性尺寸约放大 1.56 倍（面积约 2.4 倍）。
3. **放大后仍可真实操作**：在大屏的 drone_04 画面上用真实 Win32 鼠标按住并拖动（截图坐标约 x=840，y 600→800）。板端 `snapshot_display` 前后对比显示页面发生滚动（`large-view-drag-before/after/compare.jpeg`）；客户端日志出现 `设备输入 输入统计 ... samples=16 ... ack_median_ms=4.99 ... inject_median_ms=1.98`（首次样本记录时为 1 条，5 秒后累计 16 条），证明放大后坐标重算正确，DOWN/MOVE/UP 实时注入。画布仍绑定原 `DeviceController` 与 `ControlChannel`，没有复制/重启视频流。
4. **返回五宫格**：点大屏标题栏的 **返回** 后，窗口标题恢复 `DroneRescue · 五机统一投屏 | drone_01–drone_05`，五列布局和全部 5 个占位/视频格恢复（`five-grid-after-return.png`）。随后又点击 `drone_04` 标题（不是按钮）再次进入大屏，按 **Esc** 后窗口标题恢复，说明“点标题放大”和 Esc 返回均可用。
5. **键盘绑定细节**：`DeviceController` 在 canvas 上有通用 `<KeyPress>` 绑定会吞掉按键并发送到设备。FleetWindow 现在给每个 canvas 增加更具体的 `<Escape>` 与 `<F11>` 绑定，并在 `_on_escape` 返回 `'break'`；所以大屏中 Esc 是返回，不会发给设备。这是本次实测中发现并修复的问题。
6. **回归测试**：`python -m unittest discover -s tests -p "test_*.py"` → **Ran 70 tests / OK**（`unittest-70cases.log`）。新增 `tests/test_fleet_large_view.py` 6 条用假 Tk 控件验证：全竖屏 5 列/混入横屏 3 列；放大时仅选中格可见、权重为 1x1；切换选中格会更新 layout key；按钮文字跟随选中格；Esc 的 `'break'` 与返回/全屏分派。

## 证据文件

| 文件 | 说明 |
|---|---|
| `five-grid-before-zoom.png` | 放大前：5 列（只有 drone_04 实时，其余四格连接不上），每格标题的 `大屏` 按钮清晰可见。 |
| `five-grid-zoomed-drone04.png` | 点 drone_04 `大屏` 后：单格铺满窗口，画面 490x785（原 314x502），按钮变 `返回`，窗口标题提示 Esc。 |
| `five-grid-after-return.png` | 点 `返回` 后：五列布局恢复，drone_04 继续实时视频。 |
| `large-view-drag-before.jpeg` / `large-view-drag-after.jpeg` / `large-view-drag-compare.jpeg` | 大屏内真实鼠标拖动前/后/并排：板端页面已滚动，说明放大后操作链路正常。 |
| `unittest-70cases.log` | 最终完整 unittest 输出（Ran 70 tests / OK）。 |

## 边界 / 未做端到端复测的部分

- 本次硬件只有 drone_04 一路在线，其余 4 格是占位错误；因此“放大某个在线格时，隐藏的另外 4 个**在线**视频格在返回后是否立即恢复自己的尺寸/坐标”没有在本次多路在线的硬件条件下再测。布局切换本身有 `tests/test_fleet_large_view.py` 覆盖；隐藏格的 `VideoDisplay` 仍在同一窗口/同一 `ConnectionManager`，返回后由 canvas `<Configure>` 和下一帧重算布局。
- `F11` 全屏快捷键的历史用法仍在，这次没有单独做它的实机端到端复测；大屏路径下 Esc 已实测返回成功。
- 单格大屏只做“选中放大/返回”，不改变单格连接、自动重连、故障隔离和方向切换逻辑；隐藏期间其他格仍保持连接/重试/watchdog，大屏格自身的 watchdog 与 `重试失败设备` 也照常工作（代码路径未改）。
