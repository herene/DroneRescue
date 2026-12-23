#requires -Version 5.1
<#
.SYNOPSIS
    DroneRescue 网络与防火墙自检：检查有线板端网卡（默认“以太网”）、APIPA 告警、WebSocket 地址，并按需放行 TCP 8080。

.DESCRIPTION
    执行内容：
      1. 检查 -InterfaceAlias 指定的板端通信网卡（默认“以太网”），核对是否为约定的静态地址
         10.77.0.10/24。若该网卡是 169.254.* APIPA，会明确打印 APIPA 告警，绝不静默隐藏或当作可用地址。
         五台 RoboPi 走交换机有线 eth1（10.77.0.0/24）；WLAN 仅联网热点，不能当板端 PC IP。
      2. 板端统一目标为 ws://10.77.0.10:8080/ws。只有“以太网”实际取得 10.77.0.10/24 才会打印“已就绪”；
         APIPA 或其它地址时只打印“待配置后的目标”，并给出管理员设置静态 IP 的参考命令（网关留空）。
         其他物理网卡只作识别提示，不打印成板端地址；虚拟网卡/回环地址仍被排除。
      3. 检查入站规则 DroneRescue-TCP-8080。只有当前为管理员且未指定 -NoFirewallChange 时，
         才会创建/启用/修复该规则；非管理员不会报错退出，而是打印可复制到管理员 PowerShell
         执行的命令，并继续探测 Node.js 与 hdc。
      4. 探测 node -v 与默认 hdc.exe -v。

    本脚本不会结束 hdc daemon，也不会连接或写入任何开发板。

.PARAMETER HdcPath
    hdc.exe 路径。默认：D:\OH61\ohos-toolchains-6.1.0.31\windows\toolchains\hdc.exe

.PARAMETER RuleName
    防火墙入站规则显示名。默认：DroneRescue-TCP-8080

.PARAMETER InterfaceAlias
    板端通信使用的有线网卡名称（Get-NetAdapter 的 Name）。默认：以太网。
    请使用连接交换机的有线口；WLAN 仅用于互联网，不要用它填写板端 PC IP。

.PARAMETER ExpectedIPv4
    该有线口应配置的静态 IPv4。默认：10.77.0.10（板端 pc_ip 同值，目标 ws://10.77.0.10:8080/ws）。

.PARAMETER PrefixLength
    该有线口的目标前缀长度（子网掩码 255.255.255.0 对应 24）。默认：24。

.PARAMETER NoFirewallChange
    只读/演练开关：只检查并打印修复命令，绝不创建、启用、删除或修改防火墙规则。
    自动化测试请始终带上此开关。

.EXAMPLE
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup_firewall.ps1 -InterfaceAlias '以太网'

.EXAMPLE
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup_firewall.ps1 -InterfaceAlias '以太网' -NoFirewallChange

.NOTES
    - 支持 Windows PowerShell 5.1 与 PowerShell 7（Windows）。
    - 退出码：0 = 自检正常完成（可能含需管理员处理的提示）；1 = 未预期异常。
    - 中文脚本保存为 UTF-8 with BOM，以兼容 Windows PowerShell 5.1。
#>
[CmdletBinding()]
param(
    [string]$HdcPath = 'D:\OH61\ohos-toolchains-6.1.0.31\windows\toolchains\hdc.exe',
    [string]$RuleName = 'DroneRescue-TCP-8080',
    [string]$InterfaceAlias = '以太网',
    [string]$ExpectedIPv4 = '10.77.0.10',
    [int]$PrefixLength = 24,
    [switch]$NoFirewallChange
)

# 仅在 stdout 被重定向（脚本/CI 捕获）时切换到 UTF-8，避免中文乱码；交互式宿主保持原样。
try {
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    if ([Console]::IsOutputRedirected) {
        [Console]::OutputEncoding = $utf8NoBom
    }
    $OutputEncoding = $utf8NoBom
} catch { }

$script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$script:FirewallPort = 8080
$script:NoFirewallChange = [bool]$NoFirewallChange
if ([string]::IsNullOrWhiteSpace($RuleName)) { $RuleName = 'DroneRescue-TCP-8080' }
$script:RuleName = $RuleName
if ([string]::IsNullOrWhiteSpace($InterfaceAlias)) { $InterfaceAlias = '以太网' }
$script:InterfaceAlias = $InterfaceAlias.Trim()
if ([string]::IsNullOrWhiteSpace($ExpectedIPv4)) { $ExpectedIPv4 = '10.77.0.10' }
$script:ExpectedIPv4 = $ExpectedIPv4.Trim()
if ($PrefixLength -lt 1 -or $PrefixLength -gt 32) { $PrefixLength = 24 }
$script:ExpectedPrefixLength = $PrefixLength
$script:ScriptFullPath = $PSCommandPath
if ([string]::IsNullOrWhiteSpace($script:ScriptFullPath)) { $script:ScriptFullPath = $MyInvocation.MyCommand.Path }

