# Stops both Meta Automation execution planes. Browser windows remain open.

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $scriptDir

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "  STOPPING META AUTOMATION (WINDOWS)" -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan

$stopped = $false

$files = @(
    @{ Name = "Social Automation"; Path = "$scriptDir\threads-agent.pid"; Pattern = "*threads-agent.js run*" },
    @{ Name = "Job Revenue Engine"; Path = "$scriptDir\job-agent.pid"; Pattern = "*job-agent.js run*" },
    @{ Name = "Agentic Social Runner"; Path = "$scriptDir\agentic-social.pid"; Pattern = "*agentic-social.js*" }
)

foreach ($item in $files) {
    if (Test-Path $item.Path) {
        $workerPid = (Get-Content $item.Path -ErrorAction SilentlyContinue | Select-Object -First 1)
        if ($workerPid) {
            $proc = Get-Process -Id $workerPid -ErrorAction SilentlyContinue
            if ($proc) {
                Write-Host "Stopping $($item.Name) (PID $workerPid)..." -ForegroundColor Yellow
                Stop-Process -Id $workerPid -ErrorAction SilentlyContinue
                $stopped = $true
            }
        }
        Remove-Item $item.Path -Force -ErrorAction SilentlyContinue
    }

    $procs = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like $item.Pattern }
    foreach ($proc in $procs) {
        Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
        Write-Host "Stopped orphaned $($item.Name) process (PID $($proc.ProcessId))." -ForegroundColor Green
        $stopped = $true
    }
}

if (Test-Path "$scriptDir\autopilot-mode.json") {
    Remove-Item "$scriptDir\autopilot-mode.json" -Force -ErrorAction SilentlyContinue
}

if ($stopped) {
    Write-Host "✅ Social + Job workers stopped." -ForegroundColor Green
} else {
    Write-Host "⚪ No active automation workers found." -ForegroundColor Gray
}
Write-Host "Browser windows were left open intentionally." -ForegroundColor Gray
