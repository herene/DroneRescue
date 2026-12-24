# GroundingDINO-tiny 服务（V4 复用）

本目录保存 V4 使用的 GroundingDINO HTTP 服务代码副本；正式运行时服务仍位于开发板：

`/data/local/tmp/simfire_dino_20261223`

启动方式（板端）：

```sh
cd /data/local/tmp/simfire_dino_20261223
sh run_http.sh
```

服务监听 `127.0.0.1:8083`，入口 `POST /detect`，请求 JSON：

```json
{"image_base64": "...", "prompt": "person", "threshold": 0.35}
```

模型：`/data/local/workspace/models/GroundingDINO-tiny-360p/model.hmm`（272 MB，HMM / xh2 NPU）。
V4 只调用该服务，没有修改服务代码、模型或 tokenizer；具体输入/阈值固定为 prompt=`person`、threshold=`0.35`。
