$ErrorActionPreference='Stop'
$controller=Join-Path $PSScriptRoot 'controller.json'
if(!(Test-Path -LiteralPath $controller)){$controller=Join-Path $PSScriptRoot 'relay-private\controller.json'}
$name=Read-Host 'Worker name'
$out=Join-Path $PSScriptRoot 'worker.json'
if(Test-Path -LiteralPath $out){throw 'Move the previous worker.json to its intended worker first.'}
& (Join-Path $PSScriptRoot 'node.exe') (Join-Path $PSScriptRoot 'vweb.cjs') enroll $controller $name $out
