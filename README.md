# DroneRescue · 低空智援

**多无人机协同应急救援系统 · v0.3.0**

一台 Windows PC 指挥中心 + 五台 OpenHarmony 端侧任务终端（SysLong RoboPi V1），模拟五架不同职责的无人机协同完成 **火情侦察 → 人员搜索 → 通信中继 → 物资投送 → 综合协调与评估** 的完整救援闭环。A / B / C 三块板接入真实的端侧模型，只读展示人员识别、火情识别与文本顾问结果。

> **整体工作文档：** [Markdown](./DroneRescue-v0.3.0-整体工作文档.md) · [Word（同内容）](./DroneRescue-v0.3.0-整体工作文档.docx)
>
> 第一次看项目，建议从整体工作文档的第 1 章、第 3 章、第 4 章开始。

## 最终成品能做什么

- **五机协同任务**：在 PC 大屏下发场景指令，五机按角色执行；火情、人员、中继事件自动推动后续调度；五机完成后自动生成救援评估报告，可一键复位。
- **PC 指挥大屏（M2）**：V5 全屏 3D 航线专注（默认）、总览面板、旧 2D；任务指令、五机实时航线、火情/人员/中继标记、任务简报与阶段进度；V5.2 另提供 45 秒平滑演示编排。
- **M4 端侧控制台**：1280×800 横屏，四个页签；左遥测、中角色视频、右任务区域地图；底部三张信息卡与四个操作键；支持节点角色配置、模型卡和发现/绑定设备。
- **端侧模型**：A = YOLOv5s RKNN（仅 person）；B = GroundingDINO-tiny-360p（fire / smoke / person）；C = Qwen3-0.6B-Q8_0 文本顾问；D/E 不加载模型。A/B 每 4 秒从 12 张采样帧中轮询一张（12 帧循环），结果只读；C 只接 03 transport，2500 ms 超时后显示规则兜底。
- **角色视频与遥测显示**：五路角色显示视频（01–05）与每路 12 张 640×360 采样帧；预存遥测库按 5 角色 × 24 条、每 1 秒循环，让高度/速度/航向/经纬度随角色滚动变化。
- **五机统一投屏工具（M5 辅助工程）**：`tools/oh-scrcpy-tool/` 用**一个 PC 端 Tk 五宫格窗口**同时显示五块真机投屏，每格标 `drone_01..05` + 角色 + RoboPi 名，右上“已连接 n/5”；支持单格点击/拖动、大屏放大、转横/转竖、F5 重试与自动重连。它是投屏查看/操作工具，不是板端 HDMI 直采，也不参与上线判定；`media/ui-five-board-mirror.mp4` 即其窗口录屏。
- **展示与实验**：14 页 3D 汇报 HTML、3 个演示视频；实验一（30 张山火图的单机模型对比）与实验二 SimFire（合成 + 真实视频的端侧火情/人员识别）的完整数据、报告和脚本。

## 版本一览

| 版本 | 一句话 |
|---|---|
| **v0.3.0** | 接入 A/B/C 端侧模型，升级 M2 V5/V5.2 全屏 3D 大屏与 M4 新控制台，加入五路角色视频与预存遥测显示，形成最终交付版本。 |
| **v0.2.0** | 加入终端侧 AI 顾问框架（规则兜底、只读）与固定翼仿真运动，让 04/05 具备盘旋值守与巡航汇总表现。 |
| **v0.1.0** | 最小可运行的五机协同 demo：五块 RoboPi 端到端跑通注册、任务下发、状态上报、自动投送、报告与复位。 |

完整记录见 [CHANGELOG.md](./CHANGELOG.md)，当前版本号见 [VERSION](./VERSION)，简短说明见 [VERSIONING.md](./VERSIONING.md)。

## 最终工作包目录

