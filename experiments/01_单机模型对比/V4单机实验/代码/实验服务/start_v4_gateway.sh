#!/bin/sh
set -u
cd /data/local/tmp/v4_fire || exit 1
nohup python3 -u v4_edge_gateway.py > edge_gateway.stdout 2>&1 &
echo $! > edge_gateway.pid
