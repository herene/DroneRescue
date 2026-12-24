# DroneRescue v0.3.0 预构建包

- `DroneRescue-v0.3.0-signed.hap`：1280×800 横屏端侧应用，`versionName=0.3.0`、`versionCode=1000002`。
- 签名：本地 OpenHarmony SDK test CA（不是正式发布证书）。
- 安装（hdc 目标在 USB/网络可达时）：`hdc install -r dist\DroneRescue-v0.3.0-signed.hap`。
- 该 HAP 已含 A/B/C 模型只读接入、五角色媒体与预存遥测展示；模型 sidecar、启动脚本见 `scripts/models/`，用法见整体工作文档。
