$ErrorActionPreference = 'Continue'
$RootDir = Split-Path -Parent $PSScriptRoot
$LogDir = Join-Path $RootDir 'logs'
$LogFile = Join-Path $LogDir 'gateway.log'

if (-not (Test-Path $LogDir)) {
    New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
}

Set-Location $RootDir

while ($true) {
    $ts = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    "[$ts] Iniciando Whatzapp-gateway..." | Out-File -FilePath $LogFile -Append -Encoding utf8
    node src/server.js *>> $LogFile
    $ts2 = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
    "[$ts2] Processo encerrado. Reiniciando em 5 segundos..." | Out-File -FilePath $LogFile -Append -Encoding utf8
    Start-Sleep -Seconds 5
}
