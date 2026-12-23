# M2 V4 可交互 3D 动态态势合并记录（2026-12-23）

- **归属**：tree `tree-06e3bcfabde0a11a` / task `v4-verify` + `v4-merge`
- **worktree**：`F:\work\OpenHarmony\20261223\DroneRescue\worktrees\m2-v4`，分支 `feature/m2-v4-3d`
- **合并基线**：`a31c6f9`（`release(v0.3.0): integrate models, dashboard V3 and landscape pad`，v0.3.0）
- **输入交付包**：`M2-成员2-PC指挥大屏与3D动态态势-交付包_V4.zip`
  - 67,956,718 字节，SHA-256 `bcd2e3a5e2e0db5f49dfcd3f93972dfe1e4d7ce3d4542040aab18822130a3bd2`
  - 解包于 `C:\Users\63558\AppData\Local\Temp\drone_m2_v4_stage`（只读来源，未入库）
  - 包内 `DroneRescue-3D场景输入包_v1.zip`（18,559,724 字节，SHA-256 `ce06bc04…21e0fa`）为完整地形输入包，**未入库**；运行只需 `public/assets/3d/` 已抽取的两个地形文件
- **合并范围**：仅 `public/` 前端资源 + 本证据目录；**未修改** `server/**`、`ohos-client/**`、M3 五文件、`scripts/**`、主仓库或其它 worktree。

## 1. 输入包校验

- 对包内 `SHA256SUMS.txt` 的 **61/61** 项逐一重算 SHA-256（含 `public/` 12 文件、说明、mock、V2/V3/V4 证据、3D 输入包 zip）：**0 缺失、0 不符**。
- 包内 SHA 清单另存为 [source-SHA256SUMS.txt](source-SHA256SUMS.txt)；其中 `public/` 12 项与下表逐字节一致。
- 包内 `M2-开发与验证/`（mock、test、历史证据、交付说明）**未**并入 `public/`；`M2-开发与验证/evidence-v4/` 的 10 张源截图和 V2/V3 历史证据未随提交复制（只在包内，本目录仅保留关键截图与本轮新跑的事实）。
- 已扫描 `public/` 运行文本：**无密钥/token/私钥，无本机绝对路径**；外部 URL 仅 SVG 命名空间 `http://www.w3.org/2000/svg`（Three.js 文件为本地 MIT 构建，`assets/3d/README.txt` 保留出处）。页面无 CDN、在线字体、在线地图或外部请求（本轮 `performance` 外部资源计数为 0）。

## 2. 合并清单与哈希（V4 12 个运行文件，raw 字节 = 源包）

下表是**覆盖后 worktree 工作区文件**的字节大小与 SHA-256，已逐一与 V4 包内同名文件比对：**12/12 `MATCH`**。机器可读清单见 [public-worktree-sha256.txt](public-worktree-sha256.txt)（含保留的旧文件）。

