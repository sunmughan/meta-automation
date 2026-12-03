# start-threads.ps1
# Start Threads + Instagram AI Engagement Agent as a persistent background daemon.
# Windows mirror of scripts/start-agent.sh.
$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = $scriptDir
Set-Location $rootDir

$pidFile = "$rootDir\threads-agent.pid"
$logFile = "$rootDir\logs\daemon.log"
$stateFile = "$rootDir\autopilot-mode.json"

# Already-running guard
if (Test-Path $pidFile) {
    $existingPid = (Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($existingPid -and (Get-Process -Id $existingPid -ErrorAction SilentlyContinue)) {
        Write-Host "Threads Agent is already running (PID $existingPid)." -ForegroundColor Yellow
        exit 0
    }
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
}

# Mutual exclusivity: stop a live job worker first
$jobPidFile = "$rootDir\job-agent.pid"
if (Test-Path $jobPidFile) {
    $jobPid = (Get-Content $jobPidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($jobPid -and (Get-Process -Id $jobPid -ErrorAction SilentlyContinue)) {
        Write-Host "Stopping Job Autopilot (PID $jobPid) for mutual exclusivity..." -ForegroundColor Yellow
        Stop-Process -Id $jobPid -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 1
        if (Get-Process -Id $jobPid -ErrorAction SilentlyContinue) {
            Stop-Process -Id $jobPid -Force -ErrorAction SilentlyContinue
        }
    }
    Remove-Item $jobPidFile -Force -ErrorAction SilentlyContinue
}

if (-not (Test-Path "$rootDir\logs")) {
    New-Item -ItemType Directory -Path "$rootDir\logs" -Force | Out-Null
}

# NOTE: -RedirectStandardOutput overwrites the log on each start (PowerShell 5.1
# has no append redirect for Start-Process). The PID is the worker's own, so
# stop/status keep working.
$proc = Start-Process -FilePath "node" -ArgumentList "threads-agent.js","run" -WorkingDirectory $rootDir -RedirectStandardOutput $logFile -RedirectStandardError $logFile -PassThru -WindowStyle Hidden
$agentPid = $proc.Id
Set-Content -Path $pidFile -Value $agentPid
& node -e 'try { const fs = require("fs"); fs.writeFileSync("autopilot-mode.json", JSON.stringify({ activeMode: "social", updatedAt: new Date().toISOString(), pid: Number(process.argv[1]) }, null, 2)); } catch (_) {}' $agentPid 2>$null

Start-Sleep -Seconds 1

if (Get-Process -Id $agentPid -ErrorAction SilentlyContinue) {
    Write-Host "==================================================" -ForegroundColor Cyan
    Write-Host "  🚀 CODEAIR THREADS + INSTAGRAM AGENT STARTED" -ForegroundColor Cyan
    Write-Host "==================================================" -ForegroundColor Cyan
    Write-Host "  Status        : RUNNING IN BACKGROUND"
    Write-Host "  PID           : $agentPid"
    Write-Host "  Mode          : Safe Dry Run (APPROVAL_MODE=true)"
    Write-Host "  Live Logs     : Get-Content -Wait $logFile"
    Write-Host "  Stop Script   : .\stop-threads.ps1"
    Write-Host "  Status Script : .\status-threads.ps1"
    Write-Host "==================================================" -ForegroundColor Cyan
} else {
    Write-Host "❌ Failed to start agent. Check $logFile for details." -ForegroundColor Red
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    if (Test-Path $stateFile) { Remove-Item $stateFile -Force -ErrorAction SilentlyContinue }
    exit 1
}
