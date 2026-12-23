# DroneRescue M5 E2E：验收脚本与契约模拟自测

> **结论先看这里（必须如实区分）**
>
> - ✅ **脚本自身已用契约模拟服务自测通过**：成功路径退出 0；注入缺陷分别在第 4/5/6 项失败并退出 1；`--help` 退出 0。
> - ❌ **真实后端验收未执行（blocked）**：截至本次工作（2026-12-23），`server/` 仍是 TODO 骨架
>   （`server.js`、`protocol.js`、`state.js`、`scheduler.js` 只有一行占位注释，没有 `node_modules`，
>   本机 8080 端口也没有监听）。因此本目录中的任何 PASS **都只证明验收脚本和自测夹具工作正常，
>   不能作为“真实后端已通过验收”的证据**。
> - 未修改 `server/`、`public/`、`ohos-client/` 或其他任何文件；本次变更只在
>   `scripts/verify_e2e.js` 与 `scripts/tests/e2e/**` 内。测试依赖只安装在
>   `scripts/tests/e2e/node_modules/`。所有自测端口都是高位随机端口或 high port，未占用 8080。

## 1. 交付文件

| 文件 | 作用 |
| --- | --- |
| `scripts/verify_e2e.js` | **六项协议验收 CLI**（Node.js + `ws`，默认 `ws://127.0.0.1:8080/ws`） |
| `scripts/tests/e2e/mock_contract_server.js` | **仅自测用**的契约模拟服务；不是生产后端。支持故障注入 |
| `scripts/tests/e2e/selftest.js` | 启动进程内 mock（临时端口），子进程运行真实验收 CLI，核对 exit code / stdout / stderr |
| `scripts/tests/e2e/package.json`、`package-lock.json` | 仅自测目录的依赖声明（`ws@^8.18.0`，实装 8.23.4） |
| `scripts/tests/e2e/node_modules/ws/` | 仅安装在自测范围内的 `ws` 依赖 |
| `scripts/tests/e2e/README.md` | 本文件：用法、判定口径、实测命令与结果、限制 |

环境：Windows，Node.js `v24.18.0`，npm `11.16.0`，`ws` `8.23.4`。

## 2. `verify_e2e.js` 用法

```powershell
# 在仓库根目录执行；默认连 ws://127.0.0.1:8080/ws
node scripts/verify_e2e.js

# 指定地址（也可用 --url=ws://...）
node scripts/verify_e2e.js --url ws://127.0.0.1:8080/ws --timeout 8000 --duplicate-window 2000

node scripts/verify_e2e.js --help
```

| 参数 | 默认值 | 含义 |
| --- | --- | --- |
| `--url <ws-url>` | `ws://127.0.0.1:8080/ws` | 被测后端的 WebSocket 地址，必须 `ws://` 或 `wss://` |
| `--timeout <ms>` | `8000` | 每次协议等待的超时（连接、registered、指令、marker、report、reset 等） |
| `--duplicate-window <ms>` | `2000` | 重发 `person_found` 后观察 drone_03 是否收到重复派单的窗口 |
| `-h`, `--help` | — | 打印帮助并退出 0 |

**`ws` 解析顺序**（不会安装/写入 `server/`）：① 正常 `require('ws')`（受 `NODE_PATH` 等影响）→
② `server/node_modules/ws` → ③ `scripts/tests/e2e/node_modules/ws`。当前后端目录没有 `node_modules`，
自测走第 ③ 项。后端以后自行安装依赖后会自动优先使用 `server/node_modules/ws`。

**输出/退出码约定**

- 成功时 **stdout 精确只有一行** `ALL 6 E2E CHECKS PASSED`，退出码 `0`；进度、`PASS` 行与诊断全部走 stderr。
- 失败时 stdout 为空，stderr 输出 `E2E CHECK n/6 FAILED - <标题>`、`Expected:`、`Actual:`，退出码 `1`。
- 参数错误或找不到 `ws` 依赖：退出码 `2`（不冒充第几项检查失败）。

