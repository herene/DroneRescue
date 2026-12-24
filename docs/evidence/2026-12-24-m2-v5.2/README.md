# M2 V5.2 · 45秒平滑航线 合并验证记录（2026-12-24）

- **归属**：tree `tree-3c94fa6f923ce452` / task `integrate-v52`
- **worktree / 分支**：`F:\work\OpenHarmony\20261223\DroneRescue\worktrees\m2-v52`，`feature/m2-v52-final`
- **基线**：main `b22d55db3d87fc82e5bed9870bc8ab1dbaa5ea84`（V5.0 public 已在基线中）
- **输入包**：`M2-成员2-PC指挥大屏与3D航线专注-交付包_V5.2.zip`，`114,264,469` 字节，SHA-256 `34829cf7d7e34bf3381fbe639afa66c4582305e72366166bf129ba0ef4f4887b`
- **合并范围**：只合入源包 `public/` 的 14 个最终文件，并新增本证据目录。未改 `server/**`、`ohos-client/**`、根 README/CHANGELOG 或其他 worktree；未合 main、未移动 tag、未部署/板卡/hdc、未访问真实 M1 8080、未打包 ZIP。

## 1. 输入包校验与 public 合并

- ZIP `testzip()`：无坏条目。包内 `SHA256SUMS.txt` 共 **105** 项：**105/105 SHA-256 一致，0 缺失、0 不符**；ZIP 中多出的唯一文件就是清单自身 `SHA256SUMS.txt`。源交付说明副本与清单哈希一致（`8c60fe55…fd64df`）。源清单原样存档为 [source-SHA256SUMS.txt](source-SHA256SUMS.txt)。
- 源包 `public/` 共 **14** 个文件，全部按 raw 字节复制到本 worktree 的 `public/`：**14/14 工作区 raw SHA-256 与源包一致**。
- 仓库 `.gitattributes` 为 `* text=auto eol=lf`。`git add` 后 **14/14 index blob 与源文件忽略换行后一致**；相对基线的提交差异只有 **`public/js/rescue3d.js`：1 file changed，+9/−7**。
- **关于“V5.2 的 css/style.css、js/dashboard.js 与 V5.0 不同”**：这两个文件的源包 raw 哈希不同，但原因是源包用 CRLF、基线 blob 用 LF；LF 归一后与 V5.0 **内容完全相同**，因此不在本次提交 diff 中，不是功能改动。`rescue3d.js` 是唯一有实际内容改动的 public 文件。
- `rescue3d.js` 的改动仅为前端连续运动学适配：读可选 `pose.kinematic`（`externalKinematic`），轨迹阈值 6→1.2、容量 360→1200、缓冲 400→1200，外部运动学节点不再叠加固定翼派生绕飞/悬停浮动，并在调试态暴露 `externalKinematic`。**没有改 WebSocket 消息类型/字段契约，也没有改 server**。
- 逐文件源包 raw 与 index blob 哈希、字节数和 EOL 结论见 [verification.json](verification.json)。文件名中的 `source-*` 是从 ZIP 原样取出的溯源件；其余浏览器证据是本轮在合并后 worktree 上重新跑出的结果。

## 2. 真实浏览器验证（合并后的 worktree public）

**环境**：本机真实 Google Chrome **159.0.8154.113**，`--headless=new`，CDP 驱动；**硬件 WebGL2**：`ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)`；Node `v24.18.0`；Windows 11。隔离 mock 使用端口 19357/19358，CDP 端口 19356。临时目录的 `DroneRescue/public` 通过 junction 指向**合并后 worktree 的 `public/`**，mock 静态托管的就是本次合入文件。详见 [run-metadata.json](run-metadata.json)。

### A. V5.2 45秒平滑演示（默认 ×1，源脚本未改）

