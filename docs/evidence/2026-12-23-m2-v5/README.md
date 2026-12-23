# M2 V5 全屏3D航线专注模式合并记录（2026-12-23）

- **归属**：tree `tree-092c6f91a4b7e623` / task `m2-v5-merge`
- **worktree**：`F:\work\OpenHarmony\20261223\DroneRescue\worktrees\m2-v5`，分支 `feature/m2-v5-focus`
- **合并基线**：`3c57f7e`（v0.3.0 主线 HEAD，`docs(v0.3.0): add five-board demo video and final evidence`）
- **输入交付包**：`M2-成员2-PC指挥大屏与3D航线专注-交付包_V5.zip`
  - `103,961,572` 字节，SHA-256 `046e697476da52edfaa94a93939abb0c8d3414a930eb147e6e54e160253d68d1`
  - 解压来源目录：`F:\work\OpenHarmony\20261223\M2-成员2-PC指挥大屏与3D航线专注-交付包_V5`（只读，未改）
- **合并范围**：仅 `public/**` + 本证据目录。**未修改** `server/**`、`ohos-client/**`、M3 五文件、其他 worktree 或主仓库；未改 tag、未合 main、未打包、未部署；无板卡/hdc 操作。真实 M1 8080 未被读或写，测试只用隔离 mock。

## 1. 输入包校验

- 对包内 `SHA256SUMS.txt` 的 **94/94** 项逐一重算 SHA-256：**0 不符、0 缺失**。原清单存档为 [source-SHA256SUMS.txt](source-SHA256SUMS.txt)，机器可读结果见 [source-zip-verification.json](source-zip-verification.json)。
- V5 `public/` 共 **14** 个运行文件；复制到 worktree 后的**工作区 raw 字节 14/14** 与源包同名文件 SHA-256 一致（[public-worktree-sha256.txt](public-worktree-sha256.txt)）。
- 旧资产 `public/assets/rescue-map.svg`（`10,743` B，SHA-256 `0a748cdf2d2c1a22b2f973a21d222ce9fd14eae2642aa3410b391b87eb5dc1fb`）**原样保留**，未删除、未修改；V5/V4 的 HTML/JS 已不再引用它，保留不影响运行。
- 只有上述 14 个运行文件进入 `public/`；源 `M2-开发与验证/`（mock、test、evidence-v5 12 张源图、历史证据）、交付说明、`DroneRescue-3D场景输入包_v1.zip`（`18,559,724` B，SHA-256 `ce06bc04…21e0fa`）**均未复制进 `public/`，也未入库**。本目录仅存档源交付说明（`source-M2-V5-全屏3D航线专注交付说明.md`）与 SHA 清单作溯源。
- 对 `public/` 文本快扫：无本机绝对路径、无私钥/API key；外部 URL 仅 SVG/XHTML 命名空间与 Three.js 注释内的文档链接，无 CDN/在线字体/在线地图/外部脚本。实际页面资源 12 项全部为同源 `127.0.0.1:18765` 静态文件（`performance.getEntriesByType('resource')` 实测）。

## 2. 合并清单与哈希（V5 public 14 文件，raw 字节 = 源包）

下表是覆盖后 **worktree 工作区 raw 文件**的字节数与 SHA-256；均已与源包比对一致。机器可读清单：[public-worktree-sha256.txt](public-worktree-sha256.txt)。