## 3. 六项检查的判定口径

所有由后端发来的、被断言的协议消息都要求带有限数值 `timestamp`（总契约第四节“每条消息必须包含 type 和 timestamp”）。
校验除 M5 六项底线外，还包含契约明确规定的封装字段（`target`、`missionId`、`disasterActive`、`taskId` 等）。

| # | 检查 | 脚本实际断言 |
| --- | --- | --- |
| 1 | 1 大屏 + 5 节点注册、快照在线 5 | 六条 WebSocket 并发连接；5 个 `register` 各自收到 `registered`（`success===true`、`nodeId` 对应、`missionId` 非空、`timestamp` 数值）；随后大屏发 `dashboard_register`，收到的 `snapshot` 中 `online===true` 的节点恰为 5 个且 id 恰为 `drone_01..drone_05` |
| 2 | `trigger_disaster` 初始派单与轮次 | 大屏发送带 `scenarioText`/`useAi:true`/`timestamp` 的 `trigger_disaster`；`drone_01/02/04/05` 各收到一条 `command`，且 `target` 对、`action` 依次为 `search/scout/relay/coordinate`；四条 `command.missionId` 非空且完全相同、不是 `mission_idle`；大屏本轮的 `snapshot.missionId` 等于该 `missionId`、`disasterActive===true`；等待 400ms 后确认 `drone_03` **没有收到任何 `command`**（保持待命） |
| 3 | 三类 marker 与自动投送 | `drone_02` 发 `fire_detected`、`drone_04` 发 `relay_ready`、`drone_01` 发 `person_found`（字段与坐标按契约）；大屏必须分别通过 `snapshot.markers.<kind>` 或 `node_update.markers.<kind>`（或带类别标记的 `node_update.marker`）收到 marker；`fire` 必须有坐标 `(75,68)` 与 `radius===14`，`relay` 必须有坐标 `(58,25)` 与 `radius===18`，`person` 必须有坐标 `(30,45)` 且带 `zone==='A'` 或 `peopleCount===1`；出现 `zone`/`nodeId`/`severity`/`peopleCount`/`confidence` 时也会校验对应值；同时 `drone_03` 必须收到 `command`：`action==='deliver'`、`target==='drone_03'`、`missionId` 相同、`targetPosition` 精确为 `{x:30,y:45}`、`taskId` 非空、`timestamp` 数值。等待 400ms 后确认只收到 **1 条** `deliver` |
| 4 | 重复 `person_found` 不重复派单 | `drone_01` 用同轮次再发一次 `person_found`；在 `--duplicate-window`（默认 2000ms）内，`drone_03` 不得收到任何新的 `command`（含 `deliver`）；窗口正常超时且 `deliver` 计数仍为 1 才 PASS。若窗口内收到命令，立即以第 4 项失败并给出该命令 |
| 5 | `task_result(completed)` 产生非空报告 | `drone_03` 用上一条 `deliver` 的 `taskId` 发 `task_result`（`result==='completed'`、同轮次 `missionId`）；大屏必须收到 `snapshot` 或 `node_update`，其 `report` 为非空字符串（trim 后长度 > 0）或含非空内容的非空对象/数组；该消息需带 `timestamp` |
| 6 | `reset_demo` 与连接存活 | 大屏发 `reset_demo`；5 个节点各自在重置**之后**收到 `reset`（带 `timestamp`）；再等 500ms 让可能的关闭帧到达，检查 5 节点 + 1 大屏共 6 条 WebSocket 仍为 `OPEN`、没有 close 事件与 closeInfo。大屏重置后的 `snapshot` 若存在只打印 `[info]`，**不作为通过/失败条件**（M5 未强制） |

