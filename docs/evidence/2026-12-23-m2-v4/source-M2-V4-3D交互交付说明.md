# M2 · V4 可交互 3D 动态态势交付说明

**项目：** DroneRescue · 低空智援——多无人机协同应急救援系统  
**角色 / 范围：** M2　PC 指挥大屏与动态 SVG 救援地图（本包只交付 M2 前端及其验证夹具）  
**版本：** M2-V4-3D-2026-12-23  
**方案：** 方案 A —— 保留 V3 的 Bento 大屏与全部业务面板，把“搜救态势”地图卡升级为可交互 Three.js 实时视图；旧 2D 卫星+SVG 地图保留，可随时切回。

![V4 三标记同屏：火情红圈、SOS 金色光柱、中继绿圈](M2-开发与验证/evidence-v4/05_3D三标记同屏_火情SOS中继_1920x1080.png)

## 一、这版新增了什么

| 能力 | V4 实现 |
|---|---|
| 入口 | 地图卡右上 `2D / 3D` 分段开关；有 WebGL 时默认 3D，`?view=2d` 可强制 2D；WebGL 初始化失败自动保留 2D |
| 三维场景 | 真实 WebGL2 / Three.js r160：257×257 合成山体、夜景天空、星点、雾、月光/补光、ACES 色调映射；完全本地素材，离线可运行 |
| 五架模型 | UAV-01/02/03 为 X 型四旋翼（桨盘/桨叶/机臂/导航灯/起落架）；UAV-04/05 为后掠翼固定翼（主翼/平尾/双垂尾/翼尖灯/尾灯）；UAV-03 机腹悬挂补给舱 |
| **接受无人机输入形成轨迹** | 每收到有位置变化的 `node_update`，Rescue3D 将逻辑 `position{x,y}` 映射到地形并把 `{x,y,z,t}` 追加到该机轨迹队列，重绘航迹折线并从平滑视觉位置拖出发光尾迹；不是播放预设视频 |
| 实时姿态派生 | 位置平滑插值、机头朝向由实际位移计算、旋翼转速随在线/待命变化、固定翼压坡度盘旋；若节点带可选 `pose.aglM` / `pose.headingDeg` 则优先使用 |
| 业务标记 | `markers.fire` → C 区火焰/烟羽/余烬/动态火光 + 红色危险圈；`markers.person` → A 区 SOS 金色光柱/脉冲环；`markers.relay` → B 区薄荷覆盖环、扫描弧与数据包；全部随 M1 消息出现/清空 |
| 投送叙事 | UAV-03 待命/飞往 A 区时可见机腹金色补给舱；`completed` 后收舱，表示本轮投送完成 |
| 交互 | 拖拽旋转、滚轮缩放、点击机体选中、全景/跟随、＋/－缩放；跟随选中机镜头持续追踪；当前选中机读数显示角色/状态/进度/派生离地高度 |
| 相机编排 | 待命是基地低角度近景，五机在停机坪清楚可辨；收到执行进度后自动拉远为任务全景，覆盖基地→C→A→B→UAV-05 的整条任务带；用户拖动/缩放后尊重用户镜头 |
| 保留原有 M2 | 原五机卡、遥测统计、任务进度、舰群概览、告警流、任务指挥台、报告自动弹出/Esc/重开/收起、AI/规则双模、重置、离线、重连全部保留；V3 2D 视图仍可切换使用 |

> 所有截图中的版本为 `M2-V4-3D-2026-12-23` 的真实 Chrome WebGL2 页面（1920×1080；另有一张 1280×720）。

## 二、压缩包内容

