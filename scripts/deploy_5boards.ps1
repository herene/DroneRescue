#requires -Version 5.1
<#
.SYNOPSIS
    通过 hdc 批量部署 DroneRescue：安装同一份 signed HAP、点亮屏幕、设置 30 分钟防熄屏并拉起应用。

.DESCRIPTION
    默认完整流程：
      1. 校验 -HapPath 是存在、非空且以 -signed.hap 结尾的文件，并校验 -HdcPath 存在。
      2. 执行只读的 hdc list targets，解析设备序列号；空列表、调用异常、daemon 提示均给出中文排查建议。
      3. 按 list targets 的顺序逐台执行：
           hdc -t <id> install -r <HapPath>
           hdc -t <id> shell power-shell wakeup
           hdc -t <id> shell power-shell timeout -o 1800000
           hdc -t <id> shell aa start -a EntryAbility -b com.ache.aeromesh
      4. 打印每台设备的 安装 / 点亮 / 防熄屏 / 拉起 / 总结果 汇总表。

    失败策略：
      - 某台设备安装失败：该设备后续 3 步标为“跳过”，但继续处理其余设备。
      - 点亮、防熄屏或拉起失败：不阻断同一设备的后续命令，也不阻断其余设备。
      - hdc 退出码非 0，或输出含 [Fail] / failed 等失败提示，均判该步失败。

    安全开关 -DryRun：
      只执行只读的 hdc list targets，并打印每台设备的计划命令与预演汇总；
      绝不调用 install、power-shell 或 aa，不对设备产生任何写操作。

.PARAMETER HapPath
    同一份已签名 HAP 的路径。默认相对项目根（本脚本位于 scripts\）：
    ..\ohos-client\entry\build\default\outputs\default\entry-default-signed.hap
    文件名必须以 -signed.hap 结尾；请在 DevEco Studio 中配置自动签名后编译。
    说明：脚本只按文件名约定检查 signed，不解析签名区块。

.PARAMETER HdcPath
    hdc.exe 路径。默认：D:\OH61\ohos-toolchains-6.1.0.31\windows\toolchains\hdc.exe

.PARAMETER DryRun
    只读预演：只调用 hdc list targets 并打印计划命令，不执行任何设备写命令。

.EXAMPLE
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\deploy_5boards.ps1 -DryRun

.EXAMPLE
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\deploy_5boards.ps1

.NOTES
    退出码：
      0 = 全部设备全部步骤成功，或 -DryRun 预演完成
      1 = 至少一台设备/一个步骤失败（或未预期异常）
      2 = 前置校验失败（HAP 缺失、非 signed HAP、HAP 为空、hdc 不存在）
      3 = hdc list targets 正常返回但未发现任何设备
      4 = hdc list targets 调用异常、输出含错误/daemon 提示且未得到设备

    支持 Windows PowerShell 5.1 与 PowerShell 7（Windows）。中文脚本保存为 UTF-8 with BOM。
    仅操作 hdc list targets 返回的设备；请先用 -DryRun 核对设备列表，避免误刷其它设备。
#>
[CmdletBinding()]
param(
    [string]$HapPath = '',
    [string]$HdcPath = 'D:\OH61\ohos-toolchains-6.1.0.31\windows\toolchains\hdc.exe',
    [switch]$DryRun
)

# Windows PowerShell 5.1 在 param() 默认值求值时 $PSScriptRoot 可能为空，
# 因此默认 HAP 路径在参数绑定后计算（相对项目根 = scripts\..）。
if (-not $PSBoundParameters.ContainsKey('HapPath')) {
    $HapPath = Join-Path -Path $PSScriptRoot -ChildPath '..\ohos-client\entry\build\default\outputs\default\entry-default-signed.hap'
}

# 仅在 stdout 被重定向（脚本/CI 捕获）时切换到 UTF-8，避免中文乱码；交互式宿主保持原样。
try {
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    if ([Console]::IsOutputRedirected) {
        [Console]::OutputEncoding = $utf8NoBom
    }
    $OutputEncoding = $utf8NoBom
} catch { }

