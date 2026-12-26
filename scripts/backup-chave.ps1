# Copyright (C) 2026 MyStream contributors - GPL-2.0
<#
.SYNOPSIS
    Copia a chave que assina o MyStream para outro lugar e confere a copia.

.DESCRIPTION
    O Android so instala uma atualizacao assinada com a MESMA chave da versao que ja esta na TV.
    Se este PC pifar sem uma copia da chave, a TV nao aceita mais atualizacoes: seria preciso
    desinstalar o app e perder perfis e historico. (O segredo do GitHub nao serve de copia: ele
    nao pode ser lido de volta.)

    A chave nunca vai para o git nem para a internet: o script so copia o arquivo para a pasta que
    voce escolher. Prefira um pen drive ou o cofre de um gerenciador de senhas.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\backup-chave.ps1 -Destino E:\Backup

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\backup-chave.ps1 -Destino E:\Backup -Chave D:\chaves\mystream.keystore
#>
param(
    [Parameter(Mandatory = $true)][string]$Destino,
    [string]$Chave,
    [string]$Senha = 'android'
)

$ErrorActionPreference = 'Stop'
# assinatura (SHA-256 do certificado) de todas as Releases: publica, vai dentro de cada APK
$Assinatura = '65D479261CC1B5525332E962C8BE967CFD2FDF488D3F7A95908A7B95D187F088'
$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

function Fail([string]$Texto) {
    Write-Host "ERRO: $Texto" -ForegroundColor Red
    exit 1
}

# 1. onde esta a chave
if (-not $Chave) {
    $Casa = if ($env:USERPROFILE) { $env:USERPROFILE } else { $HOME }
    $Chave = Join-Path (Join-Path $Casa '.android') 'debug.keystore'
}
if (-not (Test-Path -LiteralPath $Chave -PathType Leaf)) { Fail "Chave nao encontrada em $Chave. Informe o caminho com -Chave." }
$Chave = (Resolve-Path -LiteralPath $Chave).Path

# 2. e a chave certa? (keytool vem com o Java e com o Android Studio)
$Keytool = @(
    (Get-Command keytool -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source),
    $(if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME 'bin/keytool.exe' }),
    'C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe'
) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
if ($Keytool) {
    # keytool escreve avisos na saida de erro: no PowerShell 5.1 isso viraria excecao
    $ErrorActionPreference = 'Continue'
    $Lista = & $Keytool -list -v -keystore $Chave -storepass $Senha 2>&1 | Out-String
    $ErrorActionPreference = 'Stop'
    $Digitos = ($Lista -replace '[^0-9A-Fa-f]', '').ToUpperInvariant()
    if (-not $Digitos.Contains($Assinatura)) { Fail "$Chave nao e a chave das Releases do MyStream (ou a senha esta errada: use -Senha)." }
    Write-Host 'Chave conferida: e a mesma das Releases.' -ForegroundColor Green
}
else {
    Write-Host 'AVISO: keytool nao encontrado, nao deu para conferir se esta e a chave das Releases.' -ForegroundColor Yellow
}

# 3. copia, fora do repositorio
$Destino = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Destino)
$Separador = [IO.Path]::DirectorySeparatorChar
if (($Destino + $Separador).StartsWith($Repo + $Separador, [StringComparison]::OrdinalIgnoreCase)) {
    Fail 'Escolha uma pasta fora do repositorio: a chave nao pode ir para o git.'
}
New-Item -ItemType Directory -Force -Path $Destino | Out-Null
$Copia = Join-Path $Destino 'mystream-chave.keystore'
$Original = (Get-FileHash -LiteralPath $Chave -Algorithm SHA256).Hash
if ((Test-Path -LiteralPath $Copia) -and (Get-FileHash -LiteralPath $Copia -Algorithm SHA256).Hash -ne $Original) {
    Fail "Ja existe outra chave em $Copia. Nada foi trocado: escolha outra pasta."
}
Copy-Item -LiteralPath $Chave -Destination $Copia -Force
if ((Get-FileHash -LiteralPath $Copia -Algorithm SHA256).Hash -ne $Original) { Fail 'A copia ficou diferente do original. Tente outro disco.' }

Write-Host "Copia pronta e conferida: $Copia" -ForegroundColor Green
Write-Host "Para usar em outro PC: copie de volta para %USERPROFILE%\.android\debug.keystore."
