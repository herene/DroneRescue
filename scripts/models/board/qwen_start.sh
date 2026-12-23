#!/system/bin/sh
# DroneRescue v0.3.0 model service: Qwen3-0.6B sidecar on board C (transport).
# Idempotent: does not start a second copy when server.pid is alive.
BASE=/data/local/tmp/dr-models/qwen
PY=/sys_prod/robot/out/bin/python3
SERVER="$BASE/qwen_server.py"
PIDFILE="$BASE/server.pid"
LOG="$BASE/server.log"
PORT=19092

if [ -f "$PIDFILE" ]; then
  old=$(cat "$PIDFILE" 2>/dev/null)
  if [ -n "$old" ] && kill -0 "$old" 2>/dev/null; then
    echo "qwen service already running pid=$old port=$PORT"
    exit 0
  fi
  rm -f "$PIDFILE"
fi

if netstat -lntp 2>/dev/null | grep -qE "127\.0\.0\.1:${PORT}[[:space:]]"; then
  echo "port $PORT is already in use; refusing to start a second qwen service" >&2
  exit 1
fi

cd "$BASE" || exit 1
setsid "$PY" -u "$SERVER" >> "$LOG" 2>&1 < /dev/null &
pid=$!
echo "$pid" > "$PIDFILE"

i=0
while [ "$i" -lt 30 ]; do
  if ! kill -0 "$pid" 2>/dev/null; then
    echo "qwen service exited during startup (pid=$pid); see $LOG" >&2
    tail -n 20 "$LOG" 2>/dev/null
    rm -f "$PIDFILE"
    exit 1
  fi
  if netstat -lntp 2>/dev/null | grep -qE "127\.0\.0\.1:${PORT}[[:space:]]"; then
    echo "qwen service ready pid=$pid port=$PORT"
    exit 0
  fi
  sleep 1
  i=$((i+1))
done

echo "qwen service did not listen on $PORT within 30s (pid=$pid)" >&2
tail -n 20 "$LOG" 2>/dev/null
exit 1