```text
M2-V4-delivery/                          （解压后可叠加到 DroneRescue/）
├─ public/                               ← 正式运行代码（12 文件，纯静态 ES Module，无构建）
│  ├─ index.html
│  ├─ css/style.css
│  ├─ assets/tactical-terrain.jpg        ← V3 2D 底图，保留
│  ├─ assets/3d/three.module.min.js      ← 本地 Three.js r160，MIT（文件头保留许可）
│  ├─ assets/3d/heightmap_8bit_257.png   ← 运行用合成高度图
│  ├─ assets/3d/albedo_basecolor_1025.jpg← 运行用合成地表底色
│  ├─ assets/3d/README.txt
│  └─ js/{app,dashboard,map,websocket,rescue3d}.js
├─ M2-开发与验证/
│  ├─ README.md                          ← 历史 V2/V3 基线与接口；V4 见本文档
│  ├─ mock_server.mjs                    ← 隔离最终字段 mock，仅验证用
│  ├─ test_v4_3d.mjs                     ← V4 真实浏览器回归脚本（39 断言）
│  ├─ evidence/、evidence-v3/            ← 历史证据保留
│  └─ evidence-v4/                       ← V4 验收证据（本轮看这里）
│     ├─ 10 张 1920×1080 / 1280×720 截图
│     ├─ browser-test-v4-facts.json
│     └─ legacy-v3-2d-regression-facts.json
├─ DroneRescue-3D场景输入包_v1.zip        ← 完整地形数据：合成 DEM/GLB/贴图/法线/坡度 + 天气 + 风场
├─ M2-V4-3D交互交付说明.md               ← 本文件
├─ M2-交付说明.md                         ← V4/V3/V2 变革历史与完整交付背景
└─ SHA256SUMS.txt                         ← 除自身外全部文件的 SHA-256
```

**地形数据说明：** 同包附带的 `DroneRescue-3D场景输入包_v1.zip` 是完整原始输入包（18,559,724 字节，SHA-256 `ce06bc047c8c3877ed1576ce9dd9da05a90c38da66580d5744ed37aae121e0fa`）；`public/assets/3d/` 只抽取其中两个运行必需的合成地形文件，因此 M2 可独立启动而不必每次解压大包。输入包是合成数据，不是真实测绘。天气/风场文件本轮 UI 未接入。

## 三、启动与联调

1. 将 `public/` 覆盖/合并进项目 `DroneRescue/public/`，保留新增的 `assets/3d/`。**不需要安装 npm 包、不需要联网、不需要打包器。**
2. 正式联调：由 M1 的 Express 提供 `public/`，访问 `http://127.0.0.1:8080/`；前端继续按最终协议自动 `dashboard_register` 并接收 `snapshot/node_update/event_log/report`。**M1、M3、M4、server、ohos-client 未改动，也不需要改接口。**
3. 独立验证：`node DroneRescue/M2-开发与验证/mock_server.mjs` → `http://127.0.0.1:8765/`。mock 只是字段夹具，不能替代正式后端。
4. 使用：默认 3D、待命五机近景 → 点“下发协同救援指令” → 由真实到达的消息推进（mock 可用 `move` 等动作）→ 三标记点亮、UAV-03 投送 → 报告自动弹出 → 关闭看 3D 完成态 → 重置。
5. 不想看 3D：点 `2D` 或打开 `http://127.0.0.1:8765/?view=2d`；3D 不可用（禁 WebGL 等）会自动退回 2D，3D 按钮禁用并给出说明。推荐 Chrome/Edge 开启硬件加速。

### 交互速查

| 操作 | 结果 |
|---|---|
| 鼠标拖拽 / 单指滑动 | 围绕当前目标旋转，方位/仰角受限不会钻地 |
| 滚轮 / ＋、－ | 缩放镜头；范围随全景/跟随自适配 |
| 点击机体 | 选中对应无人机；底部 HUD 读数切到该机角色、状态、进度、离地高度 |
| “跟随” | 镜头靠近并持续追踪当前选中机（先点击要跟随的机体即可切换） |
| “全景” | 重置并返回待命基地近景或任务全域全景（取决于任务阶段） |
| `2D / 3D` | 切换视图；2D 时暂停 3D 渲染循环，原 SVG 地图/图例/标签恢复 |

## 四、数据如何变成轨迹（没有改最终协议）

```text
无人机/M1/隔离 mock ──node_update(position{x,y},progress,status,online,markers)──▶ M2 ui.state
                                                                                  │
                                                        ┌─────────────────────────┴────────────────────────┐
                                                        ▼                                                  ▼
                                            原有 V3 UI/DOM/SVG（保留）                 Rescue3D.syncState(ui.state)
                                                                                              │
                                                                                              ▼
                                                         逻辑坐标→地形世界坐标（x=-3000+pos.x/100×6000，z 同理）
                                                         位置变化>6m：track.push({x,y,z,t})，重建发光航迹
                                                         每帧：平滑视觉位置→尾迹 sprite、机头朝向、倾斜、Fx
```

