# 成员 2 任务书：PC 指挥大屏与动态 SVG 救援地图

- **认领开发板**：`RoboPi-02`（`drone_02` · 火情侦察无人机）
- **独占文件目录**：`DroneRescue/public/`（以下 7 个文件由你全权负责，严禁修改 `server/` 和 `ohos-client/`）
  - `public/index.html`
  - `public/css/style.css`
  - `public/assets/rescue-map.svg`
  - `public/js/websocket.js`
  - `public/js/map.js`
  - `public/js/dashboard.js`
  - `public/js/app.js`
- **唯一协议参考**：`plan-v2/00-DroneRescue-总架构与接口契约.md` 第三、四节

---

## 一、核心工程目标（你交付什么算合格）
1. 打造一块适合现场投影仪（1920×1080 或 1280×720）展示的高对比度航空应急指挥大屏，一眼能看懂「灾情发生、五机分头起飞、火情标红、中继点绿、发现人员、物资投送、报告生成」全过程。
2. 零外部 CDN 依赖（不用高德/百度地图、不用外网字体和图标库），100% 本地离线可开。
3. **从第 1 小时起直接用成员 1 的 `mock_drones.js` 独立开发调试**，绝不干等 5 块真板。

---

## 二、大屏布局规范（`index.html` + `style.css`）

采用深色应急航空指挥风格（主背景 `#0B1320`，面板 `#132035`，高亮青 `#38BDF8`，正常绿 `#22C55E`，警告琥珀 `#F59E0B`，高危红 `#EF4444`），不出现滚动条裁切主地图：

- **顶部状态栏（高度 60px）**：
  - 左侧：标题 `DroneRescue · 低空智援多无人机协同应急救援指挥中心`
  - 中间：当前任务轮次 `missionId`、AI 模式徽标（`AI 智能体在线` / `离线规则护栏`）、实时时钟
  - 右侧：WebSocket 连接状态灯 + 在线节点计数（如 `5 / 5 在线`）
- **左侧栏（宽度 300px）**：5 张无人机状态卡片（`drone_01` 至 `drone_05`），每张卡必须展示：
  - 节点 ID、角色名称、在线绿/红灯、信号强度徽标
  - 当前任务名、状态标签（待命/执行中/已完成）
  - 进度条（0–100%）与电量条（低于 30% 自动变红）
- **中央核心区（自适应剩余宽度）**：
  - 1000×600 动态 SVG 救援地图容器（保持宽高比居中铺满）
  - 地图下方紧凑操作条：
    - 自然语言灾情输入框（默认填入「山区 C 区突发森林火灾，A 区疑似有徒步人员失联，B 区信号中断」）
    - 勾选框「启用 AI 智能体调度」
    - 主按钮「触发森林火灾救援」「重置演示」「查看救援报告」
    - 折叠/低调的演示兜底条（4 个小按钮：`模拟火情`、`模拟中继`、`模拟发现人员`、`模拟投送完成`，点击发 `manual_step`，防现场单板意外）
- **右侧栏（宽度 320px）**：
  - 上半部：灾情与救援进展指标卡（A 区人员状态、B 区通信中继状态、C 区火情等级、03 物资投送状态）
  - 下半部：实时事件日志时间轴（按时间倒序或自动滚到底，用颜色区分来源标签：`[AI]` 青色、`[规则]` 蓝色、`[设备]` 绿色、`[高危]` 红色）

---

## 三、逐文件实现规范

### 1. `public/assets/rescue-map.svg`（升级原有简陋底图）
- 保持 `viewBox="0 0 1000 600"`。
- 必须包含清晰的网格辅助线、等高线感山林区块、河流/道路、以及严格对齐总契约坐标的 4 个静态区域标注：
  - 救援基地 `(120, 492)`
  - A 区人员搜索区 `(250, 240)`
  - B 区通信盲区 `(580, 150)`
  - C 区火情高发区 `(750, 408)`
- 在 SVG 内部预留 4 个按层级叠放的 `<g>` 图层，供 `map.js` 精准操作（避免每次重绘整张图）：
  - `<g id="layer-zones"></g>`（火势警戒圈、B 区绿色通信中继覆盖圈）
  - `<g id="layer-routes"></g>`（基地到各机目标点的虚线航迹）
  - `<g id="layer-markers"></g>`（被困人员呼吸闪烁标点）
  - `<g id="layer-drones"></g>`（5 架无人机图标与编号标签）

### 2. `public/js/websocket.js`
- 封装 `DashboardSocket` 类，自动连接 `ws://${location.host}/ws`。
- `onopen` 时立即发送 `{ type: 'dashboard_register', timestamp: Date.now() }`。
- 断线后每 2 秒自动重连，并在顶部状态栏实时更新「已连接 / 重连中」。
- 暴露 `send(obj)`、`onMessage(handler)`、`onStatusChange(handler)`。

### 3. `public/js/map.js`
- 封装 `RescueMap` 类，提供 `init(containerEl)`、`renderSnapshot(snapshot)`、`updateNode(node)`、`updateMarkers(markers)`、`reset()`。
- **坐标映射函数**：`toSvgPoint(pos)` 将 `0–100` 映射到 `1000×600`。
- **平滑移动**：每个无人机 `<g data-node="drone_01">` 使用 CSS `transition: transform 0.9s linear` 通过 `transform="translate(x, y)"` 移动，绝不要删除重建 DOM 节点，否则不会平滑移动！
- **动态特效**：
  - `markers.fire` 非空时：在 `layer-zones` 画出 C 区红色半透明脉动火势圆（半径 `radius * 10`）。
  - `markers.relay` 非空时：在 `layer-zones` 画出 B 区绿色半透明通信覆盖圆，并画一条从基地到 B 区的虚线链路。
  - `markers.person` 非空时：在 `layer-markers` 画出 A 区 `(300, 270)` 醒目橙红色「SOS 被困人员」闪烁图标，同时画一条从基地指向该点的金色虚线投送航线。
  - 节点 `online === false` 时：对应无人机图标自动置灰并打 `OFFLINE` 标签。

### 4. `public/js/dashboard.js` 与 `public/js/app.js`
- `dashboard.js` 负责渲染 5 张节点卡片、灾情进展指标、日志列表，以及**救援评估报告弹窗**（当 `snapshot.report` 非空或点击「查看救援报告」时弹出，展示 AI/模板总结、关键事件时间线与五机工作量）。
- `app.js` 将 `DashboardSocket`、`RescueMap`、`DashboardUI` 组装起来，绑定按钮事件（防连点节流 500ms）。

---

## 四、分时节奏与独立自测验收

1. **0–1 小时**：升级 `rescue-map.svg`（加 4 个图层）并完成 `index.html` 与 `style.css` 三栏大屏骨架。
2. **1–2.5 小时**：写完 `websocket.js`、`map.js`、`dashboard.js`、`app.js`，配合成员 1 的 `mock_drones.js` 跑通 5 机平滑移动与三类图层特效。
3. **2.5–4 小时**：补齐自然语言灾情输入框、AI 报告弹窗与 4 个兜底 `manual_step` 按钮。
4. **独立自测清单**：
   - 浏览器打开 `http://127.0.0.1:8080`，按 `F12` 确认控制台 **0 报错**。
   - 在 `1920×1080` 和 `1280×720` 两种分辨率下，地图完整居中不被裁切。
   - 跑通 1 遍「触发灾情 -> 5 机起飞 -> 火圈与中继圈点亮 -> SOS 标出现 -> 03 飞往投送 -> 报告弹出 -> 点击重置全部归位并清空标记」，连续测 2 遍不残留旧图形。
