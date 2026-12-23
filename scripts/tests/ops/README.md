# M5 运维脚本自测说明（fake hdc / 本机只读探针，有线口径）

适用脚本：`scripts/setup_firewall.ps1`、`scripts/deploy_5boards.ps1`
编写与执行：M5（脚本实现子任务 `ops-scripts`，lead 独立重跑并收尾；网络更正后由 lead 更新）
最近重跑：2026-12-23 11:56（Asia/Shanghai；配置后重跑 24/24 通过，APIPA/非管理员条件用例因环境变化 SKIP；配置前 11:14 的真实执行见证据）

> 这里的测试只证明脚本逻辑、参数、退出码与 fake hdc 调用序列正确。
> **不是**真实五板安装验收，不证明 HAP 已签名、应用已安装或设备已上线。
> **后续实机结果（另见证据）**：管理员 11:26 已将 `以太网` 设为 `10.77.0.10/24`（网关空），11:27 运行 `setup_firewall.ps1` 创建并复查防火墙规则；11:45–11:46 用 `deploy_5boards.ps1` 对 5 个真实 hdc 目标最终 **5/5 成功**（`.11/.12/.14/.15:8710` 与 USB 板 C），并使用该脚本点亮/防熄屏/拉起；完整证据见 `docs/evidence/2026-12-23-integration/README.md`。那不属于本 README 的 fake hdc 测试。

## 1. 脚本用法速查

```powershell
# 检查板端通信有线口“以太网”和目标 ws 地址，并检查防火墙规则
# 默认 InterfaceAlias=以太网、ExpectedIPv4=10.77.0.10、PrefixLength=24
# 当前以太网若是 APIPA(169.254.*) 会明确显示并告警，给出静态地址参考命令；不会打印成可用 ws 地址
# 非管理员：会打印一键提权命令与直接修复命令，不报错退出
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\setup_firewall.ps1 -InterfaceAlias '以太网'

# 只读演练：绝不创建/修改任何防火墙规则（推荐先跑）
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\setup_firewall.ps1 -InterfaceAlias '以太网' -NoFirewallChange

# 也可显式指定目标（默认即以下值）
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\setup_firewall.ps1 -InterfaceAlias '以太网' -ExpectedIPv4 10.77.0.10 -PrefixLength 24 -NoFirewallChange

# 只读预演：只调用 hdc list targets，打印每台计划命令，不安装/不点亮/不拉起
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\deploy_5boards.ps1 -DryRun

# 正式部署：默认使用 M5 契约路径下的同一份 signed HAP 与指定 hdc
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\deploy_5boards.ps1
# 可选：显式指定签名 HAP 与 hdc
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\deploy_5boards.ps1 -HapPath D:\path\entry-default-signed.hap -HdcPath D:\OH61\ohos-toolchains-6.1.0.31\windows\toolchains\hdc.exe
```

- **板端通信网络（2026-12-23 现场更正）**：5 块 RoboPi 经**交换机有线**，板端 `eth1` 在 `10.77.0.0/24`。PC `以太网` 当前是 **APIPA `169.254.241.231/16`**（有链路但 DHCP 未分配/静态未设），目标静态为 **`10.77.0.10/24`、默认网关留空**；板端“PC IP”填 **`10.77.0.10`**，目标 **`ws://10.77.0.10:8080/ws`**。PC WLAN `10.13.78.104` 仅是上网热点，**不能当板端 PC IP**。静态地址尚未由管理员实际应用；脚本会明确报 APIPA 与未就绪。
- `setup_firewall.ps1`：`-InterfaceAlias` 默认 `以太网`，`-ExpectedIPv4` 默认 `10.77.0.10`，`-PrefixLength` 默认 `24`。只有指定网卡实际为 `10.77.0.10/24` 才显示“已就绪”并打印其为统一 ws 地址；否则打印“目标未就绪”、目标 URL 与管理员设置静态 IP 的参考命令。APIPA 地址**显式显示并告警**，不再静默排除，也不会输出成 `ws://...` 地址。WLAN 仅列在“其他物理网卡（仅用于识别）”，不打印为 ws 地址。
- `deploy_5boards.ps1`：逐台执行 `hdc -t <id> install -r <HAP>` → `shell power-shell wakeup` → `shell power-shell timeout -o 1800000` → `shell aa start -a EntryAbility -b com.ache.aeromesh`；单台安装失败跳过该台后续步骤，但继续其它设备；任何一步失败整体退出码非 0。
- 退出码：`deploy` 0=全部成功或 DryRun 完成、1=设备步骤失败、2=前置校验失败、3=无设备、4=hdc 异常/错误输出且未得到设备；`setup_firewall` 正常情况下 0（含 APIPA/非管理员提示），未预期异常为 1。
- 中文 `.ps1` 保存为 UTF-8 BOM，兼容 Windows PowerShell 5.1；PowerShell 7 的解析检查已执行，但独立 PS7 运行未作为验收项。部署前请确认只连接了要刷写的 RoboPi。

