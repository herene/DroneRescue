# DroneRescue v0.3.0 · 端侧模型 UI 联动（只读自检 / 模型可见化）证据

- Timeline：`tree=tree-6157ca8736959a80` / `task=ui-model-wiring`
- 专属 worktree：`F:\work\OpenHarmony\20261223\DroneRescue\worktrees\ui-model`
- 分支：`feature/v0.3.0-ui-model`；基线 `1de9eb1`（integration：M2 V3 + M4 Pad + model-app + model-services）
- 日期：2026-12-23（Asia/Shanghai）
- 结论：**API23 hvigor `assembleHap` BUILD SUCCESSFUL；同一签名 HAP 已通过 `hdc install -r` 安装并 `aa start` 到 A / B / C；A 的 YOLO 只读自检、B 的 DINO 只读自检、C 的 Qwen 文本顾问与 2500 ms 超时规则兜底均在真机 UI 上实测可见；节点配置与 C 的额外恢复情况在下文如实记录。**

> 本文中所有时间均为本机 2026-12-23 的 CST 时间；截图均为 `snapshot_display` 原始 1280×800 JPEG，未做裁剪或重绘。

## 1. 改动内容

只改了 1 个源码文件（另新增本证据目录）：

| 文件 | 说明 |
|---|---|
| `ohos-client/entry/src/main/ets/pages/Index.ets` | 新增“系统状态 → 端侧模型”只读卡、顶栏端侧模型标签、01/02 演示帧视觉自检（busy/失败/错误处理、结果显示）、03 文本顾问状态视图、04/05 不加载模型说明；按角色/状态修正 `AdvisorPanel` 的过时兜底口径。 |
| `docs/evidence/2026-12-23-v030-ui-model/**` | 本 README、真机截图、构建/签名/安装/健康/配置/服务端快照证据。 |

未改：`public/**`、`server/**`、M3 通信五文件、`scripts/models/**` 服务脚本、`model/ai/**`（RoleAdvisor / AiRules / AiPolicy / LocalAdvisorBootstrap 等）及 `model/vision/**`、`service/TaskSimulator.ets`、`model/DroneState.ets`。`LOCAL_MODELS_ENABLED` 保持 `true`，2500 ms 超时/单飞/规则兜底边界未动。未改主仓库或其它 worktree，未合并 main/integration。

### 1.1 端侧模型卡（`系统状态` 顶部）

- 标题 `端侧模型` + 当前角色标签；卡片分左右两栏：
  - 左栏 `01 · search` / `02 · scout` / `03 · transport` / `04·05` 的角色名、模型全名、用途、规格、loopback endpoint；例如 `01 · search` → `YOLOv5s RKNN`，`人员`；`02` → `GroundingDINO-tiny-360p`，`火烟人`；`03` → `Qwen3-0.6B Q8`，`文本顾问`；04/05 → `不加载端侧模型`。
  - 01/02 左栏有 `用演示帧执行 YOLO 自检` / `用演示帧执行 DINO 自检` 按钮。点击后 UI 读取 `ctx.resourceManager.getRawFileContent('demo_feed/frame_000.jpg')`（`@kit.AbilityKit` 的 `UIAbilityContext`）→ `new util.Base64Helper().encodeToStringSync(bytes)`（`@kit.ArkTS` 的 `util`）→ `simulator.submitVisionFrame(base64)`；**不传 source，由 `TaskSimulator` 按当前角色只走 YOLO 或 DINO**。
  - 右栏 `视觉只读观测` 的 status 全部来自 `st.visionObservation`：`未运行 / 推理中 / 自检完成 / 失败 / 服务忙 / 已取消 / 不适用`。`ready` 时显示 `候选 N · raw N · rejected N（非法 N）· 耗时 N ms · W×H`、label/score/box 简表（最多 6 条，超过则明确“另有 N 条”）、被拒 raw 样本（最多 2 条）。`error / busy / cancelled` 时显示 `st.visionObservation.error`；rawfile 读取/编码失败单独用本页 `visionUiError` 显示，不冒充观测结果。
  - 按钮 busy：本页 `visionBusy` 与 `st.visionObservation.status === 'loading'` 双门；期间 disabled、换文案“正在执行 … 自检…”，重复点击直接 return。
  - 卡内固定声明：`只读候选观测：不写 person_found / fire_detected / task_result，不自动确认人员或火警。`
  - 03 的右栏改为 `文本顾问状态 · Qwen`：读 `st.advisor.statusLabel / modeLabel / modelLabel / phase / fallbackReason`；明确“Qwen 只接 03 transport；01/02 不接文本顾问，04/05 永不加载。规则结论不是模型输出。”；idle / loading / rule_fallback / ready(local_llm) / cancelled 各自给真实说明。
  - 04/05 右栏：`04 / 05 · 不加载任何端侧模型`，无模型请求。
