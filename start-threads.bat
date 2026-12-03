@echo off
REM start-threads.bat
REM 1-Click Batch Runner for Windows
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-threads.ps1" %*
pause