| 文件（`public/`） | 字节 | SHA-256 | 相对基线 a31c6f9 |
|---|---:|---|---|
| `index.html` | 44,598 | `fbdcc24e19b4a47b986de0fcc2455cb1d255322c7e2e90c16526c3295c4e8eb8` | 修改（+18 行：2D/3D 开关 + 3D 层 DOM） |
| `css/style.css` | 72,032 | `f32b15421fb5bd4f231d009e2cc24d7d2d22bfdbff4c656b00d6746dbd7fdd24` | 修改（+168 行：3D 层样式） |
| `assets/tactical-terrain.jpg` | 652,570 | `82a4ab8c4b648126283881ced541bac779852b093c7c24d08905b3643af5c3e7` | 未变（V3 2D 底图） |
| `assets/3d/README.txt` | 964 | `cefba4c16520617d3e1f8c60f1712ae79247661313ca2778cccc44d0c14c0a58` | 新增（Three.js r160 MIT 出处/地形说明） |
| `assets/3d/three.module.min.js` | 670,681 | `3e690ac7d180b0aadf0891bea39eec643e29e2d3e75c99b18689518665f69ba6` | 新增（本地 Three.js，无构建） |
| `assets/3d/heightmap_8bit_257.png` | 24,058 | `70141d92e6aef6c5216c0a16af6d1849e7671d44b834f22be552834c1ceecefb` | 新增（运行用合成高度图） |
| `assets/3d/albedo_basecolor_1025.jpg` | 310,062 | `236090218e5dcc8a9c62207365dac30e523e1c574bdca42b16f8295cf2d3438f` | 新增（运行用合成地表底色） |
| `js/app.js` | 14,995 | `a1127deb5688ed803c9ad180d47efa4b35bc12001d7d04533191f51d04b416fa` | 修改（+57 行：Rescue3D 初始化/同步、2D↔3D 切换、只读 debug） |
| `js/dashboard.js` | 58,539 | `3920035cf4ba9e51e7d5b11d79e6e4c91a269e5261afaffc29b119b82e7cfd50` | 内容未变（raw 为源包 CRLF；git blob 与基线相同） |
| `js/map.js` | 17,268 | `95689b1e7c395044d9d5519d7a29a0652fdea7d062c4bbb62db8dbb8f12d1324` | 未变 |
| `js/rescue3d.js` | 56,919 | `f972fd43351cef0cab533cb1a050ee4d042a460a20b35bfc42f45aac3cae0917` | 新增（Three.js 3D 态势模块，767 行） |
| `js/websocket.js` | 6,355 | `671b614a4c391f4ebcfae0bc6256f1c9c30b21ddc2e488430a7246fa352172a0` | 未变 |

补充：

- `git diff --stat -- public`：3 个已跟踪文件修改（`css/style.css` +168、`index.html` +18、`js/app.js` +57，共 +243 行，纯增量）；新增 `js/rescue3d.js` 与 `assets/3d/` 4 文件；`js/dashboard.js`、`js/map.js`、`js/websocket.js`、`assets/tactical-terrain.jpg` 内容未变。
- **保留的旧资产**：`public/assets/rescue-map.svg`（10,743 B，SHA-256 `0a748cdf2d2c1a22b2f973a21d222ce9fd14eae2642aa3410b391b87eb5dc1fb`）原样保留，未删除、未修改。V3/V4 均不再引用它；保留它不影响 V4 测试，并且 M5 交付静态清单仍要求该文件存在（同 V3 合并记录）。`public/` 的 V4 HTML/JS 中已无对它的引用。
- **换行符说明**：仓库 `.gitattributes` 为 `* text=auto eol=lf`（本机 Git 全局 `core.autocrlf=true`，仓库内为 false）。源包 V4 的 `css/style.css`、`js/dashboard.js` 是 CRLF（分别为 2,549 / 1,287 处）；上表哈希与 [public-worktree-sha256.txt](public-worktree-sha256.txt) 为**覆盖后的工作区 raw 字节**（与源包相同）。`git add` 入库时会按仓库策略把这两个文本文件归一为 LF，因此 `git show HEAD:public/css/style.css` 的字节与源包 raw 不同；这是既有仓库换行策略，不是内容改动。其余 V4 文本为 LF、图片/PNG 为二进制不受影响；`js/dashboard.js` 归一后的 blob 与基线完全相同。
- **非运行文件未进 `public/`**：`M2-开发与验证/`、`DroneRescue-3D场景输入包_v1.zip`、交付说明等均未复制进 `public/`。`docs/evidence/2026-12-23-m2-v4/harness/` 仅存两份**源包逐字节**验证脚本（`test_v4_3d.mjs` SHA-256 `0317521f…afbd0e`、`mock_server.mjs` SHA-256 `1e7e7f99…32251`，与源 `SHA256SUMS` 一致），不参与运行。

## 3. 服务端依赖结论

**不需要改 `server/**`，本次没有改；也未改 `ohos-client/**`、M3 五文件。**

