# DroneRescue v0.3.0 模型服务（A / B / C）

2026-12-23，分支 `feature/v0.3.0-model-services`。本目录是 **板端模型 sidecar** 的可复现
启动/部署脚本与契约；App 接入（`ohos-client/**`）由另一个 worktree 负责，本目录不改 App/服务端/网页。

## 0. 现状一览（2026-12-23 17:34 CST 快照）

| 板 | 角色 | 服务 | loopback 端口 | 健康 | PID | PID 文件 / 日志 |
|---|---|---|---|---|---|---:|---|
| A `10.77.0.11:8710` | 01 search | YOLOv5s RKNN（COCO `person`） | `127.0.0.1:19091` | **200** | `24592` | `/data/local/tmp/dr-models/yolo/{server.pid,server.log}` |
| B `10.77.0.12:8710` | 02 scout | GroundingDINO-tiny-360p（XH2A/tcim_lite） | `127.0.0.1:8083` | **200** | `19121` | `/data/local/tmp/dr-models/dino/{server.pid,server.log}` |
| C `51010144473658414bb200498127ac00` (USB) | 03 transport | Qwen3-0.6B-Q8_0（CPU-only） | `127.0.0.1:19092` | **200** | `20776` | `/data/local/tmp/dr-models/qwen/{server.pid,server.log}` |

**三个服务在报告时点均在运行，后续 agent 不要重复启动。** `*_start.sh` 是幂等的：pid 存活会直接
打印 `already running` 退出；端口被别人占用会拒绝启动。若板子重启，进程不会自动恢复，需要重新
执行 `start`（脚本不会写任何开机自启）。

> 这些 PID 是本次运行的瞬时值；以板上 `server.pid` 和 `netstat -lntp` 为准。

**硬边界（已遵守，不要扩大）**：D `10.77.0.14:8710` 全程没有 shell、没有写、没有启停、没有推理、
没有占端口。唯一一次 D 访问是只读 `hdc file recv` 把 `/data/local/tmp/simfire_dino_20261223`
的 19 个文件取到本机 staging（随后只推送到 B）；没有碰 D 的 `v3_latency` 或其它目录。
E 未触碰。没有停止 DroneRescue App / scrcpy / hdcd 或任何既有进程；只启动了本目录的 3 个
sidecar 进程。`/vendor` 未修改，`/data/local/workspace/models/**` 的权重/tokenizer 未修改/未复制。

## 1. 快速命令

PC（PowerShell）：

```powershell
$deploy = 'F:\work\OpenHarmony\20261223\DroneRescue\worktrees\model-services\scripts\models\deploy.ps1'
powershell -NoProfile -ExecutionPolicy Bypass -File $deploy -Action status   # 只读检查
powershell -NoProfile -ExecutionPolicy Bypass -File $deploy -Action smoke    # 跑 A/B/C 最小 smoke
powershell -NoProfile -ExecutionPolicy Bypass -File $deploy -Action push     # 推送脚本/包（不动权重）
powershell -NoProfile -ExecutionPolicy Bypass -File $deploy -Action start    # 幂等启动
powershell -NoProfile -ExecutionPolicy Bypass -File $deploy -Action stop     # 只停自己的 pid 文件对应进程
powershell -NoProfile -ExecutionPolicy Bypass -File $deploy -Action all      # push + start + smoke + status
```

`deploy.ps1` 的参数：`-Hdc`（默认本机 `D:\OH61\ohos-toolchains-6.1.0.31\windows\toolchains\hdc.exe`）、
`-DinoStage`（默认 `%TEMP%\drone_model_services_staging\d_ro\simfire_dino_20261223`，本机 recv 的
D 包副本）、`-Frames`（默认 simfire `data\frames`）、`-Evidence`（默认本 worktree 的证据目录）、
`-TargetA/-TargetB/-TargetC`。脚本**只**定义 A/B/C 三个 target，不含 D/E。

`-Action smoke` 会覆盖证据目录中 4 个基础文件
（`A_yolo_health.json`、`A_yolo_detect_bus.json`、`B_dino_health.json`、`B_dino_detect_frame_000.json`、
`C_qwen_health.json`、`C_qwen_ask_001.json`）为本次实测值。

板端（hdc root shell；hdc 是开发/维护通道，不是 App 调用路径）：

