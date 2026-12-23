#!/system/bin/sh
# Stop ONLY the DroneRescue YOLO sidecar recorded in its own pid file.
# Refuses to signal a pid whose /proc/<pid>/cmdline is not yolo_server.py.
BASE=/data/local/tmp/dr-models/yolo
PIDFILE="$BASE/server.pid"
PY=/sys_prod/robot/out/bin/python3

if [ ! -f "$PIDFILE" ]; then
  echo "yolo service: no pid file; nothing to stop"
  exit 0
fi
pid=$(cat "$PIDFILE" 2>/dev/null)
if [ -z "$pid" ] || ! kill -0 "$pid" 2>/dev/null; then
  echo "yolo service: not running (stale pid=${pid:-none})"
  rm -f "$PIDFILE"
  exit 0
fi
if "$PY" -c "import sys;d=open('/proc/%s/cmdline'%sys.argv[1],'rb').read();sys.exit(0 if sys.argv[2].encode() in d else 1)" "$pid" yolo_server.py; then
  kill "$pid" 2>/dev/null || true
  rm -f "$PIDFILE"
  echo "yolo service: stopped pid=$pid"
else
  echo "yolo service: refusing to kill pid=$pid (cmdline is not yolo_server.py)" >&2
  exit 1
fi