**marker 字段的“不放水”说明**：`snapshot.markers.fire = non-null` 这种只看非空的判定不会让本脚本通过。
脚本严格要求坐标/半径等语义值；`fire`/`relay` 的 `radius` 必须存在并正确；`person` 必须至少带 `zone` 或
`peopleCount` 之一，且两者若存在必须分别为 `'A'`、`1`。`nodeId`、`zone`、`severity`、`confidence` 存在时也校验一致性。
`fire`/`relay` 的 `zone` 若存在必须分别为 `C`/`B`（契约事件携带该字段）。carrier 仅兼容契约里合理的
`snapshot.markers.<kind>` / `node_update.markers.<kind>`（及显式带 kind 的 `node_update.marker`）。

**等待与清理**：所有等待都有超时（`--timeout` 或 `--duplicate-window`）；`Promise.allSettled` 汇总并发等待的失败；
任意失败后 `finally` 会取消所有 waiter（清掉定时器）并关闭全部 socket（400ms 宽限后 `terminate`）。
成功时同样经过清理才退出。`selftest.js` 还有 30 秒子进程看门狗。

**节点心跳（避免被 6 秒离线检测误伤）**：check 1 通过后，脚本按契约每 1.5 秒替 5 个节点发送 `status`
（含 `nodeId`/`missionId`/`status`/`battery`/`progress`/`position`/`signalQuality`/`timestamp`，
收到 command/reset 时同步 `taskId`/`taskName`/状态；`drone_03` 上报完成后的心跳状态为 `completed`）。
check 6 发送 `reset_demo` 之前会停止心跳，cleanup 也会清掉心跳定时器。心跳只用于让模拟节点在后端
6 秒离线检测下保持在线（尤其默认 `--timeout 8000` + AI 3 秒超时 + 2 秒重复观察窗口时），
**不参与任何 PASS/FAIL 断言**。

## 4. 自测：契约模拟服务（仅自测，不是真实后端）

### 4.1 安装依赖（只写自测目录）

```powershell
node --version        # v24.18.0
npm install --prefix scripts/tests/e2e --no-audit --no-fund --ignore-scripts
```

实际输出：`added 1 package in 4s`。`server/` 目录列表仍只有 5 个骨架文件、无 `node_modules`；
`scripts/tests/e2e/` 下只新增 `node_modules/`、`package-lock.json`。

### 4.2 语法检查

```powershell
node --check scripts/verify_e2e.js
node --check scripts/tests/e2e/mock_contract_server.js
node --check scripts/tests/e2e/selftest.js
```

实际结果：三条命令全部退出 0（无输出）。

### 4.3 一键自测（推荐）

```powershell
node scripts/tests/e2e/selftest.js
# 需要看每次 verify 的完整 stderr 时：
node scripts/tests/e2e/selftest.js --verbose
```

实测结果（退出码 0）：

```text
DroneRescue E2E SELF-TEST (contract mock only; NOT real-backend acceptance)
Verifier under test: F:\work\OpenHarmony\20261223\DroneRescue\DroneRescue\scripts\verify_e2e.js
Scenarios: 5; ports: OS-assigned ephemeral loopback ports (never 8080)

[PASS] 1/5 happy path against the contract mock (exit=0)
       stdout: "ALL 6 E2E CHECKS PASSED\n"
[PASS] 2/5 fault: duplicate-deliver must fail check 4 with a clear diagnostic (exit=1)
       stdout: ""
[PASS] 3/5 fault: empty-report must fail check 5 with a clear diagnostic (exit=1)
       stdout: ""
[PASS] 4/5 fault: drop-reset must fail check 6 with a clear diagnostic (exit=1)
       stdout: ""
[PASS] 5/5 --help documents options without starting a check (exit=0)

E2E SELFTEST PASSED - 5/5 scenarios behaved as expected (mock only; real backend NOT tested)
```

`--verbose` 下成功路径里验收脚本的 stderr 实录（端口是 OS 临时分配的，会变化）：

