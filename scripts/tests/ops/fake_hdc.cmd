@echo off
setlocal
set "FAKE_HDC_PS1=%~dp0fake_hdc.ps1"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%FAKE_HDC_PS1%" %*
exit /b %ERRORLEVEL%