- V4 只新增了静态资源（`assets/3d/*`、`js/rescue3d.js`）与前端视图；WS 协议未变，仍只发送既有 4 类客户端消息（`dashboard_register` / `trigger_disaster` / `reset_demo` / `manual_step`）。
- 3D 的唯一输入是既有 `ui.state`：`app.js` 在 `snapshot` / `node_update` 后调用 `scene3d.syncState(ui.state)`；`rescue3d.js` 不建新连接、不发业务消息。`markers.fire/person/relay` 与 `node_update.position/progress/status/online` 全部来自现有归一化状态。
- `window.__droneRescueDebug` 仅增加只读查询：`isScene3DReady()`、`getMapView()`、`getScene3DState()`（返回状态副本）。不写业务状态。

## 4. 真实 Chrome / WebGL2 回归（合并后的 worktree `public/`）

### 环境与方法

- **浏览器**：本机真实 Chrome **159.0.8154.113**，`--headless=new`；WebGL2 走 SwiftShader 软件光栅（`--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist --enable-webgl`，仅功能/视觉证据，**不是真实 GPU 帧率**）；1280×720 与 1920×1080 DPR1。
- **Node**：`v24.18.0`（`C:\Program Files\nodejs\node.exe`）。
- **被测文件**：把源包 `mock_server.mjs` / `test_v4_3d.mjs` 复制到临时目录 `C:\Users\63558\AppData\Local\Temp\m2-v4-verify\DroneRescue\M2-开发与验证\`，并把该临时 `DroneRescue\public` 做成指向 **worktree `public`** 的 junction；mock 的静态根因此解析到合并后的真实文件（源 mock 按 `../../DroneRescue/public` 定位）。临时 mock 端口 `18765`、CDP 端口 `19251`，不占用 8080。
- **流程**：`test_v4_3d.mjs` 通过 CDP 驱动：待命 → `mock trigger` → `move 16/32/43` 等逐次位置输入 → `fire` → `move 52` + `person` → `move 70` + `relay` → 点击机体/跟随/全景/＋缩放/拖拽 → 切 2D 再切回 3D → `move 82/100` → `deliver`（报告自动弹出）→ 关闭 → `reset` → `offline` → `reset` → 1280×720。

### 运行 A：源包 harness 原样（未改 mock / test）

命令（临时目录内）：`M2_CDP_PORT=19251 M2_MOCK_ORIGIN=http://127.0.0.1:18765 node test_v4_3d.mjs`

- **结果：38/39 断言 PASS，exit 1**。唯一未过的是最后一条“console errors/warnings、Runtime exception、Log error 全为 0”；`issues` 恰为 1 条：`LOG_ERROR Failed to load resource: the server responded with a status of 404 (Not Found)`。
- CDP `Log.entryAdded.url` 确认该 404 的 URL 是 `http://127.0.0.1:18765/favicon.ico`：Chrome 自动请求站点图标，而源 mock 没有 `/favicon.ico` 路由、V4 `index.html` 也未声明 icon。**不是 V4 的 JS 逻辑错误**：没有 Runtime exception、没有 console.error/warning、所有功能/视觉断言通过；V3 合并记录中真实 M1 下也有同款 favicon 404（`docs/evidence/2026-12-23-m2-v3/README.md`）。
- 事实文件：[browser-test-v4-facts-favicon404-38of39.json](browser-test-v4-facts-favicon404-38of39.json)（`assertions` 38 条、`issues` 1 条）。
- 为保持 `public/` 与 V4 源包逐字节一致，**没有**在 `index.html` 加 favicon、也没有改源 mock。

### 运行 B：仅临时 mock 补 `/favicon.ico` 204（运行文件零改动）

在**临时副本**的 `mock_server.mjs` HTTP 分支加 2 行：`if (reqUrl.pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }`（不落库、不改 worktree 文件；入库的 `harness/mock_server.mjs` 仍是源包原样）。重启 mock 与 Chrome 后重跑同一 `test_v4_3d.mjs`：

