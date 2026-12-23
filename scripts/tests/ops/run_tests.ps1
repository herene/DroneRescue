#requires -Version 5.1
<#
.SYNOPSIS
    DroneRescue M5 运维脚本自测：仅使用 fake hdc / 模拟状态，不安装、不启动任何真板。

.DESCRIPTION
    覆盖：
      - setup_firewall.ps1 与 deploy_5boards.ps1 的 PowerShell 解析器语法检查、UTF-8 BOM 检查；
      - 默认参数与关键契约（默认 signed HAP / 默认 hdc 路径 / DryRun / NoFirewallChange）；
      - setup_firewall.ps1：有线网卡选择（默认“以太网”）、APIPA 明确告警且不当作可用地址、
        目标 10.77.0.10/24 与 ws://10.77.0.10:8080/ws、不把 WLAN 当板端地址、虚拟网卡排除、
        非管理员提示与可复制管理员命令、只读开关、hdc/node 缺失时继续工具探测；
      - deploy_5boards.ps1：HAP 缺失/非 signed/为空、hdc 缺失、3 台成功、3 台部分失败、
        hdc 退出码 0 但输出 [Fail]、DryRun 不写设备、空列表、list 异常/daemon 提示、汇总表与退出码。

    安全红线：
      - 所有部署/版本探测调用都指向 scripts\tests\ops\fake_hdc.cmd（模拟 hdc），绝不指向真实 hdc.exe。
      - 所有 setup_firewall.ps1 调用都带 -NoFirewallChange；唯一的“默认非管理员分支”测试
        仅在当前进程不是管理员时运行，且使用随机不存在的规则名，因此不会修改防火墙。
      - 不调用 install / power-shell / aa 的真实路径，不对真实设备做任何写操作。

.PARAMETER PowerShellExe
    运行被测子脚本所用的 PowerShell 可执行文件。默认使用当前宿主（powershell.exe 或 pwsh.exe）。

.PARAMETER KeepTemp
    保留临时测试目录（HAP 占位文件、fake hdc 状态与日志）便于排查。

.EXAMPLE
    powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File .\scripts\tests\ops\run_tests.ps1

.EXAMPLE
    pwsh -NoLogo -NoProfile -File .\scripts\tests\ops\run_tests.ps1

.NOTES
    退出码：0 = 全部测试通过；1 = 有测试失败。测试只验证脚本逻辑与模拟流程，
    不等于真实五板真机验收；真实五板安装/启动仍需在连接 RoboPi 后执行 deploy_5boards.ps1 验证。
#>
[CmdletBinding()]
param(
    [string]$PowerShellExe = '',
    [switch]$KeepTemp
)

$ErrorActionPreference = 'Stop'
try {
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    if ([Console]::IsOutputRedirected) {
        [Console]::OutputEncoding = $utf8NoBom
    }
    $OutputEncoding = $utf8NoBom
} catch { }

# ---------------------------------------------------------------------------
# 路径与运行环境
# ---------------------------------------------------------------------------
$script:SelfPath = $PSCommandPath
if ([string]::IsNullOrWhiteSpace($script:SelfPath)) { $script:SelfPath = $MyInvocation.MyCommand.Path }
$script:OpsDir = $PSScriptRoot
$script:ProjectRoot = [System.IO.Path]::GetFullPath((Join-Path -Path $PSScriptRoot -ChildPath '..\..\..'))
$script:ScriptsDir = Join-Path -Path $script:ProjectRoot -ChildPath 'scripts'
$script:SetupScript = Join-Path -Path $script:ScriptsDir -ChildPath 'setup_firewall.ps1'
$script:DeployScript = Join-Path -Path $script:ScriptsDir -ChildPath 'deploy_5boards.ps1'
$script:FakeHdcCmd = Join-Path -Path $script:OpsDir -ChildPath 'fake_hdc.cmd'
$script:FakeHdcPs1 = Join-Path -Path $script:OpsDir -ChildPath 'fake_hdc.ps1'

foreach ($required in @($script:SetupScript, $script:DeployScript, $script:FakeHdcCmd, $script:FakeHdcPs1)) {
    if (-not (Test-Path -LiteralPath $required -PathType Leaf)) {
        throw ('缺少自测所需文件: ' + $required)
    }
}

if ([string]::IsNullOrWhiteSpace($PowerShellExe)) {
    try {
        $PowerShellExe = [System.Diagnostics.Process]::GetCurrentProcess().MainModule.FileName
    } catch {
        $PowerShellExe = 'powershell.exe'
    }
}
if (-not (Test-Path -LiteralPath $PowerShellExe -PathType Leaf)) {
    $resolved = Get-Command -Name $PowerShellExe -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -eq $resolved) { throw ('找不到 PowerShell 可执行文件: ' + $PowerShellExe) }
    $PowerShellExe = [string]$resolved.Source
}
$script:ChildPowerShell = $PowerShellExe

$script:TempRoot = Join-Path -Path ([System.IO.Path]::GetTempPath()) -ChildPath ('DroneRescue-ops-tests-' + [Guid]::NewGuid().ToString('N'))
$script:WorkDir = Join-Path -Path $script:TempRoot -ChildPath 'work dir'
New-Item -ItemType Directory -Path $script:WorkDir -Force | Out-Null

$script:SignedHap = Join-Path -Path $script:WorkDir -ChildPath 'entry-default-signed.hap'
$script:UnsignedHap = Join-Path -Path $script:WorkDir -ChildPath 'entry-default-unsigned.hap'
$script:EmptyHap = Join-Path -Path $script:WorkDir -ChildPath 'empty-signed.hap'
$script:MissingHap = Join-Path -Path $script:WorkDir -ChildPath 'does-not-exist-signed.hap'
$script:MissingHdc = Join-Path -Path $script:WorkDir -ChildPath 'does-not-exist-hdc.exe'
$script:DefaultHap = [System.IO.Path]::GetFullPath((Join-Path -Path $script:ProjectRoot -ChildPath 'ohos-client\entry\build\default\outputs\default\entry-default-signed.hap'))
$script:UniqueRule = 'DroneRescue-TCP-8080-TestOnly-' + [Guid]::NewGuid().ToString('N')

[System.IO.File]::WriteAllText($script:SignedHap, 'FAKE HAP FOR AUTOMATED SIMULATION TESTS ONLY - NOT A REAL HAP')
[System.IO.File]::WriteAllText($script:UnsignedHap, 'FAKE UNSIGNED HAP FOR NEGATIVE TESTS ONLY')
[System.IO.File]::WriteAllText($script:EmptyHap, '')

# ---------------------------------------------------------------------------
# 通用工具函数
# ---------------------------------------------------------------------------
function ConvertTo-ProcessArgument {
    param([string]$Value)
    if ($null -eq $Value) { $Value = '' }
    if ($Value.Length -eq 0) { return '""' }
    if ($Value -notmatch '[\s"]') { return $Value }
    $escaped = $Value -replace '(\\*)"', '$1$1\"'
    $escaped = $escaped -replace '(\\+)$', '$1$1'
    return ('"' + $escaped + '"')
}

function Invoke-ChildScript {
    param(
        [Parameter(Mandatory = $true)][string]$ScriptPath,
        [string[]]$Arguments = @(),
        [hashtable]$Environment = @{},
        [string]$WorkingDirectory = ''
    )
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $script:ChildPowerShell
    $argumentLine = '-NoLogo -NoProfile -ExecutionPolicy Bypass -File ' + (ConvertTo-ProcessArgument -Value $ScriptPath)
    if ($Arguments.Count -gt 0) {
        $quotedArgs = @()
        foreach ($argument in $Arguments) {
            $quotedArgs += (ConvertTo-ProcessArgument -Value ([string]$argument))
        }
        $argumentLine += ' ' + ($quotedArgs -join ' ')
    }
    $psi.Arguments = $argumentLine
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    $psi.StandardOutputEncoding = New-Object System.Text.UTF8Encoding($false)
    $psi.StandardErrorEncoding = New-Object System.Text.UTF8Encoding($false)
    if (-not [string]::IsNullOrWhiteSpace($WorkingDirectory)) { $psi.WorkingDirectory = $WorkingDirectory }
    foreach ($key in $Environment.Keys) {
        $psi.EnvironmentVariables[[string]$key] = [string]$Environment[$key]
    }

    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $psi
    [void]$process.Start()
    $stdoutTask = $process.StandardOutput.ReadToEndAsync()
    $stderrTask = $process.StandardError.ReadToEndAsync()
    $finished = $process.WaitForExit(120000)
    if (-not $finished) {
        try { $process.Kill() } catch { }
        throw ('子进程执行超时（120 秒）: ' + $ScriptPath)
    }
    $stdout = $stdoutTask.Result
    $stderr = $stderrTask.Result
    $exitCode = $process.ExitCode
    $process.Dispose()

    return [pscustomobject]@{
        ExitCode = $exitCode
        StdOut   = $stdout
        StdErr   = $stderr
        All      = ($stdout + "`n" + $stderr)
    }
}

