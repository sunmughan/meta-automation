# status-automation.ps1
# Inspect live health, rate limits, and engagement telemetry on Windows

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $scriptDir

$socialPidFile = "$scriptDir\threads-agent.pid"
$jobPidFile = "$scriptDir\job-agent.pid"
$logFile = "$scriptDir\logs\daemon.log"

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "  META AUTOMATION — SYSTEM STATUS (WINDOWS)" -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan

& node -e '
const { getActiveMode } = require("./src/core/autopilot-manager");
const active = getActiveMode();
if (active.mode === "social") {
  console.log("  🟢 ACTIVE AUTOPILOT MODE : SOCIAL AUTOPILOT (PID " + active.pid + ")");
} else if (active.mode === "job") {
  console.log("  🟢 ACTIVE AUTOPILOT MODE : JOB AUTOPILOT - FREELANCER ONLY (PID " + active.pid + ")");
} else if (active.mode === "conflict") {
  console.log("  ⚠️  ACTIVE AUTOPILOT MODE : CONFLICT (Both Running - Run stop-automation.ps1)");
} else {
  console.log("  ⚪ ACTIVE AUTOPILOT MODE : NONE (IDLE)");
}
'

$workers = @(
    @{ Name = "Social Automation"; File = $socialPidFile },
    @{ Name = "Job Revenue Engine"; File = $jobPidFile }
)

foreach ($w in $workers) {
    $isRunning = $false
    if (Test-Path $w.File) {
        $workerPid = (Get-Content $w.File -ErrorAction SilentlyContinue | Select-Object -First 1)
        if ($workerPid) {
            $proc = Get-Process -Id $workerPid -ErrorAction SilentlyContinue
            if ($proc) {
                $isRunning = $true
                $wsMb = [math]::Round($proc.WorkingSet64 / 1MB, 2)
                Write-Host "🟢 $($w.Name) : RUNNING (PID: $workerPid, Memory: ${wsMb}MB)" -ForegroundColor Green
            }
        }
    }
    if (-not $isRunning) {
        Write-Host "⚪ $($w.Name) : NOT RUNNING" -ForegroundColor Gray
    }
}

# Check CDP ports (:9222 Social, :9223 Job)
$socialCdp = Test-NetConnection -ComputerName 127.0.0.1 -Port 9222 -WarningAction SilentlyContinue
if ($socialCdp.TcpTestSucceeded) {
    Write-Host "🟢 Social Browser CDP : ACTIVE (http://127.0.0.1:9222)" -ForegroundColor Green
} else {
    Write-Host "🔴 Social Browser CDP : OFFLINE (port 9222)" -ForegroundColor Red
}

$jobCdp = Test-NetConnection -ComputerName 127.0.0.1 -Port 9223 -WarningAction SilentlyContinue
if ($jobCdp.TcpTestSucceeded) {
    Write-Host "🟢 Job Browser CDP    : ACTIVE (http://127.0.0.1:9223)" -ForegroundColor Green
} else {
    Write-Host "🔴 Job Browser CDP    : OFFLINE (port 9223)" -ForegroundColor Red
}

# Print CLI Status summary
& node threads-agent.js status

if (Test-Path $logFile) {
    Write-Host ""
    Write-Host "Recent Activity (last 10 lines):" -ForegroundColor Cyan
    Write-Host "--------------------------------------------------" -ForegroundColor Gray
    Get-Content $logFile -Tail 10
    Write-Host "--------------------------------------------------" -ForegroundColor Gray
    Write-Host "To stream live logs: Get-Content -Wait $logFile" -ForegroundColor Yellow
}