$script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$script:IsDryRun = [bool]$DryRun
$script:HapFullPath = ''
$script:HdcFullPath = ''
$script:BundleName = 'com.ache.aeromesh'
$script:AbilityName = 'EntryAbility'
$script:ScreenTimeout = '1800000'

function Resolve-FullFilePath {
    param([string]$PathText)
    if ([string]::IsNullOrWhiteSpace($PathText)) { return $PathText }
    $expanded = [Environment]::ExpandEnvironmentVariables($PathText)
    if (-not [System.IO.Path]::IsPathRooted($expanded)) {
        $expanded = Join-Path -Path (Get-Location).ProviderPath -ChildPath $expanded
    }
    try { return [System.IO.Path]::GetFullPath($expanded) } catch { return $expanded }
}

function ConvertTo-QuotedArgument {
    param([string]$Text)
    if ($null -eq $Text) { return '""' }
    if ($Text.Length -eq 0) { return '""' }
    if ($Text -notmatch '[\s"]') { return $Text }
    return '"' + ($Text -replace '"', '\"') + '"'
}

function Format-CommandLine {
    param(
        [string]$FilePath,
        [string[]]$Arguments
    )
    $parts = New-Object System.Collections.Generic.List[string]
    $parts.Add((ConvertTo-QuotedArgument -Text $FilePath))
    foreach ($argument in $Arguments) {
        $parts.Add((ConvertTo-QuotedArgument -Text ([string]$argument)))
    }
    return ($parts -join ' ')
}

function Invoke-HdcCommand {
    [CmdletBinding()]
    param([Parameter(Mandatory = $true)][string[]]$HdcArguments)

    $lines = New-Object System.Collections.Generic.List[string]
    $exitCode = 0
    try {
        $raw = @(& $script:HdcFullPath @HdcArguments 2>&1)
        $lastExitCode = $LASTEXITCODE
        if ($null -ne $lastExitCode) { $exitCode = [int]$lastExitCode }
        foreach ($item in $raw) {
            if ($null -eq $item) { continue }
            if ($item -is [System.Management.Automation.ErrorRecord]) {
                $text = [string]$item.Exception.Message
            } else {
                $text = [string]$item
            }
            foreach ($piece in ($text -split "`r?`n")) {
                $lines.Add($piece)
            }
        }
    } catch {
        $exitCode = 127
        $lines.Add($_.Exception.Message)
    }
    return [pscustomobject]@{
        ExitCode = $exitCode
        Lines    = @($lines.ToArray())
        Text     = ($lines -join "`n")
    }
}

function Test-HdcOutputFailure {
    param([string]$Text)
    if ([string]::IsNullOrWhiteSpace($Text)) { return $false }
    if ($Text -match '(?i)\[Fail\]') { return $true }
    if ($Text -match '(?im)^\s*(error|fail|failed|failure)\b') { return $true }
    if ($Text -match '(?im)\bfailed to\b') { return $true }
    return $false
}

function Test-HdcResultSuccess {
    param($Result)
    if ($null -eq $Result) { return $false }
    if ([int]$Result.ExitCode -ne 0) { return $false }
    if (Test-HdcOutputFailure -Text ([string]$Result.Text)) { return $false }
    return $true
}