```text
DroneRescue E2E protocol acceptance (M5)
Target: ws://127.0.0.1:10734/ws
Timeouts: 5000 ms per step; duplicate observation window: 800 ms
[1/6] PASS - 5 nodes registered; dashboard snapshot reports 5 online nodes
[info] contract status heartbeats started (1500 ms interval) for all 5 nodes
[2/6] PASS - search/scout/relay/coordinate dispatched with missionId=m_1797994284339; drone_03 stayed idle
[3/6] PASS - fire/relay/person markers verified; deliver dispatched to drone_03 at (30,45)
[4/6] PASS - no duplicate deliver on drone_03 during the 800 ms observation window
[5/6] PASS - dashboard received a non-empty report via snapshot.report
[info] dashboard snapshot observed after reset: missionId="mission_idle", disasterActive=false, report=null
[6/6] PASS - all 5 nodes received reset; all 6 WebSocket connections remained open
```

成功路径的 stdout 精确为 `ALL 6 E2E CHECKS PASSED\n`（脚本内部还会断开全部 6 条连接后自然退出，exit 0）。

失败路径实测诊断（均为 mock 注入故障，退出 1、stdout 为空）：

```text
# --fault duplicate-deliver
E2E CHECK 4/6 FAILED - a repeated person_found does not produce a duplicate deliver
  Expected: no new command/deliver on drone_03 during the 600 ms observation window after the repeated person_found (deliver count must stay 1)
  Actual: received after the repeated person_found: command target=drone_03 action=deliver missionId=...; full: {"type":"command", ... "action":"deliver" ...}
E2E verification FAILED at check 4/6.

# --fault empty-report
E2E CHECK 5/6 FAILED - task_result completed produces a non-empty dashboard report
  Expected: dashboard receives a snapshot/node_update with a non-empty report after task_result (result="completed")
  Actual: snapshot.report is empty: ""
E2E verification FAILED at check 5/6.

# --fault drop-reset
E2E CHECK 6/6 FAILED - reset_demo reaches all five nodes and all six WebSocket connections stay open
  Expected: all five drone WebSockets receive a reset message after reset_demo
  Actual: drone_01: no messages received | drone_02: no messages received | ... | drone_05: no messages received
E2E verification FAILED at check 6/6.
```

自测夹具的 mock 行为说明：

- `fire_detected` 的 marker 走 `node_update.markers.fire`，`person_found` 的 marker 走 `node_update.markers.person`，
  `relay_ready` 的 marker 走 `snapshot.markers.relay` —— 刻意让两种 carrier 都被实际覆盖；
- `dispatchInitialMission` 按契约给 01/02/04/05 发四种命令，`drone_03` 不发命令；
- 仅为了让验收脚本可测，mock 支持 `--fault duplicate-deliver`、`--fault empty-report`、`--fault drop-reset`
  三种故障注入；正常模式严格按契约闭环；
- mock **只实现** WebSocket 六项检查所需子集，**没有** HTTP 降级、AI 调度、持久化、6 秒离线检测、
  `fleet_summary`、`manual_step` 等能力，也**没有**经任何真实前端/真机验证。

### 4.4 手动用 mock CLI 跑一次（双终端，可选复现）

终端 A（**自测 mock**，默认高位端口 18080；也可以 `--port 18082`）：

```powershell
node scripts/tests/e2e/mock_contract_server.js --port 18082
```

终端 B（验收脚本指向 mock，不是 8080）：

```powershell
node scripts/verify_e2e.js --url ws://127.0.0.1:18082/ws --timeout 5000 --duplicate-window 800
```

本次已实测此 CLI 路径（用 PowerShell 后台启动 mock 于 18082，运行 verify 后强制关闭 mock）：
verify stdout 为 `ALL 6 E2E CHECKS PASSED`、`VERIFY_EXIT=0`，stderr 打印 6 条 PASS；之后
`Get-Process node` 无残留、18082 无监听。mock 的 stdout 明确标注 `[SELF-TEST MOCK ONLY]` 且
`This is NOT the real DroneRescue backend`。

