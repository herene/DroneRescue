# DroneRescue v0.2.0 独立验收报告

> 验收者：verifier-v020（独立验收，不是实现者）  
> 验收对象：DroneRescue v0.2.0 终端智能辅助（本地模型接口预留，默认规则兜底）与固定翼能力／运动扩展  
> 验收日期：2026-12-23  
> 机器可读结论：[score.json](score.json)  
> 完整冻结清单与哈希：[evidence/final-manifest.json](evidence/final-manifest.json)

## 1. 结论

**在本次合同约定的已验证范围内，v0.2.0 迭代候选通过独立验收：独立行为测试 65/65 通过，独立真实 hvigor 全量编译成功并产出 HAP，旧基线校验 36/36 通过，范围与只读基线完整。无遗留阻塞缺陷，缺陷台账中的问题均已闭环并复验。**

独立评分：**98 / 100（A）**。其中 2 分是 UI 验证深度保留：界面诚实口径修正已通过源码与静态守卫复核，但未在真实 ArkUI 运行时、模拟器或设备上观看，不把静态检查写成实机渲染通过。

本结论**不是**以下任何一项的通过声明：

- 不是真机、开发板、模拟器安装运行或签名发布验收；本产物是 unsigned HAP。
- 不是真实 Qwen／GGUF／NPU 推理验收。本轮合同明确要求“只预留本地模型加载接口”，默认显示规则兜底并标注非模型输出，是**诚实的预期行为**。
- 不是真实传感器、测距、雷达、通信中继、无人机编队或飞行控制验收。固定翼是仿真档案、运动与展示口径。
- 不是 UI 在 800×1280 屏幕上实际渲染、滚动、遮挡和可读性的视觉验收。

## 2. 验收依据、冻结对象与方法

### 2.1 依据

先读取需求原件与验收契约，再独立读被测代码并写测试；标准来自合同与需求原件，不采信实现者自评分数。

- 总控契约：`D:\AChe_s_PersonalFile\工作台\tmp\drone-rescue-v020\dispatch\01-总控-架构契约.md`
- 需求原件：《AI三机能力与接口规划-v1.md》《固定翼04-05-能力定义.md》（由契约指定路径读取）。
- 被测仓库：`D:\OH61-仓库\DroneRescue-v0.1.0-minimal-demo`

### 2.2 冻结状态

| 项目 | 实际核对结果 |
|---|---|
| 分支 | `feature/v0.2.0-terminal-ai-advisor` |
| HEAD | `ae503e5d56cbe8398741b5fce6921e4bfc65c295`（与基线 tag `v0.1.0` 同一提交） |
| 工作区形态 | 未提交的 v0.2.0 改动；验收期间生产代码冻结；验收者未提交、未推送、未改生产代码、未安装到设备 |
| 修改的已跟踪文件 | 8 个：`CHANGELOG.md`、`README.md`、`VERSION`、`VERSIONING.md`、`ohos-client/AppScope/app.json5`、`model/DroneState.ets`、`pages/Index.ets`、`service/TaskSimulator.ets` |
| 新增生产源码 | `model/ai/` 六个文件、`model/airframe/` 两个文件；另有实现者测试与文档 |
| 应用版本 | `VERSION` = `0.2.0`；`AppScope/app.json5` 的 `versionName` = `0.2.0` |
| entry 模块包版本 | `ohos-client/entry/oh-package.json5` 保持基线 `1.0.0`，`git diff` 为空 |

最终生产文件哈希、独立测试及证据哈希均记入 [final-manifest.json](evidence/final-manifest.json)。

### 2.3 方法

独立测试位于仓库 `scripts/tests/v020-terminal-ai/independent/`，入口 `run-all.mjs`。运行器从被测源生成到临时 shadow 目录，以 Node v24.21.0 的 `--experimental-transform-types --test` 执行。为把纯逻辑从设备 I/O 隔离出来，测试用替身替换 `@kit.*` 能力、`ConfigStore`、`RescueSocket`、`DistributedRelay`；**TaskSimulator 本体、DroneState、六个 AI 模块与两个固定翼模块使用实际源码**。测试不改实现者文件，不装依赖，不访问网络。

