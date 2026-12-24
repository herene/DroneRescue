@echo off
setlocal
title DroneRescue - Five Grid
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0start_fivegrid.ps1"
if errorlevel 1 pause
endlocal