function Resolve-FullFilePath {
    param([string]$PathText)
    if ([string]::IsNullOrWhiteSpace($PathText)) { return $PathText }
    $expanded = [Environment]::ExpandEnvironmentVariables($PathText)
    if (-not [System.IO.Path]::IsPathRooted($expanded)) {
        $expanded = Join-Path -Path (Get-Location).ProviderPath -ChildPath $expanded
    }
    try { return [System.IO.Path]::GetFullPath($expanded) } catch { return $expanded }
}

function Test-IsAdministrator {
    try {
        $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
        $principal = New-Object System.Security.Principal.WindowsPrincipal($identity)
        return $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)
    } catch {
        return $false
    }
}

function Test-IsVirtualAdapterText {
    param([string]$Text)
    if ([string]::IsNullOrWhiteSpace($Text)) { return $false }
    return ($Text -match '(?i)(\bvirtual\b|vmware|vmnet|hyper-v|vethernet|\bwsl\b|loopback|tailscale|zerotier|openvpn|wireguard|wintun|tap[- ]?adapter|\btun\b|\bvpn\b|npcap|virtualbox|\bvbox\b|docker|bluetooth|蓝牙|wan miniport|wi-fi direct|wireless direct|wifi direct|kernel debug|内核调试|teredo|6to4|isatap|pseudo[- ]?interface)')
}

function Get-NetworkAdapterKind {
    param(
        [string]$Name = '',
        [string]$Description = '',
        [string]$PhysicalMediaType = ''
    )
    $hint = "$Name $Description $PhysicalMediaType"
    if ($hint -match '(?i)802\.11|wireless|\bwi-?fi\b|wlan|wifi|无线') { return '无线' }
    if ($hint -match '(?i)802\.3|ethernet|以太网|gigabit|\bgbe\b') { return '有线' }
    return '物理网卡'
}

