param([string]$Config)
$ErrorActionPreference='Stop'
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
if(-not ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Run Worker-Install.cmd as Administrator (one time).'}
if(!$Config){$Config=Join-Path $PSScriptRoot 'worker.json'}
if(!(Test-Path -LiteralPath $Config -PathType Leaf)){throw 'Place the provisioned worker.json beside Worker-Install.cmd first.'}
$root=Join-Path $env:ProgramFiles 'V-WEB Worker'
if((Test-Path -LiteralPath $root) -or (Get-ScheduledTask -TaskName 'V-WEB Worker' -ErrorAction SilentlyContinue)){throw 'V-WEB Worker already exists; stop/uninstall it explicitly first.'}
$node=Join-Path $PSScriptRoot 'node.exe'
if(!(Test-Path -LiteralPath $node -PathType Leaf)){throw 'Bundled Node.js missing.'}
& $node (Join-Path $PSScriptRoot 'vweb.cjs') check $Config
if($LASTEXITCODE){throw 'Relay trust, network or worker pairing failed; no install performed.'}
[IO.Directory]::CreateDirectory($root)|Out-Null
& icacls.exe $root '/inheritance:r' '/grant:r' '*S-1-5-32-544:(OI)(CI)(F)' '*S-1-5-18:(OI)(CI)(F)' '*S-1-5-19:(OI)(CI)(RX)' | Out-Null
if($LASTEXITCODE){throw 'Could not protect the worker folder. No task created.'}
$updates=Join-Path $root 'updates'
[IO.Directory]::CreateDirectory($updates)|Out-Null
& icacls.exe $updates '/grant:r' '*S-1-5-19:(OI)(CI)(M)' | Out-Null
if($LASTEXITCODE){throw 'Could not authorize the restricted update cache.'}
foreach($file in @('node.exe','vweb.cjs','worker-launcher.cjs')){Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination (Join-Path $root $file)}
Copy-Item -LiteralPath $Config -Destination (Join-Path $root 'worker.json')
$service=([Security.Principal.SecurityIdentifier]'S-1-5-19').Translate([Security.Principal.NTAccount]).Value
$action=New-ScheduledTaskAction -Execute (Join-Path $root 'node.exe') -Argument ('"'+(Join-Path $root 'worker-launcher.cjs')+'" "'+(Join-Path $root 'worker.json')+'"') -WorkingDirectory $root
$trigger=New-ScheduledTaskTrigger -AtStartup
$principal=New-ScheduledTaskPrincipal -UserId $service -LogonType ServiceAccount -RunLevel Limited
$settings=New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
Register-ScheduledTask -TaskName 'V-WEB Worker' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'V-WEB restricted CPU job worker; disable or stop in Task Scheduler.'|Out-Null
Start-ScheduledTask -TaskName 'V-WEB Worker'
Write-Host 'Started now, and starts at system boot. Manage it in Task Scheduler.'
