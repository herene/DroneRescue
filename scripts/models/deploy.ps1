#requires -Version 5.1
<#
.SYNOPSIS
DroneRescue v0.3.0 model-services - PC-side push / start / stop / status / smoke.

.DESCRIPTION
Only boards A, B and C are ever contacted or written:
  A  target 10.77.0.11:8710 (search)      YOLOv5s RKNN sidecar   127.0.0.1:19091
  B  target 10.77.0.12:8710 (scout)       GroundingDINO sidecar  127.0.0.1:8083
  C  target 51010144473658414bb200498127ac00 (transport, USB) Qwen3-0.6B sidecar 127.0.0.1:19092

D (10.77.0.14:8710) and E are never touched by this script.  D was read only
once, during the original transplant, with a read-only `hdc file recv` of
/data/local/tmp/simfire_dino_20261223 into a local staging directory.

.PARAMETER DinoStage
Local copy of the read-only D recv (simfire_dino_20261223). It must contain
ros_env.sh, run_http.sh and grounding_dino_infer/**. The adapted B wrapper
(dino_http_server.py) comes from scripts/models/board instead.

.PARAMETER Evidence
Local directory where `-Action smoke` receives smoke result JSON files.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File scripts\models\deploy.ps1 -Action status
powershell -ExecutionPolicy Bypass -File scripts\models\deploy.ps1 -Action smoke
#>
[CmdletBinding()]
param(
    [ValidateSet('push', 'start', 'stop', 'status', 'smoke', 'all')]
    [string]$Action = 'status',
    [string]$Hdc = 'D:\OH61\ohos-toolchains-6.1.0.31\windows\toolchains\hdc.exe',
    [string]$DinoStage = '',
    [string]$Frames = 'F:\work\OpenHarmony\20261219\simfire\data\frames',
    [string]$Evidence = '',
    [string]$TargetA = '10.77.0.11:8710',
    [string]$TargetB = '10.77.0.12:8710',
    [string]$TargetC = '51010144473658414bb200498127ac00'
)

$ErrorActionPreference = 'Stop'
# Windows PowerShell 5.1 does not populate $PSScriptRoot inside param() defaults.
if (-not $DinoStage) { $DinoStage = Join-Path $env:TEMP 'drone_model_services_staging\d_ro\simfire_dino_20261223' }
if (-not $Evidence) { $Evidence = Join-Path $PSScriptRoot '..\..\docs\evidence\2026-12-23-v030-model-services' }
$BoardDir = Join-Path $PSScriptRoot 'board'
$Py = '/sys_prod/robot/out/bin/python3'
$Dr = '/data/local/tmp/dr-models'
$DinoRoot = '/data/local/tmp/simfire_dino_20261223'

function Invoke-Hdc {
    param([string]$Target, [string[]]$HdcArgs)
    $out = & $Hdc -t $Target @HdcArgs 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) {
        throw "hdc failed (target=$Target args=$($HdcArgs -join ' ')) rc=$LASTEXITCODE`n$out"
    }
    return $out
}

function Invoke-Shell {
    param([string]$Target, [string]$Command)
    return Invoke-Hdc -Target $Target -HdcArgs @('shell', $Command)
}

function Send-BoardFile {
    param([string]$Target, [string]$LocalPath, [string]$RemotePath)
    if (-not (Test-Path -LiteralPath $LocalPath -PathType Leaf)) { throw "missing local file: $LocalPath" }
    $out = Invoke-Hdc -Target $Target -HdcArgs @('file', 'send', $LocalPath, $RemotePath)
    if ($out -match '(?i)fail|error') { throw "hdc file send failed for $LocalPath -> $RemotePath : $out" }
    Write-Host ("  send {0} -> {1}" -f (Split-Path $LocalPath -Leaf), $RemotePath)
}

function Receive-BoardFile {
    param([string]$Target, [string]$RemotePath, [string]$LocalPath)
    $parent = Split-Path -Parent $LocalPath
    if ($parent -and -not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }
    $out = Invoke-Hdc -Target $Target -HdcArgs @('file', 'recv', $RemotePath, $LocalPath)
    if (-not (Test-Path -LiteralPath $LocalPath -PathType Leaf)) { throw "hdc file recv failed: $RemotePath -> $LocalPath : $out" }
}

function Get-DinoManifest {
    $manifestPath = Join-Path $PSScriptRoot 'dino_package_manifest.sha256'
    $entries = @()
    foreach ($line in Get-Content -LiteralPath $manifestPath) {
        if ($line -match '^([0-9a-fA-F]{64})\s+(.+)$') {
            $entries += [pscustomobject]@{ Hash = $Matches[1].ToLower(); Path = $Matches[2].Trim() }
        }
    }
    if ($entries.Count -eq 0) { throw "manifest is empty: $manifestPath" }
    return $entries
}

function Assert-DinoStage {
    $entries = Get-DinoManifest
    foreach ($e in $entries) {
        if ($e.Path -eq 'dino_http_server.py') {
            $local = Join-Path $BoardDir 'dino_http_server.py'
        } else {
            $local = Join-Path $DinoStage ($e.Path -replace '/', '\')
        }
        if (-not (Test-Path -LiteralPath $local -PathType Leaf)) {
            throw "DINO package file missing: $local (see README: -DinoStage must be the local copy of /data/local/tmp/simfire_dino_20261223)"
        }
        $actual = (Get-FileHash -LiteralPath $local -Algorithm SHA256).Hash.ToLower()
        if ($actual -ne $e.Hash) {
            throw "DINO package hash mismatch: $local`n expected $($e.Hash)`n actual   $actual"
        }
    }
    Write-Host "DINO package manifest OK ($($entries.Count) files)"
}

function Push-All {
    Assert-DinoStage
    Write-Host '=== A / YOLO ==='
    Invoke-Shell $TargetA "mkdir -p $Dr/yolo/tmp $Dr/evidence/A" | Out-Null
    foreach ($f in 'yolo_server.py', 'yolo_start.sh', 'yolo_stop.sh') {
        Send-BoardFile $TargetA (Join-Path $BoardDir $f) "$Dr/yolo/$f"
    }
    Send-BoardFile $TargetA (Join-Path $BoardDir 'smoke.py') "$Dr/smoke.py"

    Write-Host '=== B / DINO ==='
    Invoke-Shell $TargetB "mkdir -p $DinoRoot/grounding_dino_infer/lib $DinoRoot/grounding_dino_infer/tcim_python/tcim_lite $Dr/dino $Dr/evidence/B" | Out-Null
    foreach ($e in (Get-DinoManifest)) {
        if ($e.Path -eq 'dino_http_server.py') {
            $local = Join-Path $BoardDir 'dino_http_server.py'
        } else {
            $local = Join-Path $DinoStage ($e.Path -replace '/', '\')
        }
        Send-BoardFile $TargetB $local "$DinoRoot/$($e.Path)"
    }
    foreach ($f in 'dino_start.sh', 'dino_stop.sh', 'dino_preflight.sh') {
        Send-BoardFile $TargetB (Join-Path $BoardDir $f) "$Dr/dino/$f"
    }
    Send-BoardFile $TargetB (Join-Path $BoardDir 'smoke.py') "$Dr/smoke.py"
    $frame = Join-Path $Frames 'frame_000.png'
    if (Test-Path -LiteralPath $frame -PathType Leaf) {
        Send-BoardFile $TargetB $frame "$Dr/dino/frame_000.png"
    } else {
        Write-Warning "frame not found locally: $frame (B smoke expects $Dr/dino/frame_000.png on the board)"
    }

    Write-Host '=== C / Qwen ==='
    Invoke-Shell $TargetC "mkdir -p $Dr/qwen $Dr/evidence/C" | Out-Null
    foreach ($f in 'qwen_server.py', 'qwen_start.sh', 'qwen_stop.sh') {
        Send-BoardFile $TargetC (Join-Path $BoardDir $f) "$Dr/qwen/$f"
    }
    Send-BoardFile $TargetC (Join-Path $BoardDir 'smoke.py') "$Dr/smoke.py"
    Write-Host 'push done'
}

function Start-All {
    Write-Host (Invoke-Shell $TargetA "sh $Dr/yolo/yolo_start.sh").Trim()
    Write-Host (Invoke-Shell $TargetB "sh $Dr/dino/dino_start.sh").Trim()
    Write-Host (Invoke-Shell $TargetC "sh $Dr/qwen/qwen_start.sh").Trim()
}

function Stop-All {
    Write-Host (Invoke-Shell $TargetA "sh $Dr/yolo/yolo_stop.sh").Trim()
    Write-Host (Invoke-Shell $TargetB "sh $Dr/dino/dino_stop.sh").Trim()
    Write-Host (Invoke-Shell $TargetC "sh $Dr/qwen/qwen_stop.sh").Trim()
}

function Show-Status {
    Write-Host '=== A / YOLO / 127.0.0.1:19091 ==='
    Write-Host (Invoke-Shell $TargetA "cat $Dr/yolo/server.pid 2>/dev/null; echo; netstat -lntp 2>/dev/null | grep LISTEN | grep ':19091 '; tail -n 3 $Dr/yolo/server.log 2>/dev/null").Trim()
    Write-Host (Invoke-Shell $TargetA "$Py $Dr/smoke.py health --url http://127.0.0.1:19091/health --out $Dr/status_health_A.json").Trim()

    Write-Host '=== B / DINO / 127.0.0.1:8083 ==='
    Write-Host (Invoke-Shell $TargetB "cat $Dr/dino/server.pid 2>/dev/null; echo; netstat -lntp 2>/dev/null | grep LISTEN | grep ':8083 '; tail -n 3 $Dr/dino/server.log 2>/dev/null").Trim()
    Write-Host (Invoke-Shell $TargetB "$Py $Dr/smoke.py health --url http://127.0.0.1:8083/health --out $Dr/status_health_B.json").Trim()

    Write-Host '=== C / Qwen / 127.0.0.1:19092 ==='
    Write-Host (Invoke-Shell $TargetC "cat $Dr/qwen/server.pid 2>/dev/null; echo; netstat -lntp 2>/dev/null | grep LISTEN | grep ':19092 '; tail -n 3 $Dr/qwen/server.log 2>/dev/null").Trim()
    Write-Host (Invoke-Shell $TargetC "$Py $Dr/smoke.py health --url http://127.0.0.1:19092/health --out $Dr/status_health_C.json").Trim()
}

function Smoke-All {
    if (-not (Test-Path -LiteralPath $Evidence)) { New-Item -ItemType Directory -Force -Path $Evidence | Out-Null }
    $evA = "$Dr/evidence/A"
    $evB = "$Dr/evidence/B"
    $evC = "$Dr/evidence/C"

    Write-Host '=== smoke A / YOLO bus.jpg ==='
    Write-Host (Invoke-Shell $TargetA "$Py $Dr/smoke.py health --url http://127.0.0.1:19091/health --out $evA/health.json").Trim()
    Receive-BoardFile $TargetA "$evA/health.json" (Join-Path $Evidence 'A_yolo_health.json')
    Write-Host (Invoke-Shell $TargetA "$Py $Dr/smoke.py yolo --url http://127.0.0.1:19091 --image /vendor/etc/models/bus.jpg --threshold 0.25 --out $evA/detect_bus.json").Trim()
    Receive-BoardFile $TargetA "$evA/detect_bus.json" (Join-Path $Evidence 'A_yolo_detect_bus.json')
    $a = Get-Content -LiteralPath (Join-Path $Evidence 'A_yolo_detect_bus.json') -Raw | ConvertFrom-Json
    if (-not ($a.response.ok -and $a.response.detections.Count -ge 1)) { throw 'A YOLO smoke did not return ok=true with person detections' }

    Write-Host '=== smoke B / DINO frame_000.png ==='
    Write-Host (Invoke-Shell $TargetB "$Py $Dr/smoke.py health --url http://127.0.0.1:8083/health --out $evB/health.json").Trim()
    Receive-BoardFile $TargetB "$evB/health.json" (Join-Path $Evidence 'B_dino_health.json')
    Write-Host (Invoke-Shell $TargetB "$Py $Dr/smoke.py dino --url http://127.0.0.1:8083 --image $Dr/dino/frame_000.png --prompt 'fire. flames. smoke. person.' --threshold 0.30 --out $evB/detect_frame_000.json").Trim()
    Receive-BoardFile $TargetB "$evB/detect_frame_000.json" (Join-Path $Evidence 'B_dino_detect_frame_000.json')
    $b = Get-Content -LiteralPath (Join-Path $Evidence 'B_dino_detect_frame_000.json') -Raw | ConvertFrom-Json
    if (-not ($b.response.ok -and $b.response.detections.Count -ge 1)) { throw 'B DINO smoke did not return ok=true with detections' }

    Write-Host '=== smoke C / Qwen short ask ==='
    Write-Host (Invoke-Shell $TargetC "$Py $Dr/smoke.py health --url http://127.0.0.1:19092/health --out $evC/health.json").Trim()
    Receive-BoardFile $TargetC "$evC/health.json" (Join-Path $Evidence 'C_qwen_health.json')
    Write-Host (Invoke-Shell $TargetC "$Py $Dr/smoke.py qwen --url http://127.0.0.1:19092 --question 'What is 2 + 2? Answer with one number.' --max-tokens 32 --out $evC/ask_001.json").Trim()
    Receive-BoardFile $TargetC "$evC/ask_001.json" (Join-Path $Evidence 'C_qwen_ask_001.json')
    $c = Get-Content -LiteralPath (Join-Path $Evidence 'C_qwen_ask_001.json') -Raw | ConvertFrom-Json
    if (-not $c.response.ok) { throw 'C Qwen smoke did not return ok=true' }
    Write-Host 'SMOKE PASS: A(YOLO) B(DINO) C(Qwen)'
}

switch ($Action) {
    'push'   { Push-All }
    'start'  { Start-All }
    'stop'   { Stop-All }
    'status' { Show-Status }
    'smoke'  { Smoke-All }
    'all'    { Push-All; Start-All; Smoke-All; Show-Status }
}
