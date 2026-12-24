# 从板端 DINO 程序目录加载到当前 shell。
. "$PWD/../ros_env.sh"
export FASTRTPS_DEFAULT_PROFILES_FILE="$PWD/dds.xml"
export ROS_LOCALHOST_ONLY=0 RMW_IMPLEMENTATION=rmw_fastrtps_cpp
export LD_LIBRARY_PATH="$PWD/lib:/data/local/houmo/lib:/data/local/houmo-sdk/lib:$LD_LIBRARY_PATH"
export PYTHONDONTWRITEBYTECODE=1