function New-FakeScenario {
    param(
        [Parameter(Mandatory = $true)][string]$Name,
        [string[]]$Devices = @(),
        [System.Collections.IDictionary]$Failures = $null,
        [System.Collections.IDictionary]$List = $null
    )
    $statePath = Join-Path -Path $script:WorkDir -ChildPath ($Name + '.state.json')
    $logPath = Join-Path -Path $script:WorkDir -ChildPath ($Name + '.log.jsonl')
    if (Test-Path -LiteralPath $logPath) { Remove-Item -LiteralPath $logPath -Force }

    $state = [ordered]@{ devices = @($Devices) }
    if (($null -ne $Failures) -and ($Failures.Count -gt 0)) { $state['failures'] = $Failures }
    if ($null -ne $List) { $state['list'] = $List }
    $json = $state | ConvertTo-Json -Depth 10
    [System.IO.File]::WriteAllText($statePath, $json, (New-Object System.Text.UTF8Encoding($false)))

    return [pscustomobject]@{
        StatePath   = $statePath
        LogPath     = $logPath
        Environment = @{ FAKE_HDC_STATE = $statePath; FAKE_HDC_LOG = $logPath }
    }
}

function Get-FakeLog {
    param([Parameter(Mandatory = $true)][string]$LogPath)
    if (-not (Test-Path -LiteralPath $LogPath -PathType Leaf)) { return @() }
    $entries = New-Object System.Collections.Generic.List[object]
    foreach ($line in @(Get-Content -LiteralPath $LogPath -Encoding UTF8)) {
        $trim = ([string]$line).Trim()
        if ($trim.Length -eq 0) { continue }
        $trim = $trim.TrimStart([char]0xFEFF)
        $entries.Add(($trim | ConvertFrom-Json))
    }
    return @($entries.ToArray())
}

function Assert-True {
    param([bool]$Condition, [string]$Message)
    if (-not $Condition) { throw $Message }
}

function Assert-Equal {
    param($Expected, $Actual, [string]$Message)
    if ($Expected -cne $Actual) {
        throw ("{0}`n    expected: [{1}]`n    actual:   [{2}]" -f $Message, $Expected, $Actual)
    }
}

function Assert-SequenceEqual {
    param([object[]]$Expected, [object[]]$Actual, [string]$Message)
    $expectedText = @($Expected | ForEach-Object { [string]$_ })
    $actualText = @($Actual | ForEach-Object { [string]$_ })
    if ($expectedText.Count -ne $actualText.Count) {
        throw ("{0}`n    count expected {1}, actual {2}`n    expected: [{3}]`n    actual:   [{4}]" -f $Message, $expectedText.Count, $actualText.Count, ($expectedText -join ' | '), ($actualText -join ' | '))
    }
    for ($index = 0; $index -lt $expectedText.Count; $index++) {
        if ($expectedText[$index] -cne $actualText[$index]) {
            throw ("{0}`n    at index {1}: expected [{2}], actual [{3}]`n    expected all: [{4}]`n    actual all:   [{5}]" -f $Message, $index, $expectedText[$index], $actualText[$index], ($expectedText -join ' | '), ($actualText -join ' | '))
        }
    }
}

function Get-TableRowValues {
    param([string]$Text, [string]$DeviceId)
    $pattern = '^' + [regex]::Escape($DeviceId) + '\s+'
    foreach ($line in ($Text -split "`r?`n")) {
        $trim = $line.Trim()
        if ($trim -match $pattern) {
            $parts = @($trim -split '\s+')
            if ($parts.Count -eq 6) { return $parts }
        }
    }
    return $null
}

function Test-IsAdministratorLocal {
    try {
        $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
        $principal = New-Object System.Security.Principal.WindowsPrincipal($identity)
        return $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)
    } catch {
        return $false
    }
}

function Get-FirewallRuleCount {
    param([string]$Name)
    if ($null -eq (Get-Command -Name 'Get-NetFirewallRule' -ErrorAction SilentlyContinue)) { return -1 }
    try {
        return @(Get-NetFirewallRule -ErrorAction Stop | Where-Object { [string]$_.DisplayName -eq $Name }).Count
    } catch {
        return -1
    }
}

function Get-VirtualAdapterIPv4List {
    $ips = @()
    if ($null -eq (Get-Command -Name 'Get-NetAdapter' -ErrorAction SilentlyContinue)) { return @() }
    if ($null -eq (Get-Command -Name 'Get-NetIPAddress' -ErrorAction SilentlyContinue)) { return @() }
    try {
        $adapters = @(Get-NetAdapter -ErrorAction Stop)
    } catch {
        return @()
    }
    foreach ($adapter in $adapters) {
        $propertyNames = @($adapter.PSObject.Properties | ForEach-Object { $_.Name })
        $isVirtual = $false
        if (($propertyNames -contains 'Virtual') -and [bool]$adapter.Virtual) { $isVirtual = $true }
        if (($propertyNames -contains 'HardwareInterface') -and (-not [bool]$adapter.HardwareInterface)) { $isVirtual = $true }
        if (-not $isVirtual) { continue }
        foreach ($ip in @(Get-NetIPAddress -InterfaceIndex $adapter.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue)) {
            if ($null -ne $ip.IPAddress) { $ips += [string]$ip.IPAddress }
        }
    }
    return @($ips | Select-Object -Unique)
}

function Get-ScriptParamDefaults {
    param([Parameter(Mandatory = $true)][string]$File)
    $tokens = $null
    $parseErrors = $null
    $ast = [System.Management.Automation.Language.Parser]::ParseFile($File, [ref]$tokens, [ref]$parseErrors)
    $map = @{}
    if ($null -ne $ast.ParamBlock) {
        foreach ($parameter in $ast.ParamBlock.Parameters) {
            $key = [string]$parameter.Name.VariablePath.UserPath
            $value = ''
            if ($null -ne $parameter.DefaultValue) { $value = $parameter.DefaultValue.Extent.Text }
            $map[$key] = $value
        }
    }
    return $map
}

function Format-FailureContext {
    param($Result)
    $context = ''
    if ($null -ne $Result) {
        $context = "`n--- exit code: $($Result.ExitCode) ---`n--- stdout ---`n$($Result.StdOut)`n--- stderr ---`n$($Result.StdErr)"
        if ($context.Length -gt 5000) { $context = $context.Substring(0, 5000) + "`n...（截断）" }
    }
    return $context
}

# ---------------------------------------------------------------------------
# 测试用例
# ---------------------------------------------------------------------------
function Test-ParserSyntax {
    $files = @($script:SetupScript, $script:DeployScript, $script:FakeHdcPs1, $script:SelfPath)
    foreach ($file in $files) {
        $tokens = $null
        $errors = $null
        [void][System.Management.Automation.Language.Parser]::ParseFile($file, [ref]$tokens, [ref]$errors)
        $errorCount = 0
        if ($null -ne $errors) { $errorCount = @($errors).Count }
        if ($errorCount -gt 0) {
            $messages = @($errors | ForEach-Object { ('line {0}: {1}' -f $_.Extent.StartLineNumber, $_.Message) }) -join ' | '
            throw ("PowerShell 解析器发现语法错误: {0}: {1}" -f $file, $messages)
        }
    }
    Write-Host '  解析通过: setup_firewall.ps1 / deploy_5boards.ps1 / fake_hdc.ps1 / run_tests.ps1'
}

