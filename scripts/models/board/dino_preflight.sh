#!/system/bin/sh
# Read-only environment probe for the GroundingDINO deployment on board B.
# Sources the ported package environment, then checks Python 3.12, tcim_lite /
# cv2 / numpy imports, xh2a driver binding + device nodes, and get_devices.
ROOT=/data/local/tmp/simfire_dino_20261223
SVC="$ROOT/grounding_dino_infer"
echo "== date =="
date
echo "== kernel =="
uname -a
echo "== python =="
cd "$SVC" || exit 1
. ./dino_env.sh
which python3
python3 --version
echo "== xh2a pci driver =="
for l in /sys/bus/pci/devices/*/driver/module; do echo "$l -> $(readlink -f "$l")"; done
ls -l /dev/xh2a_ctl0 /dev/xh2a_ipu0 2>&1
echo "== get_devices --num xh2 =="
/data/local/houmo/bin/get_devices --num xh2 2>&1
echo "== imports (via ported tcim_python) =="
python3 - <<'PY'
import sys
sys.path.insert(0, 'tcim_python')
import tcim_lite
import cv2
import numpy
print('import_ok tcim_lite=%s' % tcim_lite.__file__)
print('cv2=%s numpy=%s' % (cv2.__version__, numpy.__version__))
PY
echo "IMPORTS_RC=$?"
echo "== existing model/tokenizer on B (same paths as simfire) =="
ls -l /data/local/workspace/models/GroundingDINO-tiny-360p/model.hmm /data/local/workspace/models/GroundingDINO-tiny-360p/tokenizer/tokenizer.json
echo "PREFLIGHT_DONE"