function Test-ListableIPv4Address {
    param([string]$Address)
    if ([string]::IsNullOrWhiteSpace($Address)) { return $false }
    if ($Address -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { return $false }
    $parsed = $null
    if (-not [System.Net.IPAddress]::TryParse($Address, [ref]$parsed)) { return $false }
    if ($parsed.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) { return $false }
    # 排除回环、未指定、广播/保留地址；169.254.*（APIPA）不静默排除，由调用方明确显示并告警。
    if ($Address -like '127.*' -or $Address -like '0.*' -or $Address -like '255.*') { return $false }
    return $true
}

function Test-UsableIPv4Address {
    param([string]$Address)
    if (-not (Test-ListableIPv4Address -Address $Address)) { return $false }
    if ($Address -like '169.254.*') { return $false }
    return $true
}

function Get-PhysicalIPv4List {
    [CmdletBinding()]
    param()

    $found = New-Object System.Collections.Generic.List[object]
    $usedNetAdapter = $false

    # 首选 Get-NetAdapter：Virtual / HardwareInterface / PhysicalMediaType 判断最可靠。
    if ((Get-Command -Name 'Get-NetAdapter' -ErrorAction SilentlyContinue) -and
        (Get-Command -Name 'Get-NetIPAddress' -ErrorAction SilentlyContinue)) {
        try {
            $adapters = @(Get-NetAdapter -ErrorAction Stop)
            $usedNetAdapter = $true
            foreach ($adapter in $adapters) {
                $propertyNames = @($adapter.PSObject.Properties | ForEach-Object { $_.Name })
                if (($propertyNames -contains 'Virtual') -and [bool]$adapter.Virtual) { continue }
                if (($propertyNames -contains 'HardwareInterface') -and (-not [bool]$adapter.HardwareInterface)) { continue }
                if (($propertyNames -contains 'Status') -and ([string]$adapter.Status -ne 'Up')) { continue }

                $name = [string]$adapter.Name
                $description = [string]$adapter.InterfaceDescription
                if (Test-IsVirtualAdapterText ($name + ' ' + $description)) { continue }

                $mediaType = ''
                if ($propertyNames -contains 'PhysicalMediaType') { $mediaType = [string]$adapter.PhysicalMediaType }
                $kind = Get-NetworkAdapterKind -Name $name -Description $description -PhysicalMediaType $mediaType

                if (-not ($propertyNames -contains 'ifIndex')) { continue }
                $ipInfos = @(Get-NetIPAddress -InterfaceIndex $adapter.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue)
                foreach ($ipInfo in $ipInfos) {
                    $address = [string]$ipInfo.IPAddress
                    if (-not (Test-ListableIPv4Address $address)) { continue }
                    $prefixLength = $null
                    if ($null -ne $ipInfo.PSObject.Properties['PrefixLength']) {
                        $prefixLength = [int]$ipInfo.PrefixLength
                    }
                    $found.Add([pscustomobject]@{
                        Kind          = $kind
                        Name          = $name
                        Description   = $description
                        IPv4          = $address
                        PrefixLength  = $prefixLength
                        IsApipa       = ($address -like '169.254.*')
                    })
                }
            }
        } catch {
            $usedNetAdapter = $false
            Write-Verbose ("Get-NetAdapter 枚举失败，回退 CIM: " + $_.Exception.Message)
        }
    }

    # 兼容回退：部分精简系统没有 NetAdapter 模块时，用 WMI/CIM 枚举物理适配器。
    if (-not $usedNetAdapter) {
        $cimAdapters = @()
        try {
            $cimAdapters = @(Get-CimInstance -ClassName Win32_NetworkAdapter -ErrorAction Stop)
        } catch {
            $cimAdapters = @()
        }
        foreach ($adapter in $cimAdapters) {
            try {
                $propertyNames = @($adapter.PSObject.Properties | ForEach-Object { $_.Name })
                if (($propertyNames -contains 'PhysicalAdapter') -and (-not [bool]$adapter.PhysicalAdapter)) { continue }
                if (($propertyNames -contains 'NetConnectionStatus') -and ([int]$adapter.NetConnectionStatus -ne 2)) { continue }

                $name = [string]$adapter.Name
                $description = [string]$adapter.Description
                if (Test-IsVirtualAdapterText ($name + ' ' + $description)) { continue }
                $kind = Get-NetworkAdapterKind -Name $name -Description $description
                $ifIndex = [int]$adapter.InterfaceIndex
                $configuration = Get-CimInstance -ClassName Win32_NetworkAdapterConfiguration -Filter ("InterfaceIndex = " + $ifIndex) -ErrorAction Stop | Select-Object -First 1
                if ($null -eq $configuration) { continue }
                foreach ($address in @($configuration.IPAddress)) {
                    $ipText = [string]$address
                    if (-not (Test-ListableIPv4Address $ipText)) { continue }
                    $found.Add([pscustomobject]@{
                        Kind          = $kind
                        Name          = $name
                        Description   = $description
                        IPv4          = $ipText
                        PrefixLength  = $null
                        IsApipa       = ($ipText -like '169.254.*')
                    })
                }
            } catch {
                continue
            }
        }
    }

    return @($found.ToArray())
}

function Get-DroneFirewallState {
    [CmdletBinding()]
    param([Parameter(Mandatory = $true)][string]$Name)

    $result = [pscustomobject]@{
        QueryAvailable = $true
        Exists         = $false
        Valid          = $false
        State          = 'Unknown'
        Detail         = ''
    }

    if ($null -eq (Get-Command -Name 'Get-NetFirewallRule' -ErrorAction SilentlyContinue)) {
        $result.QueryAvailable = $false
        $result.Detail = '当前系统没有 NetSecurity 模块（Get-NetFirewallRule 不可用）'
        return $result
    }
    if ($null -eq (Get-Command -Name 'Get-NetFirewallPortFilter' -ErrorAction SilentlyContinue)) {
        $result.QueryAvailable = $false
        $result.Detail = '当前系统没有 Get-NetFirewallPortFilter（NetSecurity 模块不完整）'
        return $result
    }

    try {
        $rules = @(Get-NetFirewallRule -ErrorAction Stop | Where-Object { [string]$_.DisplayName -eq $Name })
    } catch {
        $result.QueryAvailable = $false
        $result.Detail = '读取防火墙规则失败: ' + $_.Exception.Message
        return $result
    }
    if ($rules.Count -eq 0) {
        $result.State = 'Missing'
        $result.Detail = '未找到同名入站规则'
        return $result
    }

    $result.Exists = $true
    $anyValid = $false
    $anyDisabledValid = $false
    $anyMismatch = $false
    $reasons = New-Object System.Collections.Generic.List[string]

    foreach ($rule in $rules) {
        $enabled = ([string]$rule.Enabled -eq 'True')
        $direction = [string]$rule.Direction
        $action = [string]$rule.Action
        $protocol = ''
        $localPorts = ''
        $portFilterOk = $true
        try {
            $portFilter = $rule | Get-NetFirewallPortFilter -ErrorAction Stop
            $protocol = [string]$portFilter.Protocol
            $localPorts = [string]$portFilter.LocalPort
        } catch {
            $portFilterOk = $false
            $reasons.Add('无法读取端口过滤器: ' + $_.Exception.Message)
        }

        $portMatches = $false
        if ($portFilterOk) {
            foreach ($token in @($localPorts -split ',')) {
                if ($token.Trim() -eq [string]$script:FirewallPort) { $portMatches = $true }
            }
        }
        $matchesShape = ($direction -eq 'Inbound') -and ($action -eq 'Allow') -and ($protocol -eq 'TCP') -and $portMatches
        if ($matchesShape -and $enabled) {
            $anyValid = $true
        } elseif ($matchesShape -and (-not $enabled)) {
            $anyDisabledValid = $true
            $reasons.Add('同名规则已存在但被禁用（Enabled=False）')
        } else {
            $anyMismatch = $true
            if ($portFilterOk) {
                $reasons.Add(('同名规则属性不符: Direction={0}, Action={1}, Protocol={2}, LocalPort={3}, Enabled={4}' -f $direction, $action, $protocol, $localPorts, $enabled))
            }
        }
    }

    if ($anyValid) {
        $result.Valid = $true
        $result.State = 'Valid'
        $result.Detail = '已存在启用的 TCP 8080 入站放行规则'
    } elseif ($anyMismatch) {
        $result.State = 'Mismatch'
        $result.Detail = ($reasons -join '; ')
    } elseif ($anyDisabledValid) {
        $result.State = 'Disabled'
        $result.Detail = ($reasons -join '; ')
    } else {
        $result.State = 'Mismatch'
        $result.Detail = ($reasons -join '; ')
    }
    return $result
}

function Get-DroneFirewallCreateCommand {
    param([string]$Name)
    $escaped = $Name.Replace("'", "''")
    return ("New-NetFirewallRule -DisplayName '{0}' -Direction Inbound -Action Allow -Protocol TCP -LocalPort {1} -Profile Any" -f $escaped, $script:FirewallPort)
}

function Get-DroneFirewallFixCommand {
    param([string]$Name, [string]$State)
    $escaped = $Name.Replace("'", "''")
    $create = Get-DroneFirewallCreateCommand -Name $Name
    if ($State -eq 'Disabled') {
        return ("Enable-NetFirewallRule -DisplayName '{0}'" -f $escaped)
    }
    if ($State -eq 'Mismatch') {
        return ("Get-NetFirewallRule | Where-Object { `$_.DisplayName -eq '{0}' } | Remove-NetFirewallRule; {1}" -f $escaped, $create)
    }
    return $create
}

function New-DroneInboundRule {
    New-NetFirewallRule -DisplayName $script:RuleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort $script:FirewallPort -Profile Any -Description 'DroneRescue LAN WebSocket TCP 8080' -ErrorAction Stop | Out-Null
}

function Invoke-NodeProbe {
    $result = [pscustomobject]@{ Found = $false; Ok = $false; Version = ''; Path = ''; Message = '' }
    $nodeCommand = Get-Command -Name 'node' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -eq $nodeCommand) {
        $result.Message = '未找到 Node.js（node 不在 PATH 中）'
        return $result
    }
    $result.Found = $true
    $result.Path = [string]$nodeCommand.Source
    try {
        $nodeOutput = @(& $nodeCommand.Source -v 2>&1)
        $nodeExitCode = $LASTEXITCODE
        $textParts = @()
        foreach ($item in $nodeOutput) {
            if ($null -ne $item) {
                $t = ([string]$item).Trim()
                if ($t.Length -gt 0) { $textParts += $t }
            }
        }
        $result.Version = ($textParts -join ' ')
        if (($nodeExitCode -eq 0) -and ($result.Version.Length -gt 0)) {
            $result.Ok = $true
        } else {
            $result.Message = ('Node.js 已找到，但 node -v 失败（退出码 {0}）: {1}' -f $nodeExitCode, $result.Version)
        }
    } catch {
        $result.Message = '执行 node -v 失败: ' + $_.Exception.Message
    }
    return $result
}

