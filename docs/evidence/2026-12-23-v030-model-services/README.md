# v0.3.0 模型服务实测证据（A / B / C）

- 日期：2026-12-23（Asia/Shanghai，服务/证据采于 17:29–17:36，状态快照 17:34:43–46）
- worktree：`F:\work\OpenHarmony\20261223\DroneRescue\worktrees\model-services`
- branch：`feature/v0.3.0-model-services`
- 脚本/契约：[`scripts/models/README.md`](../../../scripts/models/README.md)
- 结论：**A/B/C 三服务均按契约启动并真实 smoke 成功，报告时点三进程均在运行**（A pid 24592、B pid 19121、C pid 20776）。
  D 未被写入/启停/推理；唯一 D 访问是移植所需的只读 `file recv` 19 个文件。

## 服务一览（17:34 快照）

| 板 | 角色 | 端点 | 健康 | PID | 服务进程 RSS / 备注 |
|---|---|---|---|---:|---|
| A `10.77.0.11:8710` | 01 search | `127.0.0.1:19091` | `200 {"ok":true,"ready":true,"provider":"yolov5s-rknn","model":"yolov5s-640-640.rknn",...}` | 24592 | python 40.2 MB RSS / 41.2 MB HWM |
| B `10.77.0.12:8710` | 02 scout | `127.0.0.1:8083` | `200 {"ok":true,"ready":true,"provider":"ohos-xh2a-tcim-lite","board":"B (XH2A NPU)","load_s":1.41,...}` | 19121 | 58.9 MB RSS / 367.2 MB HWM，Threads 15 |
| C `51010144473658414bb200498127ac00` (USB) | 03 transport | `127.0.0.1:19092` | `200 {"ok":true,"ready":true,"provider":"qwen3-0.6b-q8-cpu","model":"Qwen3-0.6B-Q8_0.gguf","context":4096,...}` | 20776 | HTTP server 40 MB RSS；子进程峰值见下 |

`*_status.txt` 是 `ps -ef`、`netstat -lntp`、`/proc/<pid>/status`、`server.log` 的快照；`*_health.json` 是实际 HTTP 响应 envelope。
`*_start.sh` 幂等，pid 存活不会起第二份；**后续不要重复启动**。

## A / YOLOv5s RKNN（bus.jpg）

`A_yolo_detect_bus.json`（HTTP 200，threshold 0.25，`image_width=640, image_height=640`）：

| label | score | box_xyxy（输入原图像素） |
|---|---:|---|
| person | 0.883214 | [209, 242, 285, 509] |
| person | 0.870588 | [479, 238, 560, 526] |
| person | 0.832019 | [109, 238, 232, 534] |
| person | 0.347067 | [80, 354, 122, 518] |

- 只返回 person（`bus 0.696932` 被过滤掉，COCO 无 fire/smoke）。
- vendor 原始日志 `A_yolo_demo_bus_raw.log`：`Run success,cost 20563 us`、`loop count = 1 , average run 26.810000 ms`（SDK 2.4.1b0 / driver 0.9.5）。
- HTTP `elapsed_ms=385.24`（服务端处理：base64 解码+临时文件+demo 启动+1 次推理+解析）、client 往返 459.21 ms；
  `demo_run_ms=21.118`、`demo_avg_run_ms=28.38`。`deploy.ps1 -Action smoke` 复测：370.81 ms / 433.52 ms，4 框。
- 坐标空间：`A_yolo_demo_coord_bus_320.jpg.log`、`...640x360...`、`...480x640...` 显示 vendor demo 输出的框随输入尺寸
  等比缩放（320×320 的 person 为 [105,121,143,254]，约等于 640 原图 [209,242,285,509] 的一半），所以 `box_xyxy`
  就是**输入原图像素**，wrapper 不做变换。
- 并发（`A_yolo_busy_bus.json`）：2 个同时请求 → 1 个 `200` 0.476s / 1 个 `429 busy` 0.123s。
- 错误（`A_yolo_errors.json`）：malformed JSON、missing image、invalid base64、threshold=7、非图片字节 → 全部
  `400 {"ok":false,...}`。
- 未改 `/vendor`；临时图用后删；未测 App UID 可达性。

## B / GroundingDINO-tiny-360p（XH2A / tcim_lite）

移植与环境（`B_dino_preflight.txt`、`B_dino_package_sha256.txt`）：

- 19 个 D 包文件（只读 recv）推到 B `/data/local/tmp/simfire_dino_20261223/`；`grounding_dino_infer/**`、`ros_env.sh`、
  `run_http.sh` 等 18 个文件 sha256 与 D/本机 staging 完全一致；只有 B 适配的 `dino_http_server.py` 不同
  （`7bfaac03...43dcc0`）。权重/tokenizer 使用 B 原路径 `/data/local/workspace/models/GroundingDINO-tiny-360p/`，未复制。
- B：Python **3.12.12**；`cv2 4.11.0`、`numpy 2.3.1`；包内 `tcim_lite` 导入成功；`xh2a_drv` 绑定 `0000:01:00.0`；
  `/dev/xh2a_ctl0`、`/dev/xh2a_ipu0` 存在；`get_devices --num xh2` → `1`。
- 启动日志 `B_dino_server.log`：`SIMFIRE_DINO_LOADING ...board_B` → `SIMFIRE_DINO_READY load_s=1.41` →
  `SIMFIRE_DINO_LISTEN http://127.0.0.1:8083`；pid 19121。

