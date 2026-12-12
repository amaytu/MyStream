# Copyright (C) 2026 MyStream contributors - GPL-2.0
# Abre o MyStream-Boost.exe numa pasta vazia e confere se o servidor responde (usado no CI).
param([Parameter(Mandatory = $true)][string]$Exe)
$ErrorActionPreference = 'Stop'

$dir = Join-Path ([IO.Path]::GetTempPath()) ('mystream-exe-' + [guid]::NewGuid())
New-Item -ItemType Directory $dir | Out-Null
Copy-Item $Exe $dir
$env:PORT = '7123'
$proc = Start-Process (Join-Path $dir (Split-Path $Exe -Leaf)) -WorkingDirectory $dir -PassThru `
    -RedirectStandardOutput (Join-Path $dir 'out.txt') -RedirectStandardError (Join-Path $dir 'err.txt')
try {
    $health = $null
    for ($i = 0; $i -lt 30 -and -not $health; $i++) {
        Start-Sleep -Seconds 1
        try { $health = Invoke-RestMethod 'http://127.0.0.1:7123/health' } catch { }
        if ($proc.HasExited) { break }
    }
    Get-Content (Join-Path $dir 'out.txt'), (Join-Path $dir 'err.txt') -ErrorAction SilentlyContinue
    if (-not $health) { throw 'o .exe não respondeu em /health' }
    $manifest = Invoke-RestMethod 'http://127.0.0.1:7123/manifest.json'
    if ($manifest.id -ne 'community.mystream.boost') { throw "manifest inesperado: $($manifest.id)" }
    if (-not (Test-Path (Join-Path $dir 'config.json'))) { throw 'config.json não foi criado ao lado do .exe' }
    if (Select-String -Path (Join-Path $dir 'err.txt') -Pattern 'uTP not supported' -Quiet) { throw 'uTP não carregou' }
    Write-Host "OK: MyStream PC Boost $($health.version) respondeu"
} finally {
    if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
}