- 顶栏角色行新增小标签 `端侧 YOLO / 端侧 DINO / 端侧 Qwen / 端侧 无`（`modelTag()`，颜色按角色区分），其它顶栏结构不变。

### 1.2 `AdvisorPanel` 口径修正（仅改 `Index.ets` 展示文案）

| 情形 | 之前 | 现在 |
|---|---|---|
| 01 search `rule_fallback` | `本地模型接口已预留 · 当前为规则模板兜底（非模型输出）` | `01 不接文本顾问（端侧为 YOLO 视觉）· 当前规则兜底（非模型输出）` + “按设计不接文本顾问；本结论来自确定性规则，不是模型输出。”；不再展示误导性的 `LOCAL_MODEL_RUNTIME_NOT_INTEGRATED` 内部原因 |
| 02 scout `rule_fallback` | 同上 | `02 不接文本顾问（端侧为 DINO 视觉）· 当前规则兜底（非模型输出）` + 同上角色说明 |
| 03 transport `rule_fallback` | 同上 | `03 已接 Qwen 文本顾问 · 2500 ms 超时/失败后规则兜底（非模型输出）`，仍显示真实 `fallbackReason`（实测为“本地模型响应超时（超过 2500ms），已取消并采用规则兜底”） |
| 01/02 idle | “任务开始后，本机将按飞行阶段在旁路准备研判” | “本机不接文本顾问（端侧是 YOLO/DINO 视觉只读观测）；任务开始后按飞行阶段走确定性规则，规则兜底不是模型输出。”；模型行改为“未接文本顾问 · 端侧 YOLO/DINO 为视觉只读观测”，不再显示“本地模型未配置” |
| 03 idle | 泛化文案 | “任务开始后…在旁路请求 Qwen；单次上限 2500 ms，超时/失败会规则兜底（非模型输出），不阻塞任务推进。” |
| 01/02 loading/thinking | “正在加载本地模型…” | “正在按确定性规则研判…” + “本机 01/02 未注入文本顾问…规则结论不是模型输出。” |
| 04/05 `!applicable` | “本机角色不加载本地模型” | `04 relay · 不加载端侧模型` / `05 coordinate · 不加载端侧模型`；正文明确“04/05 永不加载：不接文本顾问（Qwen），也无视觉模型…” |

2500 ms 数字直接引用 `DEFAULT_ADVISOR_TIMEOUT_MS`（只读 import），不是另起一套超时逻辑。`ready + local_llm` 的“本地模型已完成结构化校验…执行权仍在 PC 与确定性规则”保持不变。

## 2. 构建、签名、安装

### 2.1 构建（API23）

```powershell
cd F:\work\OpenHarmony\20261223\DroneRescue\worktrees\ui-model\ohos-client
$env:NODE_HOME='D:\Huawei\DevEco Studio\tools\node'
$env:JAVA_HOME='D:\Huawei\DevEco Studio\jbr'
$env:Path="$env:NODE_HOME;$env:JAVA_HOME\bin;$env:Path"
& 'D:\Huawei\DevEco Studio\tools\hvigor\bin\hvigorw.bat' assembleHap `
  --mode module -p product=default -p module=entry@default -p buildMode=debug --no-daemon
