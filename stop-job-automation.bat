@echo off
REM stop-job-automation.bat
REM 1-Click Batch Runner for Windows
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop-job-automation.ps1" %*
pause
