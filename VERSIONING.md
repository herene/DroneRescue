# DroneRescue 版本管理与协作规范

> 建立时间：2026-12-23（Asia/Shanghai）
> 当前发布标签：**`v0.3.0`**（端侧模型接入 + M2 V4 3D 动态态势 + M4 横屏 Pad）；上一版本 **`v0.2.0`**（终端智能辅助与固定翼扩展）与 **`v0.1.0`**（最小可运行 demo）保留为历史标签
> 适用范围：本仓库 `DroneRescue/` 的全部模块、文档、脚本和分发压缩包。

## 1. 当前基线是什么

`v0.3.0` 是当前版本（2026-12-23/24）：在 v0.2.0 上接入 A/B/C 三台端侧模型 sidecar、合并 M2 V5 全屏 3D 航线专注大屏、将 M4 改为按 `无人机控制台.png` 重做的 1280×800 控制台 UI，并替换搜救人/火情 1080p 显示视频与 640×360 模型采样帧。2026-12-23 19:31 的上一版 UI 构建已在五板（5/5 online）跑过一轮真实闭环并录屏（`m_1798025525291`，trigger→报告约 16.1s）；**2026-12-24 00:05 的 V5+控制台/新视频本地构建（HAP 15,623,971 B）尚未部署**，因五板已送修。视频/证据：[docs/assets/DroneRescue-v0.3.0-five-board-demo-20261223.mp4](./docs/assets/DroneRescue-v0.3.0-five-board-demo-20261223.mp4)（上一版 UI）、`docs/evidence/2026-12-24-v030-console-v5/`（最新本地构建）、`docs/evidence/2026-12-23-v030-video/`。Qwen 2500ms 超时→规则兜底、sidecar 无开机自启等限制仍在。详见 [M5-v0.3.0 集成与部署报告](./docs/M5-v0.3.0-集成与部署报告.md)。

`v0.2.0`（2026-12-23）是此前**可运行、可交付、已签名并部署到五块真机的发布基线**；`v0.1.0` 是它的最小 demo 前身，二者都保留为不可变标签。`v0.2.0` 在 v0.1.0 的全部模块基础上增加了：

- 01–03 终端侧 AI 旁路研判接口、规则兜底、策略护栏与只读顾问面板（`ohos-client/.../model/ai/`，默认规则兜底、非真实模型推理）；
- 04/05 固定翼仿真运动与机体能力展示（`model/airframe/`，界面显示“盘旋值守/巡航汇总”）；
- 候选独立验收证据（`docs/verification/v0.2.0/`）以及 M5 真机集成证据（`docs/evidence/2026-12-23-v020-integration/`）。

`v0.1.0` 既有全部内容仍保留，包括：

- **M1** `server/`：PC 指挥中心后端（注册/心跳/调度/报告/复位/离线规则引擎）；
- **M2** `public/`：PC 指挥大屏（地图、五机状态、任务日志、报告、重置）；
- **M3** `ohos-client` 通信底座（WebSocket、ConfigStore、DeviceManager 发现/绑定/Want）；
- **M4** `ohos-client` 竖屏应用（角色配置、任务模拟器、UI、状态面板）；
- **M5** `scripts/`、`docs/`、版本/发布脚本与测试：防火墙、五板部署、真实后端 E2E、校验、证据、真实录屏。

基线在五块真机上实测过：**5/5 online**、连续两轮真实任务 + reset；v0.1.0 还实测过 Want 直推实收。v0.2.0 的实测范围以 [docs/M5-v0.2.0-集成与部署报告.md](./docs/M5-v0.2.0-集成与部署报告.md)、`CHANGELOG.md` 为准，不要把“未测”当成“通过”。

> 注意：仓库级版本以根目录 `VERSION` 和 Git 标签为准；当前 `VERSION` = `0.3.0`、tag `v0.3.0` 指向 `main` 的发布提交。`server/package.json` 的 `2.0.0` 是 M1 组件自己的版本号，不是仓库版本；两者不要混淆。

## 2. Git 分支持久约定