另在全新 ASCII 目录 `C:\Users\hjy\drv020_verify_final_1508` 复制冻结客户端，写入该副本的本地 SDK 路径后，用真实 DevEco hvigor 全量编译。构建日志与 HAP 归档为独立证据，不覆盖 `dist`，不把实现者的产物当自己的编译结果。

## 3. 实际验证结果

### 3.1 独立行为测试：65 / 65 通过

最终运行退出码 0，6 个测试文件全部成功，无跳过、无取消。归档摘要时间 `2026-12-23T07:10:46Z`（北京时间 15:10:46）。

| 套件 | 通过 | 独立覆盖重点 |
|---|---:|---|
| `01-ai-rules.test.mjs` | 11 | 规则/枚举/阈值/稳定哈希/审计上限/深拷贝；三角色硬规则与规则兜底；禁止把未达证据升级为确认；火情高风险不降级；物资重量只由规则计算；非法与冲突处理 |
| `02-runtime-advisor.test.mjs` | 20 | 预留后端拒绝加载与生成且不伪推理；模型规格校验；角色适用性；默认规则兜底；成功需真实后端返回并严格验证；非法 JSON、超时（默认 2500 ms 与测试注入短超时）、同步异常不崩溃；至多 1 运行 + 1 待处理；过期结果隔离；角色切换/注销取消；审计环形 30 条保留 |
| `03-policy-prompts.test.mjs` | 6 | 三角色提示词版本、系统约束与输出格式；输入数据不得成为指令；提示注入边界；02 高风险不可被模型降级；输出策略/策略审计闭合；不把规则伪装为模型结果 |
| `04-terminal-integration.test.mjs` | 11 | 默认 `roleAdvisor` 接线诚实规则兜底；01/02/03 按里程碑触发且不逐心跳轰炸；异步 AI 期间模拟进度、电量、协议事件值不变；04/05 不请求不加载；超时/同步抛错不影响 onStep；复位、切角色、dispose 隔离旧结论；PC 完成只发一次基线结果；Want 完成不伪造 `delivery_result`，PC 认领恰发一次 `task_result` 且旧审计保留 |
| `05-airframe-catalog.test.mjs` | 8 | 01–03 旋翼且不适用 AI 仅 04/05；04/05 同固定翼基础平台、任务舱隔离；04 轻量测距不冒充雷达、轻量边缘缓存标注为可选/未实现口径；05 高精度导航仅在任务舱且只建议不派单；能力状态标签诚实；无虚构量化性能；不修改调用方返回对象 |
| `06-fixed-wing-motion.test.mjs` | 9 | 01–03 运动与原有位置/标签不回归；04/05 空闲地面待命、执行中盘旋/巡航、完成后盘旋值守/巡航汇总，不显示旋翼悬停；轨迹是重复环绕/巡航曲线而非直线后悬停；进度各阶段位置在归一化地图范围内；非法/边界输入有确定行为 |

原始证据：TAP 输出在 [evidence/tap/](evidence/tap/)，汇总日志 [final-node-tests.log](evidence/final-node-tests.log) 与 [final-node-tests-summary.json](evidence/final-node-tests-summary.json)。

说明：最终验收者新增的 Want→PC 认领集成用例，首次运行只暴露了验收者自身对异步审计入库时机的断言错误；修正为“在途时保留旧审计、新请求终态后新增条目”后通过，不是产品缺陷。验收过程中的测试修订均已固化在最终源码哈希中。

### 3.2 真实 hvigor 编译：成功，产出可核对 HAP

