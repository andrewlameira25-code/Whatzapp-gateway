$ErrorActionPreference = 'SilentlyContinue'
$RootDir = Split-Path -Parent $PSScriptRoot
$LogDir = Join-Path $RootDir 'logs'
$EnvFile = Join-Path $RootDir '.env'
$EnvExample = Join-Path $RootDir '.env.example'

if (-not (Test-Path $LogDir)) {
    New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
}
if (-not (Test-Path $EnvFile) -and (Test-Path $EnvExample)) {
    Copy-Item -Path $EnvExample -Destination $EnvFile -Force
}

$Port = 8080
$NgrokDomain = ''
if (Test-Path $EnvFile) {
    Get-Content $EnvFile | ForEach-Object {
        if ($_ -match '^\s*PORT\s*=\s*(\d+)\s*$') { $Port = [int]$Matches[1] }
        if ($_ -match '^\s*NGROK_DOMAIN\s*=\s*(.+?)\s*$') {
            $NgrokDomain = $Matches[1].Trim().Trim('"').Trim("'")
        }
    }
}

$listening = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if (-not $listening) {
    $loopScript = Join-Path $PSScriptRoot 'worker-loop.ps1'
    Start-Process -FilePath 'powershell.exe' `
        -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', $loopScript) `
        -WorkingDirectory $RootDir `
        -WindowStyle Hidden | Out-Null
    Write-Host "[OK] Whatzapp-gateway iniciado em segundo plano na porta $Port." -ForegroundColor Green
} else {
    Write-Host "[INFO] Porta $Port ja esta em uso." -ForegroundColor Yellow
}

if (-not [string]::IsNullOrWhiteSpace($NgrokDomain)) {
    $existingNgrok = Get-Process -Name 'ngrok' -ErrorAction SilentlyContinue
    if (-not $existingNgrok) {
        $ngrokCmd = (Get-Command 'ngrok' -ErrorAction SilentlyContinue).Source
        if ($ngrokCmd) {
            Start-Process -FilePath $ngrokCmd `
                -ArgumentList @('http', "--domain=$NgrokDomain", "$Port", '--log=stdout') `
                -WorkingDirectory $RootDir `
                -RedirectStandardOutput (Join-Path $LogDir 'ngrok.log') `
                -RedirectStandardError (Join-Path $LogDir 'ngrok-err.log') `
                -WindowStyle Hidden | Out-Null
            Write-Host "[OK] Ngrok iniciado em https://$NgrokDomain" -ForegroundColor Green
        }
    }
}
