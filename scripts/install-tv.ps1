# Copyright (C) 2026 MyStream contributors — GPL-2.0
#
# Instala o MyStream numa TV Android que está na mesma rede (Wi-Fi ou cabo).
#
#   powershell -ExecutionPolicy Bypass -File scripts\install-tv.ps1             # acha a TV sozinho
#   powershell -ExecutionPolicy Bypass -File scripts\install-tv.ps1 -Ip 192.168.0.50
#   powershell -ExecutionPolicy Bypass -File scripts\install-tv.ps1 -Apk caminho\MyStream.apk
#
# Antes: na TV, ativar "Opções do desenvolvedor" > "Depuração USB/ADB" (ver docs/INSTALAR-NA-TV.md).
# Na 1ª conexão a TV pergunta se permite a depuração: alguém precisa aceitar com o controle.

param(
    [string]$Ip,
    [string]$Apk,
    # se já existir uma versão com outra assinatura, desinstala antes (APAGA os dados do app)
    [switch]$Reinstall
)

$ErrorActionPreference = 'Stop'
$ApkUrl = 'https://github.com/amaytu/MyStream/releases/latest/download/MyStream.apk'
$Package = 'app.mystream.tv'

function Find-Adb {
    $cmd = Get-Command adb -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    foreach ($root in @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, (Join-Path $env:LOCALAPPDATA 'Android\Sdk'))) {
        if (-not $root) { continue }
        $candidate = Join-Path $root 'platform-tools\adb.exe'
        if (Test-Path $candidate) { return $candidate }
    }
    return $null
}

function Get-LocalPrefixes {
    # redes /24 das interfaces ativas (ex.: 192.168.1)
    $addresses = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' }
    return $addresses | ForEach-Object { ($_.IPAddress -split '\.')[0..2] -join '.' } | Select-Object -Unique
}

function Find-AdbHosts {
    # quem está com a porta 5555 (ADB pela rede) aberta
    $found = @()
    foreach ($prefix in Get-LocalPrefixes) {
        Write-Host "Procurando TVs em $prefix.0/24..."
        $probes = @()
        foreach ($i in 1..254) {
            $client = New-Object System.Net.Sockets.TcpClient
            $probes += [pscustomobject]@{ Ip = "$prefix.$i"; Client = $client; Task = $client.ConnectAsync("$prefix.$i", 5555) }
        }
        Start-Sleep -Milliseconds 1500
        foreach ($probe in $probes) {
            if ($probe.Task.IsCompleted -and -not $probe.Task.IsFaulted -and $probe.Client.Connected) { $found += $probe.Ip }
            $probe.Client.Dispose()
        }
    }
    return $found
}

function Wait-Authorized([string]$adb, [string]$serial) {
    for ($i = 0; $i -lt 60; $i++) {
        $state = (& $adb -s $serial get-state 2>&1 | Out-String).Trim()
        if ($state -eq 'device') { return $true }
        if ($i -eq 0) { Write-Host "  Aceite 'Permitir depuração' na tela da TV ($serial)..." }
        Start-Sleep -Seconds 2
    }
    return $false
}

function Test-AndroidTv([string]$adb, [string]$serial) {
    $features = (& $adb -s $serial shell pm list features 2>&1 | Out-String)
    return $features -match 'android.software.leanback'
}

$adb = Find-Adb
if (-not $adb) {
    Write-Host 'adb não encontrado. Instale o Android SDK Platform-Tools:'
    Write-Host '  https://developer.android.com/tools/releases/platform-tools'
    exit 1
}

if (-not $Apk) {
    $Apk = Join-Path $env:TEMP 'MyStream.apk'
    Write-Host "Baixando o APK da última versão: $ApkUrl"
    Invoke-WebRequest -Uri $ApkUrl -OutFile $Apk -UseBasicParsing
}
if (-not (Test-Path $Apk)) { Write-Host "APK não encontrado: $Apk"; exit 1 }

$targets = if ($Ip) { @($Ip) } else { Find-AdbHosts }
if ($targets.Count -eq 0) {
    Write-Host 'Nenhuma TV com depuração pela rede encontrada.'
    Write-Host 'Confira: TV ligada, na mesma rede, "Depuração USB/ADB" ativa. Ou passe -Ip <IP-da-TV>.'
    exit 1
}

$installed = 0
foreach ($target in $targets) {
    $serial = if ($target -match ':\d+$') { $target } else { "${target}:5555" }
    Write-Host "Conectando em $serial..."
    & $adb connect $serial | Out-Null
    if (-not (Wait-Authorized $adb $serial)) { Write-Host "  $serial não autorizou a depuração; pulando."; continue }
    if (-not (Test-AndroidTv $adb $serial)) { Write-Host "  $serial não é uma TV Android; pulando."; continue }

    Write-Host "  Instalando em $serial..."
    $result = (& $adb -s $serial install -r $Apk 2>&1 | Out-String)
    if ($result -match 'INSTALL_FAILED_UPDATE_INCOMPATIBLE') {
        if (-not $Reinstall) {
            Write-Host '  Já existe um MyStream com outra assinatura. Rode de novo com -Reinstall'
            Write-Host '  (desinstala antes e APAGA os dados do app nessa TV).'
            continue
        }
        & $adb -s $serial uninstall $Package | Out-Null
        $result = (& $adb -s $serial install $Apk 2>&1 | Out-String)
    }
    if ($result -notmatch 'Success') { Write-Host "  Falhou: $result"; continue }
    & $adb -s $serial shell am start -n "$Package/.MainActivity" | Out-Null
    Write-Host "  Pronto: MyStream instalado e aberto em $serial."
    $installed++
}

if ($installed -eq 0) { exit 1 }