- **轨迹来源是输入，不是按时间播放。** `track` 只在实际 `node_update/snapshot` 带来新位置时追加；重复/无位移消息不伪造新轨迹点。把同一套输入换成更密集的遥测，轨迹自然更细；稀疏输入时只在两个真实输入点之间做视觉平滑，并在界面标为 `SIM·派生姿态`。
- **高度/姿态为派生视觉：** 当前前面最终节点协议未包含高度/姿态；无 `pose` 时按角色巡航高度和进度生成上升/悬停/下降，并在地形高程上叠加；固定翼仅视觉绕飞。可选提供 `node.pose.aglM` / `node.pose.headingDeg` 时优先使用，没有也不影响旧消息。真实飞控姿态/气动/真机投放不在本包范围。
- **模型尺寸为可读性放大**：无人机、尾迹、SOS光柱、危险圈等是三维战术图示，不是工程尺寸/真实物理单位。地形高度显示也做了1.5×垂直夸大。
- **状态回收：** 任务变化/重置 `reset` 清空轨迹与三类标记，回基地待命；同任务断线重连收到全量 snapshot 会恢复位置、进度、在线与标记，并保留本地历史；单机离线时该机停在最后可信视觉位置、不追加轨迹点，HUD 显示“离线·保持最后可信位置”。 
- **环境包不含业务数据：** 火灾/人员/中继仍只来自 M1 的 `markers`；环境包只有地形/天气/风场。没有真实位置/人员真值被写进合成地形。

## 五、验收证据（真实浏览器，但为隔离 mock）

**运行环境与方法：** Windows、Chrome headless=new、WebGL2 via SwiftShader（软件光栅，仅功能/视觉证据；**不是真实 GPU 帧率基准**）、1920×1080 DPR1、隔离最终字段 mock。`test_v4_3d.mjs` 通过 CDP 读真实 DOM/Canvas/Renderer、调用 mock 动作与 UI 控件；结果见 `evidence-v4/browser-test-v4-facts.json`。

**结果：39 项断言全部 PASS；真实 Chrome console errors=0、warnings=0、Runtime exceptions=0、Log errors=0。**

| 证据 | 已验证事实 |
|---|---|
| `01_3D待命_五机基地_1920x1080.png` | 默认 3D；WebGL2；五节点均在线待命、轨迹各1点；基地近景能辨认四旋翼×3 + 固定翼×2；旧底图/SVG隐藏不重叠；Bento卡0%待命 |
| `02_3D动态轨迹_执行中43_1920x1080.png` | 依次输入进度16→32→43，每次 `node_update` 后四机轨迹各≥4点；位置/航向更新；相机自动拉远至任务全景（约5817–5900） |
| `03_3D火情确认_C区红圈_1920x1080.png` | `fire` 只在 markers.fire 到达后点亮；红圈半径308视觉米来自 r14；UAV-02 进度50并新增轨迹点 |
| `04_3D火情与SOS_发现人员_1920x1080.png` | SOS 金色光柱出现，fire/person 两标记、relay仍false；UAV-03 收到派发 executing0% |
| `05_3D三标记同屏_火情SOS中继_1920x1080.png` | fire/person/relay 三标记同屏；UAV-04 completed100、固定翼盘旋；所有数据和右/下方面板同源一致 |
| `06_3D跟随视角_UAV02_1920x1080.png` | 点击机体选 UAV-02，HUD显示“火情侦察·执行中·70%·离地≈76m”；点击跟随，mode=follow，radius≈408，镜头追踪选中机 |
| `07_V4_切回2D兼容_1920x1080.png` | 2D模式原卫星底图/SVG/标签恢复、3D隐藏且渲染循环暂停（帧数不再增长）；再切回3D继续逐帧渲染；旧V3 UI继续正确更新 |
| `08_3D任务完成_五机闭环_1920x1080.png` | report 到达仍自动弹窗；关闭后五机completed100；三标记与轨迹保留；UAV-03完成、补给舱收起；M2原有90%电量/100%投送/5/5等统计正常 |
| `09_3D重置回归_基地五机_1920x1080.png` | reset 后轨迹各回1初始点、markers/report清空、相机回基地近景，五机重新待命 |
| `10_3D待命_1280x720.png` | 1280×720画板等比缩放、无页面滚动；3D canvas 随地图卡为512×285并正常渲染 |
| `legacy-v3-2d-regression-facts.json` | 旧 V3 主流程在 V4 强制 `?view=2d` 下重跑通过：初始/触发/移动/三标记/报告/Esc/规则模式/manual_step/断线重连/离线等；console四类全空。说明V4未破坏原功能 |
| 控件定量事实（facts.controls） | 鼠标拖拽 theta −0.202→−0.342；缩放 radius 5400→5129；点击拾取 selectedId='drone_02'；离线节点视觉坐标与轨迹点数保持不变且HUD显示离线 |