- **结果：`PASS 21 assertions; samples 458; console issues 0; screenshots 6`，exit 0**（测试脚本每轮约 sleep 80ms，实际约每 100ms 采到一条，真实墙钟 45 秒）。
- 报告：`durationMs=45000`、`durationSeconds=45`、`durationText="45.0 秒"`；`fiveDroneDuration` 文案注明“仿真时钟，不是实机/救援用时”。结束时 gauge `100`、阶段 `救援闭环完成`，五机 `completed` / `progress=100`。
- 五机连续轨迹：结束时 M2 实际保留 `trackPoints` = 01 **412**、02 **415**、03 **199**、04 **412**、05 **415**；`relayEnroute` 事实中五机 `externalKinematic=true`。
- 平滑性（本轮实际采样）：单次最大位移 `0.72–1.14` 逻辑单位（约 43–68m，含采样调度抖动）；进度单次最大增量 `1.04–1.30%`；均远低于测试阈值（位移 <2.5、进度 <5%），无旧夹具瞬移/一次跳 30%。
- UAV-04：约 `0.99s` 开始移动→`20.61s` completed，活动 **19.62s**；到站后绕飞半径均值 **2.35**、标准差 **0**、横纵跨度 **4.7**（264 个轨道采样）。
- UAV-05：约 **14.16s** 飞到中央协调阵位，最远离基地 **3063.7m**；到站后半径均值 **4.2**、标准差 **0.009**、横纵跨度 **8.4**（实际绕飞，不是基地原地小圈）。
- UAV-03：基地待命 **20.85s**，派发→送达 **21.88s**；最终 `(30,45)`、AGL `0`、completed。
- 断言原文与全部指标见 [browser-test-smooth-facts.json](browser-test-smooth-facts.json)，逐样本遥测/指标见 [telemetry-samples.json](telemetry-samples.json)。
- 脚本：本轮把源包 `smooth_demo.mjs`、`test_smooth_demo.mjs` 原样放入临时 `DroneRescue/M2-开发与验证/` 运行（其相对路径 `../../DroneRescue/public` 指向 worktree public），测试结束时产出的 6 张截图/2 个 JSON 原样复制到本目录。`harness/` 下两个脚本与源包清单逐字节一致：`smooth_demo.mjs` `6341270c…b4597adb`、`test_smooth_demo.mjs` `68cd6540…9f456f`。源包 `evidence-smooth/` 的原始 facts/截图哈希见源清单；本目录是新一轮实测产物，所以文件哈希与源包不同。

**本轮 6 张关键截图（均为合并后 public 的 1920×1080 Chrome 截图）**

| 截图 | 场景 |
|---|---|
| [01_V52_待命_V5真实界面_1920x1080.png](01_V52_待命_V5真实界面_1920x1080.png) | 待命：V5 全屏 3D、透明 HUD、五机 |
| [02_V52_巡航中_五机各自航线_1920x1080.png](02_V52_巡航中_五机各自航线_1920x1080.png) | 巡航中：五机各自连续航线，05 已离开基地 |
| [03_V52_火情与SOS_巡航阶段_1920x1080.png](03_V52_火情与SOS_巡航阶段_1920x1080.png) | 火情与 SOS 标记阶段 |
| [04_V52_三标记与03飞往A区_1920x1080.png](04_V52_三标记与03飞往A区_1920x1080.png) | 三标记同屏、03 飞往 A 区途中、五机连续轨迹 |
| [05_V52_45秒演示完成_自动报告_1920x1080.png](05_V52_45秒演示完成_自动报告_1920x1080.png) | 45.0 秒自动弹出的评估报告 |
| [06_V52_45秒平滑演示闭环_V5_1920x1080.png](06_V52_45秒平滑演示闭环_V5_1920x1080.png) | 报告关闭后的 V5 完成态（100%/闭环） |

### B. 旧 V5 43 断言回归（合并后 public）

- 使用已入库的 V5 原脚本 [test_v5_focus.mjs](../2026-12-23-m2-v5/harness/test_v5_focus.mjs) 与 [mock_server.mjs](../2026-12-23-m2-v5/harness/mock_server.mjs)（未改；mock SHA-256 `1e7e7f99…dca32251`），在隔离端口 19358 重跑。
- **结果：`PASS 43 assertions; console issues 0; screenshots 12`，exit 0**。覆盖 V5 专注布局、3D、工具栏/图层、跟随/抽屉/总览、报告、reset、离线、1280×720 等既有路径。事实见 [browser-test-v5-focus-regression-facts.json](browser-test-v5-focus-regression-facts.json)（该旧脚本的 `mode` 字段硬编码了“SwiftShader”，本轮实际是上述硬件 ANGLE D3D11，以 run-metadata 为准；12 张旧回归截图未入库）。
- 结论：合并后的 public 仍通过 V5.0 的 43 项旧回归；V5.2 的 21 项平滑验收也通过。

### C. SwiftShader 尝试（未计为通过）

- 先按软件光栅启动（`--use-angle=swiftshader --enable-unsafe-swiftshader`），在同一 1920×1080 用例上 **exit 1：`timeout waiting for V5 ready`（等待 20s，实际 20.7s）**。超时后只读 CDP 探测显示页面已 ready，但 `frames=15, time=0.68s`；本机 SwiftShader 光栅太慢，未能在脚本 20s ready 超时内就绪。**该次不计为通过**；通过结果是上面的硬件 ANGLE D3D11 运行。未获得本机 SwiftShader 全量 21 断言通过证据。

## 3. 接口与范围核对

