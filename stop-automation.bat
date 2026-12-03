@echo off
REM stop-automation.bat
REM 1-Click Batch Runner for Windows
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop-automation.ps1" %*
pause
