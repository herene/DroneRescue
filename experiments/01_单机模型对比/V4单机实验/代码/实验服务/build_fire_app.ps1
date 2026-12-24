[CmdletBinding()]
param(
  [string]$BuildMode = 'debug',
  [string]$DevEcoHome = 'D:\DevEco\DevEco Studio',
  [string]$SdkRoot = 'D:\OH-training-2026-12\Sdk',
  [switch]$SkipSign
)

$ErrorActionPreference = 'Stop'
$serviceRoot = Split-Path -Parent $PSScriptRoot
$projectRoot = Join-Path $serviceRoot '端侧山火多模型APP'
$signingDir = Join-Path $projectRoot 'signing'
$outputDir = Join-Path $PSScriptRoot 'artifacts'
$buildRoot = Join-Path $env:TEMP 'YoloBench-build'
$buildProject = Join-Path $buildRoot 'app'
$hvigorHome = Join-Path $env:TEMP 'YoloBench-hvigor-home'

$hvigor = Join-Path $DevEcoHome 'tools\hvigor\bin\hvigorw.bat'
$nodeHome = Join-Path $DevEcoHome 'tools\node'
$javaHome = Join-Path $DevEcoHome 'jbr'
$java = Join-Path $javaHome 'bin\java.exe'
$sdkLib = Join-Path $SdkRoot '23\toolchains\lib'
$signTool = Join-Path $sdkLib 'hap-sign-tool.jar'
$keystore = Join-Path $sdkLib 'OpenHarmony.p12'
$profileCert = Join-Path $sdkLib 'OpenHarmonyProfileRelease.pem'
$profileJson = Join-Path $signingDir 'firebench-release-profile.json'
$profileP7b = Join-Path $signingDir 'firebench-release-profile.p7b'
$appCert = Join-Path $signingDir 'OpenHarmonyApplication-cert-chain.pem'

foreach ($required in @($hvigor, $java, $signTool, $keystore, $profileCert, $profileJson, $appCert)) {
  if (!(Test-Path -LiteralPath $required)) {
    throw "Missing build or signing file: $required"
  }
}

if (!(Test-Path -LiteralPath $buildRoot)) { New-Item -ItemType Directory -Force $buildRoot | Out-Null }
if (!(Test-Path -LiteralPath $outputDir)) { New-Item -ItemType Directory -Force $outputDir | Out-Null }

# Hvigor rejects project paths containing Chinese characters. Build from an ASCII temp copy.
$robocopyLog = robocopy $projectRoot $buildProject /MIR /XD build .hvigor oh_modules /NFL /NDL /NJH /NJS /NP
if ($LASTEXITCODE -gt 7) { throw "Project mirror failed: robocopy exit $LASTEXITCODE" }

$sdkDirForProps = ($SdkRoot -replace '\\', '/')
Set-Content -LiteralPath (Join-Path $buildProject 'local.properties') -Value "sdk.dir=$sdkDirForProps" -Encoding ascii

if (!(Test-Path -LiteralPath (Join-Path $hvigorHome 'wrapper'))) {
  $globalWrapper = Join-Path $env:USERPROFILE '.hvigor\wrapper'
  if (Test-Path -LiteralPath $globalWrapper) {
    New-Item -ItemType Directory -Force $hvigorHome | Out-Null
    robocopy $globalWrapper (Join-Path $hvigorHome 'wrapper') /E /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -gt 7) { throw "Hvigor wrapper copy failed: robocopy exit $LASTEXITCODE" }
  }
}

$env:PATH = "$nodeHome;$env:PATH"
$env:JAVA_HOME = $javaHome
$env:HVIGOR_USER_HOME = $hvigorHome

Push-Location $buildProject
try {
  & $hvigor assembleHap --mode module -p product=default -p module=entry@default `
    -p "buildMode=$BuildMode" --no-daemon
  if ($LASTEXITCODE -ne 0) {
    throw "Hvigor build failed with exit code $LASTEXITCODE"
  }
}
finally {
  Pop-Location
}

$buildOutput = Join-Path $buildProject 'entry\build\default\outputs\default'
$unsignedBuild = Join-Path $buildOutput 'entry-default-unsigned.hap'
if (!(Test-Path -LiteralPath $unsignedBuild)) {
  throw "Unsigned HAP was not generated: $unsignedBuild"
}

$unsignedOut = Join-Path $outputDir 'firebench-unsigned.hap'
Copy-Item -LiteralPath $unsignedBuild -Destination $unsignedOut -Force

if ($SkipSign) {
  Write-Host "Unsigned HAP: $unsignedOut"
  exit 0
}

$signedOut = Join-Path $outputDir 'firebench-signed.hap'
if (Test-Path -LiteralPath $signedOut) { Remove-Item -LiteralPath $signedOut -Force }

& $java -jar $signTool sign-profile -mode localSign `
  -keyAlias 'openharmony application profile release' -keyPwd 123456 `
  -profileCertFile $profileCert -inFile $profileJson -signAlg SHA256withECDSA `
  -keystoreFile $keystore -keystorePwd 123456 -outFile $profileP7b
if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $profileP7b)) { throw 'Profile signing failed' }

& $java -jar $signTool sign-app -mode localSign `
  -keyAlias 'openharmony application release' -keyPwd 123456 `
  -appCertFile $appCert -profileFile $profileP7b -inFile $unsignedOut -signAlg SHA256withECDSA `
  -keystoreFile $keystore -keystorePwd 123456 -outFile $signedOut `
  -compatibleVersion 13 -signCode 1
if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $signedOut)) { throw 'HAP signing failed' }

$hash = (Get-FileHash -LiteralPath $signedOut -Algorithm SHA256).Hash
Write-Host "Signed HAP: $signedOut"
Write-Host "SHA256: $hash"
Write-Host "Unsigned HAP: $unsignedOut"
