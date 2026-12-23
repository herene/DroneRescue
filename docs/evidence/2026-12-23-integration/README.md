# 2026-12-23 集成与真机验收证据

> **后续更新（12:25）**：本目录保存 11:58 时点的初版集成证据（初版 HAP SHA-256 `A01755…38C3`、当时 D/E 用 preferences、Want 未通过），作为历史基线保留。12:08 用户授权后 M4 角色胶囊与 M3 bindTarget 已修复，最终 HAP 为 `0C6594…8052`，板 A→RoboPi-03 Want 绑定/两轮直推实收通过，并产出真实录制视频。当前状态、最终哈希与最新证据以 [`../2026-12-23-fixes/README.md`](../2026-12-23-fixes/README.md) 为准；本目录中“M4 胶囊溢出/双板 Want 未完成”等描述属于当时限制，已由后续修复解决。

> 归档时间：2026-12-23 11:58（Asia/Shanghai）
> 对应代码：`server/`（M1 合入）、`public/`（M2 合入）、`ohos-client/`（M3+M4 合入）、`scripts/`（M5）
> 说明：本目录是实际执行结果归档；除标明“模拟”的 `verify_e2e.js` 契约阶段外，`live-...` 文件来自真实 M1 服务端与 5 块真实 RoboPi。PPT/概念仿真视频按用户指示暂缓，本轮没有生成。

## 1. 关键结论

- 管理员已把 PC `以太网`设为静态 `10.77.0.10/24`、默认网关留空；原 APIPA `169.254.241.231/16` 已消失；WLAN 仍可上网但不用于板端。
- `DroneRescue-TCP-8080` 防火墙规则已启用（Inbound / Allow / TCP 8080 / Any）。
- M1 `npm test` 27/27 通过；真实 M1 服务监听 8080；`verify_e2e.js` 对真实后端 **`ALL 6 E2E CHECKS PASSED`**（exit 0）。
- M4 工程用本机 OpenHarmony API23 SDK 构建成功；生成并使用本地测试 CA 签名得到 `entry-default-signed.hap`（740,022 字节，SHA-256 `A01755A8BB89334FD9CB3671758145E81BF5883D08BDCEF0F7DA1515C62738C3`）；`verify-app`/`verify-profile` 成功。
- 同一 HAP 安装到 5 块真机；最终部署 5/5 四步全成功。
- **真实上线**：11:48 `dashboard_register` → `snapshot.nodes` 显示 `drone_01`–`drone_05` 全部 `online:true`，角色依次 `search/scout/transport/relay/coordinate`。
- **真实五板连续两轮** 11:50–11:51：均收到真实 fire/relay/person（`manual:false`）、5 节点 completed、非空报告 `rule_fallback`、reset 后 5 online/5 idle/markers 清空；每轮约 16.0 秒。
- 真实 Chrome 大屏（1920×1080）在 5 真机在线时显示“已连接 / 5 / 5 在线”。

## 2. 证据文件

