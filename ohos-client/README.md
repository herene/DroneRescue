# OpenHarmony 客户端（M3 通信底座 + M4 竖屏应用）

`v0.1.0` 基线已经包含完整可运行的 OpenHarmony 工程，不再是空占位工程。

## 目录

- `entry/src/main/ets/common/`：协议、节点预设、`ConfigStore`（M3/M4 共享）
- `entry/src/main/ets/service/RescueSocket.ets`、`DistributedRelay.ets`：WebSocket 重连、DMS 发现/绑定/Want（M3）
- `entry/src/main/ets/model/`、`service/TaskSimulator.ets`、`entryability/`、`pages/`：任务模拟/状态/UI（M4）
- `AppScope/`、`entry/src/main/module.json5`、资源、`build-profile.json5`、`hvigor/`：工程配置与权限
- `local.properties.example`：本机 SDK 路径模板；**`local.properties` 被 `.gitignore` 忽略，不进仓库**

## 构建前准备

1. 安装 DevEco Studio 和 OpenHarmony API 23 SDK（本机基线：OpenHarmony 6.1.0.32 / API23，hvigor 6.26.22）。
2. 复制 `local.properties.example` 为 `local.properties`，将 `sdk.dir` 改成自己的 SDK 根目录。
3. 若用命令行构建（按本机 DevEco 安装位置替换）：

```powershell
$env:NODE_HOME='D:\Huawei\DevEco Studio\tools\node'
$env:JAVA_HOME='D:\Huawei\DevEco Studio\jbr'
$env:PATH="$env:NODE_HOME;D:\Huawei\DevEco Studio\tools\hvigor\bin;D:\Huawei\DevEco Studio\jbr\bin;$env:PATH"
cd .
& 'D:\Huawei\DevEco Studio\tools\hvigor\bin\hvigorw.bat' --mode module -p product=default -p module=entry@default -p buildMode=debug assembleHap --no-daemon
```

基线约定：`compileSdkVersion/targetSdkVersion = 23`、`compatibleSdkVersion = 13`、`runtimeOS = OpenHarmony`。未签名的产物位于 `entry/build/default/outputs/default/entry-default-unsigned.hap`（被 `.gitignore` 忽略）。

## 签名与预构建 HAP

- 当前分发 ZIP 的 `dist/DroneRescue-v0.1.0-minimal-demo/entry-default-signed.hap` 是 **OpenHarmony SDK 本地测试 CA 签名**，可安装到已验证的五块板；不是正式发布证书。
- 签名证书/私钥、`*.p12`、`*.p7b`、`*.cer`、`*.pem` 等不纳入 Git，也不在分发 ZIP 的源码目录里。要重新构建/正式发布，请用自己/团队的签名材料重新签，按 `docs/M5-交付与验证报告.md` 记录哈希并更新 `docs/evidence/`。
- 应用默认包名 `com.ache.aeromesh`；板端“指挥中心地址”要填 **`10.77.0.10:8080`**（host:port），不是裸 IP。

## 验证边界

M4 角色条已改为横向 `Scroll()`，800×1280 下可滑动选择 `drone_04`/`drone_05`；板 A→RoboPi-03 的 DMS 绑定/救援卡实收已验证。AI 在线外呼、单板断网/manual 全流程、30 分钟防熄屏完整窗口等仍未完成，详见 [../docs/M5-交付与验证报告.md](../docs/M5-交付与验证报告.md)。