| 分支 / 标签 | 用途 | 谁维护 |
|---|---|---|
| `main` | **稳定基线**，每个 `vX.Y.Z` 标签都指向可运行的 main 提交 | M5/集成负责人 |
| `develop` | **集成开发线**，各模块验收后的改动汇入这里，准备下一个版本 | M5/集成负责人 |
| `feature/m1-server` | M1 PC 后端优化（调度、协议、AI、报告等） | 成员 1 / M1 |
| `feature/m2-dashboard` | M2 指挥大屏优化（地图、图表、交互、报告展示等） | 成员 2 / M2 |
| `feature/m3-distributed` | M3 OpenHarmony 通信底座/分布式能力 | 成员 3 / M3 |
| `feature/m4-ohos-app` | M4 OpenHarmony 竖屏应用/交互 | 成员 4 / M4 |
| `feature/m5-integration-qa` | M5 运维/部署/集成/验收/文档/发布 | 成员 5 / M5 |
| `v0.3.0` | 当前版本（端侧模型/ M2 V5 全屏 3D 航线专注 / M4 控制台 UI / 新视频；旧 UI 五板闭环已录，新 UI 本地构建未装机）的标签 | 仅集成负责人打标签 |
| `v0.2.0` | 上一发布基线（终端智能辅助与固定翼扩展，已真机部署）的不可变标签 | 仅集成负责人打标签 |
| `v0.1.0` | 上一版最小可运行 demo 的不可变标签 | 仅集成负责人打标签 |

> 发布 `v0.2.0` 后，`main`、`develop` 与五个 `feature/m*` 分支都同步到这个新基线，**各成员的差异从自己的下一次提交开始**；`feature/v0.2.0-terminal-ai-advisor` 保留为 v0.2.0 的历史功能分支。不要删除或强制移动已发布的标签；修旧版本请从对应 tag 切 `hotfix/*` 分支，再用新版本号发布。

## 3. 模块主责边界（减少互相踩文件）

> 下表是**主责/默认 Review** 建议，不是禁止跨模块改动；跨模块修改请在提交说明与群内说明，由 M5 集成时复核。一个文件尽量只由一个主责做常规修改。

| 模块 | 主责分支 | 主要目录 / 文件 |
|---|---|---|
| M1 | `feature/m1-server` | `server/**`（除 `node_modules`），`server/tests/**`，`server/package*.json` |
| M2 | `feature/m2-dashboard` | `public/**` |
| M3 | `feature/m3-distributed` | `ohos-client/entry/src/main/ets/common/Protocol.ets`、`NodeConfig.ets`、`ConfigStore.ets`；`service/RescueSocket.ets`、`service/DistributedRelay.ets`；M3 通信/分布式探针文档 |
| M4 | `feature/m4-ohos-app` | `ohos-client/entry/src/main/ets/model/**`、`service/TaskSimulator.ets`、`entryability/**`、`pages/**`、应用资源/权限/模块配置；不含 M3 的 common/service 通信文件 |
| M5 | `feature/m5-integration-qa` | `scripts/**`、`docs/**`、根目录 `README.md` / `VERSIONING.md` / `CHANGELOG.md` / `VERSION`、发布脚本与证据、`dist/`（不进 Git） |

**共享契约**（改前先说，改后通知相关模块）：

- `docs/protocol.md` 与 `server/protocol.js`、`ohos-client/.../common/Protocol.ets` 是同一协议的映射；改字段/消息类型必须同步三处，并让 M1/M2/M3/M4/M5 对齐。
- `docs/test-checklist.md`、`docs/board-inventory.md`、`docs/M5-交付与验证报告.md` 属 M5 归档，成员新增/修改证据请放到新的 `docs/evidence/` 子目录并在提交中说明，不覆盖旧证据。
- 签名材料、本机 SDK 路径、`.env`/API Key **只在本地**，不要提交；不要在聊天/截图/日志中暴露真实 Key。

## 4. 版本号规则（SemVer）

根目录 `VERSION` 写 `主版本.次版本.修订`（当前 `0.2.0`），Git tag 为 `v0.2.0`。

- **PATCH**：向后兼容的 bug 修复、文档/测试/UI 小修（例 `0.1.1`）。
- **MINOR**：向后兼容地增加功能/字段/页面/新测试（例 `0.2.0`）。
- **MAJOR**：协议、配置格式、部署方式或整体架构不兼容（1.0.0 前也建议谨慎；`0.x` 内不兼容改动须在 CHANGELOG 醒目标注）。
- 预发布可用 `v0.2.0-rc.1` 标签，但 `VERSION` 文件仍写 `0.2.0`，不要把 RC 当稳定版分发。
- 每个发布必须同时更新 `CHANGELOG.md` 对应条目、`VERSION`、annotated tag，并附验收/证据摘要。