```sh
# A
sh /data/local/tmp/dr-models/yolo/yolo_start.sh
sh /data/local/tmp/dr-models/yolo/yolo_stop.sh
# B
sh /data/local/tmp/dr-models/dino/dino_preflight.sh
sh /data/local/tmp/dr-models/dino/dino_start.sh
sh /data/local/tmp/dr-models/dino/dino_stop.sh
# C
sh /data/local/tmp/dr-models/qwen/qwen_start.sh
sh /data/local/tmp/dr-models/qwen/qwen_stop.sh
```

`smoke.py`（同一个文件推到三板的 `/data/local/tmp/dr-models/smoke.py`，仅标准库 + 板端 Python 3.12）：

```sh
PY=/sys_prod/robot/out/bin/python3
$PY /data/local/tmp/dr-models/smoke.py health --url http://127.0.0.1:19091/health --out /tmp/h.json
$PY /data/local/tmp/dr-models/smoke.py yolo --url http://127.0.0.1:19091 \
  --image /vendor/etc/models/bus.jpg --threshold 0.25 --out /data/local/tmp/dr-models/evidence/A/detect_bus.json
$PY /data/local/tmp/dr-models/smoke.py dino --url http://127.0.0.1:8083 \
  --image /data/local/tmp/dr-models/dino/frame_000.png --prompt 'fire. flames. smoke. person.' --threshold 0.30 --out out.json
$PY /data/local/tmp/dr-models/smoke.py qwen --url http://127.0.0.1:19092 \
  --question 'What is 2 + 2? Answer with one number.' --max-tokens 32 --out out.json
# 并发 / 错误探测
$PY .../smoke.py busy --kind yolo|dino|qwen ... --out busy.json
$PY .../smoke.py errors --kind yolo|dino|qwen ... --out errors.json
```

## 2. HTTP 契约（App 对接以此为准）

### 2.1 A / YOLOv5s RKNN — `127.0.0.1:19091`

请求 `POST /detect`：`{"image_base64": "<纯 base64 JPEG/PNG，不带 data: 前缀>", "threshold": 0.25?}`
（threshold 默认 0.25，范围 [0,1]；body ≤ 24 MiB）。

成功 `200`：

```json
{"ok": true, "provider": "yolov5s-rknn", "model": "yolov5s-640-640.rknn",
 "elapsed_ms": 385.24, "image_width": 640, "image_height": 640,
 "detections": [{"label": "person", "score": 0.883214, "box_xyxy": [209,242,285,509]}],
 "demo_run_ms": 21.118, "demo_avg_run_ms": 28.38, "box_space": "input_image_pixels_xyxy"}
```

- **只返回 COCO `person`**，`score >= threshold`，按 score 降序；COCO 80 类**没有 fire/smoke/flame**。
- `box_xyxy` 是**输入原图像素坐标**：对 `bus.jpg` 的 320×320 / 640×360 / 480×640 重采样图实跑，框随输入
  尺寸等比缩放（证据 `A_yolo_demo_coord_bus_*.log`）；vendor demo 自己已经把 letterbox 框映射回原图，
  wrapper 不再做变换。`x1,y1,x2,y2` 为整数原图像素。
- `elapsed_ms` = 服务端本请求处理耗时（base64 解码 + 写临时图 + 启动 vendor demo + 1 次推理 + 解析
  stdout），不含 HTTP 传输。`demo_run_ms` = demo 上次 `Run success,cost ... us`；`demo_avg_run_ms` =
  demo 自己打印的 `average run ... ms`。`image_width/height`、`demo_*`、`box_space` 是额外字段，可忽略。
- `GET /health` → `{"ok":true,"ready":true,"provider":"yolov5s-rknn","model":"yolov5s-640-640.rknn","busy":false,"port":19091,"pid":24592}`。
- 错误：坏 JSON / 缺图 / 非法 base64 / 非法 threshold / 非 PNG、JPEG → `400 {"ok":false,"error":"..."}`；
  忙（已有 detect 在跑）→ `429 {"ok":false,"error":"busy; a detection request is already running"}`；
  推理失败/超时（60s）→ `500 {"ok":false,"error":"..."}`。
- **单飞**：`threading.Lock` 非阻塞获取；忙立即 429，不排队。`ThreadingHTTPServer` 只为了 `/health`
  在推理期间仍可答。
