@echo off
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0Relay-Setup.ps1" %*
pause