```text
DroneRescue/
├─ README.md                  本页
├─ CHANGELOG.md  VERSION  VERSIONING.md
├─ DroneRescue-v0.3.0-整体工作文档.md / .docx
├─ server/                    M1 · PC 指挥后端（Node.js + Express + ws）
├─ public/                    M2 · PC 指挥大屏（HTML/CSS/JS + Three.js r160）
├─ ohos-client/               M3/M4 · OpenHarmony 端侧应用（ArkTS / ArkUI）
│  ├─ entry/src/main/ets/             pages、components、service、model、common
│  └─ entry/src/main/resources/rawfile/
│     ├─ console_media/               五路视频、60 帧、task_map、telemetry_bank
│     └─ demo_feed/                   早期演示图传资源
├─ scripts/                   M5 · 模型服务、部署与测试工具
│  └─ models/                 A/B/C sidecar 源码、启动与部署脚本
├─ tools/oh-scrcpy-tool/      M5 · 辅助工程：PC 端五机统一投屏（五宫格窗口）
│  ├─ README.md  FIVE_GRID.md  工具说明与五宫格使用说明
│  ├─ devices.json  start_fivegrid.cmd / .ps1
│  ├─ multi_launch.py  Client/  server/  tests/
│  └─ evidence/               五机窗口截图与运行记录
├─ docs/                      协议、演示/测试说明、设计资料与配图
│  ├─ protocol.md  demo-script.md  test-checklist.md
│  ├─ design/                 原始总体架构、M1–M5 任务书、硬件信息、早期 PPTX
│  └─ assets/                 design/（设计参考图）、overall-work/（文档配图）、录屏
├─ experiments/               两组核心实验（入口：README.md）
│  ├─ README.md
│  ├─ 01_单机模型对比/         V4 单机实验 + V6 五机分工设计资料
│  └─ 02_SimFire_端侧火情识别/ 合成场景 → 真实视频 DINO → YOLOv5s 搜索 + DINO 火情
├─ presentation/              14 页 3D 汇报 HTML、逐页讲解稿与图片/视频/GIF
├─ media/                     三个展示视频（README.md 说明各自性质）
└─ dist/                      预构建安装包：DroneRescue-v0.3.0-signed.hap
```

各目录的职责与阅读入口见整体工作文档第 5 章。

## 快速开始

### 1. 启动 PC 指挥中心

需要 Node.js ≥18。`public/` 由 M1 直接托管，不需要单独构建前端。

```powershell
cd server
npm ci
npm start
# 浏览器打开 http://127.0.0.1:8080/
# 健康检查 http://127.0.0.1:8080/api/health
```

### 2. 安装端侧应用（五块 RoboPi）

预构建安装包在 `dist/DroneRescue-v0.3.0-signed.hap`（`versionName 0.3.0` / `versionCode 1000002`，1280×800 横屏，包名 `com.ache.aeromesh`；本地测试 CA 签名，不是正式发布证书）。

```powershell
hdc list targets
hdc -t 10.77.0.11:8710 install -r dist\DroneRescue-v0.3.0-signed.hap
hdc -t 10.77.0.11:8710 shell "aa start -a EntryAbility -b com.ache.aeromesh"
# 其余四板把目标依次换成 10.77.0.12:8710 ... 10.77.0.15:8710
```

从源码构建：用 DevEco Studio 打开 `ohos-client/`，在 API 23 SDK 下构建 `entry` 模块并签名。详见 [dist/README.md](./dist/README.md)。

### 3. 启动端侧模型服务

A/B/C 的 sidecar 是独立进程，**没有开机自启**，板卡重启后需要手动拉起。源码、启动与部署脚本在 `scripts/models/`。D/E 不加载模型。

### 4. 五机统一投屏录屏（可选）

需要带 Tk 的 Python 3.12、HDC，以及五块能被 hdc 识别的 RoboPi（USB 或网络；网络板会自动尝试 `hdc tconn`）。先关闭旧的单窗口投屏或其它同板投屏窗口。

```powershell
cd tools\oh-scrcpy-tool
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
# 编辑 devices.json：hdc_path 指向本机 hdc；检查五个 hdcId / networkId
# 也可以设置环境变量 OHSCRCPY_HDC 来覆盖 hdc 路径
.\start_fivegrid.ps1        # 或双击 start_fivegrid.cmd
```

`devices.json` 中 `auto_map=true` 时，工具会读取每块板 DroneRescue preferences 的 `nodeId`，自动映射为 `drone_01..05`；`networkId` 用于 USB 拔掉后的网络回退。启动后工具会为各板起 headless holder、把 DroneRescue 拉回前台，并在一个 Tk 窗口里五格同时显示真机投屏：每格标 `drone_01..05` + 角色 + RoboPi 名，右上显示“已连接 n/5”。可点击/拖动单格操作真机；点标题或“大屏”放大，按 Esc/“返回”回五宫格；支持转横/转竖、F5 重试失败格、自动重连；关闭窗口会结束本次启动的 holder/server。完整说明、配置字段与排障见 [tools/oh-scrcpy-tool/FIVE_GRID.md](./tools/oh-scrcpy-tool/FIVE_GRID.md)。

> 它只是 PC 端投屏查看/操作窗口，**不是板端 HDMI 直采或实拍，也不能作为上线判定**；上线仍看 M1 `/api/health` 与 `snapshot.nodes` 的 5/5 online。`media/ui-five-board-mirror.mp4` 就是这个工具窗口的录屏。

### 5. 跑第一轮

1. 确认 M2 显示 5/5 在线，`http://127.0.0.1:8080/api/health` 的 `onlineCount=5`。
2. 在每块板右上「配置」核对角色：A = search，B = scout，C = transport，D = relay，E = coordinate。
3. 在 M2 点击「任务指令」→ 确认场景 →「下发协同救援指令」。
4. 五机完成后查看自动弹出的救援评估报告；「收起报告」→「重置演示」回到待命。