function Test-Utf8Bom {
    $files = @($script:SetupScript, $script:DeployScript, $script:FakeHdcPs1, $script:SelfPath)
    foreach ($file in $files) {
        $bytes = [System.IO.File]::ReadAllBytes($file)
        $hasBom = ($bytes.Length -ge 3) -and ($bytes[0] -eq 0xEF) -and ($bytes[1] -eq 0xBB) -and ($bytes[2] -eq 0xBF)
        Assert-True $hasBom ("中文 .ps1 缺少 UTF-8 BOM: " + $file)
    }
    Write-Host '  UTF-8 BOM 检查通过（4 个 .ps1）'
}

function Test-StaticDefaultsAndContract {
    $deployParams = Get-ScriptParamDefaults -File $script:DeployScript
    $setupParams = Get-ScriptParamDefaults -File $script:SetupScript

    Assert-True ($deployParams.ContainsKey('HapPath')) 'deploy_5boards.ps1 缺少 -HapPath 参数'
    Assert-True ($deployParams.ContainsKey('HdcPath')) 'deploy_5boards.ps1 缺少 -HdcPath 参数'
    Assert-True ($deployParams.ContainsKey('DryRun')) 'deploy_5boards.ps1 缺少 -DryRun 开关'
    Assert-True ($deployParams['HdcPath'] -match 'D:\\OH61\\ohos-toolchains-6\.1\.0\.31\\windows\\toolchains\\hdc\.exe') 'deploy 默认 HdcPath 与实测工具链路径不一致'

    Assert-True ($setupParams.ContainsKey('HdcPath')) 'setup_firewall.ps1 缺少 -HdcPath 参数'
    Assert-True ($setupParams.ContainsKey('RuleName')) 'setup_firewall.ps1 缺少 -RuleName 参数'
    Assert-True ($setupParams.ContainsKey('NoFirewallChange')) 'setup_firewall.ps1 缺少 -NoFirewallChange 只读开关'
    Assert-True ($setupParams.ContainsKey('InterfaceAlias')) 'setup_firewall.ps1 缺少 -InterfaceAlias 参数（应可指定“以太网”）'
    Assert-True ($setupParams.ContainsKey('ExpectedIPv4')) 'setup_firewall.ps1 缺少 -ExpectedIPv4 参数（默认 10.77.0.10）'
    Assert-True ($setupParams.ContainsKey('PrefixLength')) 'setup_firewall.ps1 缺少 -PrefixLength 参数（默认 24）'
    Assert-True ($setupParams['RuleName'] -match 'DroneRescue-TCP-8080') 'setup 默认防火墙规则名不是 DroneRescue-TCP-8080'
    Assert-True ($setupParams['HdcPath'] -match 'D:\\OH61\\ohos-toolchains-6\.1\.0\.31\\windows\\toolchains\\hdc\.exe') 'setup 默认 HdcPath 与实测工具链路径不一致'
    Assert-True ($setupParams['InterfaceAlias'] -match '以太网') 'setup 默认 InterfaceAlias 不是“以太网”'
    Assert-True ($setupParams['ExpectedIPv4'] -match '10\.77\.0\.10') 'setup 默认 ExpectedIPv4 不是 10.77.0.10'
    Assert-True ($setupParams['PrefixLength'] -match '24') 'setup 默认 PrefixLength 不是 24'

    $deployText = [System.IO.File]::ReadAllText($script:DeployScript, [System.Text.Encoding]::UTF8)
    $defaultHapFragment = 'Join-Path -Path $PSScriptRoot -ChildPath ''..\ohos-client\entry\build\default\outputs\default\entry-default-signed.hap'''
    Assert-True ($deployText.Contains($defaultHapFragment)) 'deploy 默认 HapPath 未基于 $PSScriptRoot 指向约定的 signed HAP 输出'
    Assert-True ($deployText -match 'com\.ache\.aeromesh') 'deploy 脚本未包含包名 com.ache.aeromesh'
    Assert-True ($deployText -match 'EntryAbility') 'deploy 脚本未包含 EntryAbility'
    Assert-True ($deployText -match '1800000') 'deploy 脚本未包含 30 分钟防熄屏超时 1800000'
    $setupText = [System.IO.File]::ReadAllText($script:SetupScript, [System.Text.Encoding]::UTF8)
    Assert-True ($setupText -match 'APIPA') 'setup 脚本未包含 APIPA 明确告警'
    Assert-True ($setupText -match '10\.77\.0\.10') 'setup 脚本未包含有线板端目标 10.77.0.10'
    Assert-True ($setupText -match 'ws://\{0\}:8080/ws') 'setup 脚本未包含 ws://<IP>:8080/ws 目标格式'
    Assert-True ($setupText -match 'WLAN') 'setup 脚本未提示 WLAN 不能当板端 PC IP'
    Write-Host '  静态契约通过: 默认 signed HAP / hdc 路径 / DryRun / NoFirewallChange / 有线网卡与 APIPA 目标'
}

function Test-SetupReadOnlyNoChange {
    $scenario = New-FakeScenario -Name 'setup-readonly' -Devices @()
    $result = Invoke-ChildScript -ScriptPath $script:SetupScript `
        -Arguments @('-InterfaceAlias', '以太网', '-NoFirewallChange', '-RuleName', $script:UniqueRule, '-HdcPath', $script:FakeHdcCmd) `
        -Environment $scenario.Environment
    Assert-Equal 0 $result.ExitCode ('setup -NoFirewallChange 应返回 0' + (Format-FailureContext $result))
    $out = $result.StdOut

    Assert-True ($out -match '以太网') 'setup 输出未体现指定的「以太网」网卡'
    Assert-True ($out -match '10\.77\.0\.10/24') 'setup 输出缺少有线目标 10.77.0.10/24'
    Assert-True ($out -match 'ws://10\.77\.0\.10:8080/ws') 'setup 输出缺少目标 ws://10.77.0.10:8080/ws'

    $ethIps = @(Get-NetIPAddress -InterfaceAlias '以太网' -AddressFamily IPv4 -ErrorAction SilentlyContinue)
    $apipaIps = @($ethIps | Where-Object { [string]$_.IPAddress -like '169.254.*' })
    $expectedIps = @($ethIps | Where-Object { [string]$_.IPAddress -eq '10.77.0.10' -and [int]$_.PrefixLength -eq 24 })
    if ($apipaIps.Count -gt 0) {
        foreach ($apipaIp in $apipaIps) {
            Assert-True ($out.Contains([string]$apipaIp.IPAddress)) ('APIPA 地址被静默排除: ' + $apipaIp.IPAddress)
        }
        Assert-True ($out -match 'APIPA') '检测到 169.254.* 时必须明确打印 APIPA 告警'
        Assert-True ($out -notmatch 'ws://169\.254\.') '不得把 APIPA 地址打印为 ws:// 板端地址'
        Assert-True ($out -match '未就绪') 'APIPA 情况下板端地址应标为未就绪'
    } elseif ($expectedIps.Count -gt 0) {
        Assert-True ($out -match '已就绪') '以太网已配置 10.77.0.10/24 时应显示已就绪'
        Assert-True ($out -match '\[通过\]\s+网卡') '以太网配置正确时应给出通过提示'
    } else {
        Assert-True ($out -match '不是约定') '以太网是其它 IPv4 时应说明与约定地址不一致'
        Assert-True ($out -notmatch '\[通过\]\s+网卡') '以太网非约定地址时不应标为已就绪'
    }

    $wlanIps = @(Get-NetIPAddress -InterfaceAlias 'WLAN' -AddressFamily IPv4 -ErrorAction SilentlyContinue | ForEach-Object { [string]$_.IPAddress })
    foreach ($wlanIp in $wlanIps) {
        Assert-True ($out -notmatch ('ws://' + [regex]::Escape($wlanIp) + ':8080/ws')) ('输出把 WLAN 地址当成了板端 ws 地址: ' + $wlanIp)
    }

    $virtualIps = @(Get-VirtualAdapterIPv4List)
    if ($virtualIps.Count -gt 0) {
        $printedIpMatches = [regex]::Matches($out, '\b(?:\d{1,3}\.){3}\d{1,3}\b')
        $printedIps = @($printedIpMatches | ForEach-Object { $_.Value } | Select-Object -Unique)
        foreach ($virtualIp in $virtualIps) {
            Assert-True ($printedIps -notcontains $virtualIp) ('输出把虚拟网卡 IPv4 当成了可用地址: ' + $virtualIp)
        }
    }

    Assert-True ($out -match 'Node\.js') 'setup 输出缺少 Node.js 探测段落'
    Assert-True ($out -match '9\.9\.9-test') 'setup 未用 fake hdc 打印 hdc -v 版本'
    Assert-True ($out -match '-NoFirewallChange') 'setup 未提示只读模式 -NoFirewallChange'
    Assert-True ($out -match [regex]::Escape("New-NetFirewallRule -DisplayName '" + $script:UniqueRule + "'")) 'setup 未打印可复制的管理员建规则命令'

    $ruleCount = Get-FirewallRuleCount -Name $script:UniqueRule
    if ($ruleCount -ge 0) {
        Assert-Equal 0 $ruleCount '只读模式下不应创建任何防火墙规则'
    }

    $log = @(Get-FakeLog -LogPath $scenario.LogPath)
    Assert-True ($log.Count -ge 1 -and $log[$log.Count - 1].action -eq 'version') 'setup 应只调用 fake hdc -v 做版本探测'
    Assert-True (@($log | Where-Object { $_.action -in @('install', 'wakeup', 'timeout', 'start') }).Count -eq 0) 'setup 不应调用任何设备写命令'
    Write-Host '  setup：-NoFirewallChange 只读、以太网选择、APIPA 显式显示、目标 ws 地址、管理员命令、工具探测均符合预期'
}