| 文件（`public/`） | 字节 | raw SHA-256 | 相对基线 `3c57f7e` |
|---|---:|---|---|
| `index.html` | 54,515 | `1401d19415424106b53092d321b0c93654d471389efba93ca7ffa04204012629` | 修改（+83 行） |
| `css/style.css` | 80,895 | `e7dd9e5749442eda7fa3aaf95417e50dcb6f8cc537b3856a57c2a2bd60eaa1f2` | 修改（+188 行） |
| `css/v5.css` | 30,316 | `a21cf4e9b5cf819e9c20821bd0456e819124d6413a909e9d5b2e5438a58dc7cf` | 新增（239 行） |
| `assets/tactical-terrain.jpg` | 652,570 | `82a4ab8c4b648126283881ced541bac779852b093c7c24d08905b3643af5c3e7` | 未变 |
| `assets/3d/README.txt` | 964 | `cefba4c16520617d3e1f8c60f1712ae79247661313ca2778cccc44d0c14c0a58` | 未变 |
| `assets/3d/three.module.min.js` | 670,681 | `3e690ac7d180b0aadf0891bea39eec643e29e2d3e75c99b18689518665f69ba6` | 未变 |
| `assets/3d/heightmap_8bit_257.png` | 24,058 | `70141d92e6aef6c5216c0a16af6d1849e7671d44b834f22be552834c1ceecefb` | 未变 |
| `assets/3d/albedo_basecolor_1025.jpg` | 310,062 | `236090218e5dcc8a9c62207365dac30e523e1c574bdca42b16f8295cf2d3438f` | 未变 |
| `js/app.js` | 21,830 | `7af5d81200e88efd0a65e6c35ec4b503d63a9b24a1f612fd68a784534ba196d0` | 修改（+142/−2） |
| `js/dashboard.js` | 58,539 | `3920035cf4ba9e51e7d5b11d79e6e4c91a269e5261afaffc29b119b82e7cfd50` | 内容未变；源包 raw 为 CRLF，LF 归一后 blob 与基线相同 |
| `js/map.js` | 17,268 | `95689b1e7c395044d9d5519d7a29a0652fdea7d062c4bbb62db8dbb8f12d1324` | 未变 |
| `js/websocket.js` | 6,355 | `671b614a4c391f4ebcfae0bc6256f1c9c30b21ddc2e488430a7246fa352172a0` | 未变 |
| `js/rescue3d.js` | 58,527 | `54475c913f86ae5104e2dcdedcafb57c7b3ec59c9875b7f5103db6d430f53ba6` | 修改（+33/−11） |
| `js/v5ui.js` | 16,426 | `03c5c8016e0fb19c68f7feb9273f2bfbe4a485574f0508af987e3219f583af93` | 新增（232 行） |

- `git diff --cached --stat -- public`：**6 个文件**进入提交（4 修改 + 2 新增，`+917/−13`）；其余 8 个 V5 文件与基线内容相同（其中 `js/dashboard.js` 仅 EOL 归一，git 无 diff）。`public/` 合并后共 15 个文件（14 个 V5 + 保留的 `rescue-map.svg`）。
- **换行符 / raw vs commit 说明**：仓库 `.gitattributes` 为 `* text=auto eol=lf`。源包 `css/style.css`、`js/dashboard.js` 是 CRLF（分别 2,737 / 1,287 行全部 CRLF）；`git add` 时按仓库策略归一为 LF，因此提交后的 blob 与 raw 不同：
  - `css/style.css`：raw `80,895` B / `e7dd9e57…b60eaa1f2` → staged LF `78,158` B / `e2d004d5b041119ca2616f7213dcdd3c2247b34685ed011bfba6e0f8a4f8bd8c`（仍有 +188 行内容改动）。
  - `js/dashboard.js`：raw `58,539` B / `3920035c…2e7cfd50` → staged LF `57,252` B / `186fffbf90c9b96dcb026b55050bc477f97060f01b8f01dcd0194a0bb6fdf673`，与基线 blob 完全相同，故不在提交 diff 中。
  - 其余 12 个文件（含二进制）raw 与 staged blob 相同。**staged（LF）14 项哈希**见 [public-index-sha256.txt](public-index-sha256.txt)。`public-worktree-sha256.txt` 是复制后 raw 字节（与源包一致），`public-index-sha256.txt` 是 `git add` 后的 blob 字节；两者差异仅来自上述仓库换行策略，不是内容改动。

## 3. 服务端改动结论

**不需要改 `server/**`，本次没有改。**

- V5 仍是纯静态 ES Module 前端（本地 Three.js r160 + 本地地形贴图/高度图），无 npm 安装、无构建、无 CDN、无在线请求；正式提供的静态目录仍为 `public/`。
- WS 协议未变：仍只发送既有客户端消息（`dashboard_register` / `trigger_disaster` / `reset_demo` / `manual_step`），消费既有 `snapshot` / `node_update` / `event_log` / `report`。`v5ui.js` 不建新连接、不发业务消息；`rescue3d.js` 只读 `ui.state` 派生视觉与相机。
- 未改 `ohos-client/**`、M3 五文件、其他 worktree 或主仓库。

## 4. 真实 Chrome 验证（合并后的 worktree `public/`）

### 环境与方法