function Invoke-HdcVersionProbe {
    param([string]$ExePath)
    $result = [pscustomobject]@{ Found = $false; Ok = $false; Version = ''; Path = $ExePath; Message = '' }
    if ([string]::IsNullOrWhiteSpace($ExePath) -or (-not (Test-Path -LiteralPath $ExePath -PathType Leaf))) {
        $result.Message = ('未找到 hdc: {0}' -f $ExePath)
        return $result
    }
    $result.Found = $true
    try {
        $hdcOutput = @(& $ExePath -v 2>&1)
        $hdcExitCode = $LASTEXITCODE
        $textParts = @()
        foreach ($item in $hdcOutput) {
            if ($null -ne $item) {
                $t = ([string]$item).Trim()
                if ($t.Length -gt 0) { $textParts += $t }
            }
        }
        $result.Version = ($textParts -join ' ')
        if (($hdcExitCode -eq 0) -and ($result.Version.Length -gt 0)) {
            $result.Ok = $true
        } else {
            $result.Message = ('hdc -v 失败（退出码 {0}）: {1}' -f $hdcExitCode, $result.Version)
        }
    } catch {
        $result.Message = '执行 hdc -v 失败: ' + $_.Exception.Message
    }
    return $result
}

try {
    Write-Host ''
    Write-Host '==================================================================' -ForegroundColor Cyan
    Write-Host '  DroneRescue 网络 / 防火墙自检（PC 指挥中心）' -ForegroundColor Cyan
    Write-Host '==================================================================' -ForegroundColor Cyan
    Write-Host ''

    # ------------------------------------------------------------------
    # 1. 板端通信有线网卡（默认“以太网”；WLAN 仅联网，不作板端地址）
    # ------------------------------------------------------------------
    Write-Host ("[1/4] 检查板端通信网卡 '{0}'（目标静态 {1}/{2}；WLAN 仅联网，不能当板端 PC IP）..." -f $script:InterfaceAlias, $script:ExpectedIPv4, $script:ExpectedPrefixLength) -ForegroundColor Cyan
    $nics = @(Get-PhysicalIPv4List)
    $selectedNics = @($nics | Where-Object { $_.Name -eq $script:InterfaceAlias })
    $otherNics = @($nics | Where-Object { $_.Name -ne $script:InterfaceAlias })
    $selectedReady = $false
    $needStaticGuidance = $false
    $selectedRejectedWireless = $false
    $selectedAdapterFound = $false
    $selectedAdapterStatus = ''

    if (Get-Command -Name 'Get-NetAdapter' -ErrorAction SilentlyContinue) {
        try {
            $selectedAdapter = Get-NetAdapter -Name $script:InterfaceAlias -ErrorAction Stop | Select-Object -First 1
            if ($null -ne $selectedAdapter) {
                $selectedAdapterFound = $true
                $selectedAdapterStatus = [string]$selectedAdapter.Status
            }
        } catch {
            $selectedAdapterFound = $false
        }
    }

    $selectedWirelessNics = @($selectedNics | Where-Object { $_.Kind -eq '无线' })

    if ($selectedWirelessNics.Count -gt 0) {
        $selectedRejectedWireless = $true
        Write-Host ("  [错误] 网卡 '{0}' 是无线网卡；WLAN 仅用于上网，不能当板端通信口。不会为它生成静态地址或板端 ws 地址。" -f $script:InterfaceAlias) -ForegroundColor Red
        Write-Host "  [未就绪] 请改用连接交换机的有线网卡：-InterfaceAlias '以太网'。" -ForegroundColor Yellow
    } elseif ($selectedNics.Count -eq 0) {
        if ($selectedAdapterFound) {
            Write-Host ("  [警告] 网卡 '{0}' 存在（状态：{1}），但当前没有取得 IPv4 地址。" -f $script:InterfaceAlias, $selectedAdapterStatus) -ForegroundColor Yellow
        } else {
            Write-Host ("  [警告] 未找到名为 '{0}' 的物理网卡。" -f $script:InterfaceAlias) -ForegroundColor Yellow
        }
        $availableNames = @($otherNics | ForEach-Object { $_.Name } | Select-Object -Unique)
        if ($availableNames.Count -gt 0) {
            Write-Host ('  当前检测到的物理网卡名称：' + ($availableNames -join '、')) -ForegroundColor DarkGray
        }
        Write-Host '  请确认连接交换机的网线插好、网卡已启用，且 -InterfaceAlias 指定的是有线网卡名称。' -ForegroundColor Yellow
        $needStaticGuidance = $true
    } else {
        $hasApipa = $false
        $hasNonApipa = $false
        foreach ($nic in $selectedNics) {
            $prefixText = ''
            if ($null -ne $nic.PrefixLength) { $prefixText = '/' + [string]$nic.PrefixLength }
            if ([bool]$nic.IsApipa) {
                $hasApipa = $true
                Write-Host ("  [APIPA 警告] 网卡 '{0}' 当前地址 {1}{2} 属于 169.254.0.0/16 链路本地地址。" -f $nic.Name, $nic.IPv4, $prefixText) -ForegroundColor Yellow
                Write-Host '    这说明有线链路可能已连通，但 DHCP 未分配地址、也未配置静态地址；APIPA 地址不能作为板端 PC IP。' -ForegroundColor Yellow
            } else {
                $hasNonApipa = $true
                Write-Host ("  [IPv4] 网卡 '{0}'（{1}，{2}）当前地址 {3}{4}" -f $nic.Name, $nic.Kind, $nic.Description, $nic.IPv4, $prefixText) -ForegroundColor Green
            }
        }

        $matchesExpected = @($selectedNics | Where-Object {
            (-not [bool]$_.IsApipa) -and
            $_.IPv4 -eq $script:ExpectedIPv4 -and
            ($null -ne $_.PrefixLength) -and
            ([int]$_.PrefixLength -eq $script:ExpectedPrefixLength)
        })

        if ($matchesExpected.Count -gt 0) {
            $selectedReady = $true
            Write-Host ("  [通过] 网卡 '{0}' 已配置为 {1}/{2}，可作为板端通信地址。" -f $script:InterfaceAlias, $script:ExpectedIPv4, $script:ExpectedPrefixLength) -ForegroundColor Green
            Write-Host ''
            Write-Host '  ================================================================' -ForegroundColor Green
            Write-Host ("   5 块 RoboPi 统一 WebSocket 地址：ws://{0}:8080/ws" -f $script:ExpectedIPv4) -ForegroundColor Yellow
            Write-Host ("   板端应用 指挥中心地址 填：{0}:8080（host:port；不要带 ws://，不要填 WLAN 地址）" -f $script:ExpectedIPv4) -ForegroundColor Green
            Write-Host '  ================================================================' -ForegroundColor Green
        } else {
            if ($hasNonApipa) {
                Write-Host ("  [警告] 网卡 '{0}' 当前 IPv4 不是约定的静态地址 {1}/{2}；不得把当前地址或 WLAN 地址当作约定板端 PC IP。" -f $script:InterfaceAlias, $script:ExpectedIPv4, $script:ExpectedPrefixLength) -ForegroundColor Yellow
            } elseif ($hasApipa) {
                Write-Host "  [结论] 已检测到 APIPA，板端地址尚未就绪；不会把 APIPA 地址输出为板端 ws 地址。" -ForegroundColor Yellow
            }
            $needStaticGuidance = $true
        }
    }

    if ($needStaticGuidance) {
        $escapedAlias = $script:InterfaceAlias.Replace("'", "''")
        Write-Host ("  [目标未就绪] 请将网卡 '{0}' 设为静态 {1}/{2}，默认网关留空；设置后在板端应用 指挥中心地址 填 {1}:8080（host:port）。" -f $script:InterfaceAlias, $script:ExpectedIPv4, $script:ExpectedPrefixLength) -ForegroundColor Yellow
        Write-Host ("  [待配置后的板端地址] ws://{0}:8080/ws（当前不是可用地址，配置并重跑本脚本后才会显示 已就绪）" -f $script:ExpectedIPv4) -ForegroundColor Yellow
        Write-Host '  管理员 PowerShell 参考命令（会调整该网卡 IPv4；请确认网卡名称后再执行；不要添加默认网关）：' -ForegroundColor DarkGray
        Write-Host ("    Set-NetIPInterface -InterfaceAlias '{0}' -Dhcp Disabled" -f $escapedAlias) -ForegroundColor DarkGray
        Write-Host ("    Remove-NetIPAddress -InterfaceAlias '{0}' -AddressFamily IPv4 -Confirm:`$false -ErrorAction SilentlyContinue" -f $escapedAlias) -ForegroundColor DarkGray
        Write-Host ("    New-NetIPAddress -InterfaceAlias '{0}' -IPAddress {1} -PrefixLength {2}" -f $escapedAlias, $script:ExpectedIPv4, $script:ExpectedPrefixLength) -ForegroundColor DarkGray
        Write-Host '    网关留空：不要加 -DefaultGateway，也不要给该网卡设置 DNS 或默认路由。' -ForegroundColor DarkGray
    }

    if ($otherNics.Count -gt 0) {
        Write-Host '  其他物理网卡（仅用于识别；不用于板端 PC IP，不打印为 ws:// 地址）：' -ForegroundColor DarkGray
        foreach ($nic in $otherNics) {
            $prefixText = ''
            if ($null -ne $nic.PrefixLength) { $prefixText = '/' + [string]$nic.PrefixLength }
            $apipaTag = ''
            if ([bool]$nic.IsApipa) { $apipaTag = '（APIPA，不可用）' }
            Write-Host ("    {0}（{1}）| {2}{3}{4}" -f $nic.Name, $nic.Kind, $nic.IPv4, $prefixText, $apipaTag) -ForegroundColor DarkGray
        }
    }

    # ------------------------------------------------------------------
    # 2. Windows 防火墙入站规则
    # ------------------------------------------------------------------
    Write-Host ''
    Write-Host ('[2/4] 检查 Windows 防火墙入站规则 "{0}"（TCP 8080）...' -f $script:RuleName) -ForegroundColor Cyan
    $isAdmin = Test-IsAdministrator
    if ($isAdmin) {
        Write-Host '  当前 PowerShell 权限: 管理员' -ForegroundColor DarkGray
    } else {
        Write-Host '  当前 PowerShell 权限: 非管理员' -ForegroundColor DarkGray
    }

    $firewallState = Get-DroneFirewallState -Name $script:RuleName
    $firewallReady = ($firewallState.State -eq 'Valid')
    if ($firewallReady) {
        Write-Host ("  [通过] 入站规则 '{0}' 已启用：允许 TCP {1} 入站。" -f $script:RuleName, $script:FirewallPort) -ForegroundColor Green
    } else {
        switch ($firewallState.State) {
            'Missing' {
                Write-Host ("  [未配置] 未找到入站规则 '{0}'。" -f $script:RuleName) -ForegroundColor Yellow
            }
            'Disabled' {
                Write-Host ("  [需启用] 规则 '{0}' 已存在，但处于禁用状态。" -f $script:RuleName) -ForegroundColor Yellow
            }
            'Mismatch' {
                Write-Host ("  [需修复] 规则 '{0}' 存在，但不符合 TCP 8080 入站放行要求: {1}" -f $script:RuleName, $firewallState.Detail) -ForegroundColor Yellow
            }
            default {
                Write-Host ("  [警告] 无法确认防火墙规则状态: {0}" -f $firewallState.Detail) -ForegroundColor Yellow
            }
        }

        $fixCommand = Get-DroneFirewallFixCommand -Name $script:RuleName -State $firewallState.State
        $canModifyFirewall = $firewallState.QueryAvailable -and $isAdmin -and (-not $script:NoFirewallChange)

        if ($canModifyFirewall) {
            try {
                if ($firewallState.State -eq 'Missing') {
                    Write-Host ("  [执行] 正在创建入站规则 '{0}' ..." -f $script:RuleName) -ForegroundColor Yellow
                    New-DroneInboundRule
                } elseif ($firewallState.State -eq 'Disabled') {
                    Write-Host ("  [执行] 正在启用入站规则 '{0}' ..." -f $script:RuleName) -ForegroundColor Yellow
                    Get-NetFirewallRule -ErrorAction Stop | Where-Object { [string]$_.DisplayName -eq $script:RuleName } | Enable-NetFirewallRule -ErrorAction Stop
                } elseif ($firewallState.State -eq 'Mismatch') {
                    Write-Host ("  [执行] 同名规则不符合要求，先移除再重建 '{0}' ..." -f $script:RuleName) -ForegroundColor Yellow
                    Get-NetFirewallRule -ErrorAction Stop | Where-Object { [string]$_.DisplayName -eq $script:RuleName } | Remove-NetFirewallRule -ErrorAction Stop
                    New-DroneInboundRule
                } else {
                    throw ('未知的规则状态: ' + $firewallState.State)
                }
                $afterState = Get-DroneFirewallState -Name $script:RuleName
                if ($afterState.State -eq 'Valid') {
                    $firewallReady = $true
                    Write-Host ("  [完成] 入站规则 '{0}' 已就绪（TCP 8080，允许入站）。" -f $script:RuleName) -ForegroundColor Green
                } else {
                    Write-Host '  [警告] 命令已执行，但复查仍未通过；请手动检查防火墙策略或组策略。' -ForegroundColor Yellow
                    Write-Host '  可复制以下管理员命令修复：' -ForegroundColor Yellow
                    Write-Host ('    ' + (Get-DroneFirewallFixCommand -Name $script:RuleName -State $afterState.State)) -ForegroundColor Yellow
                }
            } catch {
                Write-Host ('  [失败] 修改防火墙规则失败: ' + $_.Exception.Message) -ForegroundColor Red
                Write-Host '  可复制以下管理员命令手动修复：' -ForegroundColor Yellow
                Write-Host ('    ' + $fixCommand) -ForegroundColor Yellow
            }
        } else {
            if ($script:NoFirewallChange) {
                Write-Host '  [只读] 已指定 -NoFirewallChange：本脚本不会创建、启用、删除或修改任何防火墙规则。' -ForegroundColor Yellow
            } elseif (-not $isAdmin) {
                Write-Host '  [需要管理员] 当前不是管理员：不会修改防火墙，也不会在此退出；已继续执行后面的工具探测。' -ForegroundColor Yellow
            } else {
                Write-Host '  [警告] 当前环境无法通过 NetSecurity 模块检查/修改防火墙。' -ForegroundColor Yellow
            }
            Write-Host '  请在“以管理员身份运行”的 PowerShell 中执行以下命令（复制整行）：' -ForegroundColor Yellow
            Write-Host ('    ' + $fixCommand) -ForegroundColor Yellow
            if (-not $isAdmin) {
                # 生成可直接粘贴到任意 PowerShell 窗口的一键提权命令（会弹出 UAC）。
                $elevatePrefix = "Start-Process powershell.exe -Verb RunAs -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File `""
                $elevateSuffix = "`"'"
                $elevateCommand = $elevatePrefix + $script:ScriptFullPath + $elevateSuffix
                Write-Host '  或在本窗口直接执行下面一行，以管理员身份重跑本脚本（弹出 UAC 请点“是”）：' -ForegroundColor Yellow
                Write-Host ('    ' + $elevateCommand) -ForegroundColor Yellow
            }
        }
    }

    # ------------------------------------------------------------------
    # 3. Node.js
    # ------------------------------------------------------------------
    Write-Host ''
    Write-Host '[3/4] 探测 Node.js ...' -ForegroundColor Cyan
    $nodeProbe = Invoke-NodeProbe
    if ($nodeProbe.Ok) {
        Write-Host ("  [OK] Node.js {0}  ({1})" -f $nodeProbe.Version, $nodeProbe.Path) -ForegroundColor Green
    } else {
        Write-Host ('  [警告] ' + $nodeProbe.Message) -ForegroundColor Yellow
        if ($nodeProbe.Found) {
            Write-Host ('        路径: ' + $nodeProbe.Path) -ForegroundColor DarkGray
        } else {
            Write-Host '        请安装 Node.js 18+ 并重新打开终端，直到 node -v 能正常输出版本。' -ForegroundColor Yellow
        }
    }

    # ------------------------------------------------------------------
    # 4. hdc
    # ------------------------------------------------------------------
    Write-Host ''
    Write-Host '[4/4] 探测 hdc.exe ...' -ForegroundColor Cyan
    $hdcFullPath = Resolve-FullFilePath -PathText $HdcPath
    $hdcProbe = Invoke-HdcVersionProbe -ExePath $hdcFullPath
    if ($hdcProbe.Ok) {
        Write-Host ("  [OK] hdc: {0}  ({1})" -f $hdcProbe.Version, $hdcProbe.Path) -ForegroundColor Green
    } else {
        Write-Host ('  [警告] ' + $hdcProbe.Message) -ForegroundColor Yellow
        Write-Host '        请确认 OpenHarmony 工具链已安装，或用 -HdcPath 指定实际的 hdc.exe。' -ForegroundColor Yellow
    }

    # ------------------------------------------------------------------
    # 摘要
    # ------------------------------------------------------------------
    Write-Host ''
    Write-Host '==================== 自检结果摘要 ====================' -ForegroundColor Cyan
    Write-Host ("  板端通信网卡 : {0}（目标 {1}/{2}）" -f $script:InterfaceAlias, $script:ExpectedIPv4, $script:ExpectedPrefixLength)
    if ($selectedReady) {
        Write-Host ("  板端地址     : ws://{0}:8080/ws（已就绪）" -f $script:ExpectedIPv4) -ForegroundColor Green
    } elseif ($selectedRejectedWireless) {
        Write-Host "  板端地址     : 未就绪（选择的是无线网卡；WLAN 仅联网，请改用有线以太网）" -ForegroundColor Yellow
    } else {
        Write-Host ("  板端地址     : 未就绪；目标 ws://{0}:8080/ws（见上方 APIPA/静态 IP 提示）" -f $script:ExpectedIPv4) -ForegroundColor Yellow
    }
    if ($firewallReady) {
        Write-Host ("  防火墙 TCP 8080: 已就绪（{0}）" -f $script:RuleName) -ForegroundColor Green
    } elseif ($script:NoFirewallChange) {
        Write-Host ("  防火墙 TCP 8080: 未改动（-NoFirewallChange）") -ForegroundColor Yellow
    } else {
        Write-Host ("  防火墙 TCP 8080: 需按上面的管理员命令处理（{0}）" -f $script:RuleName) -ForegroundColor Yellow
    }
    Write-Host ("  Node.js      : {0}" -f $(if ($nodeProbe.Ok) { $nodeProbe.Version } else { '未就绪' }))
    Write-Host ("  hdc          : {0}" -f $(if ($hdcProbe.Ok) { $hdcProbe.Version } else { '未就绪' }))
    Write-Host '======================================================' -ForegroundColor Cyan
    Write-Host '下一步: 在 DevEco Studio 编译并签名统一的 signed HAP 后，运行 scripts\deploy_5boards.ps1。' -ForegroundColor DarkGray
    Write-Host '        （建议先加 -DryRun 只读预览计划命令，确认设备列表后再执行完整部署。）' -ForegroundColor DarkGray
    Write-Host ''
    exit 0
} catch {
    Write-Host ('[错误] 自检过程中发生未预期异常: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