- 实现：`/vendor/bin/rknn_yolov5_demo /vendor/etc/models/yolov5s-640-640.rknn <临时图> 1`，解析
  `label @ (x1 y1 x2 y2) score` 行；临时图在 `/data/local/tmp/dr-models/yolo/tmp/` 用后即删。
  不修改 `/vendor`，不用 `rknnlite` Python 包。

### 2.2 B / GroundingDINO-tiny-360p — `127.0.0.1:8083`

请求 `POST /detect`：`{"image_base64": "...", "prompt": "fire. flames. smoke. person.", "threshold": 0.30}`
（`prompt` 必填、非空 ≤4096 字符；`threshold` 默认 0.35，范围 [0,1]；body ≤ 16 MiB）。

成功 `200`（保留引擎原始 detections，**不启用 flame-pixel-filter、不改阈值/prompt 逻辑、不做 NMS/标签改写**）：

```json
{"ok": true, "width": 640, "height": 360,
 "detections": [
   {"query_id": 0, "score": 0.849597156047821, "label": "person", "box_xyxy": [443.1640625,125.1123046875,496.8359375,244.7314453125]},
   {"query_id": 1, "score": 0.7916600704193115, "label": "person", "box_xyxy": [91.26953125,126.2109375,155.13671875,266.484375]},
   {"query_id": 2, "score": 0.4876428544521332, "label": "smoke", "box_xyxy": [278.9453125,2.724609375,391.0546875,185.361328125]},
   {"query_id": 3, "score": 0.44149237871170044, "label": "fire flames", "box_xyxy": [280.91796875,177.451171875,337.83203125,236.337890625]},
   {"query_id": 4, "score": 0.4000460207462311, "label": "fire flames", "box_xyxy": [525.99609375,218.03466796875,599.00390625,277.66845703125]}
 ],
 "prompt": "fire. flames. smoke. person.", "elapsed_ms": 212.32604200122296,
 "ok": true, "provider": "ohos-xh2a-tcim-lite", "board": "B (XH2A NPU)", "timings": { ... }}
```

- 字段名是 **`box_xyxy`**（不是 `bbox_xyxy`）；`score` 是 grounding score，不是校准概率；`query_id` 不是跟踪 ID。
- 上面就是 `frame_000.png` 的**原始输出**：2 person + 1 smoke + 2 `fire flames`；其中 `query_id=4`
  （右下橙色安全锥）是合成场景已知误报，**原始保留，未做火焰像素过滤**。和 D 上 simfire 记录一致。
- `elapsed_ms` 是引擎自报：从 `cv2.imdecode` 之后到后处理结束（含 prepare/tokenize/native run/finish），
  不含 base64/HTTP；`timings.native_run_sync_ms` ≈141.6 ms，`image_decode_ms` ≈52.9 ms。
- `GET /health` →
  `{"ok":true,"ready":true,"provider":"ohos-xh2a-tcim-lite","board":"B (XH2A NPU)","transport":"http_on_board_B_tcim_lite","busy":false,"load_s":1.41,"pid":19121,"port":8083}`。
- 错误：缺 prompt / 缺 image / threshold 非法 / 坏 JSON → `400 {"ok":false,"error":"..."}`；
  忙 → `429 {"ok":false,"error":"busy; model request already running"}`；引擎异常 → `500 {"ok":false,"error":"ValueError: ..."}`。
- **单飞**：`ThreadingHTTPServer` + 非阻塞锁（原 simfire 是单线程 HTTPServer，第二个请求会排队）。
  `/health` 在推理中仍可答。`provider/board/transport` 是 wrapper 元数据，不是硬件证明；硬件依据见 preflight。
- 权重/tokenizer 用 B 原有路径：`/data/local/workspace/models/GroundingDINO-tiny-360p/model.hmm` 与
  `.../tokenizer`，没有复制/覆盖它们。

### 2.3 C / Qwen3-0.6B-Q8_0 — `127.0.0.1:19092`

请求 `POST /api/ask`：`{"question": "<AiPrompts 的 system+user 完整文本>", "max_tokens": 32?}`。

- `question` 是**普通文本**；**服务端**把它放进单条 user ChatML：
  `<|im_start|>user\n{question}<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n`
  **没有**独立 `system`/`user`/`prompt` 字段，客户端**不要**自己拼 `<|im_start|>` 等特殊标记。
