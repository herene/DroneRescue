# v0.3.0 终端模型接入（model-app）证据与说明

- 时间：2026-12-23（Asia/Shanghai）。
- 实现分支：`feature/v0.3.0-local-models`（起点 `v0.2.0`，提交 `8e399f7`）。由 model-app agent 实现；该 agent 在写最终说明前因额度失败，本 README 由 lead 依据其构建/测试/真实 HTTP 证据补写。
- 作用：在**不改任务状态机、协议事实、M3 通信五文件、`public/`、`server/`** 的前提下，为 v0.3.0 接入三套端侧模型。

## Added / 新增

- `ohos-client/entry/src/main/ets/model/ai/QwenLocalModelBackend.ets`
  - 实现既有 `LocalModelBackend`；只允许 `transport`（03）。`load` 调 C 板 `/health` 校验 Qwen 服务与模型；`generate` 按 `req.timeoutMs` 调 `/api/ask`，超时/取消/落败都有明确异常，迟到结果丢弃、只返回字符串 `rawText`；不做规则豁免。
  - 真实权重：`Qwen3-0.6B-Q8_0.gguf`，SHA-256 `9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031`。
- `LocalAdvisorBootstrap.ets`：真实 spec + 开关 `LOCAL_MODELS_ENABLED=true`；**仅 03 transport** 注入/预热 Qwen；01 search / 02 scout 不注入、不发 Qwen 请求；04/05 永不加载。保留 v0.2 `RoleAdvisor` 的 **2500 ms**、`AiPolicy`/`AiRules` 安全闸门与规则兜底。
- `ModelHttpTransport.ets`、`platform/OhosModelHttpTransport.ets`：可注入的 HTTP 抽象；真实实现使用 `@kit.NetworkKit` 的 http；仅访问 loopback 服务。
- `model/vision/VisionTypes.ets`、`VisionClient.ets`：独立的**只读检测器数据层**（不塞进文本 `LocalModelBackend`，不改 `format='gguf'`）：
  - 01 search → A 的 YOLOv5s RKNN `/detect`，只接受 `person`；阈值 0.25。
  - 02 scout → B 的 GroundingDINO `/detect`，固定 prompt `fire. flames. smoke. person.`、threshold 0.30，只接受 `person/fire/smoke`；保留 raw accepted/rejected 标记。
  - 03/04/05 → 零 HTTP；视觉结果只写只读 `visionObservation`，不写 `person_found` / `fire_detected` / `task_result`。
- `DroneState.visionObservation` 与 `TaskSimulator.submitVisionFrame(imageBase64, source?)` / `getVisionObservation()`：供 UI 用一帧图片触发的只读观测入口（带代际/新帧取消）。
- `scripts/tests/v030-local-models/`：32 条 Node 测试（mock transport，不依赖板子/模型服务）。

## Verification / 已验证

### 1. 单元/回归

- `node scripts/tests/v030-local-models/run_tests.mjs` → **32/32**。
- `node scripts/tests/v020-terminal-ai/ai/run_tests.mjs` → **56/56**。
- v0.2 独立核心套件（`scripts/tests/v020-terminal-ai/independent/run-all.mjs`）→ **65/65**（在合并后的 integration 分支复跑；用临时 junction 满足其历史 `dronerescue-v0.1.0-minimal-demo` 路径断言）。
- API23 hvigor `assembleHap` → **BUILD SUCCESSFUL**（约 10~15 s，0 ArkTS ERROR；仅既有 WARN 与无 signingConfig 提示）。

### 2. 真实板端 HTTP smoke

服务由 `model-services` 分支部署，证据见 `docs/evidence/2026-12-23-v030-model-services/README.md`。真实 HTTP 通过 PC `hdc fport` 到 A/B/C 的 loopback（脚本临时用 19094→19091、19095→8083、19093→19092；不是写死生产端口），使用**生产 ArkTS 逻辑的 shadow 编译版本**调用：

- A / YOLOv5s：`/detect`，`bus.jpg`（640×640）→ 4 个 `person`，最高 0.883214，服务端 `elapsed_ms=386.67`，客户端约 477 ms。
- B / GroundingDINO：`/detect`，`frame_000.png` + 固定 prompt + 0.30 → HTTP 200，5 个 raw 框（2 person、smoke 0.4876、fire 0.4415，以及橙色锥桶的 fire 0.4000 误报），`elapsed_ms≈264 ms`；未启用合成专用 flame-pixel-filter。
- C / Qwen：`GET /health` ok；`RoleAdvisor` 真实请求 `timeoutMs=2500` → 2512 ms 时 **rule_fallback**，原因“本地模型响应超时（超过 2500ms）”，审计 modelId/哈希正确；C 服务继续忙到约 100 s 才空闲。直接调用 `/api/ask` 短问（`2+2`，max_tokens=32）约 6301 ms，answer `2 + 2 = 4.`。
- 证据文件：`real-http-smoke.json`、`A_yolo_health.json`、`B_dino_health.json`、`C_qwen_health.json`、`C_qwen_server_log_tail.txt`、`hvigor-assembleHap-build.log`、`v030-local-model-tests.log`、`v020-independent-tests.log`、`v020-ai-core-tests.log`。

## Known limits / 未完成/限制

- **Qwen 端到端性能不达标**：C 是 CPU-only 0.6B，`-ngl 0 -t 2`；完整 transport 顾问 prompt（2624 字符，1068 prompt tokens）服务端耗时约 102.79 s、峰值 VmRSS≈1.74 GB，2500 ms 内不可能返回结构化 JSON。当前保留 2500 ms + 规则兜底；**没有**为 Qwen 偷偷放宽超时。Qwen 的短问直接调用可成功（约 6 s），但自动顾问默认为超时→规则兜底；后续若要让它真正显示在顾问里，需要用户确认放宽 03 超时/改异步，或优化成常驻 llama-server。
- 真实 App UID 的 loopback HTTP 尚待 UI-integration 真机验证（hdc root 能 curl 不等于 HAP 沙箱允许）；HAP 已声明 INTERNET 权限。
- C 的 qwen_server 单飞且超时后服务端仍可能忙约 100 s；RoleAdvisor 超时不阻塞任务，但下一次 Qwen 请求可能 429。
- YOLO/DINO 仅在合成演示帧/bus.jpg 上 smoke；非真实火场/真实相机精度；DINO raw 有锥桶 fire 误报。UI 只作为只读观测，不触发火警/人员事件。
- 未改 D（10.77.0.14，他人探针）；未改 E（本轮 hdc 不在线）。

## Files

- 代码：`ohos-client/entry/src/main/ets/model/ai/QwenLocalModelBackend.ets`、`LocalAdvisorBootstrap.ets`、`ModelHttpTransport.ets`、`platform/OhosModelHttpTransport.ets`、`model/vision/*`，以及 `DroneState.ets`、`TaskSimulator.ets` 的最小增量。
- 测试：`scripts/tests/v030-local-models/`。
- 测试支撑：`scripts/tests/v020-terminal-ai/independent/harness/stubs/kit.mjs` 增加 `http` 占位导出，让 v0.2 shadow 测试可静态导入新 platform 模块；不影响旧断言。