**必须如实说明的边界：** 以上为**隔离 mock** 测试，不是已接通 M1 正式 server，也不是真机联调/真机验收。测试环境是软件光栅 WebGL2，不能据此宣称特定硬件上的60fps；需要在目标 PC/大屏/RK3588 或鸿蒙 WebView 上实测帧率、内存和触控体验。若目标板端 WebGL 性能不足，可降 canvas pixelRatio、减少粒子/关闭部分后效，或默认 `?view=2d`。本轮没有改任何 M1/M3/M4 文件。

### 复跑 V4 自动化

在工程根目录（路径可按本机调整）：

```powershell
# 1) 启动隔离 mock（仅测试）
& $node 'DroneRescue/M2-开发与验证/mock_server.mjs'
# 2) 另开带 WebGL 的 Chrome，调试端口9251（用户数据目录必须是独立临时目录）
& $chrome --headless=new --remote-debugging-port=9251 --remote-allow-origins=* `
  --user-data-dir="$env:TEMP\drone-rescue-v4-chrome" --window-size=1920,1080 `
  --ignore-gpu-blocklist --enable-webgl --use-angle=swiftshader about:blank
# 3) 执行回归（默认读取 127.0.0.1:9251 与 127.0.0.1:8765；可用 M2_CDP_PORT/M2_MOCK_ORIGIN 覆盖）
& $node 'DroneRescue/M2-开发与验证/test_v4_3d.mjs'
```

`$node` 指本机 Node.js 24，`$chrome` 指已安装 Chrome。脚本会重建自己的 `evidence-v4/` 并输出 `PASS 39 assertions; console issues 0; screenshots 10`。若要复跑旧 V3 2D 基线，可按原有验证 README 使用 `?view=2d`（隔离环境，不改正式文件）。

## 六、已知限制与下一步

1. **真实高度/姿态未接入：** 当前是位置/进度驱动的可视化，不是飞控/气动仿真；真实飞行需在 M1 最终 node 里可选补 `pose.aglM/headingDeg/groundSpeedMs/rollDeg/...`，3D 已预留读取 `pose.aglM/headingDeg`。
2. **Mock 不会自动连续发位置：** 现有隔离 mock 的 `move` 仍需外部调用；正式 M1/遥测模拟器按频率广播 `node_update` 时，V4 会自动形成连续轨迹。本轮未改 M1，也没有伪造高频数据。
3. **投送为简化视觉：** V4 显示补给舱悬挂→完成收舱，没有做实时版降落伞全流程物理；3D 影片已有的伞降过程未塞进实时模块（避免把艺术化演出误当遥测）。
4. **性能未做硬件基准：** headless软件渲染帧数低，只用于功能验证；真实笔记本/板端需实测并按上节降级。
5. **真实地点不匹配：** 3D地形是合成山体，逻辑坐标只视觉映射；真实无人机 GPS 接入需换对应真实区域 DEM 和坐标转换（经纬度→局部ENU→地形高程）。

---

**M2 V4 的定位：** 一个保留原大屏业务完整性、能接 M1 输入实时长出轨迹、可交互可降级的3D动态态势主视图；它把已有 3D 素材落成了可运行的 M2 前端，而不是另做一份只能看的录像或夸大真机能力。
