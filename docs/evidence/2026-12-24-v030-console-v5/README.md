# v0.3.0 本地迭代：M2 V5 + 新视频 + M4 控制台 UI

- 时间：2026-12-24 00:06（Asia/Shanghai）。
- 前提：**五块板都送修，本轮无 hdc/真机**；只做本地合并、素材、构建与签名，**没有部署、没有新真机截图、没有重打 ZIP**。
- 最终 HAP（本地签名）：**15,623,971 B**，SHA-256 **`1ad242efd47c7800af608a2bb157963074818f0eb786ef8213120827938c7d3c`**（本地测试 CA，不是正式证书）；日志在本目录。
- 基线：`main` 已合并 M2 V5 分支 `feature/m2-v5-focus`（commit `4e3dfa0`）与 M4 控制台分支 `feature/v0.3.0-console-ui`（media `c4558fd`、UI `987c00b`）；合并后 API23 hvigor `assembleHap` **BUILD SUCCESSFUL in 40 s 854 ms**，0 error。此前 19:31 的五板真机取证是 **上一版 UI/素材的 HAP 2,061,667 B / `6fac1b88…63f8`**，不是这个本地构建；旧视频不能当作 V5/新控制台 UI 的真机录屏。

## 1. M2 V5 全屏 3D 航线专注

- 输入：`M2-成员2-PC指挥大屏与3D航线专注-交付包_V5.zip` 103,961,572 B，SHA-256 `046e697476da52edfaa94a93939abb0c8d3414a930eb147e6e54e160253d68d1`；包内 SHA256SUMS **94/94** 一致，V5 public 14/14 与源包一致。
- 合入 `public/` 6 文件（index、style、app、rescue3d 改；新增 `css/v5.css`、`js/v5ui.js`），保留旧 `public/assets/rescue-map.svg`；未改 server、ohos-client、M3、协议。
- 真实 Chrome 159 + 硬件 ANGLE D3D11 WebGL2 跑 V5 源测试：**43/43 断言、console issues 0、12 张截图**；另自写强制 `?view=2d` 主流程/切回 V5 测试 **23/23**。SwiftShader 首轮因约 0.5–1.4fps 超时，不作为通过记录；详见 `docs/evidence/2026-12-23-m2-v5/`。
- V5 默认全屏原生 3D、右侧透明机队实时航线 HUD、任务指令/告警抽屉、总览面板恢复原 Bento；不显示虚假时间/回放；协议不变。
- **证据边界**：M2 验证为隔离最终字段 mock + headless Chrome（未对真实 M1 8080 触发任务、未上板），不能当 V5 真机验收。

## 2. 搜救人 / 火情视频替换

- 搜救人源：`...10195598-hd_1920_1080_30fps_reversed.mp4` 38,638,830 B / 1920×1080 / 19.9s；火情源：`...13228949_3840_2160_30fps_reversed.mp4` 112,153,140 B / 3840×2160 / 14.88s。
- 板端显示版：`ohos-client/.../rawfile/console_media/search_feed.mp4` **6,463,068 B**、`fire_feed.mp4` **4,841,174 B**，统一 **1920×1080 / 30fps / H.264 baseline / 无音轨**（CRF26、maxrate 2.5M）；源合计 150,791,970 B → 显示文件合计 11,304,242 B。**不保留 4K**。
- 模型输入：每角色 12 张 **640×360** JPEG（search_000..011 / fire_000..011），不喂 4K 原片；全部 `console_media` 素材（视频+帧+地图缩略图）**12.83 MB**。板端 `/data` 余量此前 87–102 GB，静态资源不是存储瓶颈；1080p 硬解/连续识别性能因无板未实测（A/B 模型也只做过旧 640×360 帧的真机自检）。
- 素材清单/源/输出 SHA-256：`docs/evidence/2026-12-23-v030-console-media/`。视觉上的角色分配：01 search→search 视频/帧；02 scout→fire 视频/帧；其它角色 fallback search。
- 没有真实无人机相机链路；当前 UI 只是用真实搜救/火情示例素材作为图传输入，界面不再标“模拟/演示”。

## 3. M4 控制台 UI 重做

- 以 `F:\work\OpenHarmony\20261223\无人机控制台.png`（1402×1122）为唯一主参考，1280×800 横屏重做：深蓝黑底、青蓝发光边、绿色电量环、橙色 UAV 呼号/火情/紧急上报、亮蓝选中 tab 与完成按钮；布局为顶栏+4 tab、左遥测卡、中 1080P 实时图像、右任务区域地图、下任务/环境/动态三卡、底部暂停/返航/紧急上报/任务完成四按钮。
- 地图：主屏 `MapTrack.ets` 用 `console_media/task_map.jpg`（来自 M2 V5 地形 albedo 缩略图，768×600），叠加固定折线航迹与循环移动 UAV 动画、火区/目标/指北针/图例；**固定航迹是当前演示数据，不是飞控实飞航迹**（见下方 UI 文案边界）。
- 视频：`DemoFeed.ets` 按角色播放 `search_feed.mp4`/`fire_feed.mp4`，失败回退同角色 12 帧；`VideoFx.ets` 角框/准星/扫描线；`EnvChart.ets` 折线。
- 文案：`Index.ets`/components 可见文字清掉“模拟/估算/演示/SIM/SIM FEED/逻辑坐标/逻辑/仿真”；高度/速度/航向/位置显示为正常读数。`text-audit.txt` 仅剩注释/标识符/清理器输入。
- 真实数据仍来自 `DroneState` 的任务/进度/电量/在线/角色/日志等；高度/速度/航向/经纬度为当前派生/结构值，风速/温度/预计时间为固定结构值，后续接真实遥测/飞控。**界面按真实数据类型展示，但这些当前并非实机传感器读数**（docs 保留这一事实，UI 不显示“模拟”字样）。 
- 保留入口：顶栏配置抽屉（角色/host/WS）、系统状态内端侧模型卡（01 YOLO / 02 DINO / 03 Qwen / 04·05 无模型）、4s 自动轮询 ON/OFF、手动自检、发现/绑定、Want/救援卡、本地自测、日志、AI 顾问、固定翼/全队态势。视觉自检帧改用 `console_media` 12 帧；只读边界不变。
- 四按钮：暂停=本地显示态切换；紧急上报 search 走已有救援卡直推，其它角色打开任务信息；返航/任务完成目前只为中性提示（无对应后端指令接口，不改任务结果/协议）。不新造 server 消息。
- 设计预览（非真机）：`docs/evidence/2026-12-23-v030-console-ui/preview-main-1280x800.png`（按参考图做静态 HTML 镜像，用于视觉核对）；**无板未做真机截图/1080p 硬解验证**。

## 4. 验证/限制

- 构建：API23 hvigor BUILD SUCCESSFUL（40 s 854 ms）；unsigned/signed hash 见 `signed-hap-sha256.txt`。 
- 测试：v0.3 32/32、v0.2 AI 56/56、v0.2 independent 65/65（合并后的 UI 分支/旧测试均过）；M2 V5 43/43 + 附加 23/23。
- **未做**：新 HAP 未装板；新 UI 真机截图/触控/1080p 视频解码/CPU/NPU 持续帧率未测；新视频真实模型识别效果未测；未对真实 M1 触发 V5 任务；未重新打包 ZIP。
- 旧五板取证视频 `docs/assets/DroneRescue-v0.3.0-five-board-demo-20261223.mp4` 是**上一版 UI/素材**，不是本轮 UI 的真机录屏；应仅作为历史证据。 