```

- 结果：**BUILD SUCCESSFUL**（最终一次 `BUILD SUCCESSFUL in 10 s 800 ms`，`CompileArkTS` / `PackageHap` 通过，0 ERROR）。日志：`hvigor-api23-build.log`。
- 仅剩原有的 5 条 ArkTS WARN（ConfigStore 3 条 `Function may throw`、DistributedRelay 2 条 `Function may throw`）与既有 `No signingConfig found for product default` WARN；**无新增 Index.ets WARN/ERROR**。
- 未签名产物：`ohos-client/entry/build/default/outputs/default/entry-default-unsigned.hap`。

### 2.2 本地测试签名（不提交私钥）

沿用 `%TEMP%\drone_m5_signing` 的本地测试 CA / 密钥 / profile（`drone-rescue-app` keystore 与该 agent 的 `verify-profile-v020.p7b`，均已存在；私钥、keystore 密码不写入仓库/证据目录）。本次不改证书，不产生新的正式证书。

```powershell
# Java: D:\Huawei\DevEco Studio\jbr\bin\java.exe
# jar : D:\Huawei\DevEco Studio\sdk\default\openharmony\toolchains\lib\hap-sign-tool.jar
java -jar hap-sign-tool.jar sign-app -mode localSign -keyAlias drone-rescue-app `
  -appCertFile "$env:TEMP\drone_m5_signing\app-cert-chain.cer" `
  -profileFile "$env:TEMP\drone_m5_signing\verify-profile-v020.p7b" `
  -inFile ...\entry-default-unsigned.hap -outFile ...\entry-default-signed.hap `
  -signAlg SHA256withECDSA -keystoreFile "$env:TEMP\drone_m5_signing\app-keypair.p12" `
  -compatibleVersion 13 -signCode 1
java -jar hap-sign-tool.jar verify-app -inFile ...\entry-default-signed.hap `
  -outCertChain "$env:TEMP\drone_m5_signing\uimodel-certchain.cer" `
  -outProfile "$env:TEMP\drone_m5_signing\uimodel-profile.p7b"
```

- `sign-app success`（`sign-app.log`）、`verify-app success`（`verify-app.log`，`verify: Verify success`）。
- 最终签名 HAP：**2,051,125 字节**，SHA-256 **`EE8696461CB9445659234F4F9B8057221BEEC8C1C85A7A8CA5CAFC6B39804A21`**（`signed-hap-sha256.txt`）。输出位于 `ohos-client/entry/build/default/outputs/default/entry-default-signed.hap`（构建产物，未提交）。
- 说明：这是本地自签 OpenHarmony 测试 CA，不是华为/竞赛正式发布证书。

### 2.3 安装 / 拉起（A、B、C）

```powershell
hdc -t 10.77.0.11:8710 install -r <entry-default-signed.hap>
hdc -t 10.77.0.12:8710 install -r <entry-default-signed.hap>
hdc -t 51010144473658414bb200498127ac00 install -r <entry-default-signed.hap>
hdc -t <target> shell 'aa start -a EntryAbility -b com.ache.aeromesh'
```

- 最终 HAP 在三块板上均为 `msg:install bundle successfully.`，`start ability successfully.`（`deploy-install-final.log`）。第一次安装尝试中 A/B 已成功，C 遇到 USB 短暂 Offline 的记录保留在 `deploy-install-attempt1.log`（详见第 4 节 C 重启事件）。
- 安装前后节点配置逐字节/内容比对一致（`config-before-*.txt` / `config-after-*.txt`）：A=`drone_01` search `10.77.0.10:8080` ws；B=`drone_02` scout 同 host ws；C=`drone_03` transport 同 host ws。未改节点角色/地址/传输方式/绑定数据。
- 截图流程使用的坐标（1280×800 物理像素，`uitest uiInput click x y`）：`系统状态` 标签≈(445,80)、`任务信息` 标签≈(200,80)、`用演示帧执行 … 自检` 按钮≈(125,262)、底部 `单机本地自测`≈(165,773)。`snapshot_display -f` 会先返回，随后 `sleep 2` 再 `hdc file recv` 才能取到完整 JPEG。

## 3. 真机实测结果

### 3.1 A / 01 search —— YOLO 只读自检

截图：`A-yolo-selfcheck-1280x800.jpeg`（另有空闲 `A-system-overview-1280x800.jpeg`、任务页 `A-advisor-idle-1280x800.jpeg`）。

点击 `用演示帧执行 YOLO 自检` 后，UI 显示（`st.visionObservation.status = ready`）：

| 项 | 值 |
|---|---|
| 候选（接受） | **1** |
| raw / rejected / invalid | 1 / 0 / 0 |
| 耗时（UI 取整） | **355 ms** |
| 图像尺寸 | 640×360 |
| label / score / box（输入像素） | **person 0.461 [88, 125, 157, 266]** |

模型卡模型名 `YOLOv5s RKNN`、左栏 endpoint `POST 127.0.0.1:19091/detect · 本机 loopback`。这是 App 在 A 上读取 APK rawfile 演示帧后经 loopback 的真实 HTTP 往返；不是服务端 smoke 脚本的结果。自检后顶栏仍 `待命`，卡片声明只读。

### 3.2 B / 02 scout —— DINO 只读自检

