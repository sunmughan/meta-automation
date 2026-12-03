# status-threads.ps1
# Checks daemon running status and displays system status report.
# Windows mirror of scripts/status-agent.sh.
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = $scriptDir
Set-Location $rootDir

$pidFile = "$rootDir\threads-agent.pid"

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "  CodeAir Agent Daemon Status" -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan

if (Test-Path $pidFile) {
    $workerPid = (Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($workerPid -and (Get-Process -Id $workerPid -ErrorAction SilentlyContinue)) {
        Write-Host "🟢 Daemon Status : RUNNING (PID: $workerPid)" -ForegroundColor Green
    } else {
        Write-Host "🔴 Daemon Status : STOPPED (Stale PID file cleaned)" -ForegroundColor Red
        Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    }
} else {
    # Fallback: worker invocations only, never status/scan/auth.
    $orphans = Get-CimInstance Win32_Process | Where-Object {
        ($_.CommandLine -like "*threads-agent.js run*") -or ($_.CommandLine -like "*threads-agent.js master*")
    }
    if ($orphans) {
        $pids = ($orphans | ForEach-Object { $_.ProcessId }) -join ", "
        Write-Host "🟢 Daemon Status : RUNNING (PIDs: $pids)" -ForegroundColor Green
    } else {
        Write-Host "⚪ Daemon Status : NOT RUNNING" -ForegroundColor Gray
    }
}

& node threads-agent.js status
