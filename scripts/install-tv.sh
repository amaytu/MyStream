#!/usr/bin/env bash
# Copyright (C) 2026 MyStream contributors — GPL-2.0
#
# Instala o MyStream numa TV Android que está na mesma rede (Wi-Fi ou cabo). macOS / Linux.
#
#   bash scripts/install-tv.sh                 # acha a TV sozinho
#   bash scripts/install-tv.sh 192.168.0.50    # IP da TV
#   APK=caminho/MyStream.apk bash scripts/install-tv.sh
#   REINSTALL=1 bash scripts/install-tv.sh     # outra assinatura: desinstala antes (APAGA os dados)
#
# Antes: na TV, ativar "Opções do desenvolvedor" > "Depuração USB/ADB" (ver docs/INSTALAR-NA-TV.md).
# Na 1ª conexão a TV pergunta se permite a depuração: alguém precisa aceitar com o controle.

set -u
APK_URL='https://github.com/amaytu/MyStream/releases/latest/download/MyStream.apk'
PACKAGE='app.mystream.tv'

ADB=$(command -v adb || true)
for candidate in "${ANDROID_HOME:-}/platform-tools/adb" "${ANDROID_SDK_ROOT:-}/platform-tools/adb" "$HOME/Library/Android/sdk/platform-tools/adb" "$HOME/Android/Sdk/platform-tools/adb"; do
    [ -z "$ADB" ] && [ -x "$candidate" ] && ADB="$candidate"
done
if [ -z "$ADB" ]; then
    echo 'adb não encontrado. Instale o Android SDK Platform-Tools:'
    echo '  https://developer.android.com/tools/releases/platform-tools'
    exit 1
fi

APK="${APK:-}"
if [ -z "$APK" ]; then
    APK="${TMPDIR:-/tmp}/MyStream.apk"
    echo "Baixando o APK da última versão: $APK_URL"
    curl -fL -o "$APK" "$APK_URL" || { echo 'Falha ao baixar o APK.'; exit 1; }
fi
[ -f "$APK" ] || { echo "APK não encontrado: $APK"; exit 1; }

local_prefixes() {
    if command -v ip >/dev/null 2>&1; then
        ip -4 -o addr show | awk '{print $4}' | cut -d/ -f1
    else
        ifconfig | awk '/inet / {print $2}'
    fi | grep -v '^127\.' | grep -v '^169\.254\.' | cut -d. -f1-3 | sort -u
}

find_hosts() {
    for prefix in $(local_prefixes); do
        echo "Procurando TVs em $prefix.0/24..." >&2
        for i in $(seq 1 254); do
            ( (exec 3<>"/dev/tcp/$prefix.$i/5555") 2>/dev/null && echo "$prefix.$i" ) &
        done
        sleep 2
    done
    wait 2>/dev/null
}

if [ $# -ge 1 ]; then TARGETS="$1"; else TARGETS=$(find_hosts); fi
if [ -z "$TARGETS" ]; then
    echo 'Nenhuma TV com depuração pela rede encontrada.'
    echo 'Confira: TV ligada, na mesma rede, "Depuração USB/ADB" ativa. Ou passe o IP da TV.'
    exit 1
fi

installed=0
for target in $TARGETS; do
    case "$target" in *:*) serial="$target" ;; *) serial="$target:5555" ;; esac
    echo "Conectando em $serial..."
    "$ADB" connect "$serial" >/dev/null 2>&1
    authorized=0
    for i in $(seq 1 60); do
        [ "$("$ADB" -s "$serial" get-state 2>/dev/null)" = 'device' ] && { authorized=1; break; }
        [ "$i" -eq 1 ] && echo "  Aceite 'Permitir depuração' na tela da TV ($serial)..."
        sleep 2
    done
    [ "$authorized" -eq 1 ] || { echo "  $serial não autorizou a depuração; pulando."; continue; }
    "$ADB" -s "$serial" shell pm list features | grep -q 'android.software.leanback' || { echo "  $serial não é uma TV Android; pulando."; continue; }

    echo "  Instalando em $serial..."
    result=$("$ADB" -s "$serial" install -r "$APK" 2>&1)
    if echo "$result" | grep -q 'INSTALL_FAILED_UPDATE_INCOMPATIBLE'; then
        if [ "${REINSTALL:-0}" != '1' ]; then
            echo '  Já existe um MyStream com outra assinatura. Rode com REINSTALL=1'
            echo '  (desinstala antes e APAGA os dados do app nessa TV).'
            continue
        fi
        "$ADB" -s "$serial" uninstall "$PACKAGE" >/dev/null
        result=$("$ADB" -s "$serial" install "$APK" 2>&1)
    fi
    echo "$result" | grep -q 'Success' || { echo "  Falhou: $result"; continue; }
    "$ADB" -s "$serial" shell am start -n "$PACKAGE/.MainActivity" >/dev/null
    echo "  Pronto: MyStream instalado e aberto em $serial."
    installed=$((installed + 1))
done

[ "$installed" -gt 0 ]