- **结果：`PASS 39 assertions; console issues 0 ; screenshots 10`，exit 0**（事实生成 `2026-12-23T10:51:12.109Z`，事实文件 [browser-test-v4-facts.json](browser-test-v4-facts.json)）。
- 关键事实（来自 `browser-test-v4-facts.json`）：
  - 待命：默认 `mapView=3d`；渲染器含 `WebGL 2`；canvas 内部尺寸 `768×428`；五机各 `trackPoints=1`、`online=true`、`status=idle`；无 markers；相机 `overview`、`radius<1000`（基地近景）；旧 `.map-photo` / `.tactical-layer` 隐藏。
  - 动态轨迹：依次输入 16→32→43 后 `drone_01/02/04/05` 各 **4 个轨迹点**（`drone_03` 为 1；只在实际 `node_update.position` 变化时追加），四机 `executing 43%`，`drone_03` 仍待命且 `cargoVisible=true`，相机自动拉远至全景（约 5900）；yaw 由位移派生非 0。**证明轨迹由输入驱动，不是预录**。
  - 火情/人员/中继：`fire` 仅在 `markers.fire` 到达后为 true（`drone_02` 进度到 50、轨迹 ≥5 点）；`person` 后 `fire&&person&&!relay`，`drone_03` 派发 `executing 0%`；`relay` 后三 markers 全 true，`drone_04 completed 100%`。三个业务标记均随 `markers` 到达/清空。
  - 交互控件：点击拾取 `selectedId='drone_02'`，HUD `UAV-02 火情侦察 · 执行中 · 70% · 离地≈76m`；跟随 `radius=540.6` 且目标追踪该机视觉位置；缩放 `5402.4→5130.6`；鼠标拖拽 `theta -0.202→-0.342`；点击“全景”恢复。
  - **2D 往返**：点击 `2D` 后 `mapView='2d'`、3D `enabled=false`、渲染帧数冻结不再增长；旧卫星底图与动态 SVG 图层可见、3D 层隐藏；再点 `3D` 恢复逐帧渲染。对应断言在运行 A 与 B 均通过。
  - 完成/报告/重置：`deliver` 后旧报告弹窗自动弹出，关闭后五机 `completed 100%`、三 markers/report 保留、`drone_03` 补给舱收起、`drone_01/02 trackPoints≥7`、`04/05≥6`；`reset` 后各机轨迹回 1 点、markers/report 清空、相机回基地近景；`offline` 后 `drone_02` 3D 视觉位置与轨迹点数冻结、HUD 显示离线。
  - 1280×720：`artboard 1280×720`、无页面滚动（`scroll 1280×720`）、3D canvas `512×285`。
  - 控制台：`issues=[]`（0 errors / 0 warnings / 0 Runtime exceptions / 0 Log errors）。
- 说明：运行 B 与运行 A 的差异只在临时 mock 多一个 favicon 204 响应；`public/` 文件、`test_v4_3d.mjs` 与断言完全一致。

### 旧 V3 强制 `?view=2d` 回归

- V4 自带的 2D 兼容断言（上节“2D 往返”）在本轮真实 Chrome 中**通过**：2D 下旧卫星底图/SVG/图例恢复、3D 渲染暂停，再切回 3D 恢复；这也是 V4 主流程里对旧 2D 的回归覆盖。
- **本轮未独立重跑完整的旧 V3 强制 `?view=2d` 全流程脚本**：源包只附 `legacy-v3-2d-regression-facts.json`（未附对应 V3 脚本），本 merge 在临时目录的额外尝试未取得结果（复用的 headless Chrome 会话等待 map ready 超时，无断言输出，不计为通过）。该源包事实仅作参考，存档为 [source-legacy-v3-2d-regression-facts.json](source-legacy-v3-2d-regression-facts.json)；**不把它当作本轮实测**。