- 命令：`hvigorw.bat --mode module -p product=default assembleHap --no-daemon`
- 环境：DevEco Studio 26.0.1.450 自带 node、hvigor、ohpm、JBR；工作目录是独立 ASCII 干净副本，没有复制实现者缓存或旧构建产物。
- **退出码 0**；原始输出 `BUILD SUCCESSFUL in 6 s 806 ms`；`34 tasks in total: 34 executed, 0 up-to-date`。
- 日志无 ERROR；SemVer 警告 **0** 次。此前 entry 包版本 `0.2.0` 导致 SemVer 警告的问题已由恢复模块版本 `1.0.0` 关闭。
- 仅剩 5 条既有 ArkTS `Function may throw exceptions` 警告，位于未改的 M3 `ConfigStore.ets` 与 `DistributedRelay.ets`；以及 1 条 `No signingConfig found for product default`。本轮没有新增 ArkTS 警告，也没有把无签名配置说成签名通过。
- 独立构建产物：`verifier-independent-entry-default-unsigned.hap`，**1,162,276 字节**，SHA-256 `5f4a9154f30f890786e6436b17f8c9c60c69768f66d6bd770f4de85b4bc8faba`。
- 归档：`D:\AChe_s_PersonalFile\工作台\tmp\drone-rescue-v020\build\verifier-independent-entry-default-unsigned.hap`；日志 [hvigor-independent-final.log](evidence/hvigor-independent-final.log)。

实现者 m4 的 HAP 为 1,162,276 字节、SHA-256 `7d95f3b6…a3c041`；验收者从冻结源独立构建得到不同哈希但相同大小。这符合构建产物非确定性的预期，两份产物均有真实来源，不将实现者哈希改写为验收者哈希。文档已把两者分开标注。

### 3.3 旧基线与只读范围：完整

- 在 Node24 可用路径与 UTF-8 环境下从仓库根运行旧校验 `python scripts\tests\m5\validate_delivery.py`：退出码 0，`SUMMARY: 36/36 checks passed; 0 failed`，`M5 CORE DELIVERY STATIC CHECKS PASSED`。可选 PPT／视频资产 SKIP 属脚本原有可选范围。日志 [final-m5-validate_delivery.log](evidence/final-m5-validate_delivery.log)。
- 该脚本是静态交付检查，不替代真实后端端到端或真实硬件验收，本报告不扩大解释。
- M3 五个不可改文件 `Protocol.ets`、`NodeConfig.ets`、`ConfigStore.ets`、`RescueSocket.ets`、`DistributedRelay.ets` 实际 git blob 哈希与 `v0.1.0` 全部一致。
- 核对 `server`、`public`、`dist`、`docs/evidence`、旧 `scripts/tests/m5`、`module.json5`、`entryability`、`common`、服务三件及旧文档，相对 `v0.1.0` 无改动；旧证据未覆盖。验收者写入仅在独立测试目录与 `docs/verification/v0.2.0/`。

### 3.4 版本记录、说明文档与 UI 口径

- `VERSION`、`CHANGELOG.md`、`README.md`、`VERSIONING.md`、v0.2.0 验证说明与源码最终状态已核对。分支名、回退锚点、版本位置、构建来源、警告归因、接口预留与实机未验证等表述均已改正为可核对事实，过期错误字符串检索无命中。
- 版本语义：应用版本推进到 `0.2.0`，回退锚点为 `v0.1.0` → `ae503e5d56cbe8398741b5fce6921e4bfc65c295`；entry 的 `1.0.0` 是模块包版本，不应与 App 版本混写。
- `Index.ets` 逐段源码审计并执行静态条件校验：AI 结论只作为建议展示；仅 `ready` 且 `mode === 'local_llm'` 时可按本地模型结果呈现；规则兜底明确标为“规则兜底（非模型输出）”，默认说明本地模型接口预留、当前未集成；04/05 不显示模型正在运行或加载；固定翼与能力状态用仿真/接口预留口径，不冒充真实性能或已实现载荷。
- **此部分的 UI 是静态源码审计，不是运行截图验收。** 实际渲染与交互未验证，见第 6 节。

## 4. 缺陷台账（按严重度）

最终遗留：**无阻塞、无开放缺陷**。以下为验收过程发现并已由实现者修复、验收者再核验关闭的真实问题；高危修复由实现者完成，不计为验收者功劳。

