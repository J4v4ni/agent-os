@echo off
if /I "%~1"=="serve" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-ui.ps1" %2 %3 %4 %5
  exit /b %ERRORLEVEL%
)
echo Usage: agent serve
exit /b 1