## 5. 真实 M1 8080 只读加载验证（未发送任何状态变更命令）

- 目的：确认合并后的 V4 `public/` 能连上当前真实 M1 并正常渲染，而不触碰正在排查的 8080 状态。
- 方法：临时 Node 只读代理 `127.0.0.1:18766` 只做两件事——静态托管 **worktree V4 `public/`**，把 `/ws` 原样转发到 `127.0.0.1:8080/ws`。真实 Chrome 打开 `http://127.0.0.1:18766/`，页面自动只发 `dashboard_register`；脚本**没有调用** `trigger_disaster` / `reset_demo` / `manual_step`，也没有改 8080 或主仓库文件。
- 结果（[m1-8080-readonly-facts.json](m1-8080-readonly-facts.json)，生成 `2026-12-23T10:54:58.071Z`）：
  - `getConnectionStatus()='connected'`、`mapView='3d'`、`available/enabled=true`、renderer `WebGL 2.0 (OpenGL ES 3.0 Chromium)`、3D `frames=8`、canvas `768×428`；`externalResources=[]`；`issues=[]`（临时只读静态代理对 `/favicon.ico` 返回 204）。
  - 应用状态与 DOM：`mission_idle`、`disasterActive=false`、`aiMode=rule_fallback`、`report=false`、三 markers 均 false、gauge `0`、headline `系统待命就绪`；`onlineCount` 为 **`2 / 5 在线`**（当时只有 `drone_04`、`drone_05` online，`01/02/03` 离线）；这是用户正在排查的现状，**不是 V4 的失败**。3D 画面为五机基地待命，离线机灰化/显示离线 HUD。
  - 截图：[18-m1-8080-readonly-v4-3d-1920x1080.png](18-m1-8080-readonly-v4-3d-1920x1080.png)。
- 边界：这是**只读加载**，没有在真实 M1 上触发任务，所以没有实测 V4 3D 动态轨迹/三标记接真实 M1 的完整流程（该部分由第 4 节隔离 mock 覆盖）；主仓库/8080 仍是 V3 `public/`（`index.html` 42,738 B），本次**未**把 V4 同步进主仓库或 8080，那是后续合并步骤。

## 6. 截图清单（本目录，均为合并后 worktree `public/` 真实 Chrome 截图）

| 截图 | 说明 |
|---|---|
| [01_3D待命_五机基地_1920x1080.png](01_3D待命_五机基地_1920x1080.png) | 运行 B：默认 3D 待命，基地近景五机（四旋翼×3 + 固定翼×2），3D canvas 渲染中 |
| [02_3D动态轨迹_执行中43_1920x1080.png](02_3D动态轨迹_执行中43_1920x1080.png) | 运行 B：经 16/32/43 三次位置输入后的执行中 43% 动态尾迹（四机各 4 点）与全景 |
| [05_3D三标记同屏_火情SOS中继_1920x1080.png](05_3D三标记同屏_火情SOS中继_1920x1080.png) | 运行 B：火情红圈 + SOS 金色光柱 + 中继绿环三标记同屏 |
| [07_V4_切回2D兼容_1920x1080.png](07_V4_切回2D兼容_1920x1080.png) | 运行 B：切回 2D（旧卫星底图/SVG 可见、3D 隐藏且渲染暂停） |
| [08_3D任务完成_五机闭环_1920x1080.png](08_3D任务完成_五机闭环_1920x1080.png) | 运行 B：报告关闭后的完成态（五机 100%、三标记与轨迹保留、补给舱收起） |
| [09_3D重置回归_基地五机_1920x1080.png](09_3D重置回归_基地五机_1920x1080.png) | 运行 B：reset 后轨迹/标记/报告清空、相机回基地近景 |
| [10_3D待命_1280x720.png](10_3D待命_1280x720.png) | 运行 B：1280×720 等比缩放无滚动，3D canvas 512×285 |
| [18-m1-8080-readonly-v4-3d-1920x1080.png](18-m1-8080-readonly-v4-3d-1920x1080.png) | 第 5 节：V4 前端只读连真实 M1 8080，待命 3D、`2 / 5 在线` 现状 |

