# 2026-12-23 五机统一投屏：真实拖动、横竖屏切换、单板故障隔离更新证据

> 后续 18:46 之后新增的“选中某格铺满窗口的大屏操作”见 [`../2026-12-23-five-grid-large-view/README.md`](../2026-12-23-five-grid-large-view/README.md)。

> 时间：2026-12-23 18:26–18:39（Asia/Shanghai）。工具目录：`F:\work\OpenHarmony\20261223\oh-scrcpy-tool`。
> 使用说明见 [`../../FIVE_GRID.md`](../../FIVE_GRID.md)。之前首次五机改造的证据在 `../2026-12-23-five-grid/`。

## 1. 这次改了什么

- **单格真实拖动**：沿用原 `DeviceController` → 常驻 `ControlChannel` 的 DOWN/MOVE/UP 触控；实测在 drone_04 画面内用真实 Win32 鼠标拖动后，板端屏幕随之滚动，客户端日志出现新的 `设备输入 输入统计 ... ack_median_ms ...`（确认输入已注入）。同时把**整个 canvas（含上下黑边）**都设为可起手拖动，黑边坐标夹到画面边缘，不再出现“点在黑边拖不动”。
  - 另修复一个会表现为“已连接但拖不动”的真实故障：板端显示分辨率改变时，`ohscrcpy_server` 会重建采集；实测 old server 在 `Resolution is changed` 后报 `OH6.1 screenshot failed`，客户端仍保持“已连接”但不再有新帧。现由 `FleetSlot` 的 8 秒无新帧 watchdog 只把该格置为“连接不上 · 视频流超时（请点击重试）”。
  - 重试时若旧 scrcpy 进程卡死/被暂停（TERM 不生效、继续占用端口），会对**本板** `pidof ohscrcpy_server` 的结果补 `kill -9`；不碰其它格。`multi_launch` 启动/退出清理也补了 TERM 后的 KILL 兜底。
- **横竖屏切换（客户端显示方向）**：每格标题栏按钮 `转横屏 / 转竖屏`，顶部 `全部转横屏 / 全部转竖屏`；只对客户端画面做 90° 旋转 + 触控坐标反变换（0/90/180/270 映射单测），**不修改设备系统方向、不重启 headless、不改变源分辨率**。源流本身可能已经是横屏（本次 A/B/C 实为 1280×800），按钮/全局切换按“当前实际显示方向”判断，而不是简单看 rotation 是否为 0。
- **布局自适应**：全部显示为竖屏时 5 列一排；只要有横屏/混合方向则 3 列两行，让横屏画面更大。首帧到达/方向变化后重新排布，不依赖固定的 800×1280 假设。
- **单板故障隔离**：`build_device_plan` 缺目标不再抛异常，保留 5 个 nodeId 占位、端口和配置里的备用 deviceId；缺失格从启动起黑屏“连接不上 + 未找到可用 HDC 目标…”（`available=false`），其它格照常准备并**每格一个线程独立连接**。启动准备、服务端安装、端口转发、视频连接失败都只在该格标红；流断后其它格继续出帧。顶部 `重试失败设备`（或 F5）只重试未连接、未在重试中的格。
  - 纯配置/自动映射测试由 6 条扩到 8 条：缺板仍保留五格占位、无任何 HDC 目标仍可生成五格、重复目标只隔离后一个 nodeId。
  - 新增 `tests/test_orientation.py`（旋转/触控反变换、黑边起手、显示方向语义）与 `tests/test_fleet_force_kill.py`（SIGKILL 旧服务清理）。
- **回归**：`python -m unittest discover -s tests -p "test_*.py"` → **Ran 64 tests / OK**，见 `unittest-64cases.log`。

## 2. 证据文件

