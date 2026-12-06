param([switch]$Restart,[switch]$NoBrowser,[ValidateRange(1024,65535)][int]$Port=3003)
$ErrorActionPreference='Stop'
$taskRoot=$PSScriptRoot
$taskNode=(Get-Command node.exe -ErrorAction Stop).Source
if([int](((& $taskNode --version)-replace '^v','')-split '\.')[0] -lt 24){throw 'Node.js24+ is required.'}
$taskState=Join-Path $taskRoot 'data'
New-Item -ItemType Directory -Path $taskState -Force|Out-Null
$taskPidFile=Join-Path $taskState ('stroyzakaz-'+$Port+'.pid')
$taskEntry=Join-Path $taskRoot 'server.mjs'
$taskURL="http://127.0.0.1:$Port"
$taskOwned=$null
if(Test-Path -LiteralPath $taskPidFile){
 $taskSaved=(Get-Content -LiteralPath $taskPidFile -Raw).Trim()
 if($taskSaved -match '^\d+$'){$taskCandidate=Get-CimInstance Win32_Process -Filter "ProcessId=$taskSaved" -ErrorAction SilentlyContinue;if($taskCandidate -and $taskCandidate.Name -eq 'node.exe' -and $taskCandidate.CommandLine.Contains('"'+$taskEntry+'"')){$taskOwned=$taskCandidate}}
}
function Test-Ready {try{$taskCheck=Invoke-RestMethod -TimeoutSec 2 -Uri "$taskURL/api/health";return ($taskCheck.ok -and $taskCheck.app -eq 'stroyzakaz')}catch{return $false}}
if($taskOwned -and !$Restart -and (Test-Ready)){Write-Host "StroyZakaz ready: $taskURL";if(!$NoBrowser){Start-Process $taskURL};return}
if($taskOwned -and !$Restart){throw 'Own worker exists but is not ready. Review data/stroyzakaz.err.log.'}
if($taskOwned -and $Restart){Stop-Process -Id $taskOwned.ProcessId;for($i=0;$i -lt 30 -and (Get-Process -Id $taskOwned.ProcessId -ErrorAction SilentlyContinue);$i++){Start-Sleep -Milliseconds 100}}
if(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue){throw "Port $Port is occupied. No other process was stopped. Choose another -Port."}
$env:PRORAB_HOST='127.0.0.1'
$env:PRORAB_PORT=[string]$Port
$taskWorker=Start-Process -FilePath $taskNode -ArgumentList ('"'+$taskEntry+'"') -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $taskState 'stroyzakaz.out.log') -RedirectStandardError (Join-Path $taskState 'stroyzakaz.err.log')
Set-Content -LiteralPath $taskPidFile -Value $taskWorker.Id -Encoding ascii
for($i=0;$i -lt 50;$i++){if(Test-Ready){Write-Host "StroyZakaz ready: $taskURL";if(!$NoBrowser){Start-Process $taskURL};return};if($taskWorker.HasExited){break};Start-Sleep -Milliseconds 200}
throw 'Server did not become ready. Review data/stroyzakaz.err.log.'

