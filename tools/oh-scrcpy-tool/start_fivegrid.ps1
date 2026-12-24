# DroneRescue 五机同屏：一键启动（读取 devices.json，自动识别 drone_01..05 + USB/网络目标）
$ErrorActionPreference = 'Stop'
$ToolDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $ToolDir
$cfgPath = Join-Path $ToolDir 'devices.json'
try {
    $cfg = Get-Content -LiteralPath $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
} catch {
    Write-Host "读取 devices.json 失败: $($_.Exception.Message)"
    if (-not ($env:DRONERESCUE_NO_PAUSE -eq '1')) { Read-Host '按回车关闭' }
    exit 1
}
$hdc = if ($env:OHSCRCPY_HDC) { $env:OHSCRCPY_HDC } elseif ($cfg.hdc_path) { [string]$cfg.hdc_path } else { 'hdc' }
$headless = if ($cfg.headless) { [string]$cfg.headless } else { '720x1280' }
$py = Join-Path $ToolDir '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $py)) {
    Write-Host "未找到虚拟环境: $py"
    if (-not ($env:DRONERESCUE_NO_PAUSE -eq '1')) { Read-Host '按回车关闭' }
    exit 1
}
$argsList = @((Join-Path $ToolDir 'multi_launch.py'), '--config', $cfgPath, '--hdc', $hdc, '--headless', $headless)
if ($cfg.port_start) { $argsList += @('--port-start', [string]$cfg.port_start) }
if ($null -ne $cfg.auto_map -and -not [bool]$cfg.auto_map) { $argsList += '--no-auto' } else { $argsList += '--auto' }
Write-Host 'DroneRescue 五机同屏启动中（真实设备 5 台）...'
& $py @argsList
$code = $LASTEXITCODE
if ($code -ne 0) {
    Write-Host "五机同屏启动失败（exit $code）"
    if (-not ($env:DRONERESCUE_NO_PAUSE -eq '1')) { Read-Host '按回车关闭' }
}
exit $code