- 运行 B 实际重生成了 10 张（含未提交的 03 火情、04 SOS、06 跟随），本目录只提交上表关键 8 张以控制体积（约 10.8 MB 证据目录）。源包 `M2-开发与验证/evidence-v4/` 的 10 张源截图已通过 SHA-256 校验、内容与本次截图同类（源包 harness 声明同为真实 Chrome WebGL2）；因源 Chrome/刷新时刻不同，PNG 字节不是同一份，**代码与源包一致**才是对应关系。
- 所有截图 1920×1080（10 号 1280×720）原尺寸，来自真实 Chrome canvas 截图，未合成/未重采样。

## 7. 与 V3 的差异 / 限制

**差异（V4 新增）**：默认 3D 动态态势（Three.js r160、本地 WebGL2）；2D/3D 分段开关（`?view=2d` 强制、WebGL 失败自动保 2D 并禁用 3D 按钮）；五机 3D 模型/地形/尾迹/业务标记；拖拽/缩放/点击选中/跟随/全景；`isScene3DReady/getMapView/getScene3DState` 只读 debug；轨迹只在真实 `node_update.position` 变化时追加，位置平滑/姿态/高度为派生视觉（`SIM·派生姿态`），`markers` 仅来自 M1。V3 的 Bento/业务面板/SVG 2D 地图全部保留。

**限制（如实说明）**：

1. **favicon 404**：源 mock 无 `/favicon.ico`、V4 `index.html` 无 icon，Chrome 159 自动请求导致 console 一条 404（运行 A 38/39 的唯一原因）；V3 真实 M1 也有。本轮为保持 V4 文件逐字节一致未修；可选后续在 `index.html` 加 data-URL icon 或由服务端提供图标。运行 B 用临时 mock 204 消除后再验为 39/39。
2. **软件光栅非性能基准**：SwiftShader headless、1920×1080 DPR1、单浏览器实例；只能证明功能/视觉，不能宣称真实 GPU 的 60fps 或板端性能；3D 高度/姿态/航向为派生的战术可视，不是飞控/气动/真机投送；地形为合成山体，非真实任务地点。
3. **完整旧 V3 2D 强制回归未独立重跑**（见第 4 节末）；仅 V4 自带 2D 往返断言实测通过，源包 legacy 事实仅参考。
4. **真实 M1 只做了只读加载**：8080 当时 `2 / 5 在线`（用户正在排查，非 V4 失败），未触发任务，所以 V4 动态主流程仅由隔离 mock 验证；未改 8080/主仓库，V4 是否进 8080 由后续合并决定。
5. 未连接/未改任何板卡、模型服务、ohos-client、M3 五文件或 `server/**`；未重打包 ZIP、未改 tag、未合并 main。
6. 本次 V4 源包证据里的 `browser-test-v4-facts.json` 声称 `issues=0`；本轮源 harness 原样运行得到 favicon 404（见上），已如实保留两份事实文件。

## 8. 本次未提交 / 临时项

- 未入库：V4 交付 zip（67.9 MB）、3D 输入包 zip（18.6 MB）、源 `M2-开发与验证/` 历史证据（V2/V3/V4 全量 PNG、mock 历史 facts）、主仓库/其他 worktree、任何 `server`/`ohos-client` 文件。
- 临时目录（worktree 外）：`C:\Users\63558\AppData\Local\Temp\m2-v4-verify\`（harness、junction、运行日志、未提交截图）、`m2-v4-chrome-profile`、`drone_m2_v4_stage`（源解包）。测试结束已停止临时 mock 与 headless Chrome；只读代理随脚本退出已关闭；8080 未触碰。
- 未重命名/移动/删除 `public/assets/rescue-map.svg`；未改 V4 运行文件字节（除 git 入库时的 LF 归一）。