function Get-HdcTargets {
    param([string[]]$Lines)

    $targets = New-Object System.Collections.Generic.List[string]
    $notes = New-Object System.Collections.Generic.List[string]
    if ($null -eq $Lines) {
        return [pscustomobject]@{ Targets = @(); Notes = @() }
    }
    foreach ($rawLine in $Lines) {
        if ($null -eq $rawLine) { continue }
        $line = ([string]$rawLine) -replace "`0", ''
        # 去掉可能的 ANSI 颜色控制序列
        $line = $line -replace '\x1B\[[0-9;?]*[ -/]*[@-~]', ''
        $line = $line.Trim()
        if ($line.Length -eq 0) { continue }
        if ($line -match '^\[Empty\]$' -or $line -match '^Empty$') { continue }

        # [Fail] / [Info] / * daemon ... 等一律视为诊断信息，绝不当作设备序列号。
        if ($line -match '^\[|^\*') {
            $notes.Add($line)
            continue
        }
        if ($line -match '(?i)daemon|not running|starting now|connect-key|server') {
            $notes.Add($line)
            continue
        }
        # 设备序列号/IP:端口 不含空白；含空白的行不是设备 ID。
        if ($line -match '\s') {
            $notes.Add($line)
            continue
        }
        if ($line -notmatch '^[A-Za-z0-9][A-Za-z0-9._:\-]*$') {
            $notes.Add($line)
            continue
        }
        if (-not $targets.Contains($line)) { $targets.Add($line) }
    }
    return [pscustomobject]@{
        Targets = @($targets.ToArray())
        Notes   = @($notes.ToArray())
    }
}

function Get-HdcErrorNotes {
    param([string[]]$Notes)
    if ($null -eq $Notes) { return @() }
    return @($Notes | Where-Object { $_ -match '(?i)\[Fail\]|\[Error\]|error|failed|failure|daemon|not running|connect-key' })
}

function Get-DeviceSteps {
    param([string]$Device)
    return @(
        [pscustomobject]@{
            Key       = 'install'
            Label     = '安装'
            Arguments = @('-t', $Device, 'install', '-r', $script:HapFullPath)
        },
        [pscustomobject]@{
            Key       = 'wakeup'
            Label     = '点亮'
            Arguments = @('-t', $Device, 'shell', 'power-shell', 'wakeup')
        },
        [pscustomobject]@{
            Key       = 'timeout'
            Label     = '防熄屏'
            Arguments = @('-t', $Device, 'shell', 'power-shell', 'timeout', '-o', $script:ScreenTimeout)
        },
        [pscustomobject]@{
            Key       = 'start'
            Label     = '拉起'
            Arguments = @('-t', $Device, 'shell', 'aa', 'start', '-a', $script:AbilityName, '-b', $script:BundleName)
        }
    )
}

function Write-HdcListHints {
    Write-Host '  排查建议（脚本不会自动重启 hdc 服务或改动系统）:' -ForegroundColor Yellow
    Write-Host '    1) USB：确认 RoboPi 已开机，使用支持数据传输的 USB 线，换一个 USB 口后重试；'
    Write-Host '    2) 驱动：在 Windows 设备管理器确认 HDC/HDB 相关设备驱动正常、无黄色感叹号；'
    Write-Host '    3) 局域网：确保 PC 与 RoboPi 在同一网段，先执行 hdc tconn <板端IP>:<端口>，再执行 hdc list targets；'
    Write-Host '    4) 授权：板端弹出“允许 USB 调试/信任此设备”提示时请点允许；'
    Write-Host '    5) hdc 服务：可先执行 hdc kill 后重试（hdc 会自动拉起 daemon）；并确认没有其它程序占用 hdc。'
}

function Get-TextDisplayWidth {
    param([string]$Text)
    if ([string]::IsNullOrEmpty($Text)) { return 0 }
    $width = 0
    foreach ($ch in $Text.ToCharArray()) {
        $code = [int][char]$ch
        if (($code -ge 0x1100 -and $code -le 0x115F) -or
            ($code -ge 0x2E80 -and $code -le 0xA4CF) -or
            ($code -ge 0xAC00 -and $code -le 0xD7A3) -or
            ($code -ge 0xF900 -and $code -le 0xFAFF) -or
            ($code -ge 0xFE30 -and $code -le 0xFE4F) -or
            ($code -ge 0xFF00 -and $code -le 0xFF60) -or
            ($code -ge 0xFFE0 -and $code -le 0xFFE6)) {
            $width += 2
        } else {
            $width += 1
        }
    }
    return $width
}