- 上下文 `-c 4096`、`-t 2 -tb 2 -ngl 0 --temp 0 -no-cnv --no-display-prompt`、`-n max_tokens`。
  `question` 上限 **12000 字符**；请求体 ≤ 512 KiB；`max_tokens` 默认 96、硬上限 256。
- 成功 `200`：
  `{"ok":true,"provider":"qwen3-0.6b-q8-cpu","answer":"2 + 2 = 4.","elapsed_s":5.868,"prompt_tokens":25,"prefill_ms":1273.23,"runs":8,"decode_ms":709.83,"max_tokens":32,"model":"Qwen3-0.6B-Q8_0.gguf"}`
  （`runs` 是 llama.cpp 的 eval runs 数；`elapsed_s` 是子进程墙钟，含启动+加载+推理）。
- `GET /health` →
  `{"ok":true,"ready":true,"provider":"qwen3-0.6b-q8-cpu","model":"Qwen3-0.6B-Q8_0.gguf","busy":false,"context":4096,"max_question_chars":12000,"max_tokens_limit":256,"port":19092,"pid":20776}`。
  `GET /api/status` 保留（旧 A 字段 + `provider/context`）。
- 错误：空/缺 question、超长、坏 JSON → `400 {"ok":false,"error":"..."}`；
  忙 → `429 {"ok":false,"error":"busy: previous question is still being answered"}`；
  子进程 180s 超时或失败 → `500 {"ok":false,"error":"..."}`。
- **单飞、不排队、无取消 API**：`ASK_LOCK` 非阻塞获取；每次请求 `subprocess.run` **新起**一个
  `llama-completion`（含重读 610 MiB 权重），超时 180s 会杀该子进程。HTTP 客户端断开不会中止
  正在跑的 llama-completion，锁会一直占到子进程结束——App 端 2.5s 超时后不要连环重试。
- 模型实际是 **Qwen3-0.6B-Q8_0.gguf**（Qwen3 0.6B Instruct，Q8_0），**不是** Qwen3.5-0.8B；**CPU-only**，
  不是 NPU，纯文本不认图。`model` 字段统一为文件名 `Qwen3-0.6B-Q8_0.gguf`（旧 A wrapper 是
  `Qwen3-0.6B-Q8_0`，以这里为准）。文件在 `/data/local/tmp/llama_model/`，未改。
- 与旧 A `qwen_ui/qwen_server.py`（18765）的差异：端口 19092、新增 `/health`、`-c` 512→**4096**、
  question 上限 600→**12000**、body 64 KiB→512 KiB、英文错误串、`provider`/`model` 字段；ChatML
  包装、单锁、每次新起子进程、180s 超时、`extract_answer` 日志切分保持原语义。A 的 18765 从未启动。

## 3. 实测结果（详见 `docs/evidence/2026-12-23-v030-model-services/`）

### 3.1 A / YOLOv5s
`/vendor/etc/models/bus.jpg`（640×640）经 HTTP 实跑（`A_yolo_detect_bus.json`、`A_yolo_demo_bus_raw.log`）：

| label | score | box_xyxy |
|---|---:|---|
| person | 0.883214 | [209, 242, 285, 509] |
| person | 0.870588 | [479, 238, 560, 526] |
| person | 0.832019 | [109, 238, 232, 534] |
| person | 0.347067 | [80, 354, 122, 518] |
| (bus 0.696932 — wrapper 过滤掉，不返回) | | |

- vendor 原始：`Run success,cost 20563 us`、`loop count = 1 , average run 26.810000 ms`（SDK 2.4.1b0 / driver 0.9.5）。
- HTTP：`elapsed_ms=385.24`（服务端处理）、`demo_run_ms=21.118`、`demo_avg_run_ms=28.38`、整次客户端往返 459.21 ms；
  后续 `deploy.ps1 -Action smoke` 复测：服务端 370.81 ms / 往返 433.52 ms，4 detections。
- 并发（2 个同时 `/detect`）：`200`（0.476s，4 框）+ `429 busy`（0.123s）。
- 错误探测（`A_yolo_errors.json`）：malformed JSON、missing image、invalid base64、threshold=7、
  非图片字节 → 全部 400 ok=false，错误串见文件。
- 服务进程（python3）：VmRSS≈40.2 MB / VmHWM≈41.2 MB，Threads 1（idle）。

