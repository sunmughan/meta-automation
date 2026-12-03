# stop-job-automation.ps1
# Stops only the Job Autopilot (Freelancer.com revenue engine).
# Leaves Social Autopilot and its mode state untouched.
$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $scriptDir

$jobPidFile = "$scriptDir\job-agent.pid"
$stopped = $false

if (Test-Path $jobPidFile) {
    $jobPid = (Get-Content $jobPidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($jobPid) {
        $proc = Get-Process -Id $jobPid -ErrorAction SilentlyContinue
        if ($proc) {
            Write-Host "Stopping Job Revenue Engine (PID $jobPid)..." -ForegroundColor Yellow
            Stop-Process -Id $jobPid -ErrorAction SilentlyContinue
            Start-Sleep -Seconds 1
            if (Get-Process -Id $jobPid -ErrorAction SilentlyContinue) {
                Stop-Process -Id $jobPid -Force -ErrorAction SilentlyContinue
            }
            $stopped = $true
        }
    }
    Remove-Item $jobPidFile -Force -ErrorAction SilentlyContinue
}

# Only the worker's own `run` invocations, never status/scan/auth.
$orphans = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*job-agent.js run*" }
foreach ($proc in $orphans) {
    Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
    Write-Host "Stopped orphaned Job Revenue Engine process (PID $($proc.ProcessId))." -ForegroundColor Green
    $stopped = $true
}

# Keep the mode state if Social is still running.
$socialPidFile = "$scriptDir\threads-agent.pid"
$socialAlive = $false
if (Test-Path $socialPidFile) {
    $socialPid = (Get-Content $socialPidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($socialPid -and (Get-Process -Id $socialPid -ErrorAction SilentlyContinue)) {
        $socialAlive = $true
    }
}
if (-not $socialAlive -and (Test-Path "$scriptDir\autopilot-mode.json")) {
    Remove-Item "$scriptDir\autopilot-mode.json" -Force -ErrorAction SilentlyContinue
}

if ($stopped) {
    Write-Host "Job revenue engine stopped." -ForegroundColor Green
} else {
    Write-Host "Job revenue engine is not running." -ForegroundColor Gray
}
