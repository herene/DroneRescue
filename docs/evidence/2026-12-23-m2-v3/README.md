# M2 V3 PC 指挥大屏合并记录（2026-12-23）

- **归属**：tree `tree-6157ca8736959a80` / task `m2-v3-merge`
- **worktree**：`DroneRescue/worktrees/m2-v3`，分支 `feature/m2-v3-dashboard`
- **合并基线**：`b2ed935`（`merge(v0.2.0): integrate terminal AI advisor and fixed-wing release`，v0.2.0 main）
- **输入交付包**：`M2-成员2-PC指挥大屏与动态SVG地图-交付包_V3`（同名 `.zip` 已解压；zip 不入库）
- **合并范围**：仅 `public/` 前端资源 + 本证据目录；**未修改** `server/**`、`ohos-client/**`、`scripts/**` 或其他 worktree / 主仓库。

## 1. 输入包校验

- 对包内 `SHA256SUMS.txt` 的 **41/41** 项逐一重算 SHA-256：**0 缺失、0 不符**（含 `public/` 7 文件、说明、mock、V2/V3 证据）。
- 包内 `public/` 共 7 个正式文件；`M2-开发与验证/`（mock、README、evidence、evidence-v3）**未**并入 `public/`，包内验证报告只作为来源证据参考，不随本次提交复制。
- 包内无 `.zip` 入库；无在线字体/图标/地图瓦片/CDN；`tactical-terrain.jpg` 为本地底图。

## 2. 合并清单与哈希

下表是**覆盖后 worktree 工作区文件**的字节大小与 SHA-256，已逐一与 V3 包内同名文件比对：7 个 V3 文件全部 `MATCH`。机器可读清单见 [public-worktree-sha256.txt](public-worktree-sha256.txt)。

| 文件（`public/`） | 字节 | SHA-256 | 相对基线 |
|---|---:|---|---|
| `index.html` | 42,738 | `5045ef966a8efdc581ce4250d89575e2436c0f609eb6d7f79b9430c784e02585` | 替换为 V3 |
| `css/style.css` | 66,307 | `27bacdea9adf04bda9fdf14d3d5583008cfb2a484b3d0909766418a6c718ddf6` | 替换为 V3 |
| `assets/tactical-terrain.jpg` | 652,570 | `82a4ab8c4b648126283881ced541bac779852b093c7c24d08905b3643af5c3e7` | 新增（V3 本地卫星底图） |
| `js/app.js` | 11,806 | `99c3f02b01232a34f3d0df67981bdadffd28334cfca36f439837b2fea84c6993` | 替换为 V3 |
| `js/dashboard.js` | 58,539 | `3920035cf4ba9e51e7d5b11d79e6e4c91a269e5261afaffc29b119b82e7cfd50` | 替换为 V3 |
| `js/map.js` | 17,268 | `95689b1e7c395044d9d5519d7a29a0652fdea7d062c4bbb62db8dbb8f12d1324` | 替换为 V3 |
| `js/websocket.js` | 6,355 | `671b614a4c391f4ebcfae0bc6256f1c9c30b21ddc2e488430a7246fa352172a0` | **未变**（与基线逐字节相同） |

补充：

- 相对基线 `git diff --stat`：5 个文件修改（`css/style.css`、`index.html`、`js/app.js`、`js/dashboard.js`、`js/map.js`），1 个新增（`assets/tactical-terrain.jpg`），`js/websocket.js` 未改。
- **保留的旧资产**：`public/assets/rescue-map.svg`（10,743 B，SHA-256 `0a748cdf2d2c1a22b2f973a21d222ce9fd14eae2642aa3410b391b87eb5dc1fb`）原样保留。V3 说明称其已不再被引用、不再随新包分发；本次按“覆盖式合并”没有删除它，且 `scripts/tests/m5/validate_delivery.py` 的静态清单仍要求该文件存在（删除会让旧校验 17/17 源文件检查变为 16/17）。V3 的 `public/` 代码中已无任何对它的引用。后续若要清理，需同步调整 M5 静态校验。
- **换行符说明**：仓库 `.gitattributes` 为 `* text=auto eol=lf`。工作区中 `css/style.css`、`js/dashboard.js` 为 V3 包原始 CRLF（上表哈希即这些原始字节）；git 入库时会按仓库策略归一为 LF，因此提交后重新 checkout 的文本文件 SHA 会与包内原始字节不同，但文本内容与差异一致。其余 V3 文本文件与基线已是 LF，jpg 为二进制（哈希不受影响）。这是仓库既有换行策略，不是内容改动。
- 扫描结果：`public/` 无密钥、无 `http(s)` 外部运行资源、无本机绝对路径（仅 SVG 命名空间 `http://www.w3.org/2000/svg` 与内联 `url(#...)` 引用）。唯一图片为本地 `assets/tactical-terrain.jpg`（1600×960，`naturalWidth` 已实测）。

## 3. 服务端依赖结论