### 3.2 B / GroundingDINO
- **移植**：D 只读 recv 的 19 个文件到本机 staging；推送到 B `/data/local/tmp/simfire_dino_20261223/`。
  `dino_package_manifest.sha256` 中 18 个未改文件在 B 的 sha256 与 D/本机 staging 完全一致
  （`B_dino_package_sha256.txt`）；只有 `dino_http_server.py` 是 B 适配版
  （sha256 `7bfaac0321a0a1004a8c1e5970b576b4696efd0721b7df1f6cfa1f3d7743dcc0`；D 原版 `6d86f5f1...73f8ca2`
  未动也未覆盖到 D）。`grounding_dino_infer/**`、`ros_env.sh`、`run_http.sh` 与 D/upstream 字节相同。
- **B preflight**（`B_dino_preflight.txt`，`dino_preflight.sh`）：Python **3.12.12**（`/sys_prod/robot/out/bin/python3`），
  `cv2 4.11.0`、`numpy 2.3.1`、`tcim_lite` 从 B 包内 `tcim_python/tcim_lite` 导入成功；
  `xh2a_drv` 绑定 `0000:01:00.0`，`/dev/xh2a_ctl0`、`/dev/xh2a_ipu0` 存在；`get_devices --num xh2` → `1`。
- **启动**：`sh /data/local/tmp/dr-models/dino/dino_start.sh` →
  `dino service ready pid=19121 port=8083`；`server.log`：`SIMFIRE_DINO_LOADING ...board_B`、
  `SIMFIRE_DINO_READY load_s=1.41`、`SIMFIRE_DINO_LISTEN http://127.0.0.1:8083`。
- **真实 `POST /detect`**：`frame_000.png`（640×360，simfire 合成帧），prompt `fire. flames. smoke. person.`，
  threshold 0.30 → `200`，5 detections（2 person / 1 smoke / 2 `fire flames`，含锥桶误报），`elapsed_ms=212.326`
  （首次）、client 往返 299.47 ms；**第二次** `elapsed_ms=203.869`、往返 277.31 ms，detections 完全一致。
  `timings.native_run_sync_ms=141.56`、`prepare_total_ms=46.34`、`image_decode_ms=52.92`、`finish_total_ms=17.30`。
  后续 `deploy.ps1 -Action smoke` 复测：`elapsed_ms=248.36`、往返 329.09 ms、5 detections。
- **忙/错误**（`B_dino_busy_frame_000.json`、`B_dino_errors.json`）：2 并发 → `200`（0.365s）+ `429 busy`（0.081s）；
  坏 JSON / 缺 prompt / 缺图 / 非法 threshold → 400 ok=false；非法图片字节 → 500 `ValueError: Cannot decode image`
  （引擎原异常，服务仍健康）。没有启用 flame-pixel-filter，阈值/prompt 没有被服务端硬编码。
- 进程：idle VmRSS≈58.9 MB，VmHWM≈367.2 MB（≈359 MiB），Threads 15（含 tcim/NPU 运行时线程）。
- 说明：单帧合成图只证明 B 上 engine/tcim/xh2 路径能加载和推理；不代表真实火场精度，不接入自动告警。

### 3.3 C / Qwen3-0.6B（CPU-only）
- `/health`：200，`context=4096`、`provider=qwen3-0.6b-q8-cpu`、`model=Qwen3-0.6B-Q8_0.gguf`。
- 短问题：`What is 2 + 2? Answer with one number.`（38 字符），`max_tokens=32`：

| 次数 | answer | HTTP | server elapsed_s | client elapsed_s | prompt_tokens | runs | prefill_ms | decode_ms | llama VmRSS/VmHWM | server RSS |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1（冷，含重读权重） | `2 + 2 = 4.` | 200 | 5.868 | 5.897 | 25 | 8 | 1273.23 | 709.83 | 1729.4 MB | 40.1 MB |
| 2 | `2 + 2 = 4.` | 200 | 5.855 | 5.880 | 25 | 8 | 1317.77 | 710.24 | 1729.6 MB | 40.1 MB |
| 后续 smoke | 可读短答 | 200 | 5.260 | 5.285 | 25 | 8 | — | — | 1729.7 MB | 40.1 MB |

  - `elapsed_s` 里 prefill+decode ≈1.98s，其余 ≈3.9s 是进程启动 + 加载 610 MiB 权重 + 4096 ctx 初始化；
    **两条实测都远超 v0.2 的 2.5s 预算**。保留 `DEFAULT_ADVISOR_TIMEOUT_MS=2500` 与规则兜底，不要抬超时。
  - llama-completion 子进程 max Threads=**3**（`/proc/<pid>/status`），VmRSS≈VmHWM≈1.7 GiB（峰值，含 4096 KV/计算缓冲）；
    HTTP server 自身 ≈40 MB。采样方法见 `smoke.py` 的 `QwenSampler`（0.08s 轮询 `/proc`，51 个样本）。