- `git diff --cached --name-only`：`public/js/rescue3d.js` + 本 `docs/evidence/2026-12-24-m2-v5.2/`。**无 server、ohos-client、根说明/CHANGELOG/README 改动**；无 tag/部署/板卡/真实 8080 操作。
- V5.2 public 对 M1 是向后兼容的：`pose.kinematic` 为可选字段，缺失时行为与 V5 相同；WS 消息契约未变。V5 旧 mock（最终消息形状）43 断言通过可作旁证。**没有跑真实 M1 server/真机联调**，`server/tests` 全套未重跑（本 worktree 无 `server/node_modules`）。
- 未倒入源包历史 evidence（V2/V3/V4/V5 旧图、旧 ZIP、3D 输入包等均未入库）；只保留本 V5.2 最终说明、源清单、6 张 V52 关键图、2 个平滑验收 JSON、43 断言回归 facts、2 个源脚本和 2 个本目录说明 JSON。目录 16 个文件，约 10.35 MiB（10.8 MB）。

## 4. 复跑方法（隔离端口，不动 8080）

在 worktree 根目录下（PowerShell）：

```powershell
$repo = (Get-Location).Path
$ev = Join-Path $repo 'docs\evidence\2026-12-24-m2-v5.2'
$tmp = Join-Path $env:TEMP 'm2-v5.2-repro'
New-Item -ItemType Directory "$tmp\DroneRescue\M2-开发与验证" -Force | Out-Null
if (-not (Test-Path "$tmp\DroneRescue\public")) {
  New-Item -ItemType Junction -Path "$tmp\DroneRescue\public" -Target (Join-Path $repo 'public') | Out-Null
}
Copy-Item "$ev\harness\*.mjs" "$tmp\DroneRescue\M2-开发与验证" -Force

# 终端 1：启动源 V5.2 mock（默认 ×1 = 45s）
$env:M2_PORT='19357'; $env:M2_SMOOTH_SPEED='1'
& node "$tmp\DroneRescue\M2-开发与验证\smooth_demo.mjs"

# 终端 2：真实 Chrome headless + hardware WebGL + CDP
& 'C:\Program Files\Google\Chrome\Application\chrome.exe' --headless=new `
  --remote-debugging-port=19356 --user-data-dir="$tmp\chrome-profile" `
  --use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist --enable-webgl about:blank

# 终端 3：运行 V5.2 平滑验收；test 会重建其同级 evidence-smooth 目录
$env:M2_CDP_PORT='19356'; $env:M2_MOCK_ORIGIN='http://127.0.0.1:19357'; $env:M2_SMOOTH_SPEED='1'
& node "$tmp\DroneRescue\M2-开发与验证\test_smooth_demo.mjs"
# 期望：PASS 21 assertions; samples ~400–600; console issues 0; screenshots 6；输出在
# $tmp\DroneRescue\M2-开发与验证\evidence-smooth\
```

- 旧 V5 回归：把 `docs\evidence\2026-12-23-m2-v5\harness\mock_server.mjs` 与 `test_v5_focus.mjs` 放到同样结构的 `$tmp\DroneRescue\M2-开发与验证\`，mock 端口改 `19358`，运行 `node test_v5_focus.mjs`（`M2_CDP_PORT=19356`、`M2_MOCK_ORIGIN=http://127.0.0.1:19358`）。期望 `PASS 43 assertions; console issues 0; screenshots 12`，输出在 `evidence-v5/`。
- 源包仍保留完整原始 evidence 与历史脚本，可用于进一步对照；本目录只保留最小最终证据。源说明 [source-M2-V5.2-45秒平滑航线交付说明.md](source-M2-V5.2-45秒平滑航线交付说明.md) 为原样副本，它的相对链接指向源包 `M2-开发与验证/evidence-smooth/` 布局；本目录里对应截图已提到同级（01–06 文件）。

## 5. 限制与未验证项

1. **不是真实 M1/真机/板卡验收**：只用了隔离的 `smooth_demo.mjs` 最终消息形状 mock 和 V5 旧 mock；没有访问 8080、没有触发真实 M1 任务、没有五机联调、没有 `server/tests` 全套。`server/**` 未改，所以接口结论基于 diff 与旧回归，不是端到端硬件证明。
2. **SwiftShader 未通过**：本机软件光栅在 20s ready 超时内未就绪（见 2.C）；通过结果仅来自硬件 ANGLE D3D11。该 HEADLESS 结果也不是目标 PC/一体机/板端帧率、显存或触控证据；未做性能基准。
3. **45秒是开发仿真编排**：`smooth_demo.mjs` 的 45s 仿真时钟与连续遥测不是真实救援时长/真实航迹；压缩后视觉速度约 1.99×，不是飞控/气动验证。
4. **旧 V5 43 项已重跑，但旧 `?view=2d` 兼容脚本本轮未重跑**；旧 V3 全量 2D 回归、1280×720 2D 布局不在本轮范围。V5 旧回归的 12 张截图未入库，只存 facts。
5. **未合 main、未打 tag、未部署、未打包 ZIP**；根 README/CHANGELOG 留给最终文档作者。