| 文件 | 内容 / 结果 |
|---|---|
| `user-provided-final-board-addresses.jpg` | 用户提供的最终地址图：板 A–E 的接口/MAC/IP（用户 11:25 给图，11:40 确认 A→01…E→05） |
| `pc-wired-network-after-admin.txt` | 管理员配置后 PC `以太网` IPv4/路由、防火墙规则、以太网邻居 ARP 的只读快照 |
| `firewall-admin-apply.log` | 管理员 11:27 运行 `setup_firewall.ps1 -InterfaceAlias '以太网'`：exit 0、网卡就绪、创建并复查规则通过 |
| `m1-npm-test-27cases.log` | 合入后的 M1 `npm test`：27/27 项通过，`ALL SELF-TESTS PASSED`，exit 0 |
| `health-after-server-merge.json` | M1 合入并启动后 `/api/health`：version 2.0.0、ip=10.77.0.10、wsUrl=ws://10.77.0.10:8080/ws（当时尚未接入物理板，onlineCount=0） |
| `e2e-real.stdout.txt` / `e2e-real.stderr.txt` / `e2e-real.exit.txt` | 真实运行中的 M1 8080 上执行 `verify_e2e.js`（模拟五节点）：stdout 精确 `ALL 6 E2E CHECKS PASSED`，六项 PASS，exit=0。测试后模拟连接关闭，未留下进程 |
| `m4-hvigor-api23-build.log` | 本机 `D:\Huawei\DevEco Studio` hvigor 6.26.22 + OpenHarmony API23 SDK 的 `assembleHap`：BUILD SUCCESSFUL，compileSdk/target 23、compatible 13、runtimeOS OpenHarmony；0 ArkTS ERROR（仅既有非阻断 WARN） |
| `sign-profile-final.log` / `sign-app-final.log` / `verify-app-final.log` / `verify-profile-final.json` | 本地测试签名：签 profile、签 app、verify-app success（certificate in profile: drone-rescue-app；Digest verify true）、verify-profile success（bundle com.ache.aeromesh, type release）。**不含私钥/密码**；签名密钥材料只在临时目录，不随仓库交付 |
| `deploy-dryrun-before-real.log` | 已构建 signed HAP 后的 `deploy_5boards.ps1 -DryRun`：只读 list targets（当时仅 1 个 USB 目标）并打印计划命令，无写操作 |
| `deploy-fiveboards-attempt1-sign-conflict.log` | 首轮真部署：达到 5 个 hdc 安装目标；.11 与 C 通过，.12 的拉起遇到一次“Another ability is being started”；D/E 已存在不同签名的旧 `com.ache.aeromesh`，`install -r` 报 sign info inconsistent。如实保留 |
| `deploy-fiveboards-final-success.log` | 卸载 D/E 旧项目包并重试后的最终真部署：**5 台全成功**（安装/点亮/防熄屏/拉起），exit 0；汇总表 5 通过 0 未通过 |
| `board-A-connected.jpeg` … `board-E-connected.jpeg` | 五台实机屏幕捕获：显示对应 UAV-01/02/03/04/05 角色与“已连接指挥中心”；E 屏还显示“全队态势更新：在线 5，执行中 0，已完成 0”。D/E 的角色由 preferences 注入（因 UI 胶囊溢出，见下） |
| `live-snapshot-5of5.json` | 真实 M1 上以 dashboard 客户端 `dashboard_register` 取得 snapshot：pass=true，onlineCount=5，5 个节点 online 且角色/deviceName 正确 |
| `health-5online.json` | 5 台接入后的 `/api/health`：onlineCount=5、onlineNodes 五项、wsUrl 正确 |
| `live-dashboard-flow-5boards.json` | 真实五板两轮完整流程最终输出：pass=true，两轮 missionId、markers（manual=false）、report 摘要、reset 后状态；耗时 16026/16025 ms |
| `live-dashboard-flow-5boards.stderr.txt` | 该流程 stderr（空 = 无错误输出） |
| `live-dashboard-flow-check.js` | 生成上述两轮结果的真实大屏客户端脚本（不模拟无人机；需要真实 server + 五板在线，运行时用 `NODE_PATH=server/node_modules`）。会在测试开始时先 reset 旧任务、连续执行两轮后结束 |
| `health-after-two-live-cycles.json` | 两轮结束并 reset 后 `/api/health`：onlineCount=5，onlineNodes 五项，missionId=mission_idle，disasterActive=false |
| `live-snapshot-after-docs.json` / `health-final.json` | 归档收尾时（11:58）再次只读核对：`dashboard_register` snapshot pass=true、5/5 online；health onlineCount=5、mission_idle、disasterActive=false，证明文档更新期间五板持续在线 |
| `dashboard-real-5online-1920x1080.png` | 真实 Chrome（CDP 等待 5s）加载真实 M1 大屏并连真机的 1920×1080 截图：页面文本“已连接”“5 / 5 在线”，5 张状态卡待命/电量 100/信号中 |
| `board-A-distributed-discovery.jpeg` / `board-A-distributed-peers.jpeg` | 12:00 板 A 分布式搜索：日志发现附近节点（含 `RoboPi-03`）；滚动 peer 列表后可看到 RoboPi-03（deviceId `3e11827e05d4a10f`）并有“绑定”按钮 |
| `board-A-bind-pending.jpeg` | 点击 RoboPi-03“绑定”后的屏幕：持续“绑定中…”，无成功/失败提示；hilog 无回调，约 20 秒未完成；之后重启板 A 清除 UI，重新上线 5/5 |
| `ops-selftest-24cases.log` | M5 运维脚本 fake hdc 自测日志（24/24；该副本取自管理员改 IP 前的执行，所以 APIPA 与非管理员分支真实执行并通过；配置后重跑仍 24/24，但这两个条件用例会 SKIP） |