截图：`B-dino-selfcheck-1280x800.jpeg`（另有空闲 `B-system-idle-1280x800.jpeg`、任务页 `B-advisor-idle-1280x800.jpeg`）。

点击 `用演示帧执行 DINO 自检` 后，UI 显示：

| 项 | 值 |
|---|---|
| 候选（接受） | **5** |
| raw / rejected / invalid | 5 / 0 / 0 |
| 耗时（UI 取整） | **242 ms** |
| 图像尺寸 | 640×360 |
| label / score / box | **person 0.821 [443,125,496,245]**；**person 0.782 [91,126,155,266]**；**smoke 0.391 [279,3,391,187]**；**fire 0.391 [282,178,336,233]**；**fire 0.374 [526,218,599,277]** |

- 5 条全部通过前端标签白名单 + 阈值 0.30；模型卡 `GroundingDINO-tiny-360p`、`prompt: fire. flames. smoke. person.`、`阈值 0.30`、`POST 127.0.0.1:8083/detect`。
- 数值与之前 `model-services` 的 PNG 帧 smoke 略有差异（本次 App 用的是 rawfile 里的 `frame_000.jpg`，同一场景的 JPEG 编码版本）；UI 显示的是本次真实响应的四舍五入值，未硬编码。

### 3.3 C / 03 transport —— Qwen 文本顾问状态（含真实 2500 ms 超时兜底）

截图：

- `C-qwen-system-idle-1280x800.jpeg`：系统状态 → 端侧模型 Qwen 卡，`等待研判 / 未运行模型 / Qwen3-0.6B-Q8_0.gguf`；
- `C-advisor-idle-1280x800.jpeg`：任务信息页 `AI 辅助研判` 的 Qwen idle 说明；
- `C-advisor-qwen-thinking-1280x800.jpeg`：触发后在飞状态；
- `C-advisor-rule-fallback-1280x800.jpeg`：**真机 rule_fallback**；
- `C-qwen-system-rule-fallback-1280x800.jpeg`：系统状态的模型卡 + AI 研判行同步显示 `规则兜底`；
- `C-system-after-restart-1280x800.jpeg`：重启 App 后回到 idle/等待研判（清理本地自测状态）。

实测过程：C 在最终安装后因网络不可达处于离线状态（详见第 4 节），因此底部 `单机本地自测` 可用。点击后本机只跑本地自测（不上报指挥中心）；`TaskSimulator.requestAdvisorAtStart()` 对 03 发出 `delivery_order` → RoleAdvisor 调真实 Qwen backend → 2500 ms 到点 → 走原有规则兜底。约 3.2 s 的截图显示：

- 状态 chip：`规则兜底`；模式 badge：`规则兜底（非模型输出）`；模型：`Qwen3-0.6B-Q8_0.gguf`；
- **`03 已接 Qwen 文本顾问 · 2500 ms 超时/失败后规则兜底（非模型输出）`**；
- **原因：`本地模型响应超时（超过 2500ms），已取消并采用规则兜底`**；
- `AI 研判` 行：`规则兜底 · 规则兜底（非模型输出）`；
- 同一屏的规则结论（`建议投送`、`规则基线：规则核查通过：可投送` 等）明确是规则基线输出，不是模型输出。
- 本地自测在 18:16:04 完成（日志 `[自测完成] 急救与饮水物资已精准投送至被困人员点（本机自测，未上报指挥中心）`）。

随后对 C 做了 `aa force-stop com.ache.aeromesh` → `aa start -a EntryAbility -b com.ache.aeromesh` 重启 App，使其回到 `待命 / mission_idle`，清掉本地自测临时状态。重启后截图 `C-system-after-restart-1280x800.jpeg` 显示 Qwen 模型卡仍为 `等待研判 / 未运行模型`。

边界：`LOCAL_MODELS_ENABLED=true`、`DEFAULT_ADVISOR_TIMEOUT_MS=2500`、Qwen 只接 03、RoleAdvisor/AiRules/AiPolicy 全部未改。超时后 C 的 Qwen 服务端单飞仍在继续该请求（服务端不支持取消），稍后 `/health` 回到 `busy:false`；未因超时重启服务。

### 3.4 只读边界（服务端快照对照）

`server-snapshot-final.json`（以及 A/B 自检后立即抓取的 `server-snapshot-after-AB-selfcheck.json`）：