## 2. 自动测试套件

```powershell
Set-Location F:\work\OpenHarmony\20261223\DroneRescue\DroneRescue
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File scripts\tests\ops\run_tests.ps1
```

**最近一次实际结果：exit code 0；`测试结果：24 项全部通过，0 项失败。`**
运行环境：Windows PowerShell 5.1（`powershell.exe`），脚本全部由 fake hdc（`fake_hdc.cmd` → `fake_hdc.ps1`）驱动；`fake_hdc` 只读写其临时日志/状态文件，不调用真实 hdc、不接触任何开发板。

| # | 覆盖内容 | 结果 |
|---:|---|---|
| 1 | 4 个 `.ps1` 的 PowerShell 解析器语法检查 | PASS |
| 2 | 中文 `.ps1` 均为 UTF-8 BOM | PASS |
| 3 | 默认参数与静态契约（HAP 路径、Bundle/Ability、1800000、流程步骤；`-InterfaceAlias`/`-ExpectedIPv4`/`-PrefixLength`；含 APIPA、10.77.0.10、WLAN 提示） | PASS |
| 4 | `setup_firewall` 只读模式：选「以太网」、显式显示 APIPA、目标 `ws://10.77.0.10`、WLAN 不打印 ws、管理员修复命令、Node/hdc 探测 | PASS |
| 5 | `setup_firewall` 以太网 APIPA 显式告警：显示 169.254 地址、说明不能当板端 PC IP、目标未就绪、静态 IP 参考命令（本机 APIPA 时执行） | PASS |
| 6 | `setup_firewall` `-InterfaceAlias` 指定不存在网卡：清晰提示、列出现有物理网卡、目标未就绪、不伪报通过 | PASS |
| 7 | `setup_firewall` `-InterfaceAlias 'WLAN'`：明确拒绝无线口，不生成静态配置命令、不输出 WLAN ws 地址（本机有 WLAN 时执行） | PASS |
| 8 | `setup_firewall` 非管理员默认分支：不修改防火墙、打印提权命令并继续 | PASS |
| 9 | `setup_firewall` hdc 缺失：清晰提示、退出 0、继续 Node 探测 | PASS |
| 10 | `setup_firewall` node 缺失：清晰提示、退出 0、继续 hdc 探测 | PASS |
| 11 | `deploy` HAP 缺失 → 退出 2，清晰提示且不调用 fake hdc | PASS |
| 12 | `deploy` 非 `*-signed.hap` → 退出 2 拒绝，不调用设备命令 | PASS |
| 13 | `deploy` 0 字节 signed HAP → 退出 2 拒绝 | PASS |
| 14 | `deploy` hdc 缺失 → 退出 2，无设备命令 | PASS |
| 15 | 默认 HAP 相对脚本所在根解析，不受当前目录影响（`-DryRun`） | PASS |
| 16 | 3 台设备全成功：1 次 list + 每台 install→wakeup→timeout→start 的参数与顺序、汇总表、退出 0 | PASS |
| 17 | 3 台部分失败：安装失败跳过后续、唤醒失败继续后续、其它设备不受影响、退出 1 | PASS |
| 18 | hdc 退出码 0 但输出 `[Fail]` → 判失败，退出 1 | PASS |
| 19 | `-DryRun` 只调用 `list targets` 一次，无 install/power-shell/aa 写命令 | PASS |
| 20 | `list targets` 为空/`[Empty]` → 退出 3，打印 USB/驱动/局域网排查提示 | PASS |
| 21 | `list targets` 无输出 → 退出 3 | PASS |
| 22 | `list targets` 退出码 1/daemon 诊断 → 退出 4，无设备命令 | PASS |
| 23 | daemon 提示但解析到设备 → 警告并继续四步，退出 0 | PASS |
| 24 | 退出码 0 + `[Fail]` 且无设备 → 退出 4，不误判成空列表 | PASS |

测试输出原样保存在当轮临时日志（lead 本次：`%TEMP%\drone_m5_ops_selftest_wired.log`），仓库不存放易过期的完整日志；如需归档，请把当轮终端输出复制到 `docs/evidence/` 并注明是 fake hdc 自测。

## 3. 本机实测（管理员配置前后，有线口径）

