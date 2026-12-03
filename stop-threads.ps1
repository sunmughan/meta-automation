# stop-threads.ps1
# Gracefully terminates the running CodeAir Threads + Instagram background daemon.
# Windows mirror of scripts/stop-agent.sh.
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = $scriptDir
Set-Location $rootDir

$pidFile = "$rootDir\threads-agent.pid"
$stateFile = "$rootDir\autopilot-mode.json"
$stopped = $false

if (Test-Path $pidFile) {
    $workerPid = (Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($workerPid -and (Get-Process -Id $workerPid -ErrorAction SilentlyContinue)) {
        Write-Host "Stopping Threads Agent (PID: $workerPid)..." -ForegroundColor Yellow
        Stop-Process -Id $workerPid -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
        if (Get-Process -Id $workerPid -ErrorAction SilentlyContinue) {
            Stop-Process -Id $workerPid -Force -ErrorAction SilentlyContinue
        }
        Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
        if (Test-Path $stateFile) { Remove-Item $stateFile -Force -ErrorAction SilentlyContinue }
        Write-Host "✅ Threads Agent stopped successfully." -ForegroundColor Green
        $stopped = $true
    } else {
        Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
        if (Test-Path $stateFile) { Remove-Item $stateFile -Force -ErrorAction SilentlyContinue }
    }
}

if (-not $stopped) {
    # Fallback: worker invocations only, never status/scan/auth.
    $orphans = Get-CimInstance Win32_Process | Where-Object {
        ($_.CommandLine -like "*threads-agent.js run*") -or ($_.CommandLine -like "*threads-agent.js master*")
    }
    if ($orphans) {
        $pids = ($orphans | ForEach-Object { $_.ProcessId }) -join ", "
        Write-Host "Found running instances: $pids. Stopping..." -ForegroundColor Yellow
        foreach ($proc in $orphans) {
            Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
        }
        if (Test-Path $stateFile) { Remove-Item $stateFile -Force -ErrorAction SilentlyContinue }
        Write-Host "✅ Stopped." -ForegroundColor Green
    } else {
        Write-Host "Threads Agent is not running." -ForegroundColor Gray
    }
}