- **浏览器**：本机真实 Google Chrome **159.0.8154.113**，`--headless=new`，CDP 驱动；Node `v24.18.0`。
- **WebGL**：本轮通过验证的运行使用**硬件加速** `ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)` 的 WebGL 2.0（`--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist --enable-webgl`）；仅功能/视觉证据，**不是 GPU 帧率基准**。
- **隔离 mock**：源 `mock_server.mjs`（SHA-256 `1e7e7f99…dca32251`）临时副本，`M2_PORT=18765`；临时目录 `C:\Users\63558\AppData\Local\Temp\m2-v5-verify\DroneRescue\M2-开发与验证\`，其上一级 `DroneRescue\public` 是指向 **worktree `public`** 的 junction，mock 因此静态托管合并后的真实文件。CDP 端口 `19256`。临时目录与进程未入库，测试结束已停止 mock 与 Chrome。
- 源 harness 原样副本存档在 [harness/test_v5_focus.mjs](harness/test_v5_focus.mjs)（SHA-256 `7489afee…24e8f1b`）与 [harness/mock_server.mjs](harness/mock_server.mjs)（`1e7e7f99…dca32251`），与源包逐字节一致；补充脚本 [harness/v5-legacy-2d-check.mjs](harness/v5-legacy-2d-check.mjs)。

### A. 源包 `test_v5_focus.mjs`（未改，真实 Chrome WebGL2）

命令（临时目录内，`M2_CDP_PORT=19256 M2_MOCK_ORIGIN=http://127.0.0.1:18765`）：

```powershell
& node test_v5_focus.mjs
```

**结果：`PASS 43 assertions; console issues 0 ; screenshots 12`，exit 0**（事实生成 `2026-12-23T15:53:37.439Z`）。

- 断言全文与关键状态见 [browser-test-v5-facts.json](browser-test-v5-facts.json)：`assertions` 43 条、`issues` 0 条。
- 关键实测：默认 `layout=focus`，原生 WebGL2 canvas `1920×1080`；待命 5 行、0%、阶段待命、七个旧面板 DOM 仍在但隐藏；触发后 `起飞升空 01/06`；`move 16→32→43` 后四机各 ≥4 轨迹点，右栏 43% / 左栏 20%，阶段 `火情确认`；`fire` 仅由 `markers.fire` 点亮；`person` 后阶段 `中继上线`；`relay` 后三标记同屏、阶段 `物资投送 05/06`、在线 5/5；行点击/手风琴、跟随 UAV-02（radius<700）、`＋` 缩放 `5399→4446`、canvas 拖拽 theta `-0.18→-0.363`、三图层开关可逆、planned 按钮 aria-disabled；任务指令抽屉 `714×500` 原 DOM 复用、Esc 关闭；告警抽屉 4 行真实告警；总览 7 面板全部可见且 inside、总览 3D 可渲染、显示返回按钮；`返回航线专注` 回全屏且状态保留；`deliver` 报告自动弹出（随后关闭）、五机 completed 100%；reset 回待命/单轨迹；UAV-02 离线行与标签显示离线；1280×720 无滚动。
- **口径备注**：源脚本把 `facts.mode` 字符串硬编码为 “...SwiftShader...”，而本轮通过运行实际是硬件 ANGLE D3D11。只读的 `mode` 描述未反映环境；断言、issues 未改。准确环境见 [run-metadata.json](run-metadata.json)。

### B. 首次 SwiftShader 软件光栅尝试（如实记录，未计为通过）

第一次按 `--use-angle=swiftshader --enable-unsafe-swiftshader` 运行 1920×1080：软件光栅只有约 **0.5–1.4 fps**（`frames≈30` / `time≈1.32s` 时相机 `radius≈4915.5`，尚未到 5250），在 `test_v5_focus.mjs` 等待 `overview camera`（默认约 22s 超时）处 **exit 1**，未写出 facts 文件，仅产生首张临时截图。该次停留在相机平滑收敛等待，**不是断言已失败**；换用硬件 WebGL（上节）后同一未修改 harness 43/43 通过。这里只记录软件光栅性能限制，不把失败尝试当作通过证据。

### C. 补充：旧 `?view=2d` 兼容 + 2D↔3D + 总览 + 抽屉外关键流（本轮自写）

源包只附带 `legacy-v3-2d-regression-facts.json` 事实、未附对应 V3 脚本，故本轮新增只依赖隔离 mock 的 [harness/v5-legacy-2d-check.mjs](harness/v5-legacy-2d-check.mjs) 重新实测；不修改 `public/`。

命令（worktree 本目录的 harness 内，`M2_CDP_PORT=19256`、`M2_MOCK_ORIGIN=http://127.0.0.1:18765`、`M2_OUT=<本目录>`）：

```powershell
& node v5-legacy-2d-check.mjs
```

**结果：`PASS 23 assertions; console issues 0`，exit 0**（事实生成 `2026-12-23T15:55:40.927Z`，12 个步骤/状态段）。事实全文见 [legacy-2d-check-facts.json](legacy-2d-check-facts.json)。

