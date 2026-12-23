#requires -Version 5.1
# FAKE hdc for scripts/tests/ops ONLY. This file never calls a real hdc,
# never talks to a device, and is safe for all automated tests.
#
# Environment variables:
#   FAKE_HDC_LOG    : JSONL file to append one entry per invocation.
#   FAKE_HDC_STATE  : JSON state file (devices, optional list override, failures).
#
# State JSON shape:
# {
#   "devices": ["DEV-A", "192.168.1.50:5555"],
#   "list": { "exitCode": 0, "output": ["[Empty]"] },
#   "failures": {
#     "DEV-A|install": { "exitCode": 1, "output": "[Fail] simulated install failure" },
#     "DEV-B|start":   { "exitCode": 0, "output": "[Fail] simulated start failure" }
#   }
# }

$ErrorActionPreference = 'Stop'
$script:LogPath = [string]$env:FAKE_HDC_LOG
$script:StatePath = [string]$env:FAKE_HDC_STATE
$allArgs = @($args | ForEach-Object { [string]$_ })

function Add-FakeLog {
    param(
        [string]$Action,
        [string]$Device,
        [string[]]$Arguments,
        [int]$ExitCode
    )
    if ([string]::IsNullOrWhiteSpace($script:LogPath)) { return }
    $entry = [ordered]@{
        action   = $Action
        device   = $Device
        args     = @($Arguments)
        exitCode = $ExitCode
    }
    $json = $entry | ConvertTo-Json -Compress -Depth 5
    $dir = Split-Path -Parent $script:LogPath
    if ((-not [string]::IsNullOrWhiteSpace($dir)) -and (-not (Test-Path -LiteralPath $dir -PathType Container))) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }
    [System.IO.File]::AppendAllText($script:LogPath, $json + "`n", (New-Object System.Text.UTF8Encoding($false)))
}

function Get-OptionalProperty {
    param([object]$InputObject, [string]$Name)
    if ($null -eq $InputObject) { return $null }
    $prop = $InputObject.PSObject.Properties[$Name]
    if ($null -eq $prop) { return $null }
    # Return a one-element wrapper so arrays are not unrolled by the pipeline;
    # callers that care about arrays read PSObject.Properties directly.
    return ,$prop.Value
}

$state = $null
if ((-not [string]::IsNullOrWhiteSpace($script:StatePath)) -and (Test-Path -LiteralPath $script:StatePath -PathType Leaf)) {
    $rawState = [System.IO.File]::ReadAllText($script:StatePath, [System.Text.Encoding]::UTF8)
    if (-not [string]::IsNullOrWhiteSpace($rawState)) {
        $state = $rawState | ConvertFrom-Json
    }
}

# --- version probe (read-only, used by setup_firewall.ps1 tests) -------------
if (($allArgs.Count -eq 1) -and (($allArgs[0] -eq '-v') -or ($allArgs[0] -eq '--version') -or ($allArgs[0] -eq 'version'))) {
    Add-FakeLog -Action 'version' -Device '' -Arguments $allArgs -ExitCode 0
    Write-Output 'Ver: 9.9.9-test (FAKE hdc; no real device access)'
    exit 0
}

# --- list targets ------------------------------------------------------------
if (($allArgs.Count -ge 2) -and ($allArgs[0] -eq 'list') -and ($allArgs[1] -eq 'targets')) {
    $exitCode = 0
    $lines = @()
    $listOverride = $null
    if ($null -ne $state) {
        $listProp = $state.PSObject.Properties['list']
        if ($null -ne $listProp) { $listOverride = $listProp.Value }
    }

    if ($null -ne $listOverride) {
        $exitProp = $listOverride.PSObject.Properties['exitCode']
        if ($null -ne $exitProp) { $exitCode = [int]$exitProp.Value }
        $outputProp = $listOverride.PSObject.Properties['output']
        if ($null -ne $outputProp) {
            $lines = @()
            if ($null -ne $outputProp.Value) {
                foreach ($item in @($outputProp.Value)) { $lines += [string]$item }
            }
        }
    } else {
        $devices = @()
        if ($null -ne $state) {
            $devicesProp = $state.PSObject.Properties['devices']
            if ($null -ne $devicesProp -and $null -ne $devicesProp.Value) {
                foreach ($item in @($devicesProp.Value)) { $devices += [string]$item }
            }
        }
        if ($devices.Count -eq 0) { $lines = @('[Empty]') } else { $lines = @($devices) }
    }

    foreach ($line in $lines) { Write-Output $line }
    Add-FakeLog -Action 'list' -Device '' -Arguments $allArgs -ExitCode $exitCode
    exit $exitCode
}