**不需要改 `server/**`，本次没有改。**

- V3 只请求同源静态资源，并通过当前页面同源的 `ws(s)://<host>/ws` 通信；没有调用 `/api/*`，也没有新增消息 type。
- 前端实际发送的 4 类消息为 `dashboard_register`、`trigger_disaster`、`reset_demo`、`manual_step`，与基线 `server/protocol.js` 的 `MSG` 常量、`MANUAL_STEPS` 枚举完全一致。
- 用基线 `server/protocol.js` 的 `validateMessage()` 校验 V3 的形状（含 `useAi`、`timestamp`、四个 manual step）：共 7 个探针全部 `ok:true`，见 [protocol-shape-check.txt](protocol-shape-check.txt)。
- 只读核对基线 `server/server.js`：`/ws` path、`express.static('public')`、`GET /api/health`、`POST /api/node/heartbeat`、`POST /api/node/event` 均未受前端影响；`/api` 成功率路径未改，也无需改。

## 4. 真实 Chrome + 临时 M1 后端实测

### 环境与方法

- **后端**：worktree 内未改动的 `server/server.js`，`PORT=18081` 临时端口启动（**未触碰 8080**），清空 `LLM_*` 环境变量，所以服务端走离线规则引擎（`aiConfigured:false`，`rule_fallback`）。
- **设备侧**：worktree 自带 `server/mock_drones.js --url ws://127.0.0.1:18081/ws --tick 400`（5 台**模拟机**，非真机）。启动后 `/api/health` 显示 `onlineCount:5`。
- **浏览器**：系统已安装的真实 Chrome（`Chrome/159.0.8154.59`，headless=new），用临时目录中的 `puppeteer-core@26.3.0` 通过 CDP 驱动；Node `v24.18.0`。
- **流程**：打开 `http://127.0.0.1:18081/`（V3 默认 `useAi` 在页面上关闭后再触发，保证规则模式确定性）→ 等真实 `snapshot` → 点击“下发协同救援指令” → 等真实 M1 生成最终报告并自动弹出 → 收起报告 → 重置 → 切 1280×720。
- 后端/模拟器日志：[server-18081.log](server-18081.log)、[mock-drones-18081.log](mock-drones-18081.log)。完整 DOM/网络/console/WS 事实：[m1-live-verification-facts.json](m1-live-verification-facts.json)。
- 测试结束后已停止 18081 的临时 server 与 mock 进程（`Get-NetTCPConnection -LocalPort 18081` 无监听）。

### 结果（与 V3 / M1 最终接口一致）

| 阶段 | 观测（来自真实页面 DOM / WS 帧） |
|---|---|
| 初始（1920×1080） | 顶部 `链路稳定`，`5 / 5 在线`，`mission_idle`，5 张遥测卡均待命，gauge `0`，报告弹窗 hidden；`artboard` 1920×1080@(0,0)，无滚动（文档 scroll 1920×1080） |
| 触发后 2s | 状态变为 `协同救援执行中`，missionId `m_1798018297146`，gauge `40`，headline `多机协同进行中`，按钮禁用；5 张卡正常更新，固定翼 2 节点/2 图标/2 徽标均存在 |
| 最终报告（自动弹出） | `reportModal.hidden=false`；headline `救援闭环已完成`，报告 origin `规则模板生成`，gauge `100`，5 张卡均 `已完成`/`100`/电量 `90%`/信号 `强`/ETA `DONE`；报告正文 752 字 |
| 收起报告后 | 弹窗 `hidden=true`，背景为完成态，gauge `100`，标题仍为 `本轮救援已完成` |
| 重置后 | 回到 `mission_idle`、`5 / 5 在线`、gauge `0`、`下发协同救援指令` 可用、报告隐藏 |
| 1280×720 | 文档 scroll 1280×720（无滚动），`artboard` 1280×720@(0,0)，5 张卡/固定翼标记仍在 |

- **WebSocket**：CDP 捕获到 `ws://127.0.0.1:18081/ws` 成功建立；浏览器发出 `dashboard_register`×1、`trigger_disaster`×1、`reset_demo`×1；收到 `snapshot`×7、`node_update`×120、`event_log`×20。没有 `pageerror`（未捕获 JS 异常）。
- **资源**：经 `performance.getEntriesByType('resource')` 核对，加载了 `/css/style.css`、`/js/app.js`、`/js/dashboard.js`、`/js/map.js`、`/js/websocket.js`、`/assets/tactical-terrain.jpg`；`externalResourceUrls=[]`（**零外部资源**），`mapPhoto.naturalWidth=1600` / `naturalHeight=960`，`document.fonts.status=loaded`，页面未声明远程字体/`@font-face`（截图中文正常渲染）。
- **固定翼 V3 特征**：初始/触发/完成/重置各阶段均有 2 个 `.is-fixed-wing` 节点、2 个 `#i-fixed-wing` 图标、2 张带“固定翼”徽标的 UAV-04/05 卡。
- **API 路由探针**：`GET /api/health` → `200`；`POST /api/node/heartbeat` 空 JSON → `400`（路由存在并由协议校验拒绝）；`POST /api/node/event` 空 JSON → `400`（同上）。路由未被前端改动影响。

