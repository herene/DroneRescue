# v0.3.0 控制台视频/地图素材准备（本地）

板卡维修中，本轮不改板、不打包。产出的资产放在 `ohos-client/entry/src/main/resources/rawfile/console_media/`，供 M4 控制台 UI 直接引用。

## 1. 源文件与编码

| 角色/用途 | 源文件 | 源大小 | 源规格 | 输出 |
|---|---|---:|---|---|
| 01 search 搜救人 | `F:\work\video_prase\10195598-hd_1920_1080_30fps_reversed.mp4` | 38,638,830 B | 1920×1080 / 30fps / 19.9s | `search_feed.mp4` 6,463,068 B；12 帧 `search_000..011.jpg` |
| 02 scout 火情 | `F:\work\video_prase\13228949_3840_2160_30fps_reversed.mp4` | 112,153,140 B | 3840×2160 / 30fps / 14.88s | `fire_feed.mp4` 4,841,174 B；12 帧 `fire_000..011.jpg` |

- 两个源文件共 **150,791,970 B**；显示用 MP4 共 **11,304,242 B**（约 13.3× 缩小）。
- 视频统一转 **1920×1080 / 30fps / H.264 baseline / yuv420p / 无音轨 / faststart**（`libx264 -crf 26 -maxrate 2500k -bufsize 5000k`）。没有保留 4K。
- 新增 rawfile 合计 **12.83 MB**（含 24 张帧与地图缩略图）；`/data` 余量此前约 87–102 GB，HAP 由 2.06 MB 增至约 15 MB 量级，板端存储不是瓶颈。4K 原片不采用；1080p 作为 UI 播放输入，模型识别不喂 4K 原片。
- 模型输入：两套各 **12 张 640×360 JPEG** 采样帧（search `fps=0.6`、fire `fps=0.8`），约 7–93 KB/张。这些帧才是持续识别的 base64 输入；1080p MP4 只做播放展示。搜索视频中的人物是航拍小目标，模型实际识别效果以板上测试为准（本轮无板）。
- 资产逐文件 SHA-256 在 `media_manifest.json`；源视频 SHA-256 也记录在其中。
- 源文件名带 `_reversed`，转码保持其顺序，未再次倒放；源视频无音轨。

## 2. 地图缩略图

- `task_map.jpg`（768×600，99,486 B）来自 M2 V5 的 `public/assets/3d/albedo_basecolor_1025.jpg`（V5 交付包的合成地形底色）：裁切 (60,90)–(985,965)，轻微提高饱和/对比，仅作**任务区域地图底图缩略图**。
- 固定航迹/火区/人员/中继/无人机点位由 M4 UI 叠加并做演示动画（下一步）；未在底图中写死 UI 文字或假数据。
- 地形是 M2 的合成 DEM/艺术化地图，不是真实测绘；UX 当前按实际数据样式展示，后续接真实数据时替换此底图/点位。

## 3. 素材去向

`ohos-client/entry/src/main/resources/rawfile/console_media/{search_feed.mp4, fire_feed.mp4, task_map.jpg, search_000..011.jpg, fire_000..011.jpg}`。

未改旧 `rawfile/demo_feed/**`；M4 UI 可自行决定是否继续保留旧 simfire 资源作 fallback。
