@echo off
set "VWEB_BASE=%~dp0"
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0Isci-Olustur.ps1"
pause