| 编号 | 严重度 | 问题 | 当前状态与复验依据 |
|---|---|---|---|
| V020-H1 | High | 02 火情研判中，模型对已有硬规则高风险证据给出降级或取消建议时，存在被采纳风险 | **已关闭**。规则/策略与提示边界加固后独立回归：高风险证据成立时保持规则高风险、半径采用规则值，与模型建议冲突时 `conflict` 与警告可见，模型不得把高风险降为低风险或取消。R/P/I 相关用例通过 |
| V020-H2 | High | 提示注入/越权输出边界缺口：用户可控文本不应改变三角色输出闭口或伪造合法结论 | **已关闭**。提示与输出验证加固后，独立 P/I 套件验证恶意文本只作数据；非法枚举、凭空物资、篡改重量或试图越权的模型输出被拒收/回退规则，不写成已验证成功 |
| V020-L1 | Low | AI 临时 `local_llm` 阶段可能被 UI 误显示为本地模型已完成结论 | **已关闭（静态口径）**。`Index.ets` 展示守卫严格限定 `phase === 'ready'` 且 `mode === 'local_llm'`；加载/思考/取消/兜底不会套用完成文案。已复跑静态条件，真机视觉不在已验证范围 |
| V020-L2 | Low | entry 模块包版本写成 `0.2.0` 触发 hvigor SemVer 校验警告 | **已关闭**。恢复基线模块版本 `1.0.0`，该文件 git diff 为空；独立全新构建最终日志 SemVer 警告 0 次且成功产出 HAP，应用版本仍为 0.2.0 |
| V020-L3 | Low | 验证文档阶段性事实错误：分支名、回退锚点、虚构的 UI 版本文字、将中间 HAP 当最终、缺陷归因过宽、警告清单不准 | **已关闭**。最终文档按实测更正，突出“预留接口非模型推理”，HAP 归因和哈希与真实产物一致，旧字符串检索无命中，无遗留问题 |

严重度定义：High＝可能破坏安全底线/硬规则或核心诚实边界，不修不能通过；Medium＝功能与合同明显不符但未触及底线；Low＝边界体验、元数据、一致性或文档事实问题。本轮没有未关闭的 Medium，低危均闭环。

## 5. 独立评分

| 维度 | 权重 | 得分 | 依据摘要 |
|---|---:|---:|---|
| 范围、只读基线与冻结完整性 | 10 | 10 | M3 5/5 同源，受保护路径零改动，旧校验 36/36，产物独立归档 |
| AI 规则、提示、策略与审计模型 | 25 | 25 | R1–R11、P1–P6、A1–A18、I 相关全部通过；两处高危已闭环并回归 |
| 终端集成与协议隔离 | 25 | 25 | 非阻塞、诚实兜底、角色/超时/复位隔离、Want 完成不伪造、PC 认领唯一正式结果 |
| 固定翼能力目录与运动 | 15 | 15 | AC 8/8、FM 9/9，平台/任务舱边界、无悬停轨迹与基线不回归 |
| 真实编译、版本元数据与基线回退 | 15 | 15 | 全新独立目录 hvigor 退出 0、34/34 executed、SemVer 警告归零、unsigned HAP 可核对 |
| UI 诚实口径与展示源码 | 10 | 8 | 静态源码与条件回归通过；未做真实渲染/屏幕视觉，保留 2 分验证深度 |
| **合计** | **100** | **98** | **PASS / A，迭代候选在已验证范围内通过，不签认为可发布或实机就绪** |

分数解释：实现者自测、m4 自有测试与报告结论不作为本分数证据；仅采用验收者独立执行或独立文件核对的结果。

## 6. 验证边界矩阵