| 文件 | 实测内容 |
|---|---|
| `five-grid-one-missing-four-connected.png` | 18:31：`hdc list targets` 只有 A/B/D 和 C 的 USB；drone_05 无目标。一键启动后窗口仍正常打开，A/B/C/D 四路真实视频（A/B/C 源 1280×800 横屏，D 800×1280 竖屏），右上 **已连接 4/5**；drone_05 黑屏居中“连接不上 / 未找到可用 HDC 目标（auto_map=True; configured=10.77.0.15:8710）”。三列两行布局按实际显示方向生成。 |
| `five-grid-all-landscape.png` | 在混合自然方向基础上点一次顶部“全部转横屏”：A/B/C 保持横屏，D 客户端旋转 90°；所有生效格按钮变“转竖屏”，顶部按钮变“全部转竖屏”；顶部连接数仍 4/5。 |
| `five-grid-all-portrait.png` | 再点一次“全部转竖屏”：四路显示画面统一为竖屏，窗口切回五列一排；A/B/C 的界面随画面反向旋转（客户端旋转，非设备系统方向），D 回到竖屏；顶部按钮变“全部转横屏”。 |
| `drag-board-d-before.jpeg` / `drag-board-d-after.jpeg` / `drag-board-d-before-after.jpeg` | 18:28:54 在 drone_04 可见画面内用**真实 Win32 鼠标**按住并向上拖动。板端屏幕从“配置页顶部”滚动到“任务进度 / AI 辅助研判 / 运行日志”区域（前/后/并排）；同时客户端日志出现新的 `设备输入 输入统计`：`samples=1 ... ack_median_ms=56.21` 与 `samples=11 ... ack_median_ms=11.09 ... coalesced_moves=0`，证明 DOWN/MOVE/UP 已进入控制通道并被设备确认。 |
| `five-grid-single-stream-failed.png` | 18:33：用 HDC 只结束 drone_01 的 `ohscrcpy_server`。仅 drone_01 立即黑屏“连接不上 / 视频流中断”，底部红字；B/C/D 三格继续实时视频，右上 **已连接 3/5**，不再全窗口黑屏/退出。 |
| `five-grid-after-retry-four-connected.png` | 点“重试失败设备”后，仅 drone_01 重新安装/启动服务并恢复视频，右上回到 **4/5**；其它格没有重启。 |
| `five-grid-stale-watchdog.png` | 18:34：用 `kill -STOP` 暂停 drone_02 的 scrcpy 进程（不断开 TCP，只停止出帧）。约 8 秒后只把 drone_02 置为“连接不上 / 视频流超时（请点击重试）”，右上 **3/5**；其余 3 路仍持续渲染（客户端日志 18:34:56 仍有 3 条渲染统计），证明 watchdog 不会清掉其它格。 |
| `five-grid-final-current-3of5.png` | 18:39：HDC 环境进一步变化后，只剩 A、D 和 C 的 USB 可见，B/E 均无 HDC 目标；单窗口仍显示 A/C/D 三路实时视频（**已连接 3/5**），B/E 两格分别显示自己的“连接不上 / 未找到可用 HDC 目标…”，没有整窗失败。 |
| `fleet-plan-dryrun-4targets.json` | `multi_launch.py --dry-run` 当时的真实计划：5 个 nodeId、A/B/C/D `available=true`、`drone_05 available=false` 且保留端口 27187 与备用配置 ID；exit 0。 |
| `unittest-64cases.log` | 最终完整 unittest 输出：`Ran 64 tests ... OK`。 |

## 3. 注意与未闭环边界

- 18:22 第一次更新运行中，A/B/C 的**源画面从 1280×800 变为 800×1280**（板端/系统方向变化，不是本工具发的命令），原 scrcpy 服务随后在当前流上报 `Resolution is changed` → `OH6.1 screenshot failed`，客户端仍显示已连接但 FPS 掉到 0。这是新增“8 秒无新帧 watchdog + 单格重试”的直接现场依据。
- `kill -STOP` 模拟 hung 服务后，watchdog 正确只报 drone_02；但当时代码重试时普通 TERM 杀不掉被暂停的旧服务，新服务 `bind: Address in use`。因此补了上述本板 `kill -9` 清理（有 `tests/test_fleet_force_kill.py` 通过）。补丁之后正好遇到 B/E 从 HDC 消失，**没有再对同一个 STOP 场景做一次完整端到端复测**；重试路径中“服务正常关闭后重装并恢复”的端到端已在 drone_01 的 kill 测试里通过（恢复 4/5，见上图）。
- 硬件现场一直在变化：18:27 有 4 个 HDC 目标（A/B/C/D，E 缺），18:30–18:35 同前，18:36 后 B 也掉出 HDC，18:39 只剩 A、D 和 C USB。窗口会在每次启动时如实按可用目标显示，缺的格保留黑屏错误和重试入口；不会为了凑 5/5 伪造连接。
- 这些是**客户端画面方向切换**，不会把板子的 Android/OpenHarmony 系统方向翻转，也不会让竖屏 App 自动重排成横屏 UI；横屏流水在竖屏格中会如实旋转 90° 显示。要恢复各板自然方向，按每格按钮或重启工具即可。
