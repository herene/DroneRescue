#!/bin/sh
set -u
cd /data/local/tmp/llama_model || exit 1
nohup /sys_prod/robot/out/bin/llama-server \
  -m Qwen3-0.6B-Q8_0.gguf \
  --host 127.0.0.1 \
  --port 19092 \
  -c 2048 \
  -t 4 \
  -ngl 0 \
  --jinja \
  --chat-template-file /data/local/tmp/v4_fire/qwen3_no_think.jinja \
  -a qwen3-nothink \
  --log-file /data/local/tmp/v4_fire/qwen3_nothink.log \
  > /data/local/tmp/v4_fire/qwen3_nothink.stdout 2>&1 &
echo $! > /data/local/tmp/v4_fire/qwen3_nothink.pid