- `?view=2d`：`layout=overview`、`mapView=2d`、3D 模块 available 但 `enabled=false`；旧顶栏显示、V5 UI 隐藏；旧卫星 `assets/tactical-terrain.jpg` + `.tactical-layer` 可见、3D 层 `visibility:hidden`；旧七面板全部可见且 inside 1920×1080；五机节点、gauge 0、待命文案、下发按钮可用；1 秒内 3D `frames` 不增长（暂停）。
- 旧 2D 全流程：trigger → gauge 20 / 协同救援进行中 / 真实告警行 / 按钮锁定 / 原航线层显示；move 30 → UAV-04 卡片 30%、SVG 节点位移且 class 含 executing；fire → C 区火圈/标题/高危行/gauge40；move52 + person → SOS 与投送路径、UAV-03 投送中、gauge60、投送闭环文案；move70 + relay → 三 markers、中继层、gauge80；deliver → 原 V3 报告自动弹出（5 行机表、6 条关键事件、gauge100、安全护栏 5/5、闭环文案、五机 completed100%），`reportCloseBtn` 关闭。
- 切换链路：总览中 2D→3D（原地图卡 <900px、旧卫星/SVG 隐藏、3D 恢复逐帧、显示 `返回航线专注`）；点返回 → `layout=focus`、canvas 1920、V5 HUD 显示、旧顶栏隐藏；三 markers/report/五机 completed100% 连续保留，旧 gauge 与 V5 HUD 均 100%。完成态再次 总览→2D→3D→返回专注 可逆且状态不变；reset 后旧 2D 面板与 V5 HUD 同步回待命（0%、无 markers/report、五机待命）。
- 抽屉/总览的详细断言已由 A 的原包 43 项覆盖（任务指令抽屉 714×500、告警抽屉 4 行、总览 7 面板 inside、返回按钮等），本补充脚本未重复截图/断言抽屉。
- 未重跑完整旧 V3 强制 2D 的原脚本（源包未提供），也用未测 1280×720 的 2D 旧版布局；A 的 1280×720 是 V5 focus。

## 5. 截图清单（本目录，合并后 worktree `public/` 的真实 Chrome 截图，均 1920×1080）

| 截图 | 来源 | 说明 |
|---|---|---|
| [01_V5待命_全屏3D与透明HUD_1920x1080.png](01_V5待命_全屏3D与透明HUD_1920x1080.png) | A 源 harness | 默认 V5 focus：全屏 3D 待命、右栏五机、UAV-02 展开、0% HUD |
| [05_V5三标记同屏_火情SOS中继_1920x1080.png](05_V5三标记同屏_火情SOS中继_1920x1080.png) | A 源 harness | 三 markers 同屏、四机轨迹、阶段物资投送 05/06 |
| [07_V5任务指令抽屉_原控制台复用_1920x1080.png](07_V5任务指令抽屉_原控制台复用_1920x1080.png) | A 源 harness | 顶栏任务指令抽屉：原控制台 DOM/输入框/下发按钮复用 |
| [09_V5总览面板_原Bento全部可见_1920x1080.png](09_V5总览面板_原Bento全部可见_1920x1080.png) | A 源 harness | 总览：原完整 Bento 七面板可见，总览 3D 与“返回航线专注” |
| [13_legacy-2d-待命_原Bento_1920x1080.png](13_legacy-2d-待命_原Bento_1920x1080.png) | C 补充 | `?view=2d` 旧版待命：旧顶栏/卫星底图/SVG/七面板 |
| [14_legacy-2d-任务完成_报告关闭_1920x1080.png](14_legacy-2d-任务完成_报告关闭_1920x1080.png) | C 补充 | `?view=2d` 完整闭环完成、报告关闭后的旧 Bento |
| [15_legacy-2d_切3D总览_1920x1080.png](15_legacy-2d_切3D总览_1920x1080.png) | C 补充 | 旧 2D 总览中切 3D：原地图卡恢复 3D，显示返回按钮，七面板/状态保留 |
| [16_legacy_返回V5专注_完成态保留_1920x1080.png](16_legacy_返回V5专注_完成态保留_1920x1080.png) | C 补充 | 从 3D 总览点返回：V5 全屏完成态，三 markers/report/100% 连续保留 |

- A 跑出 12 张，本目录只提交 4 张关键图（01/05/07/09），其余 8 张留在 TEMP 未入库；C 的 4 张 13–16 全部入库。截图均原尺寸，来自 CDP `Page.captureScreenshot`，未合成/未重采样。
- 证据目录约 13.6 MiB（约 14.28 MB；8 PNG 约 13.5 MiB，另含事实/哈希/说明/3 个 harness 文本），未提交 104 MB 源 zip、18.6 MB 3D 输入包或源包全量历史证据。