function Test-SetupEthernetApipaWarning {
    $ethIps = @(Get-NetIPAddress -InterfaceAlias '以太网' -AddressFamily IPv4 -ErrorAction SilentlyContinue)
    $apipaIps = @($ethIps | Where-Object { [string]$_.IPAddress -like '169.254.*' })
    if ($apipaIps.Count -eq 0) {
        Write-Host '  [SKIP] 当前“以太网”不是 APIPA（可能已设为静态地址），本机不强制构造 APIPA 状态' -ForegroundColor Yellow
        return
    }

    $scenario = New-FakeScenario -Name 'setup-ethernet-apipa' -Devices @()
    $result = Invoke-ChildScript -ScriptPath $script:SetupScript `
        -Arguments @('-InterfaceAlias', '以太网', '-ExpectedIPv4', '10.77.0.10', '-PrefixLength', '24', '-NoFirewallChange', '-RuleName', $script:UniqueRule, '-HdcPath', $script:FakeHdcCmd) `
        -Environment $scenario.Environment
    Assert-Equal 0 $result.ExitCode ('APIPA 场景 setup 应正常完成并返回 0' + (Format-FailureContext $result))
    $out = $result.StdOut

    foreach ($apipaIp in $apipaIps) {
        Assert-True ($out.Contains([string]$apipaIp.IPAddress)) ('APIPA 地址未明确显示: ' + $apipaIp.IPAddress)
    }
    Assert-True ($out -match 'APIPA 警告') 'APIPA 情况必须打印显式 APIPA 警告'
    Assert-True ($out -match '链路可能已连通') 'APIPA 提示应说明链路存在但地址未分配'
    Assert-True ($out -match '不能作为板端 PC IP') 'APIPA 提示应明确不能作为板端 PC IP'
    Assert-True ($out -notmatch 'ws://169\.254\.') '不得输出 ws://169.254.* 作为可用板端地址'
    Assert-True ($out -match '\[目标未就绪\]') 'APIPA 场景应标明目标未就绪'
    Assert-True ($out -match 'ws://10\.77\.0\.10:8080/ws') '应给出待配置后的目标 ws://10.77.0.10:8080/ws'
    Assert-True ($out -match '默认网关留空') '应提示有线口默认网关留空'
    Assert-True ($out.Contains("New-NetIPAddress -InterfaceAlias '以太网' -IPAddress 10.77.0.10 -PrefixLength 24")) 'APIPA 时应给出静态 IP 参考命令'
    Assert-True ($out -notmatch '\[通过\]\s+网卡') 'APIPA 场景绝不能标记为已就绪'
    $log = @(Get-FakeLog -LogPath $scenario.LogPath)
    Assert-True (($log.Count -ge 1) -and ($log[$log.Count - 1].action -eq 'version')) 'APIPA 场景应只调用 fake hdc -v'
    Write-Host '  setup：以太网 APIPA 被显式显示并告警，不伪装成可用板端地址；目标与静态设置命令清晰'
}

function Test-SetupMissingNamedInterface {
    $scenario = New-FakeScenario -Name 'setup-missing-interface' -Devices @()
    $missingName = 'DroneRescue-NoSuchNic-' + [guid]::NewGuid().ToString('N')
    $result = Invoke-ChildScript -ScriptPath $script:SetupScript `
        -Arguments @('-InterfaceAlias', $missingName, '-NoFirewallChange', '-RuleName', $script:UniqueRule, '-HdcPath', $script:FakeHdcCmd) `
        -Environment $scenario.Environment
    Assert-Equal 0 $result.ExitCode ('指定不存在的网卡时 setup 应清晰提示并继续，不崩溃退出' + (Format-FailureContext $result))
    $out = $result.StdOut
    Assert-True ($out.Contains($missingName)) '不存在的网卡名应出现在提示中'
    Assert-True ($out -match '未找到名为') '不存在的网卡应有清晰警告'
    Assert-True ($out -match '\[目标未就绪\]') '网卡不存在时应标明目标未就绪'
    Assert-True ($out -match 'ws://10\.77\.0\.10:8080/ws') '网卡不存在时仍应给出部署目标地址'
    Assert-True ($out -notmatch '\[通过\]\s+网卡') '网卡不存在时不得标记为已就绪'
    Write-Host '  setup：-InterfaceAlias 可指定网卡；名称不存在时给出清单与未就绪提示，不伪报通过'
}

function Test-SetupRejectsWirelessInterface {
    $wlanIps = @(Get-NetIPAddress -InterfaceAlias 'WLAN' -AddressFamily IPv4 -ErrorAction SilentlyContinue | ForEach-Object { [string]$_.IPAddress })
    if ($wlanIps.Count -eq 0) {
        Write-Host '  [SKIP] 本机没有带 IPv4 的 WLAN 网卡，跳过无线口拒绝测试' -ForegroundColor Yellow
        return
    }
    $scenario = New-FakeScenario -Name 'setup-reject-wlan' -Devices @()
    $result = Invoke-ChildScript -ScriptPath $script:SetupScript `
        -Arguments @('-InterfaceAlias', 'WLAN', '-NoFirewallChange', '-RuleName', $script:UniqueRule, '-HdcPath', $script:FakeHdcCmd) `
        -Environment $scenario.Environment
    Assert-Equal 0 $result.ExitCode ('指定 WLAN 时 setup 应清晰拒绝并继续，不崩溃' + (Format-FailureContext $result))
    $out = $result.StdOut
    Assert-True ($out -match '无线网卡') '指定 WLAN 时应明确提示这是无线网卡'
    Assert-True ($out -match 'WLAN 仅用于上网') '应明确 WLAN 仅用于上网、不能当板端通信口'
    Assert-True ($out -notmatch "New-NetIPAddress -InterfaceAlias 'WLAN'") '不得为 WLAN 生成设置静态 IP 的参考命令'
    foreach ($wlanIp in $wlanIps) {
        Assert-True ($out -notmatch ('ws://' + [regex]::Escape($wlanIp) + ':8080/ws')) ('不得把 WLAN 地址输出为板端 ws 地址: ' + $wlanIp)
    }
    Assert-True ($out -match '未就绪') '指定无线口时板端地址应标为未就绪'
    Assert-True ($out -notmatch '\[通过\]\s+网卡') '指定无线口时不得标为已就绪'
    Write-Host '  setup：-InterfaceAlias 指向 WLAN 时被明确拒绝，不生成静态配置命令、不输出 WLAN ws 地址'
}