- `missionId=mission_idle`、`disasterActive=false`、`markers={person:null, fire:null, relay:null}`、`report` 为空；
- `drone_01` / `drone_02`：`online=true, status=idle, missionId=mission_idle, taskId=""`；
- `drone_03`：`online=false, status=idle, missionId=mission_idle, taskId=""`（C 网络不可达，见下）；
- `onlineCount=3`，`[drone_01, drone_02, drone_04]`（drone_04 是 D，另有在用；未做任何 D shell/install/推理）。

即：A 的 YOLO、B 的 DINO 自检都只让 `st.visionObservation` 变成 ready，没有把候选写进 `person_found / fire_detected / task_result`，没有启动/推进任务，也没有上报事件。C 的本地自测只发生在 C 本机离线模式，未上报指挥中心。

## 4. 失败 / 事件 / 限制（如实记录）

1. **C 在本任务构建期间意外重启，且未由本轮安装触发。** 18:11:57 查 C `uptime` 为 `up 5 min`（≈18:06:54 启动）；此时尚未对 C 执行 `install`（第一次对 C install 返回 `Device not found or connected`，因为 C 已在 reboot 中）。A/B 同期 `uptime` 为 ~7:58。重启后 C：`eth1` 只剩 IPv6 link-local（丢失原 `10.77.0.13` IPv4）、Qwen sidecar 进程不存在（pid 文件 20776 是旧值）、hdc USB 短暂 `Offline`（随后恢复 `Connected`）。
   - **恢复动作**：`ifconfig eth1 10.77.0.13 netmask 255.255.255.0 up`（恢复文档记录的原 IP/MAC 匹配）；只执行 C 自带的幂等 `sh /data/local/tmp/dr-models/qwen/qwen_start.sh` → `qwen service ready pid=3171 port=19092`，`GET http://127.0.0.1:19092/health` 返回 `ok:true, ready:true, provider:qwen3-0.6b-q8-cpu, model:Qwen3-0.6B-Q8_0.gguf`。没有停/重启 A/B 的服务，没有改服务脚本；这是对 C 重启后已不在运行的服务做一次恢复启动。
   - **仍未恢复**：C 仍连不上指挥中心 `10.77.0.10:8080`（C 上 ping 100% loss、curl `http_code=000`；PC ARP 里 `10.77.0.13` 为 Stale/Unreachable；C WLAN 是另一个网段 192.168.0.144）。故最终 C 顶栏显示 `未连接` / `连接中…`，服务端在线列表没有 `drone_03`。这不是 App 的 `ohos.permission.INTERNET` 或 loopback 权限问题：C 的 loopback Qwen 服务可达（`/health` 200），本机自测与 2500 ms 顾问超时路径都实测跑通；无法连通的是 C 到 10.77.0.10 的有线链路/路由，未在本次擅自继续改网络配置。C 的节点配置原样保留。
   - **hdc 波动**：C 重启时 hdc 的 TCP 目标一度从 `list targets` 消失；随后通过 `hdc tconn 10.77.0.11:8710` / `.12:8710` 恢复 A/B。D 的连接也一度消失，仅用 `hdc tconn 10.77.0.14:8710` 恢复连接，**没有对 D 发过 shell/install/文件/推理命令**；E 未触碰。未重启 hdc/hdcd/scrcpy。
2. **Qwen 已知性能限制（本轮未修）**：2500 ms 顾问超时必然先于 Qwen 完成（历史实测短问直连 ~6.3 s、完整 prompt ~103 s；model-services 证据）。本轮按要求保留接入，让 UI 如实显示超时和规则兜底，未改 `LOCAL_MODELS_ENABLED` / 未改大 2500 ms / 未加 Qwen 手动问答按钮。超时后 C 的 Qwen 单飞仍继续占用，恢复 `busy:false` 后才能接受下一条。
3. **视觉自检只覆盖演示输入**：只读 rawfile `demo_feed/frame_000.jpg`（640×360，模拟图传帧），不是真实相机/图传；`visionObservation` 只在内存中，App 重启后回到未运行；未做多帧/压力/精度/并发 UI 自测（服务端 429 → UI `busy` 分支已实现，但本轮 A/B 顺序点击未触发）。自检不是自动告警。
4. **C 的离线自测只在本机**：因 C 无法连网，`单机本地自测` 才可启动；截图里的 `任务名称 / 任务 ID / 所属任务` 等 TaskDetail 次级 `InfoRow` 仍是旧值（顶部任务标题/进度/状态已更新）。这是 M4 原有 `InfoRow`/`@Builder` 传值刷新行为，本次未改（不属本任务范围），也与模型/顾问结论无关。C 自测后已重启 App 恢复 `mission_idle`。
5. **没有网络权限/SELinux 阻塞**：manifest 早已声明 `ohos.permission.INTERNET`（未改），App 内 `http` 直连 `127.0.0.1:19091/8083/19092` 正常（A/B `ready`、C 顾问实际进入 2500ms 超时并回退）；对 A 的 `hilog -x | grep 'avc: denied'` 快速扫描无输出；未发现 loopback/SELinux 拒绝。C 连不到 10.77.0.10 属于上述重启后链路问题。
6. **签名不是正式发布**：本地测试 CA；产物未提交（仅记录哈希）。