另外用**默认定时参数**（只传 `--url ws://127.0.0.1:18083/ws`，即 `--timeout 8000`、`--duplicate-window 2000`）
对高位端口 mock 也实测通过：stdout 为 `ALL 6 E2E CHECKS PASSED`、`VERIFY_EXIT=0`，stderr 显示
`Timeouts: 8000 ms per step; duplicate observation window: 2000 ms` 与 6 条 PASS；随后
`NO_NODE_PROCESSES_LEFT`、18083 无监听。

故障注入的手动复现：

```powershell
node scripts/tests/e2e/mock_contract_server.js --port 18082 --fault duplicate-deliver
node scripts/verify_e2e.js --url ws://127.0.0.1:18082/ws --timeout 2500 --duplicate-window 600
# 期望 exit 1，stderr 含 E2E CHECK 4/6 FAILED
```

可用 `--fault`：`duplicate-deliver`（第 4 项）、`empty-report`（第 5 项）、`drop-reset`（第 6 项）。

### 4.5 其他实测的失败/边界路径

| 命令 | 结果 |
| --- | --- |
| `node scripts/verify_e2e.js --url ws://127.0.0.1:18099/ws --timeout 1000`（无服务） | exit 1；`E2E CHECK 1/6 FAILED`；Actual 列出各连接 `connect ECONNREFUSED 127.0.0.1:18099` |
| `node scripts/verify_e2e.js --url http://127.0.0.1:18099/ws` | exit 2；`Usage error: --url must use ws:// or wss://` |
| `node scripts/verify_e2e.js --help` | exit 0；stdout 为帮助文本（含 `--url`、`--duplicate-window`），不打印成功行 |

## 5. 真实后端验收：未执行的原因与后续步骤

**原因（blocked）**：截至 2026-12-23 本次工作结束，`server/` 里是占位骨架：

```text
server/package.json   182 bytes  （声明 express/ws，但未安装依赖）
server/protocol.js     53 bytes  "// TODO: Define and validate protocol message types."
server/state.js        54 bytes  "// TODO: Store and update the five drone node states."
server/scheduler.js    74 bytes  "// TODO: Implement disaster dispatch and person-found follow-up dispatch."
server/server.js       67 bytes  "// TODO: HTTP + WebSocket server. Follow README sections 6 and 12."
```

`server/node_modules` 不存在，本机 `127.0.0.1:8080` 无监听；按任务边界我没有启动/修改 server，也不会把
“对 mock 跑通”写成“真实后端通过”。**所有真实后端验收结论保持未验收/待执行。**

后端落地后的建议步骤（由 server 负责人或集成负责人执行，不在本次独占写范围）：

1. 在后端目录安装其依赖（`server/node_modules` 或已有可解析的 `ws`）；
2. 启动真实后端，确认 8080 监听（`node server.js` 等由后端负责人确定的方式）；
3. 在仓库根目录运行 `node scripts/verify_e2e.js`（默认 8080；如需地址用 `--url`）；
4. 保存 stderr 的六条 PASS 与 stdout 的成功行 + exit 0，才可记为真实后端验收通过；
5. 若失败，按 `E2E CHECK n/6 FAILED` 的 Expected/Actual 定位；超时类问题可先加 `--timeout`，但不要用增大超时掩盖字段错误。

## 6. 清理与范围自查

- 本次只改动/新增：`scripts/verify_e2e.js`、`scripts/tests/e2e/**`（含自测用 `node_modules/ws`）。
- `server/` 五个文件大小/时间未变（仍为骨架）；未安装依赖到 `server/`；未启动 8080 服务、未连接 8080。
- 自测/selftest 用的都是 OS 临时端口（如 10734、5629 等）或高位 18082；每个场景结束都在 `finally` 中
  `await mock.close()`；对 verify 子进程有 30s 看门狗；实测结束后无 `node` 残留进程，相关端口无监听。
- 自测均在本目录 mock 上进行；**真实后端六项验收仍待后端实现完成后执行**。