function Test-SetupDefaultNonAdmin {
    if (Test-IsAdministratorLocal) {
        Write-Host '  [SKIP] 当前会话是管理员：不运行默认写分支，避免修改本机防火墙（-NoFirewallChange 用例已覆盖检查逻辑）' -ForegroundColor Yellow
        return
    }
    $scenario = New-FakeScenario -Name 'setup-default-nonadmin' -Devices @()
    $result = Invoke-ChildScript -ScriptPath $script:SetupScript `
        -Arguments @('-RuleName', $script:UniqueRule, '-HdcPath', $script:FakeHdcCmd) `
        -Environment $scenario.Environment
    Assert-Equal 0 $result.ExitCode ('非管理员运行默认 setup 不应失败退出' + (Format-FailureContext $result))
    $out = $result.StdOut
    Assert-True ($out -match '非管理员') '默认非管理员输出应明确当前权限'
    Assert-True ($out -match '继续') '非管理员提示应说明继续工具探测'
    Assert-True ($out -match [regex]::Escape("New-NetFirewallRule -DisplayName '" + $script:UniqueRule + "'")) '非管理员默认路径应打印可复制管理员命令'
    Assert-True ($out -match '9\.9\.9-test') '非管理员默认路径应继续探测 hdc'
    Assert-True ($out -match 'Node\.js') '非管理员默认路径应继续探测 Node.js'
    Assert-True ($out -match 'Start-Process powershell\.exe -Verb RunAs') '非管理员默认路径应打印一键提权重跑命令'

    $ruleCount = Get-FirewallRuleCount -Name $script:UniqueRule
    if ($ruleCount -ge 0) {
        Assert-Equal 0 $ruleCount '非管理员运行不应创建防火墙规则'
    }
    Write-Host '  setup：非管理员默认分支未退出，打印管理员命令并继续探测工具'
}