```powershell
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File scripts\setup_firewall.ps1 -InterfaceAlias '以太网' -NoFirewallChange
```

实际 exit code 0，输出要点：

- **配置前（11:11，普通权限只读实测）**：`以太网` Realtek PCIe GbE 链路 Up，当前 IPv4 **`169.254.241.231/16`**，脚本明确打印 `[APIPA 警告]`，说明链路可能已连通但 DHCP 未分配/未配置静态地址、APIPA 不能作为板端 PC IP，并标示“目标未就绪”；不输出 `ws://169.254.*`，只给 10.77.0.10/24 目标与管理员参考命令。该次只读。
- **管理员配置后（11:26–11:27 实际执行，非只读）**：管理员用等价命令把 `以太网` 设为 **`10.77.0.10/24`、默认网关留空**，APIPA 消失；重跑 `setup_firewall.ps1 -InterfaceAlias '以太网'` 输出 `[通过] 网卡 '以太网' 已配置为 10.77.0.10/24`、`ws://10.77.0.10:8080/ws`、`[完成] 入站规则 'DroneRescue-TCP-8080' 已就绪`（exit 0）。配置前曾为 APIPA，仅作为历史。
- **脚本当前输出的板端字段说明**：板端 M4 应用“指挥中心地址”应填 **`10.77.0.10:8080`**（host:port）；网络层 PC IP 是 `10.77.0.10`，两者不要混。裸 IP `10.77.0.10` 在 M3/M4 当前实现中会使用 80 端口而连接失败（已实测并写入文档）。
- 其他物理网卡：只列 `WLAN（无线）` 供识别（地址会随热点 DHCP 变化，不写死），不打印为 ws 地址；WLAN 是上网热点，不能当板端 PC IP。
- 另以 `-InterfaceAlias 'WLAN' -NoFirewallChange` 做只读验证：exit 0，脚本明确拒绝无线网卡、不生成 `New-NetIPAddress ... WLAN` 静态命令、不输出 WLAN 的 ws 地址，摘要为未就绪。
- **配置前非管理员只读**：未找到 `DroneRescue-TCP-8080`，脚本未修改防火墙，打印了直接创建命令：
  `New-NetFirewallRule -DisplayName 'DroneRescue-TCP-8080' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8080 -Profile Any`
  以及 UAC 提权重跑命令。**管理员配置后（11:27）该规则已实际创建并复查 Enabled=True/Inbound/Allow/TCP 8080/Any**。
- `node -v`：`v24.18.0`（`C:\Program Files\nodejs\node.exe`）。
- `hdc -v`：`Ver: 3.2.0c`（`D:\OH61\ohos-toolchains-6.1.0.31\windows\toolchains\hdc.exe`）。
- 本机 `hdc list targets` 配置前只读到 1 个 USB 序列号；`hdc tconn <ip>:8710` 后出现 5 个安装目标。hdc 仅装机；ping、ARP、hdc 数量均不作上线判定。后续真实安装/点亮/拉起结果另见证据目录。

## 4. 未验证/待办

1. **PC 以太网静态配置与防火墙**已完成（11:26/11:27）：见 `docs/evidence/2026-12-23-integration/pc-wired-network-after-admin.txt`、`firewall-admin-apply.log`；无需重复运行非幂等网络变更。`setup_firewall.ps1` 可重复运行检查规则。
2. **真实五板部署**已执行并最终 5/5 通过；首轮 .12 的启动并发、D/E 旧签名冲突及处理记录见 `deploy-fiveboards-attempt1-sign-conflict.log`、`deploy-fiveboards-final-success.log`。该脚本仅按 hdc 目标装机，不负责选择角色或业务在线判定。
3. **角色映射与修复**已由用户确认 A→01…E→05；12:10 后角色条改为横向 Scroll 并实测板 D 通过 UI 选隐藏胶囊 `drone_05` 再恢复 `drone_04`，不再依赖 preferences 绕过；双板 Want 通过补全 bindTarget 参数修复并实测两轮板 A→RoboPi-03 直推实收。详见 `docs/evidence/2026-12-23-fixes/README.md`。不要将本 README 的 fake hdc 自测当作 UI/Want 证据。
4. 未在本脚本范围完成：单板断网/manual 整机、AI 在线（缺用户 Key）、30 分钟防熄屏满窗、手机横拍备份、PPT；真实五板 5/5 online、两轮流程、Want、真实后端 E2E、构建/签名、真实录屏（75.27s）均见 `docs/evidence/2026-12-23-integration/README.md`、`docs/evidence/2026-12-23-fixes/README.md` 和 `docs/M5-交付与验证报告.md`。
