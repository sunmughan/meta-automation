# status-job-automation.ps1
# Full status for the Job Autopilot (Freelancer.com revenue engine).
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $scriptDir

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "  META AUTOMATION — JOB AUTOPILOT STATUS (WINDOWS)" -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan

$jobPidFile = "$scriptDir\job-agent.pid"
if (Test-Path $jobPidFile) {
    $jobPid = (Get-Content $jobPidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    $proc = if ($jobPid) { Get-Process -Id $jobPid -ErrorAction SilentlyContinue } else { $null }
    if ($proc) {
        Write-Host "🟢 Job Worker : RUNNING (PID: $jobPid)" -ForegroundColor Green
    } else {
        Write-Host "⚪ Job Worker : NOT RUNNING (stale pid file removed)" -ForegroundColor Gray
        Remove-Item $jobPidFile -Force -ErrorAction SilentlyContinue
    }
} else {
    Write-Host "⚪ Job Worker : NOT RUNNING" -ForegroundColor Gray
}

# Check CDP via the real /json/version endpoint, not a bare TCP probe.
function Test-CdpPort($port) {
    try {
        $r = Invoke-WebRequest -Uri "http://127.0.0.1:$port/json/version" -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
        return $r.StatusCode -eq 200
    } catch {
        return $false
    }
}

if (Test-CdpPort 9223) {
    Write-Host "🟢 Job CDP :9223 : ACTIVE" -ForegroundColor Green
} elseif (Test-CdpPort 9222) {
    Write-Host "🟡 Job CDP :9223 : OFFLINE (job browser sharing social CDP :9222)" -ForegroundColor Yellow
} else {
    Write-Host "🔴 Job CDP :9223 : OFFLINE" -ForegroundColor Red
}

& node job-agent.js status

$jobLogFile = "$scriptDir\logs\job-daemon.log"
if (Test-Path $jobLogFile) {
    Write-Host ""
    Write-Host "Recent Job Activity (last 10 lines):" -ForegroundColor Cyan
    Write-Host "--------------------------------------------------" -ForegroundColor Gray
    Get-Content $jobLogFile -Tail 10
    Write-Host "--------------------------------------------------" -ForegroundColor Gray
}