## 5. 回退方案

- **代码回退**：本 worktree 分支上的本轮提交只改 `ohos-client/entry/src/main/ets/pages/Index.ets` + 本证据目录。执行 `git revert <本轮 commit>`（或 `git checkout 1de9eb1 -- ohos-client/entry/src/main/ets/pages/Index.ets`）即可恢复原 M4 UI / 原 Advisor 文案；模型接入代码（TaskSimulator / VisionClient / LocalAdvisorBootstrap）在基线已存在，不需要动。
- **App 回退**：按第 2.1–2.2 重新构建、签名后，用同一测试签名的上一版（M4/integration）`entry-default-signed.hap` 对 A/B/C 执行 `hdc -t <target> install -r` 并 `aa start`。本 worktree 未保存旧 HAP 二进制，仅保留哈希；不能跨签名直接降级。
- **服务/网络侧**：本轮没有改服务脚本/权重/模型服务参数，也没有改节点配置；仅 C 重启后重启了本来就已停止的 Qwen sidecar 且恢复了 `eth1` 原 IP。若需回到 C 重启后的原始状态，应知道原状态本身就是“Qwen 未运行、eth1 无 IPv4”；**不要**为回退 App 去停 A/B 的任何模型服务。

## 6. 证据文件一览

截图（1280×800，SHA-256 见 `screenshots-and-artifacts-sha256.txt`）：

| 文件 | 内容 |
|---|---|
| `A-system-overview-1280x800.jpeg` | A 系统状态总览（端侧 YOLO 卡 idle + 系统信息 + 日志） |
| `A-yolo-selfcheck-1280x800.jpeg` | A YOLO 自检完成：候选 1 / raw 1 / rejected 0 / 355 ms / person 0.461 |
| `A-advisor-idle-1280x800.jpeg` | A 任务信息页 AdvisorPanel 新口径（不接文本顾问…规则兜底非模型输出） |
| `B-system-idle-1280x800.jpeg` | B 系统状态 idle（端侧 DINO 卡） |
| `B-dino-selfcheck-1280x800.jpeg` | B DINO 自检完成：5 候选（person×2 smoke fire×2）/ 242 ms |
| `B-advisor-idle-1280x800.jpeg` | B 任务信息页 AdvisorPanel 新口径 |
| `C-qwen-system-idle-1280x800.jpeg` | C 系统状态（Qwen 卡 idle；C 当时未连接） |
| `C-advisor-idle-1280x800.jpeg` | C 任务信息页 Qwen idle 说明 |
| `C-advisor-qwen-thinking-1280x800.jpeg` | C 本地自测触发 Qwen 后 in-flight |
| `C-advisor-rule-fallback-1280x800.jpeg` | C 真机 rule_fallback：2500 ms 超时原因 + 非模型输出 |
| `C-qwen-system-rule-fallback-1280x800.jpeg` | C 系统状态模型卡 / AI 研判行同步为规则兜底 |
| `C-system-after-restart-1280x800.jpeg` | C 重启 App 后 idle（清理本地自测状态） |

日志/数据：`hvigor-api23-build.log`、`sign-app.log`、`verify-app.log`、`signed-hap-sha256.txt`、`deploy-install-final.log`、`deploy-install-attempt1.log`、`hdc-targets-before.txt`、`hdc-targets-after.txt`、`config-before-*.txt` / `config-after-*.txt`、`health-before-*.json` / `health-after-*.json`、`server-snapshot-after-AB-selfcheck.json`、`server-snapshot-final.json`、`screenshots-and-artifacts-sha256.txt`。

> HAP 不在仓库/证据目录：`2,051,125` 字节，SHA-256 `EE8696461CB9445659234F4F9B8057221BEEC8C1C85A7A8CA5CAFC6B39804A21`（见 `signed-hap-sha256.txt`）。