function Pad-DisplayRight {
    param([string]$Text, [int]$Width)
    $pad = $Width - (Get-TextDisplayWidth -Text $Text)
    if ($pad -lt 0) { $pad = 0 }
    return ($Text + (' ' * $pad))
}

function Write-ResultTable {
    param([object[]]$Rows)
    $columns = @(
        @{ Key = 'Device';  Header = '设备' },
        @{ Key = 'install'; Header = '安装' },
        @{ Key = 'wakeup';  Header = '点亮' },
        @{ Key = 'timeout'; Header = '防熄屏' },
        @{ Key = 'start';   Header = '拉起' },
        @{ Key = 'Overall'; Header = '总结果' }
    )
    $widths = @()
    for ($c = 0; $c -lt $columns.Count; $c++) {
        $maxWidth = Get-TextDisplayWidth -Text ([string]$columns[$c].Header)
        foreach ($row in $Rows) {
            $w = Get-TextDisplayWidth -Text ([string]$row[$columns[$c].Key])
            if ($w -gt $maxWidth) { $maxWidth = $w }
        }
        $widths += $maxWidth
    }

    $headerParts = @()
    $separatorParts = @()
    for ($c = 0; $c -lt $columns.Count; $c++) {
        $headerParts += (Pad-DisplayRight -Text ([string]$columns[$c].Header) -Width $widths[$c])
        $separatorParts += ('-' * $widths[$c])
    }

    Write-Host ''
    Write-Host '  ==================== 五板部署结果汇总 ====================' -ForegroundColor Cyan
    Write-Host ('  ' + ($headerParts -join '  ')) -ForegroundColor Cyan
    Write-Host ('  ' + ($separatorParts -join '  ')) -ForegroundColor DarkGray
    foreach ($row in $Rows) {
        $rowParts = @()
        for ($c = 0; $c -lt $columns.Count; $c++) {
            $rowParts += (Pad-DisplayRight -Text ([string]$row[$columns[$c].Key]) -Width $widths[$c])
        }
        Write-Host ('  ' + ($rowParts -join '  '))
    }
    Write-Host '  ============================================================' -ForegroundColor Cyan
}