真实 `POST /detect`（`B_dino_detect_frame_000.json`，frame_000.png 640×360，prompt `fire. flames. smoke. person.`，
threshold 0.30）→ HTTP 200，**原始 5 个 detections（未做 flame-pixel-filter）**：

| query_id | label | score | box_xyxy |
|---:|---|---:|---|
| 0 | person | 0.849597 | [443.164, 125.112, 496.836, 244.731] |
| 1 | person | 0.791660 | [91.270, 126.211, 155.137, 266.484] |
| 2 | smoke | 0.487643 | [278.945, 2.725, 391.055, 185.361] |
| 3 | fire flames | 0.441492 | [280.918, 177.451, 337.832, 236.338] |
| 4 | fire flames | 0.400046 | [525.996, 218.035, 599.004, 277.668]（右下橙色安全锥误报，原始保留） |

- 第 1 次：`elapsed_ms=212.326`，client 往返 299.47 ms；第 2 次（`B_dino_detect_frame_000_run2.json`）：
  `elapsed_ms=203.869`，client 277.31 ms，detections 完全一致。后续 deploy.ps1 smoke 复测 248.36 ms / 329.09 ms。
- timings（第 1 次）：`native_run_sync_ms=141.56`、`prepare_total_ms=46.34`、`image_decode_ms=52.92`、`finish_total_ms=17.30`。
- 并发（`B_dino_busy_frame_000.json`）：2 个同时 → `200` 0.365s + `429 busy; model request already running` 0.081s。
- 错误（`B_dino_errors.json`）：坏 JSON/缺 prompt/缺图/非法 threshold → 400 ok=false；非法图片字节 → 500
  `ValueError: Cannot decode image`（引擎原异常，服务随后仍健康）。
- 说明：`provider/board` 为 wrapper 元数据，硬件证据是 preflight 与 timings；单帧合成图只证明路径可跑，
  不代表真实火场精度，未接入自动告警，阈值/prompt 逻辑未改。

## C / Qwen3-0.6B-Q8_0（CPU-only，`-c 4096 -t 2 -tb 2 -ngl 0`）

`C_qwen_ask_001.json`（冷，含每次新起 llama-completion 的进程启动+610 MiB 权重加载）、`C_qwen_ask_002.json`（第二次）：

| 次 | 问题/最大 tokens | HTTP | answer（head） | server elapsed_s | client elapsed_s | prompt_tokens | runs | prefill_ms | decode_ms | llama VmRSS=HWM | server RSS |
|---:|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 38 字符 / 32 | 200 | `2 + 2 = 4.` | 5.868 | 5.897 | 25 | 8 | 1273.23 | 709.83 | 1729.4 MB | 40.1 MB |
| 2 | 同上 | 200 | `2 + 2 = 4.` | 5.855 | 5.880 | 25 | 8 | 1317.77 | 710.24 | 1729.6 MB | 40.1 MB |

- RSS 采样：`smoke.py` 的 `QwenSampler` 每 0.08s 扫 `/proc/<pid>/cmdline` 找 llama-completion + Qwen3 GGUF，读
  `VmRSS/VmHWM/Threads`，51 个样本；子进程 max Threads=**3**。
- `elapsed_s` 中 prefill+decode≈1.98s，另≈3.9s 是子进程启动+加载；**实测 > 2.5s**（保留规则兜底，未改超时）。
- **长 prompt 容量实测**（`C_qwen_ask_long_prompt.json` + `C_qwen_long_prompt_search.txt`）：3495 字符 AiPrompts
  风格 system+user、`max_tokens=8` → 200 ok=true，**prompt_tokens=1761**，`elapsed_s=119.176`（client 119.209），
  `runs=7`，`prefill_ms=112846.01`，`decode_ms=2255.17`，llama peak 1755.6 MB。证明 `-c 4096` 装得下这类完整
  prompt（1761+输出 < 4096），但耗时约 2 分钟；输出被 max_tokens=8 截断，仅容量验证。
- 并发（`C_qwen_busy_ask.json`，2×max_tokens=16）：一个 200（client 5.963s）+ 一个 `429 busy: previous question is still being answered`（0.056s）。
- 错误（`C_qwen_errors.json`）：坏 JSON、缺 question、空白 question、12001 字符 → 400 ok=false。
- 配置：question 上限 12000 字符、body 512 KiB、max_tokens 默认 96 / 上限 256、子进程 180s 超时、单飞不排队、
  无取消 API（客户端断开不杀子进程）。`question` 是普通文本，由服务端包单条 user ChatML（细节见 scripts/models/README）。

## 边界 / 复现

- 没有对 D 写/启停/推理/占端口；唯一 D 操作是只读 `hdc file recv` `/data/local/tmp/simfire_dino_20261223` 的 19 个文件到
  本机 staging（不动 `/data/local/tmp/v3_latency` 等其它目录）。E 未触碰。未停 App/scrcpy/hdcd；只新增自己的 3 个 sidecar 进程。
- 未改 `/vendor`、B 的模型/tokenizer、主仓库；本 worktree 只改 `scripts/models/**` 与本目录。
- 复现：`scripts/models/deploy.ps1 -Action status|smoke|push|start|stop|all`；详细契约/命令见
  [`scripts/models/README.md`](../../../scripts/models/README.md)。
- 局限：hdc root 启动的临时 sidecar（无开机自启/守护）；未验证 HAP/ArkTS 非 root UID 访问 loopback 权限；未做长时间/
  多帧压力与精度评测；`/health` 200 只代表进程/模型可用，不代表 2.5s 达标。
