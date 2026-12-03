@echo off
REM status-threads.bat
REM 1-Click Batch Runner for Windows
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0status-threads.ps1" %*
pause
