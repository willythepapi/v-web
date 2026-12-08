@echo off
set "CFG=%~dp0controller.json"
if not exist "%CFG%" set "CFG=%~dp0relay-private\controller.json"
"%~dp0node.exe" "%~dp0vweb.cjs" panel "%CFG%"
pause