try {
    Write-Host ''
    Write-Host '==================================================================' -ForegroundColor Cyan
    Write-Host '  DroneRescue 五板部署（hdc 安装 / 点亮 / 防熄屏 / 拉起）' -ForegroundColor Cyan
    Write-Host '==================================================================' -ForegroundColor Cyan
    if ($script:IsDryRun) {
        Write-Host '  [DryRun 预演] 只读枚举设备并打印计划命令；不会执行安装、点亮、防熄屏或拉起。' -ForegroundColor Yellow
    } else {
        Write-Host '  [完整执行] 将对 hdc list targets 返回的每台设备依次执行 4 个写操作。' -ForegroundColor Yellow
        Write-Host '  请确认只连接了要部署的 RoboPi；建议先用 -DryRun 核对设备列表。' -ForegroundColor Yellow
    }
    Write-Host ''

    # ------------------------------------------------------------------
    # 1. 前置校验
    # ------------------------------------------------------------------
    Write-Host '[1/4] 校验 HAP 与 hdc ...' -ForegroundColor Cyan

    $script:HapFullPath = Resolve-FullFilePath -PathText $HapPath
    if ([string]::IsNullOrWhiteSpace($script:HapFullPath) -or (-not (Test-Path -LiteralPath $script:HapFullPath -PathType Leaf))) {
        $shownHap = $script:HapFullPath
        if ([string]::IsNullOrWhiteSpace($shownHap)) { $shownHap = '(空路径)' }
        Write-Host ("  [错误] 未找到 HAP 文件: {0}" -f $shownHap) -ForegroundColor Red
        Write-Host '  请先在 DevEco Studio 中为 ohos-client 工程配置自动签名并编译，生成 signed HAP。'
        Write-Host '  默认期望: ohos-client\entry\build\default\outputs\default\entry-default-signed.hap'
        Write-Host '  也可用 -HapPath 指定其它 *-signed.hap；5 块板必须烧录同一份签名 HAP，确保签名一致。'
        exit 2
    }
    $hapLeaf = [System.IO.Path]::GetFileName($script:HapFullPath)
    if ($hapLeaf -notmatch '(?i)-signed\.hap$') {
        Write-Host ("  [错误] 指定文件不是签名 HAP（文件名必须以 -signed.hap 结尾）: {0}" -f $script:HapFullPath) -ForegroundColor Red
        Write-Host '  请回到 DevEco Studio 配置自动签名并重新编译；不要使用 *-unsigned.hap 或中间产物。'
        Write-Host '  说明: 本脚本只按文件名约定校验 signed，不解析签名区块；请以 DevEco Studio 的签名结果为准。'
        exit 2
    }
    $hapLength = 0
    try {
        $hapLength = [long](Get-Item -LiteralPath $script:HapFullPath -ErrorAction Stop).Length
    } catch {
        $hapLength = 0
    }
    if ($hapLength -le 0) {
        Write-Host ("  [错误] HAP 文件为空: {0}" -f $script:HapFullPath) -ForegroundColor Red
        Write-Host '  请重新在 DevEco Studio 中编译并生成 signed HAP。'
        exit 2
    }

    $script:HdcFullPath = Resolve-FullFilePath -PathText $HdcPath
    if ([string]::IsNullOrWhiteSpace($script:HdcFullPath) -or (-not (Test-Path -LiteralPath $script:HdcFullPath -PathType Leaf))) {
        $shownHdc = $script:HdcFullPath
        if ([string]::IsNullOrWhiteSpace($shownHdc)) { $shownHdc = '(空路径)' }
        Write-Host ("  [错误] 未找到 hdc 可执行文件: {0}" -f $shownHdc) -ForegroundColor Red
        Write-Host '  请确认 OpenHarmony 工具链已安装，或用 -HdcPath 指定实际的 hdc.exe。'
        Write-Host '  默认路径: D:\OH61\ohos-toolchains-6.1.0.31\windows\toolchains\hdc.exe'
        exit 2
    }

    Write-Host ("  [通过] HAP: {0}（{1} 字节）" -f $script:HapFullPath, $hapLength) -ForegroundColor Green
    Write-Host ("  [通过] hdc: {0}" -f $script:HdcFullPath) -ForegroundColor Green
    Write-Host '  [通过] 将使用同一份签名 HAP 部署到 list targets 返回的全部设备。' -ForegroundColor Green

    # ------------------------------------------------------------------
    # 2. hdc list targets
    # ------------------------------------------------------------------
    Write-Host ''
    Write-Host '[2/4] 调用 hdc list targets 枚举已连接设备 ...' -ForegroundColor Cyan
    Write-Host ('  命令: ' + (Format-CommandLine -FilePath $script:HdcFullPath -Arguments @('list', 'targets'))) -ForegroundColor DarkGray
    $listResult = Invoke-HdcCommand -HdcArguments @('list', 'targets')
    foreach ($outLine in $listResult.Lines) {
        if ($outLine.Trim().Length -gt 0) {
            Write-Host ('    | ' + $outLine.TrimEnd()) -ForegroundColor DarkGray
        }
    }
    $parsedTargets = Get-HdcTargets -Lines $listResult.Lines
    $targets = @($parsedTargets.Targets)
    $listNotes = @($parsedTargets.Notes)
    $errorNotes = @(Get-HdcErrorNotes -Notes $listNotes)

    if ($listResult.ExitCode -ne 0) {
        Write-Host ("  [错误] hdc list targets 调用失败，退出码 {0}。" -f $listResult.ExitCode) -ForegroundColor Red
        if ($errorNotes.Count -gt 0) {
            Write-Host '  hdc 诊断信息:' -ForegroundColor Yellow
            foreach ($note in $errorNotes) { Write-Host ('    ! ' + $note) -ForegroundColor Yellow }
        }
        Write-Host '  未执行任何设备安装/点亮/防熄屏/拉起操作。' -ForegroundColor Yellow
        Write-HdcListHints
        exit 4
    }

    if ($targets.Count -eq 0) {
        if ($errorNotes.Count -gt 0) {
            Write-Host '  [错误] hdc list targets 没有返回可用设备，且输出含错误/daemon 提示。' -ForegroundColor Red
            foreach ($note in $errorNotes) { Write-Host ('    ! ' + $note) -ForegroundColor Yellow }
            Write-Host '  未执行任何设备安装/点亮/防熄屏/拉起操作。' -ForegroundColor Yellow
            Write-HdcListHints
            exit 4
        }
        Write-Host '  [提示] hdc list targets 未返回任何设备（输出为空或 [Empty]）。' -ForegroundColor Yellow
        Write-Host '  未执行任何设备安装/点亮/防熄屏/拉起操作。' -ForegroundColor Yellow
        Write-HdcListHints
        exit 3
    }

    if ($listNotes.Count -gt 0) {
        Write-Host '  [提示] hdc 输出了额外诊断信息；已成功解析到设备，将继续执行：' -ForegroundColor Yellow
        foreach ($note in $listNotes) { Write-Host ('    ! ' + $note) -ForegroundColor Yellow }
    }
    Write-Host ("  [通过] 发现 {0} 台设备: {1}" -f $targets.Count, ($targets -join ', ')) -ForegroundColor Green

    # ------------------------------------------------------------------
    # 3. DryRun：只打印计划命令，不调用写命令
    # ------------------------------------------------------------------
    if ($script:IsDryRun) {
        Write-Host ''
        Write-Host '[3/4] [DryRun] 仅打印计划命令；不会调用 install / power-shell / aa 等设备写命令。' -ForegroundColor Yellow
        $dryRows = New-Object System.Collections.Generic.List[object]
        $deviceIndex = 0
        foreach ($device in $targets) {
            $deviceIndex++
            Write-Host ''
            Write-Host ("---- 设备 {0}/{1}: {2} ----" -f $deviceIndex, $targets.Count, $device) -ForegroundColor Cyan
            $dryRow = [ordered]@{
                Device  = $device
                install = '计划'
                wakeup  = '计划'
                timeout = '计划'
                start   = '计划'
                Overall = '预演'
            }
            foreach ($step in @(Get-DeviceSteps -Device $device)) {
                Write-Host ("    [计划][{0}] {1}" -f $step.Label, (Format-CommandLine -FilePath $script:HdcFullPath -Arguments $step.Arguments)) -ForegroundColor DarkGray
            }
            $dryRows.Add($dryRow)
        }

        Write-Host ''
        Write-Host '[4/4] 汇总 ...' -ForegroundColor Cyan
        Write-ResultTable -Rows $dryRows.ToArray()
        Write-Host ''
        Write-Host ("汇总：共 {0} 台设备，通过 0 台，未通过 0 台，预演 {1} 台。" -f $dryRows.Count, $dryRows.Count) -ForegroundColor Yellow
        Write-Host '[DryRun] 未对任何设备执行写操作（仅调用过只读的 hdc list targets）。' -ForegroundColor Yellow
        exit 0
    }

    # ------------------------------------------------------------------
    # 3. 完整流程：逐台执行 4 个步骤
    # ------------------------------------------------------------------
    Write-Host ''
    Write-Host '[3/4] 逐台部署（每台依次：安装 -> 点亮 -> 防熄屏 -> 拉起）...' -ForegroundColor Cyan
    $rows = New-Object System.Collections.Generic.List[object]
    $allOk = $true
    $deviceIndex = 0

    foreach ($device in $targets) {
        $deviceIndex++
        Write-Host ''
        Write-Host ("---- 设备 {0}/{1}: {2} ----" -f $deviceIndex, $targets.Count, $device) -ForegroundColor Cyan
        $row = [ordered]@{
            Device  = $device
            install = '未执行'
            wakeup  = '未执行'
            timeout = '未执行'
            start   = '未执行'
            Overall = '未执行'
        }
        $installFailed = $false

        foreach ($step in @(Get-DeviceSteps -Device $device)) {
            if ($installFailed -and ($step.Key -ne 'install')) {
                $row[$step.Key] = '跳过'
                Write-Host ("    [跳过][{0}] 因安装失败，跳过该设备后续步骤。" -f $step.Label) -ForegroundColor Yellow
                continue
            }

            Write-Host ("    [{0}] {1}" -f $step.Label, (Format-CommandLine -FilePath $script:HdcFullPath -Arguments $step.Arguments))
            $result = Invoke-HdcCommand -HdcArguments $step.Arguments
            $stepOk = Test-HdcResultSuccess -Result $result
            if ($stepOk) {
                $row[$step.Key] = '成功'
                Write-Host '      结果: 成功' -ForegroundColor Green
            } else {
                $row[$step.Key] = '失败'
                $allOk = $false
                $reasons = @()
                if ([int]$result.ExitCode -ne 0) { $reasons += ('退出码 ' + $result.ExitCode) }
                if (Test-HdcOutputFailure -Text ([string]$result.Text)) { $reasons += 'hdc 输出含失败提示' }
                if ($reasons.Count -eq 0) { $reasons += 'hdc 调用未成功' }
                Write-Host ("      结果: 失败（{0}）" -f ($reasons -join '；')) -ForegroundColor Red
                if ($result.Lines.Count -gt 0) {
                    foreach ($outLine in $result.Lines) {
                        if ($outLine.Trim().Length -gt 0) {
                            Write-Host ('        hdc> ' + $outLine.TrimEnd()) -ForegroundColor DarkGray
                        }
                    }
                }
                if ($step.Key -eq 'install') { $installFailed = $true }
            }
        }

        if (($row['install'] -eq '成功') -and ($row['wakeup'] -eq '成功') -and ($row['timeout'] -eq '成功') -and ($row['start'] -eq '成功')) {
            $row['Overall'] = '通过'
        } else {
            $row['Overall'] = '未通过'
            $allOk = $false
        }
        $rows.Add($row)
    }

    # ------------------------------------------------------------------
    # 4. 汇总
    # ------------------------------------------------------------------
    Write-Host ''
    Write-Host '[4/4] 汇总 ...' -ForegroundColor Cyan
    Write-ResultTable -Rows $rows.ToArray()
    $passedCount = @($rows | Where-Object { $_['Overall'] -eq '通过' }).Count
    $failedCount = @($rows | Where-Object { $_['Overall'] -eq '未通过' }).Count
    Write-Host ''
    if ($failedCount -eq 0) {
        Write-Host ("汇总：共 {0} 台设备，通过 {1} 台，未通过 {2} 台，预演 0 台。" -f $rows.Count, $passedCount, $failedCount) -ForegroundColor Green
        Write-Host '全部设备的安装 / 点亮 / 防熄屏 / 拉起均成功。' -ForegroundColor Green
    } else {
        Write-Host ("汇总：共 {0} 台设备，通过 {1} 台，未通过 {2} 台，预演 0 台。" -f $rows.Count, $passedCount, $failedCount) -ForegroundColor Yellow
        Write-Host '存在失败项：安装失败的设备已跳过后续 3 步；其它设备仍按顺序执行。请结合上表与 hdc 输出定位。' -ForegroundColor Yellow
    }

    if ($allOk -and ($failedCount -eq 0)) {
        exit 0
    }
    exit 1
} catch {
    Write-Host ('[错误] 部署脚本发生未预期异常: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
