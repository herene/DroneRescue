# v0.3.0 视觉模型持续识别修复（2026-12-23 19:10–19:15）

## 1. 截图里 B 板 DINO “连接失败”的原因

不是 DINO 模型/标签/阈值错误，也不是 HAP 的 INTERNET 权限问题。**所有板在约 18:50 重启过，模型 sidecar 是 hdc root 手工启动的临时进程，没有开机自启/守护，所以重启后进程没了。**

19:10 左右现场只读检查（B=10.77.0.12:8710）：

- `/proc/uptime` = 1278.42 s → 约 18:49 重启；
- `curl http://127.0.0.1:8083/health` → `Failed to connect to port 8083 after 0 ms: Could not connect to server`；
- `ps -ef | grep -E 'dino|grounding'` 没有 DINO 进程；`/proc/net/tcp` 无 8083 监听；
- `/data/local/tmp/dr-models/dino/server.pid` 还是 17:30 的旧 PID，`server.log` 最后一条 18:28；
- App 本身仍 online（`/api/health` 中 `drone_02` online），所以 UI 发出的本地 HTTP 得到 connection refused，显示“视觉服务连接失败：Failed to connect to the server”。

同时 A 的 YOLO sidecar、E（05，本就不该有模型）不需要/没有；A/B 服务均已在重启后丢失，非单板故障。

**已恢复**：在 A/B 运行各自幂等 `start.sh`：

- A YOLO `yolo_start.sh` → pid **3984**，`127.0.0.1:19091/health` 200；
- B DINO `dino_start.sh` → pid **3543**，`127.0.0.1:8083/health` 200，load_s≈3.33；
- D 未触碰；C 本轮仍不在 hdc 目标；E 上线但没有模型（05 无模型）。

## 2. “不能一直调用模型识别吗？”——已改为自动轮询

原实现只有 **页面上的“用演示帧执行…自检”按钮**，每点一次只调用一次；app 启动/角色切换/服务恢复都不会自动发视觉请求。因此服务重启后页面会停在红色失败，必须再点一次。

本次在 `ohos-client/entry/src/main/ets/pages/Index.ets` 增加：

- **01/02 视觉角色默认每 4 秒自动轮询一次**：仅 `search` 走 A YOLO、`scout` 走 B DINO；`isVisionApplicableRole` 之外的 03/04/05 不调用视觉。
- 自动轮询按顺序轮换 `demo_feed/frame_000.jpg … frame_011.jpg`（12 帧循环，`nextDemoFramePath()`），不是只重复 frame_000。
- **单飞**：若上一帧仍在 loading（或手动请求 busy），本次 tick 跳过，不并发撞 429。
- 页面 `aboutToAppear` / `onPageShow` 启动，`onPageHide` / `aboutToDisappear` 停止；与时钟同类生命周期。
- UI 增加 **“持续识别 ON · 每 4s / OFF · 点击开启”** 切换；默认 ON。手动按钮保留。
- 自动/手动结果仍只写 `st.visionObservation`；**不写 `person_found`/`fire_detected`/`task_result`，不改变规则/告警/任务状态机**。
- 服务若中途没起，自动 loop 会继续每 4s 尝试；sidecar 恢复后无需再点按钮，下一次 tick 会回到 ready。

未做的：sidecar 仍**没有开机自启**（A/B 在重启后需要运行 `scripts/models` 的 start 脚本，或另加 PC/init 看门狗）；本修复只解决“App 自动持续调用 + 失败后自动重试”，不解决“板子重启后 Python 进程不存在”。

## 3. 构建/签名/部署

- API23 `assembleHap`：**BUILD SUCCESSFUL**（18 s 669 ms，0 error）；日志 `hvigor-build-autovision.log`。
- 新签名 HAP：**2,061,667 B**，SHA-256 **`6fac1b883c06a14ab7d9d7debb2c931a1cd8dd8a8962315a50edf3d5955163f8`**（本地测试 CA，不是正式证书）；`verify-app success`。
- 用 `hdc install -r` 安装到 **A、B** 并 `aa start`；两者仍为 `versionName 0.3.0 / versionCode 1000002`。未触碰 D；C 不在本轮 hdc；E 没有模型，无需此改动。

## 4. 真机结果

- **B**：安装新 HAP 启动后只点击到“系统状态”标签，**没有点自检按钮**；约 7 s 后截图显示 `自检完成`，`候选 5 · raw 5 · rejected 0 · 耗时 200 ms · 640×360`，`持续识别 ON · 每 4s`；DINO server.log 连续出现多条 `POST /detect 200`。
  - 截图：`B-dino-auto-1280x800.jpeg`；日志尾：`B-dino-server-log-tail.txt`。
- **A**：同样只切标签，未点按钮；截图显示 `持续识别 ON · 每 4s`，`候选 0 · raw 0 · 耗时 387 ms`（那一帧 YOLO 未检出人；后续帧有 1 person，属演示帧波动）。YOLO server.log 连续 `POST /detect 200`，耗时约 355–402 ms。
  - 截图：`A-yolo-auto-1280x800.jpeg`；日志尾：`A-yolo-server-log-tail.txt`。
- 结论：**持续识别已在 A/B 真机跑通**；当前还只是 4 秒一次、12 帧合成演示输入的只读轮询，不是真实相机/实时 fps，也不产生自动告警。

## 5. 限制

- B 截图里的失败是重启后 sidecar 不在；重启板后如需恢复模型，仍要先在对应板运行 start 脚本（目前 A/B 已被我重新拉起，C 的 Qwen 服务此前已用 start 恢复过一次但 C 仍离线）。
- 自动 loop 在 App 可见时（page show）才运行，切后台会停止；它不会创建后台服务。
- 该改动不改变 v0.3.0 已记录的任何板端/网络问题：C/E 只是用户排查中的状态，D 未触碰；HAP 新哈希需要更新到后续 ZIP。