| 范围 | 状态 | 实际做了什么／缺什么 |
|---|---|---|
| 三角色 AI 规则、策略、提示、运行时队列、超时取消、审计，任务集成 | **实际验证** | Node24 对实际源码执行 65 项行为断言；设备 Kit 与网络边界用替身。它是受控逻辑验证，不等于 ArkTS 设备运行时实测 |
| 固定翼目录与运动纯函数 | **实际验证** | 独立测试检查能力状态、归属、标签、各状态/进度轨迹位置与边界 |
| hvigor 全量编译与产物 | **实际验证** | 独立干净 ASCII 副本真实命令、退出码 0、日志与 HAP 大小/哈希 |
| 旧静态交付验证与 M3 字节完整性 | **实际验证** | 脚本真实 36/36，git blob 哈希与受保护路径对照基线 |
| UI 组件结构、诚实展示条件、布局源码 | **仅静态审计** | 逐段读 Index.ets 并跑条件回归；没有运行预览或真机截图 |
| 真机／板卡／模拟器运行、安装、可访问性、交互 | **未验证** | 合同不要求本机实机；没有可用验收设备证据，未声称通过 |
| 真实模型权重加载与 NPU／端侧推理质量、延迟 | **未验证** | 本轮只预留接口；默认 `ReservedLocalModelBackend` 诚实拒绝，规则兜底不是模型输出 |
| 真实摄像头/烟感温感/雷达测距/中继/机载融合/飞控 | **未验证** | 仿真能力目录和轨迹，不具真实飞行或传感器权限与证据 |
| 800×1280 实际视觉、滚动、遮挡、可读性 | **未验证** | 只有源码口径检查，因此 UI 项扣留 2 分；需后续预览/真机截图才能关闭 |
| 签名发布、应用市场上架、真实后端端到端 | **未验证** | 本轮是 unsigned 编译验证；旧 m5 明示不覆盖真实 E2E |

## 7. 证据索引与复核入口

均在 `D:\OH61-仓库\DroneRescue-v0.1.0-minimal-demo\docs\verification\v0.2.0\` 或其 `evidence\` 下；原始机器路径与此处归档副本哈希一致。

| 证据 | 用途 | SHA-256 或位置 |
|---|---|---|
| [score.json](score.json) | 机器可读结论、分数、缺陷、边界 | 本报告同级 |
| [evidence/final-manifest.json](evidence/final-manifest.json) | 冻结源清单、实现/独立测试及证据哈希 | 记录所有条目 |
| [final-node-tests.log](evidence/final-node-tests.log) | 最终 65/65 套件摘要 | 归档日志 |
| [final-node-tests-summary.json](evidence/final-node-tests-summary.json) | 机器可读通过数、退出状态、时间 | `26eb2202efb2973f3a6503b5284dae2849475b1ca29c8d2f309dc7badc465dfe` |
| [evidence/tap/](evidence/tap/) | 六套件逐项 TAP 原始输出 | 01–06 各一份 |
| [hvigor-independent-final.log](evidence/hvigor-independent-final.log) | 真实独立构建的全部命令输出 | `2c7826e695adbfe977c36ecc86c9fd6f9966cbc56157bbaad98c53cd9056e1f0` |
| [final-m5-validate_delivery.log](evidence/final-m5-validate_delivery.log) | 旧静态基线 36/36 | `0f0c6b54f21210f5dfd3fcba65566ebb00fb6fe5d8e230f3fcd03c1a4952ae94` |
| 独立 HAP 归档 | 实际编译产物，unsigned | `5f4a9154f30f890786e6436b17f8c9c60c69768f66d6bd770f4de85b4bc8faba`，1,162,276 字节 |
| 测试入口 | 可重复执行独立套件 | `scripts/tests/v020-terminal-ai/independent/run-all.mjs` |

复核命令示例（仓库根）：

```powershell
$node = 'C:\Users\hjy\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
& $node scripts\tests\v020-terminal-ai\independent\run-all.mjs
# 期望：6 files, pass=65, fail=0, exit 0；详细 TAP 在同目录 verifier 日志可由运行器再生成
```

旧基线复核需把 Node 所在目录放入 PATH，并设置 UTF-8 输出，再运行 `python scripts\tests\m5\validate_delivery.py`。

## 8. 验收声明

验收者在本报告第 6 节边界内接受 v0.2.0 的 AI 辅助研判接口预留、三角色规则护栏、固定翼目录/运动与终端集成实现；所有真实发现的问题已修复复验，评分与证据可追溯。对未验证的实机、真实模型、硬件能力、签名发布和视觉表现不作任何通过声明；`releaseReady` 在机器可读结果中保持 `false`。后续若进入真实设备或真实模型阶段，应另立验收，不能用本报告替代。