## 5. 日常协作流程

### 5.1 成员开始工作

```powershell
# 解压分发 ZIP 后进入工程根目录（含 .git）
git status
git branch -a
git tag --list
git switch feature/m1-server   # 按自己的角色改：m1-server / m2-dashboard / m3-distributed / m4-ohos-app / m5-integration-qa
```

- 如果从已有 `develop` 更新，先 `git fetch`（有远端时）并 `git rebase origin/develop` 或 `git merge origin/develop`，保持自己的分支基于最新集成线。
- **不认识的其他模块文件不要顺手改**；需要协议变化先通知 M1/M3/M2/M4/M5。

### 5.2 提交

建议小步提交，提交信息带模块：

```text
feat(m2): add mission timeline filter
fix(m4): keep role chip scroll position after reconnect
feat(m1): expose workload endpoint
docs(m5): archive week 2 verification evidence
test(m3): cover reconnection after auth timeout
```

### 5.3 验收与合并

1. 成员只在自己的 `feature/m*` 分支提交，提供改动说明、自测命令/结果、影响范围。
2. M5（或当期集成负责人）把 `feature/m*` 合并到 `develop`，解决冲突，跑基线测试：
   - `cd server; npm ci; npm test`（M1 自测）；
   - 涉及协议/部署时：真实后端 E2E + 真机 snapshot/流程；
   - `python scripts/tests/m5/validate_delivery.py`（静态/证据一致性，注意它面向基线证据，不代表新功能真机通过）。
3. 集成通过后，M5 把 `develop` 合并到 `main`，按第 4 节升版、写 CHANGELOG、打新 tag `vX.Y.Z`。
4. 需要回滚到上一版基线：`git switch main; git reset --hard v0.1.0` 仅作本地恢复；已发布 tag 不回写；`v0.2.0` 仍保留。

> 没有远端仓库时：成员可以保留 `.git` 本地分支，用 `git format-patch`、`git bundle` 或直接给对方 ZIP/补丁包；有远端（GitHub/GitLab/内网 Git）时推送各自分支并发 PR/MR。不得在未协调时 force-push `main`/`develop` 或移动 tag。

## 6. 发布与打包

### 6.1 发布前检查

- [ ] 仓库 `git status` 干净；确认没有把 `node_modules/`、`ohos-client/entry/build/`、`ohos-client/.hvigor/`、`local.properties`、`*.p12`、`*.pem`、`*.key`、`.env` 提交进 Git（`.gitignore` 已覆盖；用 `git ls-files` 复核）。
- [ ] `VERSION` 和 `CHANGELOG.md` 已更新；验收说明/M5 报告/证据目录已更新；无证据的项不能写成已通过。
- [ ] HAP 已构建/验签；当前基线由本机测试 CA 签名，如需正式发布证书需替换并重新验签。
- [ ] 目标机 `node`（>=18）运行正常；`server/package-lock.json` 可用 `npm ci` 重装。

### 6.2 生成分发 ZIP

```powershell
python scripts/package_release.py --label terminal-ai
# 输出到仓库同级 ../releases/DroneRescue-v<VERSION>-<label>.zip（同时写 .sha256）
# 当前 v0.2.0 为 DroneRescue-v0.2.0-terminal-ai.zip；后续版本按标签自定 label
# 可选：python scripts/package_release.py --output-dir F:\some\where
```

脚本做的事：

- 确认 `main` 干净、tag `v<VERSION>` 指向 `HEAD`；
- 从本仓库克隆一个**干净工作树**，把 `develop` 与五个 `feature/m*` 分支都做成可切换的本地分支（删除指向本机的 `origin`）；
- 仅纳入 Git 跟踪的文件（自动排除 `node_modules`、build、`.hvigor`、`local.properties`、签名材料等）；
- 在 ZIP 的顶层目录内附加 `dist/DroneRescue-v${VERSION}-${label}/`：`entry-default-signed.hap`、`SHA256SUMS.txt`、`BUILD_INFO.txt`（该目录被 `.gitignore` 忽略，不污染 `git status`）；
- 生成同名 `.sha256` 校验文件，并校验 ZIP 内不含依赖/构建/本地密钥文件。

### 6.3 分发 ZIP 里是什么