- **长 prompt（App 真实长度量级）**：`C_qwen_long_prompt_search.txt` 3495 字符（AiPrompts 风格的 system+user），
  `max_tokens=8` → `200 ok=true`，**prompt_tokens=1761**，`elapsed_s=119.176`（client 119.209），`runs=7`，
  `prefill_ms=112846.01`、`decode_ms=2255.17`，llama max VmRSS/VmHWM≈1755.6 MB。证明 `-c 4096` 能容纳这类
  完整 prompt（1761+输出 < 4096），但耗时 ~2 分钟级，2.5s 内完全不可用。输出被 max_tokens=8 截断为 JSON 开头，
  仅作容量/耗时验证，不是质量验收。
- **并发**：2 个同时 `/api/ask`（max_tokens=16）→ 一个 `200`（client 5.963s），另一个 `429 busy`（0.056s）。
- **错误**（`C_qwen_errors.json`）：malformed JSON、缺 question、空白 question、12001 字符 question → 400 ok=false。
- 旧 A `qwen_ui` 只读 recv 到本机 staging 作参考，A 的 18765 从未启动，A 的 qwen_ui 未改。

## 4. 文件清单

| 文件 | 用途 |
|---|---|
| `board/yolo_server.py` | A 的 YOLOv5s HTTP sidecar（stdlib，包装 vendor demo） |
| `board/yolo_start.sh` / `yolo_stop.sh` | A 的幂等启动 / 仅停自己 PID 的停止脚本 |
| `board/dino_http_server.py` | B 的 DINO HTTP sidecar（simfire wrapper 的 B 适配版） |
| `board/dino_start.sh` / `dino_stop.sh` | B 的幂等启动 / 仅停自己 PID 的停止脚本 |
| `board/dino_preflight.sh` | B 的只读环境探测（Python/tcim_lite/cv2/numpy/xh2a/get_devices） |
| `board/qwen_server.py` | C 的 Qwen HTTP sidecar（A qwen_server.py 适配版） |
| `board/qwen_start.sh` / `qwen_stop.sh` | C 的幂等启动 / 仅停自己 PID 的停止脚本 |
| `board/smoke.py` | 板端 smoke（health / yolo / dino / qwen / busy / errors；qwen 带 RSS 采样） |
| `dino_package_manifest.sha256` | B 上 `/data/local/tmp/simfire_dino_20261223` 19 个文件的期望 sha256 |
| `deploy.ps1` | PC 侧 push / start / stop / status / smoke / all |

板端落位：

- A：`/data/local/tmp/dr-models/yolo/{yolo_server.py,yolo_start.sh,yolo_stop.sh,server.pid,server.log,tmp/}`
- B：`/data/local/tmp/simfire_dino_20261223/{dino_http_server.py,run_http.sh,ros_env.sh,grounding_dino_infer/**}`
  （19 文件）；`/data/local/tmp/dr-models/dino/{server.pid,server.log,frame_000.png,dino_start.sh,dino_stop.sh,dino_preflight.sh}`
- C：`/data/local/tmp/dr-models/qwen/{qwen_server.py,qwen_start.sh,qwen_stop.sh,server.pid,server.log}`
- 三板的 smoke/证据：`/data/local/tmp/dr-models/smoke.py`、`/data/local/tmp/dr-models/evidence/{A,B,C}/**`
  （其中 4 个基础文件被随后的 `deploy.ps1 -Action smoke` 复测刷新过；worktree 证据是首次手动 smoke 的原样）。

`dino_http_server.py` 相对 simfire 原版的 diff（仅 B 适配）：
(1) 默认 `--board "B (XH2A NPU)"`，transport 为 `http_on_board_B_tcim_lite`；
(2) 成功加 `"ok": true`，错误响应加 `"ok": false`；
(3) `HTTPServer`→`ThreadingHTTPServer` + 非阻塞单飞锁（忙 429），`/health` 增加 `ok/board/busy/load_s/pid/port`；
(4) 请求校验更明确（缺 prompt/image、非法 threshold → 400）。
引擎/阈值/prompt/后处理/原始 detections 未改。

