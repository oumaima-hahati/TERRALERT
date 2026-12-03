param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root '.venv-science\Scripts\python.exe'
if (-not (Test-Path $python)) { throw 'Install the scientific environment first.' }
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$jobs = @(@{Name='TERRALERT-Forecasts'; Args='--forecasts-only'; Hours=3; Delay=15}, @{Name='TERRALERT-Satellite'; Args='--satellite-only'; Hours=1; Delay=35}, @{Name='TERRALERT-Daily-Monitoring'; Args='--skip-forecasts'; Daily=$true})
foreach ($job in $jobs) {
    if ($Remove) { Unregister-ScheduledTask -TaskName $job.Name -Confirm:$false -ErrorAction SilentlyContinue; continue }
    $args = '-m scripts.run_scientific_pipeline ' + $job.Args
    $action = New-ScheduledTaskAction -Execute $python -Argument $args -WorkingDirectory $root
    if ($job.Daily) { $trigger = New-ScheduledTaskTrigger -Daily -At 6am } else { $trigger = New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes($job.Delay)) -RepetitionInterval (New-TimeSpan -Hours $job.Hours) }
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 55) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    Register-ScheduledTask -TaskName $job.Name -Action $action -Trigger $trigger -Settings $settings -User $user -RunLevel Limited -Force | Out-Null
    Write-Host ('Registered ' + $job.Name)
}