更完整的运行说明、界面说明和边界请见整体工作文档第 3、7、8 章。

## 文档与资源入口

| 想看什么 | 打开 |
|---|---|
| 项目总览、成品功能、系统与实验 | [整体工作文档 · Markdown](./DroneRescue-v0.3.0-整体工作文档.md) · [Word](./DroneRescue-v0.3.0-整体工作文档.docx) |
| 14 页 3D 汇报 | [presentation HTML](./presentation/dronerescue_editorial_aerospace_3d.html) · [逐页讲解稿](./presentation/DroneRescue-14页3D汇报逐页讲解稿.md) · [说明](./presentation/README.md) |
| 两组实验的入口 | [experiments/README.md](./experiments/README.md) · [实验一 README](./experiments/01_单机模型对比/V4单机实验/README.md) · [实验二总结](./experiments/02_SimFire_端侧火情识别/实验总结.md) |
| 三个展示视频 | [media/README.md](./media/README.md) |
| 五机统一投屏工具（启动、配置、五宫格操作） | [FIVE_GRID.md](./tools/oh-scrcpy-tool/FIVE_GRID.md) · [工具说明](./tools/oh-scrcpy-tool/README.md) |
| 通信协议 | [docs/protocol.md](./docs/protocol.md) |
| 原始设计资料（早期架构、任务书、硬件信息、早期 PPTX） | [docs/design/README.md](./docs/design/README.md) |
| 预构建安装包 | [dist/README.md](./dist/README.md) |
| 版本变更 | [CHANGELOG.md](./CHANGELOG.md) |
| 网页与界面操作脚本 | [docs/demo-script.md](./docs/demo-script.md) · [docs/test-checklist.md](./docs/test-checklist.md) |

## 使用边界

- 本项目是**教学与工程原型**：五块 RoboPi 是任务终端，不连接真实无人机、飞控、GNSS 或相机；人员、火情、中继事件是任务仿真事件。
- M4 顶栏的**高度、速度、航向、经纬度是预存展示样本**（`telemetry_bank.json`，每 1 秒循环），不是传感器读数；电量、进度、任务状态等仍来自协议状态。
- 实验一是**板 D 单机受控集**（30 张公开山火图，16 正/14 负），标签是“画面中是否有人”，不是“被困”，也不是五板或现场精度；实验二真实视频**无人工 GT**，只报告检出覆盖；5 fps 抽帧不是实时；2D 框没有 3D 坐标。
- **V5.2 的 45 秒和 3 个演示视频是演示编排，不是实验数据**：`web-platform-demo.mp4` 是 `smooth_demo` 的隔离 mock 录屏（只到约 60%）；`project-simulation-demo.mp4` 是带 `SIMULATION` 标识的艺术化仿真，非真机、非实际投放；`ui-five-board-mirror.mp4` 是 `tools/oh-scrcpy-tool` 的五机统一投屏窗口录屏。
- **五机统一投屏工具只是 PC 端查看/操作窗口**：它经 HDC/Scrcpy 显示五块真机的屏幕，不是板端 HDMI 直采或实拍；不修改 HAP 或任务状态，也不参与上线判定（上线仍看 M1 `/api/health` 与 `snapshot.nodes` 的 5/5 online）。
- 模型是**只读**的：A/B 视觉结果与 C 的 Qwen 文本顾问都不写任务事实。实际 C 权重是 `Qwen3-0.6B-Q8_0`，不是 Qwen3.5-0.8B（后者只是 V6 设计稿中的候选）。Qwen 超时后规则兜底是预期行为。

完整硬边界见整体工作文档 8.2。

## 参考与许可

- Three.js r160 以 MIT 许可随 `public/assets/3d/` 本地打包；版权声明保留在资源文件中。
- YOLOv5s、GroundingDINO、Qwen3 等模型及其权重遵循各自上游许可；使用前请核对上游条款。
- 实验一测试图像来自 Wikimedia Commons，逐图来源与许可见 [图片来源与许可](./experiments/01_单机模型对比/V4单机实验/测试图像/图片来源与许可.md)。
- `presentation/` 中的生成式图片、视频、GIF 与 `media/` 的三个视频为展示素材；第三方素材使用范围以其原始许可为准。
- `tools/oh-scrcpy-tool/` 基于 OpenHarmony_Scrcpy 的 RoboPi 版本改造，原工程许可为 Apache-2.0（见该目录 `LICENSE`）；五机统一投屏的改造与使用方法见其 `FIVE_GRID.md`。
- 原始设计资料见 `docs/design/`；最终实现与数据口径以本仓库当前代码与整体工作文档为准。
