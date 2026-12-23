#!/system/bin/sh
# DroneRescue v0.3.0 model service: YOLOv5s RKNN sidecar on board A.
# Idempotent: if the pid in server.pid is alive, it does not start a second copy.
# Does not kill anything except its own process on 'stop' (see yolo_stop.sh).
BASE=/data/local/tmp/dr-models/yolo
PY=/sys_prod/robot/out/bin/python3
SERVER="$BASE/yolo_server.py"
PIDFILE="$BASE/server.pid"
LOG="$BASE/server.log"
PORT=19091

if [ -f "$PIDFILE" ]; then
  old=$(cat "$PIDFILE" 2>/dev/null)
  if [ -n "$old" ] && kill -0 "$old" 2>/dev/null; then
    echo "yolo service already running pid=$old port=$PORT"
    exit 0
  fi
  rm -f "$PIDFILE"
fi

if netstat -lntp 2>/dev/null | grep -qE "127\.0\.0\.1:${PORT}[[:space:]]"; then
  echo "port $PORT is already in use; refusing to start a second yolo service" >&2
  exit 1
fi

mkdir -p "$BASE/tmp"
cd "$BASE" || exit 1
setsid "$PY" -u "$SERVER" >> "$LOG" 2>&1 < /dev/null &
pid=$!
echo "$pid" > "$PIDFILE"

i=0
while [ "$i" -lt 30 ]; do
  if ! kill -0 "$pid" 2>/dev/null; then
    echo "yolo service exited during startup (pid=$pid); see $LOG" >&2
    tail -n 20 "$LOG" 2>/dev/null
    rm -f "$PIDFILE"
    exit 1
  fi
  if netstat -lntp 2>/dev/null | grep -qE "127\.0\.0\.1:${PORT}[[:space:]]"; then
    echo "yolo service ready pid=$pid port=$PORT"
    exit 0
  fi
  sleep 1
  i=$((i+1))
done

echo "yolo service did not listen on $PORT within 30s (pid=$pid)" >&2
tail -n 20 "$LOG" 2>/dev/null
exit 1