```text
DroneRescue-v0.2.0-terminal-ai/
├─ .git/                              # 完整提交历史、main/develop、feature/m1..m5、tag v0.2.0（及历史 v0.1.0）
├─ .gitignore / .gitattributes
├─ VERSION / CHANGELOG.md / VERSIONING.md
├─ README.md                         # 架构与入口（含版本/快速运行提示）
├─ server/                           # M1 源码与测试（不含 node_modules）
├─ public/                           # M2 源码
├─ ohos-client/                      # M3+M4 工程（不含 build/.hvigor/local.properties）
│  └─ local.properties.example       # 本机 SDK 路径模板
├─ scripts/                          # M5 脚本/测试/打包
├─ docs/                             # 交付报告、台账、checklist、脚本、证据与录屏
└─ dist/
   └─ DroneRescue-v0.2.0-terminal-ai/
      ├─ entry-default-signed.hap    # 预构建，直接可装到已验证五板
      ├─ SHA256SUMS.txt
      └─ BUILD_INFO.txt
```

> `dist/` 属于分发附加物，不在 Git 提交里；想从源码重新打包 HAP，按 `VERSIONING.md` 的构建说明/`docs/M5-交付与验证报告.md` 第 3.3 节配置 SDK 后构建。`local.properties` 模板是 `ohos-client/local.properties.example`，复制后改成你自己的 SDK 路径。

## 7. 解压后最小运行方式

```powershell
# 1) 进入解压目录（保持 .git 完整）
Set-Location .\DroneRescue-v0.2.0-terminal-ai
git status                      # 应干净（dist 为 ignored）
git tag --list                  # 应看到 v0.2.0（及历史 v0.1.0）
git branch -a                   # main / develop / feature/m1..m5

# 2) PC 后端（默认 8080；需 Node >=18）
Set-Location .\server
npm ci
npm start
# 浏览器打开 http://127.0.0.1:8080/
# 健康检查：http://127.0.0.1:8080/api/health

# 3) 装到真实板（已有预构建 HAP；hdc 路径替换为你机器上的）
# 板端网络：PC 以太网静态 10.77.0.10/24，网关空；板端应用“指挥中心地址”填 10.77.0.10:8080（不是裸 IP）
cd ..
powershell -ExecutionPolicy Bypass -File scripts\deploy_5boards.ps1 `
  -HapPath .\dist\DroneRescue-v0.2.0-terminal-ai\entry-default-signed.hap `
  -HdcPath <你的hdc.exe路径>
```

- **上线唯一口径**：真机/服务实际 `register` 后，大屏 `dashboard_register` 返回的 `snapshot.nodes` 为 5/5 online 且角色正确；`ping`/ARP/`hdc list targets` 不是上线证据。
- 不需要 `node_modules` 分发；`npm ci` 按 `server/package-lock.json` 安装（当前依赖 express/ws）。
- AI 在线模式需要 `LLM_API_URL` / `LLM_API_KEY` / `LLM_MODEL`（3 秒内响应），详见 [docs/AI-online-setup.md](./docs/AI-online-setup.md)；当前基线默认离线 `rule_fallback`。
- 当前预构建 HAP 由本地 SDK 测试 CA 签名（可装当前五板），不是正式发布证书；换机器/正式发布需用自己的签名材料重新签。

## 8. 修改日志与证据

- 每次用户可见能力、协议、部署或修复变化都写到 `CHANGELOG.md` 的 `Unreleased` 或新版本下；不要只写在聊天里。
- 验证证据放 `docs/evidence/<日期-主题>/`，至少说明：日期、设备/环境、命令、结果、限制、责任人；不要覆盖旧证据。
- M5 发布时 `docs/M5-交付与验证报告.md` 必须反映最新版本号、HAP 哈希、验证范围与未测项。

## 9. 常见问题

- **`git status` 里出现 `local.properties` / HAP / node_modules？** 确认使用的是带 `.gitignore` 的基线；不要 `git add -f`。`local.properties` 只复制 `local.properties.example` 到本机。
- **切换成员分支后代码缺文件？** 所有分支都从同一个 `v0.2.0` 基线提交开始；确认完整解压了 ZIP（包含 `.git`），不要只复制工作目录而丢掉隐藏目录。
- **Git 报 LF/CRLF 大量改动？** 保持 `.gitattributes` 原样，Windows 上 PowerShell/cmd 脚本用 CRLF，其余文本为 LF；不要提交仅换行符差异的整文件修改。
- **谁有权打 tag/发布？** 暂由 M5/集成负责人统一执行；成员只维护自己 feature 分支，避免出现多个互相矛盾的“最新版”。
