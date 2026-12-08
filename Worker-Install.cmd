@echo off
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0Worker-Install.ps1" %*
pause
