$ErrorActionPreference = 'SilentlyContinue'
$RootDir = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $RootDir '.env'
$LogFile = Join-Path $RootDir 'logs\gateway.log'

$Port = 8080
if (Test-Path $EnvFile) {
    Get-Content $EnvFile | ForEach-Object {
        if ($_ -match '^\s*PORT\s*=\s*(\d+)\s*$') { $Port = [int]$Matches[1] }
    }
}

Write-Host '============================================================' -ForegroundColor Cyan
Write-Host "  WHATZAPP-GATEWAY - STATUS (porta $Port)" -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor Cyan

$listening = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if ($listening) {
    $pidVal = $listening[0].OwningProcess
    $proc = Get-Process -Id $pidVal -ErrorAction SilentlyContinue
    $uptime = if ($proc) { ((Get-Date) - $proc.StartTime).ToString('dd\.hh\:mm\:ss') } else { '-' }
    Write-Host "  Gateway HTTP : ONLINE (PID $pidVal | uptime $uptime)" -ForegroundColor Green
    try {
        $health = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2 -ErrorAction Stop
        Write-Host "  Instancias   : $($health.connectedCount) / $($health.instancesCount) conectadas" -ForegroundColor Cyan
    } catch {}
} else {
    Write-Host "  Gateway HTTP : OFFLINE" -ForegroundColor Red
}

Write-Host ''
if (Test-Path $LogFile) {
    Write-Host '--- Ultimas 15 linhas do log ---' -ForegroundColor Yellow
    Get-Content -Path $LogFile -Tail 15
}