## 3. 真实五板两轮流程摘要

| 轮 | missionId | 用时 | 实际标记 | 设备终态 | reset 后 |
|---:|---|---:|---|---|---|
| 1 | `m_1797997826237` | 16,026 ms | fire C (75,68) r14；relay B (58,25) r18；person A (30,45) count1；均 `manual:false` | 5/5 online、5/5 completed、progress 100 | 5 online / 5 idle / markers 清空 / mission_idle |
| 2 | `m_1797997842262` | 16,025 ms | 同上（真实第二次） | 5/5 online、5/5 completed、progress 100 | 5 online / 5 idle / markers 清空 / mission_idle |

两轮均由 `trigger_disaster`（`useAi:true`）驱动；因没有 `LLM_API_KEY`，报告 `mode=rule_fallback`。整个过程中没有重启 M1 服务，也没有手动推进 `manual_step`。`live-dashboard-flow-check.js` 开始时先发送一次 reset 清掉了更早测试留下的任务，然后才计两轮。

## 4. 归档证据的限制（必读）

1. M4 UI 的 `drone_04`/`drone_05` 角色胶囊在 800×1280 被 Row 水平裁切、不可滚动/换行；本次 D/E 是通过直接写入与 `ConfigStore` 同格式的 preferences（`dronerescue_cfg` XML）并 `aa force-stop` 重启生效。验证了应用读取、连接与在线，但**没有验证通过 UI 点选 drone_04/05**，checklist #4 只能“部分通过”。这是 M4 源码缺陷，M5 未改 `ohos-client/entry/src/` 业务代码。
2. `entry-default-signed.hap` 是**本地测试 CA 签名**（SDK 自带 OpenHarmony.p12 / 本地生成的 `drone-rescue-app` key 和 profile），不是正式发布证书。它已在此 5 台设备上成功安装和运行，但不要写成“华为正式签名”。
3. 真实后端 E2E（6/6）使用 `verify_e2e.js` 模拟五节点，发生在物理板配置完成之前；之后的物理五板不运行 `verify_e2e.js`，而是运行 `live-dashboard-flow-check.js`（大屏客户端 + 真实设备事件）。两者不混称。
4. 双板 Want 实际只做到“发现”：板 A 发现 RoboPi-03 并显示绑定按钮，但绑定卡在“绑定中…”无回调/notice，未形成 bound、未发送救援卡（后重启板 A 清 UI；在线仍 5/5）。未在本目录完成：单板断网/manual 整机测试、AI 在线调用、30 分钟完整防熄屏观察、真实动态移动录屏/手机横拍备份、PPT/演示视频（用户暂缓）。
5. 证据日志中出现的本机路径（`C:\Users\63558\...`、`D:\Huawei\DevEco Studio...`）仅是本机环境记录；不随附私钥、keystore、密码或可被未授权复用的签名材料。
6. 本目录所有文本日志/JSON 已统一为 UTF-8；原始机器上 PowerShell 重定向产生的 UTF-16LE 副本只在临时目录，归档版是等价转码，内容未改。
