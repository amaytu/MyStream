# Copyright (C) 2026 MyStream contributors - GPL-2.0
# Libera o firewall (porta do add-on, porta BitTorrent e mDNS) e faz o MyStream PC Boost
# iniciar junto com o Windows. Rode com: botão direito > "Executar com o PowerShell".
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
    Start-Process powershell -Verb RunAs -ArgumentList "-ExecutionPolicy Bypass -File `"$($MyInvocation.MyCommand.Path)`""
    exit
}

# Firewall: só rede privada (casa), nunca pública
$rules = @(
    @{ Name = 'MyStream Boost (add-on)'; Protocol = 'TCP'; Port = 7000 },
    @{ Name = 'MyStream Boost (BitTorrent TCP)'; Protocol = 'TCP'; Port = 6881 },
    @{ Name = 'MyStream Boost (BitTorrent UDP)'; Protocol = 'UDP'; Port = 6881 },
    @{ Name = 'MyStream Boost (mDNS)'; Protocol = 'UDP'; Port = 5353 }
)
foreach ($rule in $rules) {
    Get-NetFirewallRule -DisplayName $rule.Name -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    New-NetFirewallRule -DisplayName $rule.Name -Direction Inbound -Action Allow -Profile Private `
        -Protocol $rule.Protocol -LocalPort $rule.Port | Out-Null
}
Write-Host 'Firewall liberado (rede privada).'

# Inicialização automática (atalho minimizado na pasta Inicializar)
$startup = [Environment]::GetFolderPath('Startup')
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut((Join-Path $startup 'MyStream PC Boost.lnk'))
# versão .exe (arquivo único) ou pacote portátil (.cmd + node.exe)
$exe = Join-Path $root 'MyStream-Boost.exe'
$target = if (Test-Path $exe) { $exe } else { Join-Path $root 'MyStream-Boost.cmd' }
$link.TargetPath = $target
$link.WorkingDirectory = $root
$link.WindowStyle = 7
$link.Save()
Write-Host 'Pronto: o MyStream PC Boost vai iniciar com o Windows.'
Write-Host 'Dica: em Configurações > Rede, deixe a sua rede como "Privada".'
Start-Process $target -WorkingDirectory $root -WindowStyle Minimized
Read-Host 'Enter para fechar'
