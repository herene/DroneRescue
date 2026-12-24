#!/bin/sh
set -u
if [ -f /data/local/tmp/v4_fire/edge_gateway.pid ]; then
  kill "$(cat /data/local/tmp/v4_fire/edge_gateway.pid)" 2>/dev/null || true
  rm -f /data/local/tmp/v4_fire/edge_gateway.pid
fi
