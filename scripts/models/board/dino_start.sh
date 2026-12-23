#!/system/bin/sh
# DroneRescue v0.3.0 model service: GroundingDINO sidecar on board B (scout).
# Package root is /data/local/tmp/simfire_dino_20261223 (same layout as the
# verified D package); this script only supplies the dr-models pid/log wrapper.
# Idempotent: does not start a second copy when server.pid is alive.
BASE=/data/local/tmp/dr-models/dino
ROOT=/data/local/tmp/simfire_dino_20261223
PIDFILE="$BASE/server.pid"
LOG="$BASE/server.log"
PORT=8083

if [ -f "$PIDFILE" ]; then
  old=$(cat "$PIDFILE" 2>/dev/null)
  if [ -n "$old" ] && kill -0 "$old" 2>/dev/null; then
    echo "dino service already running pid=$old port=$PORT"
    exit 0
  fi
  rm -f "$PIDFILE"
fi

# Same preconditions as the upstream run_ros.sh ensure_npu (read-only checks).
if [ ! -c /dev/xh2a_ctl0 ] || [ ! -c /dev/xh2a_ipu0 ]; then
  echo "dino service: missing /dev/xh2a_ctl0 or /dev/xh2a_ipu0" >&2
  exit 1
fi

if netstat -lntp 2>/dev/null | grep -qE "127\.0\.0\.1:${PORT}[[:space:]]"; then
  echo "port $PORT is already in use; refusing to start a second dino service" >&2
  exit 1
fi

mkdir -p "$BASE"
setsid sh "$ROOT/run_http.sh" >> "$LOG" 2>&1 < /dev/null &
pid=$!
echo "$pid" > "$PIDFILE"

# The model load took ~1.5 s on D; allow generous time on B.
i=0
while [ "$i" -lt 60 ]; do
  if ! kill -0 "$pid" 2>/dev/null; then
    echo "dino service exited during startup (pid=$pid); see $LOG" >&2
    tail -n 30 "$LOG" 2>/dev/null
    rm -f "$PIDFILE"
    exit 1
  fi
  if netstat -lntp 2>/dev/null | grep -qE "127\.0\.0\.1:${PORT}[[:space:]]"; then
    echo "dino service ready pid=$pid port=$PORT"
    exit 0
  fi
  sleep 1
  i=$((i+1))
done

echo "dino service did not listen on $PORT within 60s (pid=$pid)" >&2
tail -n 30 "$LOG" 2>/dev/null
exit 1