function Test-SetupMissingHdcStillProbes {
    $result = Invoke-ChildScript -ScriptPath $script:SetupScript `
        -Arguments @('-NoFirewallChange', '-RuleName', $script:UniqueRule, '-HdcPath', $script:MissingHdc)
    Assert-Equal 0 $result.ExitCode ('hdc 缺失时 setup 应继续并以 0 结束' + (Format-FailureContext $result))
    $out = $result.StdOut
    Assert-True ($out -match '未找到 hdc') 'hdc 缺失时应给出清晰提示'
    Assert-True ($out -match [regex]::Escape('does-not-exist-hdc.exe')) 'hdc 缺失提示应包含指定路径'
    Assert-True ($out -match 'Node\.js') 'hdc 缺失后仍应执行 Node.js 探测'
    Write-Host '  setup：hdc 缺失时提示清晰、退出码 0，并继续 Node.js 探测'
}

function Test-SetupMissingNodeContinues {
    $result = Invoke-ChildScript -ScriptPath $script:SetupScript `
        -Arguments @('-NoFirewallChange', '-RuleName', $script:UniqueRule, '-HdcPath', $script:FakeHdcCmd) `
        -Environment @{ Path = 'C:\Windows\System32;C:\Windows' }
    Assert-Equal 0 $result.ExitCode ('node 缺失时 setup 应继续并以 0 结束' + (Format-FailureContext $result))
    $out = $result.StdOut
    Assert-True ($out -match '未找到 Node\.js') 'node 不在 PATH 时应给出清晰提示'
    Assert-True ($out -match '9\.9\.9-test') 'node 缺失后仍应探测 hdc'
    Write-Host '  setup：node 不在 PATH 时提示清晰、退出码 0，并继续 hdc 探测'
}

function Test-DeployMissingHap {
    $scenario = New-FakeScenario -Name 'deploy-missing-hap' -Devices @('DEV-SHOULD-NOT-BE-USED')
    $result = Invoke-ChildScript -ScriptPath $script:DeployScript `
        -Arguments @('-HapPath', $script:MissingHap, '-HdcPath', $script:FakeHdcCmd) `
        -Environment $scenario.Environment
    Assert-Equal 2 $result.ExitCode ('HAP 缺失应返回 2' + (Format-FailureContext $result))
    Assert-True ($result.StdOut -match '未找到 HAP') 'HAP 缺失提示不清晰'
    Assert-True ($result.StdOut -match 'signed') 'HAP 缺失提示应说明 signed HAP 的要求'
    Assert-True ($result.StdOut -match 'DevEco') 'HAP 缺失提示应指向 DevEco Studio 签名编译'
    Assert-Equal 0 @(Get-FakeLog -LogPath $scenario.LogPath).Count 'HAP 校验失败前不应调用 hdc'
    Write-Host '  deploy：HAP 缺失 → 退出码 2，清晰提示且未调用 fake hdc'
}

function Test-DeployUnsignedHap {
    $scenario = New-FakeScenario -Name 'deploy-unsigned-hap' -Devices @('DEV-SHOULD-NOT-BE-USED')
    $result = Invoke-ChildScript -ScriptPath $script:DeployScript `
        -Arguments @('-HapPath', $script:UnsignedHap, '-HdcPath', $script:FakeHdcCmd) `
        -Environment $scenario.Environment
    Assert-Equal 2 $result.ExitCode ('非 signed HAP 应返回 2' + (Format-FailureContext $result))
    Assert-True ($result.StdOut -match '不是签名 HAP') '非 signed HAP 提示不清晰'
    Assert-True ($result.StdOut -match 'DevEco') '非 signed HAP 提示应指向 DevEco Studio 签名编译'
    Assert-Equal 0 @(Get-FakeLog -LogPath $scenario.LogPath).Count 'HAP 校验失败前不应调用 hdc'
    Write-Host '  deploy：*-unsigned.hap → 退出码 2，清晰拒绝且未调用 fake hdc'
}

function Test-DeployEmptyHap {
    $scenario = New-FakeScenario -Name 'deploy-empty-hap' -Devices @('DEV-SHOULD-NOT-BE-USED')
    $result = Invoke-ChildScript -ScriptPath $script:DeployScript `
        -Arguments @('-HapPath', $script:EmptyHap, '-HdcPath', $script:FakeHdcCmd) `
        -Environment $scenario.Environment
    Assert-Equal 2 $result.ExitCode ('空 signed HAP 应返回 2' + (Format-FailureContext $result))
    Assert-True ($result.StdOut -match 'HAP 文件为空') '空 HAP 提示不清晰'
    Assert-Equal 0 @(Get-FakeLog -LogPath $scenario.LogPath).Count '空 HAP 校验失败前不应调用 hdc'
    Write-Host '  deploy：0 字节 signed HAP → 退出码 2，清晰拒绝且未调用 fake hdc'
}

function Test-DeployMissingHdc {
    $scenario = New-FakeScenario -Name 'deploy-missing-hdc' -Devices @('DEV-SHOULD-NOT-BE-USED')
    $result = Invoke-ChildScript -ScriptPath $script:DeployScript `
        -Arguments @('-HapPath', $script:SignedHap, '-HdcPath', $script:MissingHdc) `
        -Environment $scenario.Environment
    Assert-Equal 2 $result.ExitCode ('hdc 缺失应返回 2' + (Format-FailureContext $result))
    Assert-True ($result.StdOut -match '未找到 hdc') 'hdc 缺失提示不清晰'
    Assert-True ($result.StdOut -match [regex]::Escape('does-not-exist-hdc.exe')) 'hdc 缺失提示应包含指定路径'
    Assert-Equal 0 @(Get-FakeLog -LogPath $scenario.LogPath).Count 'hdc 缺失时不应调用任何设备命令'
    Write-Host '  deploy：hdc 缺失 → 退出码 2，清晰提示且无设备命令'
}

function Test-DeployDefaultHapRelativeToScriptRoot {
    $scenario = New-FakeScenario -Name 'deploy-default-hap' -Devices @('DEV-DEFAULT')
    $result = Invoke-ChildScript -ScriptPath $script:DeployScript `
        -Arguments @('-HdcPath', $script:FakeHdcCmd, '-DryRun') `
        -Environment $scenario.Environment -WorkingDirectory $script:WorkDir
    Assert-True (($result.ExitCode -eq 0) -or ($result.ExitCode -eq 2)) ('默认 HAP 路径场景退出码应允许 0(已存在且 signed 的预演) 或 2(缺失/非 signed)' + (Format-FailureContext $result))
    Assert-True ($result.StdOut -match [regex]::Escape($script:DefaultHap)) ('从其它工作目录运行时应仍解析到项目根的默认 signed HAP: ' + $script:DefaultHap + (Format-FailureContext $result))
    if ($result.ExitCode -eq 0) {
        $log = @(Get-FakeLog -LogPath $scenario.LogPath)
        Assert-True (($log.Count -eq 1) -and ($log[0].action -eq 'list')) '默认 HAP 存在时 -DryRun 也只应调用 list targets'
    } else {
        Assert-Equal 0 @(Get-FakeLog -LogPath $scenario.LogPath).Count '默认 HAP 校验失败时不应调用 hdc'
    }
    Write-Host '  deploy：默认 HAP 路径按脚本所在目录（项目根）解析，不受当前工作目录影响；始终传 -DryRun 保证安全'
}

function Test-DeploySuccessThreeDevices {
    $devices = @('DEV-A', '192.168.1.50:5555', 'RoboPi-03')
    $scenario = New-FakeScenario -Name 'deploy-success' -Devices $devices
    $result = Invoke-ChildScript -ScriptPath $script:DeployScript `
        -Arguments @('-HapPath', $script:SignedHap, '-HdcPath', $script:FakeHdcCmd) `
        -Environment $scenario.Environment -WorkingDirectory $script:WorkDir
    Assert-Equal 0 $result.ExitCode ('3 台全成功应返回 0' + (Format-FailureContext $result))
    $out = $result.StdOut
    Assert-True ($out -match '设备\s+安装\s+点亮\s+防熄屏\s+拉起\s+总结果') '汇总表缺少要求的 6 列表头'
    Assert-True ($out -match '汇总：共 3 台设备，通过 3 台，未通过 0 台，预演 0 台。') '成功汇总计数不正确'
    foreach ($device in $devices) {
        $row = Get-TableRowValues -Text $out -DeviceId $device
        Assert-True ($null -ne $row) ('汇总表缺少设备 ' + $device)
        Assert-SequenceEqual -Expected @($device, '成功', '成功', '成功', '成功', '通过') -Actual $row -Message ('汇总行不正确: ' + $device)
    }

    $log = @(Get-FakeLog -LogPath $scenario.LogPath)
    Assert-Equal 13 $log.Count ('fake hdc 调用次数应为 1 + 3*4 = 13，实际 ' + $log.Count)
    Assert-Equal 'list' $log[0].action '首个 hdc 调用应为 list targets'
    Assert-SequenceEqual -Expected @('list', 'targets') -Actual @($log[0].args) -Message 'list targets 参数不正确'

    for ($deviceIndex = 0; $deviceIndex -lt $devices.Count; $deviceIndex++) {
        $device = $devices[$deviceIndex]
        $base = 1 + ($deviceIndex * 4)
        Assert-Equal 'install' $log[$base].action ('设备 ' + $device + ' 第一步应为 install')
        Assert-SequenceEqual -Expected @('-t', $device, 'install', '-r', $script:SignedHap) -Actual @($log[$base].args) -Message ('install 参数不正确: ' + $device)
        Assert-Equal 'wakeup' $log[$base + 1].action ('设备 ' + $device + ' 第二步应为 wakeup')
        Assert-SequenceEqual -Expected @('-t', $device, 'shell', 'power-shell', 'wakeup') -Actual @($log[$base + 1].args) -Message ('wakeup 参数不正确: ' + $device)
        Assert-Equal 'timeout' $log[$base + 2].action ('设备 ' + $device + ' 第三步应为 timeout')
        Assert-SequenceEqual -Expected @('-t', $device, 'shell', 'power-shell', 'timeout', '-o', '1800000') -Actual @($log[$base + 2].args) -Message ('timeout 参数不正确: ' + $device)
        Assert-Equal 'start' $log[$base + 3].action ('设备 ' + $device + ' 第四步应为 start')
        Assert-SequenceEqual -Expected @('-t', $device, 'shell', 'aa', 'start', '-a', 'EntryAbility', '-b', 'com.ache.aeromesh') -Actual @($log[$base + 3].args) -Message ('aa start 参数不正确: ' + $device)
    }
    Write-Host '  deploy：3 台全成功 → 退出码 0；1 list + 每台 install/wakeup/timeout/start 顺序与参数全部正确'
}

function Test-DeployPartialFailures {
    $devices = @('DEV-A', 'DEV-B', 'DEV-C')
    $failures = [ordered]@{
        'DEV-A|install' = [ordered]@{ exitCode = 1; output = '[Fail] simulated install failure: signature mismatch' }
        'DEV-B|wakeup'  = [ordered]@{ exitCode = 1; output = '[Fail] simulated wakeup failure' }
    }
    $scenario = New-FakeScenario -Name 'deploy-partial' -Devices $devices -Failures $failures
    $result = Invoke-ChildScript -ScriptPath $script:DeployScript `
        -Arguments @('-HapPath', $script:SignedHap, '-HdcPath', $script:FakeHdcCmd) `
        -Environment $scenario.Environment -WorkingDirectory $script:WorkDir
    Assert-Equal 1 $result.ExitCode ('3 台部分失败应返回 1' + (Format-FailureContext $result))
    $out = $result.StdOut
    Assert-True ($out -match '汇总：共 3 台设备，通过 1 台，未通过 2 台，预演 0 台。') '部分失败汇总计数不正确'
    Assert-True ($out -match 'signature mismatch') '汇总输出应保留 install 失败原因'
    Assert-True ($out -match 'simulated wakeup failure') '汇总输出应保留 wakeup 失败原因'

    $expectedRows = @{
        'DEV-A' = @('DEV-A', '失败', '跳过', '跳过', '跳过', '未通过')
        'DEV-B' = @('DEV-B', '成功', '失败', '成功', '成功', '未通过')
        'DEV-C' = @('DEV-C', '成功', '成功', '成功', '成功', '通过')
    }
    foreach ($device in $devices) {
        $row = Get-TableRowValues -Text $out -DeviceId $device
        Assert-True ($null -ne $row) ('汇总表缺少设备 ' + $device)
        Assert-SequenceEqual -Expected $expectedRows[$device] -Actual $row -Message ('失败场景汇总行不正确: ' + $device)
    }

    $log = @(Get-FakeLog -LogPath $scenario.LogPath)
    $actions = @($log | ForEach-Object { $_.action })
    $loggedDevices = @($log | ForEach-Object { $_.device })
    Assert-SequenceEqual -Expected @('list', 'install', 'install', 'wakeup', 'timeout', 'start', 'install', 'wakeup', 'timeout', 'start') -Actual $actions -Message '部分失败时 hdc 调用序列不正确'
    Assert-SequenceEqual -Expected @('', 'DEV-A', 'DEV-B', 'DEV-B', 'DEV-B', 'DEV-B', 'DEV-C', 'DEV-C', 'DEV-C', 'DEV-C') -Actual $loggedDevices -Message '部分失败时设备调用归属不正确'
    Assert-Equal 10 $log.Count ('部分失败时调用次数应为 1+1+4+4=10，实际 ' + $log.Count)
    Assert-Equal 1 $log[1].exitCode 'DEV-A install 模拟失败未生效'
    Assert-Equal 1 $log[3].exitCode 'DEV-B wakeup 模拟失败未生效'
    Write-Host '  deploy：DEV-A install 失败→后续跳过；DEV-B wakeup 失败→后续继续；DEV-C 照常成功；退出码 1'
}

function Test-DeployFailTextWithZeroExit {
    $devices = @('DEV-X', 'DEV-Y')
    $failures = [ordered]@{
        'DEV-X|start' = [ordered]@{ exitCode = 0; output = '[Fail] simulated start failure despite exit code 0' }
    }
    $scenario = New-FakeScenario -Name 'deploy-fail-text' -Devices $devices -Failures $failures
    $result = Invoke-ChildScript -ScriptPath $script:DeployScript `
        -Arguments @('-HapPath', $script:SignedHap, '-HdcPath', $script:FakeHdcCmd) `
        -Environment $scenario.Environment -WorkingDirectory $script:WorkDir
    Assert-Equal 1 $result.ExitCode ('hdc 退出码 0 但输出 [Fail] 应判失败并返回 1' + (Format-FailureContext $result))
    $out = $result.StdOut
    Assert-True ($out -match '汇总：共 2 台设备，通过 1 台，未通过 1 台，预演 0 台。') '输出失败场景汇总计数不正确'
    $rowX = Get-TableRowValues -Text $out -DeviceId 'DEV-X'
    Assert-True ($null -ne $rowX) '汇总表缺少 DEV-X'
    Assert-SequenceEqual -Expected @('DEV-X', '成功', '成功', '成功', '失败', '未通过') -Actual $rowX -Message 'DEV-X 应仅 start 列为失败'
    $rowY = Get-TableRowValues -Text $out -DeviceId 'DEV-Y'
    Assert-True ($null -ne $rowY) '汇总表缺少 DEV-Y'
    Assert-SequenceEqual -Expected @('DEV-Y', '成功', '成功', '成功', '成功', '通过') -Actual $rowY -Message 'DEV-Y 应全部成功'
    Assert-Equal 9 @(Get-FakeLog -LogPath $scenario.LogPath).Count '2 台全流程应调用 fake hdc 9 次（1+4+4）'
    Write-Host '  deploy：hdc 退出码 0 但输出含 [Fail] → 判该步失败，退出码 1，后续设备不受影响'
}

function Test-DeployDryRun {
    $devices = @('DEV-D1', 'DEV-D2', 'DEV-D3')
    $scenario = New-FakeScenario -Name 'deploy-dryrun' -Devices $devices
    $result = Invoke-ChildScript -ScriptPath $script:DeployScript `
        -Arguments @('-HapPath', $script:SignedHap, '-HdcPath', $script:FakeHdcCmd, '-DryRun') `
        -Environment $scenario.Environment -WorkingDirectory $script:WorkDir
    Assert-Equal 0 $result.ExitCode ('-DryRun 应成功返回 0' + (Format-FailureContext $result))
    $out = $result.StdOut
    Assert-True ($out -match 'DryRun') 'DryRun 输出缺少预演标识'
    Assert-True ($out -match '汇总：共 3 台设备，通过 0 台，未通过 0 台，预演 3 台。') 'DryRun 汇总计数不正确'
    foreach ($device in $devices) {
        $row = Get-TableRowValues -Text $out -DeviceId $device
        Assert-True ($null -ne $row) ('DryRun 汇总表缺少设备 ' + $device)
        Assert-SequenceEqual -Expected @($device, '计划', '计划', '计划', '计划', '预演') -Actual $row -Message ('DryRun 汇总行不正确: ' + $device)
    }
    foreach ($fragment in @('install -r', 'shell power-shell wakeup', 'shell power-shell timeout -o 1800000', 'shell aa start -a EntryAbility -b com.ache.aeromesh')) {
        Assert-True ($out -match [regex]::Escape($fragment)) ('DryRun 输出缺少计划命令片段: ' + $fragment)
    }
    $log = @(Get-FakeLog -LogPath $scenario.LogPath)
    Assert-Equal 1 $log.Count ('DryRun 只允许调用 1 次 hdc（list targets），实际 ' + $log.Count)
    Assert-Equal 'list' $log[0].action 'DryRun 的首个调用应为 list targets'
    Assert-True (@($log | Where-Object { $_.action -in @('install', 'wakeup', 'timeout', 'start') }).Count -eq 0) 'DryRun 不应调用任何写命令'
    Write-Host '  deploy：-DryRun 仅调用 list targets 1 次，打印计划命令与“预演”汇总，无任何写操作'
}

function Test-DeployEmptyTargets {
    $scenario = New-FakeScenario -Name 'deploy-empty' -Devices @()
    $result = Invoke-ChildScript -ScriptPath $script:DeployScript `
        -Arguments @('-HapPath', $script:SignedHap, '-HdcPath', $script:FakeHdcCmd) `
        -Environment $scenario.Environment -WorkingDirectory $script:WorkDir
    Assert-Equal 3 $result.ExitCode ('[Empty] 列表应返回 3' + (Format-FailureContext $result))
    $out = $result.StdOut
    Assert-True ($out -match '未返回任何设备') '空列表提示不清晰'
    Assert-True ($out -match 'tconn') '空列表应给出局域网 hdc tconn 排查提示'
    Assert-True ($out -match '设备管理器') '空列表应给出设备管理器/驱动排查提示'
    Assert-True ($out -match 'USB') '空列表应给出 USB 排查提示'
    Assert-True ($out -notmatch '---- 设备') '空列表不应进入逐台部署'
    $log = @(Get-FakeLog -LogPath $scenario.LogPath)
    Assert-Equal 1 $log.Count '空列表只应调用 list targets 一次'
    Assert-Equal 'list' $log[0].action '空列表调用应为 list targets'
    Write-Host '  deploy：[Empty] → 退出码 3，打印 USB/驱动/局域网 tconn 排查提示，无任何设备命令'
}

function Test-DeployBlankListOutput {
    $list = [ordered]@{ exitCode = 0; output = @() }
    $scenario = New-FakeScenario -Name 'deploy-blank-output' -Devices @('DEV-IGNORED') -List $list
    $result = Invoke-ChildScript -ScriptPath $script:DeployScript `
        -Arguments @('-HapPath', $script:SignedHap, '-HdcPath', $script:FakeHdcCmd) `
        -Environment $scenario.Environment -WorkingDirectory $script:WorkDir
    Assert-Equal 3 $result.ExitCode ('无输出列表应返回 3' + (Format-FailureContext $result))
    Assert-True ($result.StdOut -match '未返回任何设备') '空输出列表应提示未发现设备'
    Assert-Equal 1 @(Get-FakeLog -LogPath $scenario.LogPath).Count '空输出列表只应调用 list targets 一次'
    Write-Host '  deploy：list targets 无输出（退出码 0）→ 仍按空列表处理，退出码 3'
}

function Test-DeployListFailure {
    $list = [ordered]@{ exitCode = 1; output = @('[Fail] hdc: daemon not running or connect-key invalid (simulated)') }
    $scenario = New-FakeScenario -Name 'deploy-list-failure' -Devices @('DEV-IGNORED') -List $list
    $result = Invoke-ChildScript -ScriptPath $script:DeployScript `
        -Arguments @('-HapPath', $script:SignedHap, '-HdcPath', $script:FakeHdcCmd) `
        -Environment $scenario.Environment -WorkingDirectory $script:WorkDir
    Assert-Equal 4 $result.ExitCode ('list targets 退出码非 0 应返回 4' + (Format-FailureContext $result))
    $out = $result.StdOut
    Assert-True ($out -match 'daemon') 'list 失败应保留 daemon 诊断信息'
    Assert-True ($out -match '退出码 1') 'list 失败应显示退出码'
    Assert-True ($out -match 'tconn') 'list 失败应给出 tconn 排查提示'
    Assert-True ($out -notmatch '---- 设备') 'list 失败不应进入逐台部署'
    $log = @(Get-FakeLog -LogPath $scenario.LogPath)
    Assert-Equal 1 $log.Count 'list 失败场景不应执行任何设备命令'
    Write-Host '  deploy：list targets 退出码 1/daemon 提示 → 退出码 4，清晰诊断且无设备命令'
}

function Test-DeployDaemonNoteWithTargets {
    $list = [ordered]@{ exitCode = 0; output = @('* daemon not running; starting now at tcp:5037 (simulated)', 'DEV-D') }
    $scenario = New-FakeScenario -Name 'deploy-daemon-continue' -Devices @() -List $list
    $result = Invoke-ChildScript -ScriptPath $script:DeployScript `
        -Arguments @('-HapPath', $script:SignedHap, '-HdcPath', $script:FakeHdcCmd) `
        -Environment $scenario.Environment -WorkingDirectory $script:WorkDir
    Assert-Equal 0 $result.ExitCode ('daemon 提示但仍有设备时应继续成功' + (Format-FailureContext $result))
    $out = $result.StdOut
    Assert-True ($out -match 'daemon') '应展示 daemon 诊断提示'
    Assert-True ($out -match '发现 1 台设备: DEV-D') '应正确解析 daemon 提示后的设备 ID'
    Assert-True ($out -match '汇总：共 1 台设备，通过 1 台，未通过 0 台，预演 0 台。') 'daemon 提示后的成功汇总不正确'
    $row = Get-TableRowValues -Text $out -DeviceId 'DEV-D'
    Assert-True ($null -ne $row) '汇总表缺少 DEV-D'
    Assert-SequenceEqual -Expected @('DEV-D', '成功', '成功', '成功', '成功', '通过') -Actual $row -Message 'daemon 继续场景汇总行不正确'
    $log = @(Get-FakeLog -LogPath $scenario.LogPath)
    Assert-Equal 5 $log.Count '1 台设备应调用 list + 4 步 = 5 次'
    Assert-True (@($log | Where-Object { $_.action -eq 'install' }).Count -eq 1) '应继续执行 install'
    Write-Host '  deploy：daemon 提示但解析到 DEV-D → 警告并继续完成 4 步，退出码 0'
}

function Test-DeployZeroExitFailNoteNoTargets {
    $list = [ordered]@{ exitCode = 0; output = @('[Fail] failed to connect to hdc daemon (simulated)') }
    $scenario = New-FakeScenario -Name 'deploy-zero-exit-fail-note' -Devices @('DEV-IGNORED') -List $list
    $result = Invoke-ChildScript -ScriptPath $script:DeployScript `
        -Arguments @('-HapPath', $script:SignedHap, '-HdcPath', $script:FakeHdcCmd) `
        -Environment $scenario.Environment -WorkingDirectory $script:WorkDir
    Assert-Equal 4 $result.ExitCode ('无设备且输出含 [Fail]（即使退出码 0）应返回 4' + (Format-FailureContext $result))
    Assert-True ($result.StdOut -match 'daemon') '应保留 daemon 错误信息'
    Assert-True ($result.StdOut -match '没有返回可用设备') '应提示无可用设备'
    Assert-Equal 1 @(Get-FakeLog -LogPath $scenario.LogPath).Count '异常空列表不应执行设备命令'
    Write-Host '  deploy：退出码 0 但输出含 [Fail] 且无设备 → 退出码 4，不误判为空列表'
}

# ---------------------------------------------------------------------------
# 执行
# ---------------------------------------------------------------------------
$script:Passed = 0
$script:Failed = 0
$script:FailureMessages = New-Object System.Collections.Generic.List[string]

function Invoke-TestCase {
    param([string]$Name, [scriptblock]$Body)
    $number = $script:Passed + $script:Failed + 1
    Write-Host ''
    Write-Host ("[{0}] {1}" -f $number, $Name) -ForegroundColor Cyan
    try {
        & $Body
        $script:Passed++
        Write-Host '  [PASS]' -ForegroundColor Green
    } catch {
        $script:Failed++
        $script:FailureMessages.Add(($Name + ': ' + $_.Exception.Message))
        Write-Host ('  [FAIL] ' + $_.Exception.Message) -ForegroundColor Red
    }
}

try {
    Write-Host '==================================================================' -ForegroundColor Cyan
    Write-Host '  DroneRescue M5 运维脚本自测（仅 fake hdc / 不触碰真板）' -ForegroundColor Cyan
    Write-Host '==================================================================' -ForegroundColor Cyan
    Write-Host ('  PowerShell 子进程: ' + $script:ChildPowerShell)
    Write-Host ('  项目根: ' + $script:ProjectRoot)
    Write-Host ('  fake hdc: ' + $script:FakeHdcCmd)
    Write-Host ('  临时目录: ' + $script:TempRoot)
    Write-Host ('  当前是否管理员: ' + (Test-IsAdministratorLocal))

    Invoke-TestCase -Name 'PowerShell 解析器语法检查（4 个 .ps1）' -Body { Test-ParserSyntax }
    Invoke-TestCase -Name '中文 .ps1 均为 UTF-8 BOM' -Body { Test-Utf8Bom }
    Invoke-TestCase -Name '默认参数与部署契约静态检查' -Body { Test-StaticDefaultsAndContract }
    Invoke-TestCase -Name 'setup_firewall：只读模式、以太网选择、APIPA 显示、目标 ws 地址、管理员命令、工具探测' -Body { Test-SetupReadOnlyNoChange }
    Invoke-TestCase -Name 'setup_firewall：以太网 APIPA 显式告警与静态 IP 参考命令（本机 APIPA 时执行）' -Body { Test-SetupEthernetApipaWarning }
    Invoke-TestCase -Name 'setup_firewall：-InterfaceAlias 指定不存在网卡时的提示' -Body { Test-SetupMissingNamedInterface }
    Invoke-TestCase -Name 'setup_firewall：-InterfaceAlias 指向 WLAN 时拒绝并提示仅联网（本机有 WLAN 时执行）' -Body { Test-SetupRejectsWirelessInterface }
    Invoke-TestCase -Name 'setup_firewall：非管理员默认分支（本机非管理员时执行）' -Body { Test-SetupDefaultNonAdmin }
    Invoke-TestCase -Name 'setup_firewall：hdc 缺失时继续并提示' -Body { Test-SetupMissingHdcStillProbes }
    Invoke-TestCase -Name 'setup_firewall：node 缺失时继续并提示' -Body { Test-SetupMissingNodeContinues }
    Invoke-TestCase -Name 'deploy_5boards：HAP 缺失' -Body { Test-DeployMissingHap }
    Invoke-TestCase -Name 'deploy_5boards：非 signed HAP' -Body { Test-DeployUnsignedHap }
    Invoke-TestCase -Name 'deploy_5boards：空 signed HAP' -Body { Test-DeployEmptyHap }
    Invoke-TestCase -Name 'deploy_5boards：hdc 缺失' -Body { Test-DeployMissingHdc }
    Invoke-TestCase -Name 'deploy_5boards：默认 HAP 相对脚本根解析（-DryRun 安全预演）' -Body { Test-DeployDefaultHapRelativeToScriptRoot }
    Invoke-TestCase -Name 'deploy_5boards：3 台设备全成功（顺序、参数、汇总、退出码 0）' -Body { Test-DeploySuccessThreeDevices }
    Invoke-TestCase -Name 'deploy_5boards：3 台部分失败（安装失败跳过、其它失败继续、退出码 1）' -Body { Test-DeployPartialFailures }
    Invoke-TestCase -Name 'deploy_5boards：hdc 退出码 0 但输出 [Fail]' -Body { Test-DeployFailTextWithZeroExit }
    Invoke-TestCase -Name 'deploy_5boards：-DryRun 只调用 list targets，不写设备' -Body { Test-DeployDryRun }
    Invoke-TestCase -Name 'deploy_5boards：list targets 为空 [Empty]（退出码 3）' -Body { Test-DeployEmptyTargets }
    Invoke-TestCase -Name 'deploy_5boards：list targets 无输出（退出码 3）' -Body { Test-DeployBlankListOutput }
    Invoke-TestCase -Name 'deploy_5boards：list targets 异常/daemon（退出码 4）' -Body { Test-DeployListFailure }
    Invoke-TestCase -Name 'deploy_5boards：daemon 提示但仍有设备（警告并继续）' -Body { Test-DeployDaemonNoteWithTargets }
    Invoke-TestCase -Name 'deploy_5boards：退出码 0 + [Fail] 且无设备（退出码 4）' -Body { Test-DeployZeroExitFailNoteNoTargets }

    Write-Host ''
    Write-Host '==================================================================' -ForegroundColor Cyan
    $total = $script:Passed + $script:Failed
    if ($script:Failed -eq 0) {
        Write-Host ("测试结果：{0} 项全部通过，0 项失败。" -f $total) -ForegroundColor Green
        Write-Host '说明：以上仅为 fake hdc 模拟测试，不是真实五板真机验收。' -ForegroundColor Yellow
    } else {
        Write-Host ("测试结果：{0} 项通过，{1} 项失败，共 {2} 项。" -f $script:Passed, $script:Failed, $total) -ForegroundColor Red
        foreach ($message in $script:FailureMessages) { Write-Host ('  - ' + $message) -ForegroundColor Red }
    }
    Write-Host '==================================================================' -ForegroundColor Cyan
} finally {
    if ($KeepTemp) {
        Write-Host ('保留临时目录: ' + $script:TempRoot) -ForegroundColor Yellow
    } else {
        $tempBase = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath())
        $resolvedTemp = [System.IO.Path]::GetFullPath($script:TempRoot)
        if (($resolvedTemp.StartsWith($tempBase, [System.StringComparison]::OrdinalIgnoreCase)) -and ($resolvedTemp -like '*DroneRescue-ops-tests-*')) {
            if (Test-Path -LiteralPath $resolvedTemp) {
                Remove-Item -LiteralPath $resolvedTemp -Recurse -Force -ErrorAction SilentlyContinue
            }
        }
    }
}

if ($script:Failed -eq 0) { exit 0 }
exit 1