## 6. 限制与未测（如实交接）

1. **隔离 mock 不是正式 M1/真机验收**：完全使用隔离 `mock_server.mjs` 的最终字段数据；没有读取或修改真实 8080，没有板卡/hdc，未触发 M1 真实任务、未做五机联调。
2. **软件光栅性能**：SwiftShader 在 1920×1080 下过慢，源 harness 超时（见 4.B）；通过结果来自硬件 ANGLE D3D11。两种 headless 结果都**不是**目标 PC/一体机/板端的帧率、显存或触控证据；V5 全屏 3D 开销高于 V4 小卡，需在真实设备上复核性能/降级能力。
3. **沿用 V5 交付声明的前端边界**：地形是合成 DEM，模型/光效为可读性放大；AGL/姿态为 `SIM` 派生（真实值需上游 pose）；mock 轨迹是离散收到点连线的“实际收到位置历史”，不是飞控高频航迹；planned route 未接真实规划数据（按钮 disabled）；无图传/云台/音视频、无真实飞控功能。详见存档的 [source-M2-V5-全屏3D航线专注交付说明.md](source-M2-V5-全屏3D航线专注交付说明.md) 第六节。
4. **旧 V3 完整 2D 回归脚本未独立重跑**：源包只有历史 facts（参考存档于包内，未入库）；本轮以自写 23 断言补充覆盖 `?view=2d` 主流程、报告、2D↔3D、返回专注与 reset，未覆盖 1280×720 2D 布局或 V3 历史脚本的所有边缘断言；不放称 43+23 是“V3 全量回归”。
5. **未测真实 M1 live 数据接 V5 的完整动态流程**：仅隔离 mock；未改 `server/**`。若 M1 已有其它前端改动，本次未同步；由后续集成决定。
6. favicon：V5 `index.html` 已声明 data-URI icon，本轮 A/C 的 Chrome console `errors/warnings`、Runtime exception、Log error 均为 0（无 V4 那类 favicon 404）。

## 7. 复跑方法（不修改 `public/`、不碰 8080）

1. 新建临时目录 `<T>\DroneRescue\M2-开发与验证\`，把本目录 `harness/*.mjs` 复制进去；把 `<T>\DroneRescue\public` 做成指向 worktree `public` 的 junction（或复制当前 public）。
2. `M2_PORT=18765 node mock_server.mjs`（默认 8765 时可省略 `M2_PORT`）；启动带 CDP 的 Chrome（示例：`--headless=new --remote-debugging-port=19256 --use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist --enable-webgl --user-data-dir=<T>\chrome-profile about:blank`）。
3. 在 `M2-开发与验证` 下：`M2_CDP_PORT=19256 M2_MOCK_ORIGIN=http://127.0.0.1:18765 node test_v5_focus.mjs` → 期望 `PASS 43 assertions; console issues 0 ; screenshots 12`（注意软件光栅在此分辨率可能超时，建议硬件 WebGL）。
4. 再设 `M2_OUT=<repo>\docs\evidence\2026-12-23-m2-v5` 运行 `node v5-legacy-2d-check.mjs` → 期望 `PASS 23 assertions; console issues 0`，写 13–16 截图与 `legacy-2d-check-facts.json`（会覆盖同名证据，属复跑预期；不要把复跑结果误提交为原始证据，除非明确要更新）。
5. 源码 hash 可在源包 `SHA256SUMS.txt` 对照；`test_v5_focus.mjs` 与 `mock_server.mjs` 分别 `7489afee…24e8f1b` / `1e7e7f99…dca32251`。

## 8. 本次未入库 / 临时项

- 未入库：源 V5 zip（约 104 MB）、`DroneRescue-3D场景输入包_v1.zip`（18.6 MB）、源 `M2-开发与验证/` 全量历史 evidence（仅 A 的 4 张关键图和本轮 facts 入库）、源包中的 12 张全量截图（8 张未入库）。`public/` 未混入任何测试/说明/3D zip。
- 临时目录（worktree 外）：`C:\Users\63558\AppData\Local\Temp\m2-v5-verify\`（harness 运行副本、junction、Chrome profile、日志、未提交的 8 张 A 截图）。测试结束已停止临时 mock（PID 6808）与 headless Chrome；8080 未触碰。
- 未把改动写入主仓库/其他 worktree；未 `git push`；未改 tag；未重新打包。
- 运行事实与哈希见 `browser-test-v5-facts.json`、`legacy-2d-check-facts.json`、`run-metadata.json`、`public-worktree-sha256.txt`、`public-index-sha256.txt`、`source-zip-verification.json`、`source-SHA256SUMS.txt`。