# --- per-device commands -----------------------------------------------------
if (($allArgs.Count -lt 2) -or ($allArgs[0] -ne '-t')) {
    Write-Output '[Fail] FAKE hdc: unsupported invocation (expected "-t <id> ..." or "list targets")'
    Add-FakeLog -Action 'unknown' -Device '' -Arguments $allArgs -ExitCode 2
    exit 2
}

$device = $allArgs[1]
$rest = @()
if ($allArgs.Count -gt 2) { $rest = @($allArgs[2..($allArgs.Count - 1)]) }

$action = 'unknown'
if (($rest.Count -eq 3) -and ($rest[0] -eq 'install') -and ($rest[1] -eq '-r')) {
    $action = 'install'
} elseif (($rest.Count -eq 3) -and ($rest[0] -eq 'shell') -and ($rest[1] -eq 'power-shell') -and ($rest[2] -eq 'wakeup')) {
    $action = 'wakeup'
} elseif (($rest.Count -eq 5) -and ($rest[0] -eq 'shell') -and ($rest[1] -eq 'power-shell') -and ($rest[2] -eq 'timeout') -and ($rest[3] -eq '-o') -and ($rest[4] -eq '1800000')) {
    $action = 'timeout'
} elseif (($rest.Count -eq 7) -and ($rest[0] -eq 'shell') -and ($rest[1] -eq 'aa') -and ($rest[2] -eq 'start') -and ($rest[3] -eq '-a') -and ($rest[4] -eq 'EntryAbility') -and ($rest[5] -eq '-b') -and ($rest[6] -eq 'com.ache.aeromesh')) {
    $action = 'start'
}

if ($action -eq 'unknown') {
    Write-Output ('[Fail] FAKE hdc: unsupported arguments for device {0}: {1}' -f $device, ($rest -join ' '))
    Add-FakeLog -Action 'unknown' -Device $device -Arguments $allArgs -ExitCode 2
    exit 2
}

$defaultOutput = @()
switch ($action) {
    'install' {
        $defaultOutput = @(
            ('[Info]App install path:{0}, queue size: 0, msg:install bundle successfully.' -f $rest[2]),
            '[Info]AppMod finish'
        )
    }
    'wakeup' {
        $defaultOutput = @('[Info]Wakeup successful.')
    }
    'timeout' {
        $defaultOutput = @('[Info]Set timeout success.')
    }
    'start' {
        $defaultOutput = @('[Info]start ability successfully.')
    }
}

$exitCode = 0
$output = $defaultOutput
$failures = $null
if ($null -ne $state) {
    $failuresProp = $state.PSObject.Properties['failures']
    if ($null -ne $failuresProp) { $failures = $failuresProp.Value }
}
if ($null -ne $failures) {
    $failureProp = $failures.PSObject.Properties[($device + '|' + $action)]
    if ($null -ne $failureProp) {
        $override = $failureProp.Value
        $exitProp = $override.PSObject.Properties['exitCode']
        if ($null -ne $exitProp) { $exitCode = [int]$exitProp.Value } else { $exitCode = 1 }
        $outputProp = $override.PSObject.Properties['output']
        if ($null -ne $outputProp) {
            $output = @()
            if ($null -ne $outputProp.Value) {
                foreach ($item in @($outputProp.Value)) { $output += [string]$item }
            }
        } else {
            $output = @(('[Fail] FAKE hdc: simulated {0} failure for {1}' -f $action, $device))
        }
    }
}

foreach ($line in $output) { Write-Output $line }
Add-FakeLog -Action $action -Device $device -Arguments $allArgs -ExitCode $exitCode
exit $exitCode