### 截图（真实 Chrome headless + 临时 M1 server:18081 + mock_drones）

| 截图 | 说明 |
|---|---|
| [01-m1live-18081-initial-1920x1080.png](01-m1live-18081-initial-1920x1080.png) | 初始待命，5/5 在线，新版 V3 布局，固定翼图标/徽标/图例可见 |
| [02-m1live-18081-underway-1920x1080.png](02-m1live-18081-underway-1920x1080.png) | 规则模式执行中（gauge 40，流线与火情/中继/人员标记来自真实 M1 `node_update`） |
| [03-m1live-18081-report-modal-1920x1080.png](03-m1live-18081-report-modal-1920x1080.png) | M1 最终报告自动弹出（规则模板生成，5 机任务表） |
| [04-m1live-18081-completed-1920x1080.png](04-m1live-18081-completed-1920x1080.png) | 收起报告后的整屏完成态（gauge 100） |
| [05-m1live-18081-after-reset-1920x1080.png](05-m1live-18081-after-reset-1920x1080.png) | 重置后回到待命 |
| [06-m1live-18081-after-reset-1280x720.png](06-m1live-18081-after-reset-1280x720.png) | 1280×720 等比缩放无滚动（重置后的 toast 尚未消失，属正常 UI 提示） |

> 截图均为 **1920×1080 / 1280×720 原尺寸**；`01`/`02`/`04`/`05` 上方可见 `MISSION mission_idle` / `m_1798018297146`、`5 / 5 在线`、真实 M1 事件流内容，可与 [m1-live-verification-facts.json](m1-live-verification-facts.json) 对照。这些是 **临时 M1 server + mock_drones** 的联调截图，不是真机验收。

## 5. 已知差异 / 未验证项

1. **favicon 404（非致命，真实 M1 下唯一 console error）**：V3 `index.html` 未声明 favicon，基线 M1 server 也没有 `/favicon.ico` 路由，因此 Chrome 会请求它并得到 `404`，产生 1 条 `console.error: Failed to load resource: ... 404`（以及 `badResponses` 1 条）。**没有** JS 运行时异常（`pageErrors=0`）、没有失败请求（`failedRequests=0`），所有 css/js/图片资源 200 加载。V3 自带的隔离 mock 证据声称“0 error / 0 warning”，那是 mock 环境的结论；真实 M1 下这条 favicon 404 仍存在。本次为保持 V3 文件与交付包逐字节一致，未擅自加 favicon/改 server；如需归零可后续在 `index.html` 加 data-URL icon 或由 M1 提供 `/favicon.ico`（属可选清理）。
2. **不是真机联调**：只用了临时 worktree M1 server（18081）+ 包内自带模拟机 `mock_drones.js`，**没有**连接或重启 8080 的实机实时服务，也没有五块板卡/真实 RoboPi 参与；不能据此写成真机验收。
3. **AI 在线模型路径未在现场重跑**：本次清空了 `LLM_*`，只跑离线规则引擎与规则报告；V3 的 AI 模式、四步 `manual_step` 兜底、断线重连、离线降级等仍以 V3 自带隔离证据为参考，本次未再逐项 UI 复测（`manual_step` 的字段形状已用基线 `validateMessage` 验证 `ok:true`）。
4. **完整 M1 server 测试套件未重跑**：`server/**` 无改动；本次做了接口形状校验 + 真实 server 端到端冒烟。合并后顺带运行既有 `python scripts/tests/m5/validate_delivery.py`：`39/40`，唯一失败为 `API23 HAP 已构建并生成测试签名包（修复后哈希）`（该 worktree 内无 gitignored 构建产物，属既有环境/产物缺失，与本次合并无关）；其中 `M1/M2/M4 源码已合入且非 TODO 骨架` 为 `17/17`，说明保留 `rescue-map.svg` 的旧静态清单检查通过。
5. **旧资产**：`public/assets/rescue-map.svg` 为 V3 不再引用的遗留文件，保留原因见第 2 节；未发现 V3 线上引用，不影响新界面。

## 6. 本次未提交的内容

- 未提交 `M2-成员2-PC指挥大屏与动态SVG地图-交付包_V3` 整包/zip/验证报告目录（仅在 worktree 外只读参考；`.zip` 本来就由 `.gitignore` 的 `*.zip` 忽略）。
- 未提交临时 `server/node_modules/`（`.gitignore` 已忽略）、Chrome 临时 profile、`m2-v3-tools` 验证脚本（在系统临时目录，非仓库内）。
- 未改 `public/assets/rescue-map.svg`、`server/**`、`scripts/**`、`ohos-client/**` 或 `docs/` 下其他目录。
