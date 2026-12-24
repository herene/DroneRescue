#!/system/bin/sh
set -e
app_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
# The image provides the driver. Built-in drivers need not appear in /proc/modules.
ensure_npu() {
    for link in /sys/bus/pci/devices/*/driver/module; do
        if [ -L "$link" ] && [ -d "$link" ] && [ "$(readlink -f "$link")" = /sys/module/xh2a_drv ]; then
            if [ -c /dev/xh2a_ctl0 ] && [ -c /dev/xh2a_ipu0 ]; then
                return 0
            fi
            echo 'xh2a_drv 已绑定，但缺少 NPU 设备节点 xh2a_ctl0 或 xh2a_ipu0' >&2
            return 1
        fi
    done
    echo '未确认 xh2a_drv 已绑定 PCI 设备，请检查镜像和板端 NPU' >&2
    return 1
}
ensure_npu || exit 1
cd "$app_dir"
. ./dino_env.sh
set -u
model=/data/local/workspace/models/GroundingDINO-tiny-360p
exec python3 -u "$app_dir/ros_service.py" --model "$model/model.hmm" --tokenizer "$model/tokenizer" "$@"