### DINO 包如何重新拿到（正常部署不需要 D 在线）

本次已做过一次只读 `hdc -t 10.77.0.14:8710 file recv /data/local/tmp/simfire_dino_20261223/<相对路径> <本机 staging>/<相对路径>`（19 个文件，逐文件 recv，未写 D、未在 D 执行 shell），本机 staging 保留在
`C:\Users\63558\AppData\Local\Temp\drone_model_services_staging\d_ro\simfire_dino_20261223`。
如 staging 丢了：可从 B 现有 `/data/local/tmp/simfire_dino_20261223` 只读取回（hash 见 manifest），
**不要**为常规部署再次触碰 D。`dino_http_server.py` 用本仓库 `board/` 的 B 适配版。
权重/tokenizer 始终用 B 原有 `/data/local/workspace/models/GroundingDINO-tiny-360p/`，不在包内。

## 5. 边界、限制与未验证项

- **服务是 hdc root 启动的临时 sidecar**：无开机自启/守护/自动重启；重启板子后需要重跑 `start`；
  PID 以板上 `server.pid` 为准。只绑定 `127.0.0.1`（无鉴权/TLS，板内 loopback）。
- 本次 smoke 由板端 Python 通过 `http://127.0.0.1:<port>` 发出，等价于 App 走本机回环；**尚未验证
  ArkTS/HAP 进程（非 root UID、SELinux）能否连上这些 loopback 端口**，由 App agent 用真机调用确认。
- **DINO 精度/真实场景未验证**：只用 1 张 simfire 合成帧；原始结果保留了安全锥的 fire 误报。
  不启用 flame-pixel-filter，不接入自动告警，不把 DINO 分数当 `smokeScore/flameScore` 标定概率。
- **YOLO 只有 COCO 80 类**（有 person，无 fire/smoke）；仅为 01 search 的视觉候选来源。
- **Qwen 不满足 2.5s**（短问 5.3–5.9s；完整 prompt 119s），且纯文本不认图、CPU-only 占 ~1.7 GiB 峰值。
  App 应保持规则兜底与 2.5s 超时，失败即 `rule_fallback`。
- 未测长稳/连续帧/并发压力/热/其他模型同时运行的资源争用；`/health` 的 busy 只是瞬时锁状态。
- 没有修改 main 仓库；本 worktree 只改 `scripts/models/**` 与本证据目录；`ohos-client/**`、`server/**`、
  `public/**` 未动。

## 6. 证据索引（`docs/evidence/2026-12-23-v030-model-services/`）

| 文件 | 内容 |
|---|---|
| `A_yolo_health.json` / `A_yolo_detect_bus.json` / `A_yolo_busy_bus.json` / `A_yolo_errors.json` | A 健康、bus.jpg 实测、2 并发、5 类错误探测 |
| `A_yolo_demo_bus_raw.log` / `A_yolo_demo_coord_bus_*.log` | vendor demo 原始 bus 输出 / 3 个重采样尺寸的像素坐标验证 |
| `A_yolo_status.txt` | A 进程/端口/内存/日志快照 |
| `B_dino_health.json` / `B_dino_detect_frame_000.json` / `..._run2.json` / `B_dino_busy_frame_000.json` / `B_dino_errors.json` | B 健康、2 次真实 detect、2 并发、5 类错误探测 |
| `B_dino_preflight.txt` / `B_dino_package_sha256.txt` / `B_dino_server.log` / `B_dino_status.txt` | B 环境探测、整包 hash、启动日志（load_s=1.41）、进程快照 |
| `C_qwen_health.json` / `C_qwen_ask_001.json` / `C_qwen_ask_002.json` / `C_qwen_busy_ask.json` / `C_qwen_errors.json` | C 健康、2 次短问（含 RSS 采样）、并发、4 类错误探测 |
| `C_qwen_ask_long_prompt.json` / `C_qwen_long_prompt_search.txt` | 3495 字符 / 1761 token 长 prompt 的容量与耗时实测 |
| `C_qwen_server.log` / `C_qwen_status.txt` | C 启动/ASK/DONE 日志、进程快照 |
| `README.md` | 证据摘要与实测结论（与本节一致，更紧凑） |
