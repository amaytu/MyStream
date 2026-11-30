#!/bin/sh
# Copyright (C) 2026 MyStream contributors - GPL-2.0
# Faz o MyStream PC Boost iniciar com o macOS (LaunchAgent do usuário) e já liga agora.
# Uso: sh instalar-macos.sh        (para remover: sh instalar-macos.sh --remover)
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
LABEL="app.mystream.boost"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/MyStream-Boost.log"

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
if [ "$1" = "--remover" ]; then
    rm -f "$PLIST"
    echo "MyStream PC Boost removido da inicialização."
    exit 0
fi

chmod +x "$DIR/mystream-boost.sh"
# o Gatekeeper bloqueia binários baixados: libera só o Node e os módulos nativos deste pacote
xattr -dr com.apple.quarantine "$DIR" 2>/dev/null || true
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key><string>$LABEL</string>
    <key>ProgramArguments</key><array><string>$DIR/mystream-boost.sh</string></array>
    <key>RunAtLoad</key><true/>
    <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
    <key>StandardOutPath</key><string>$LOG</string>
    <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
PLIST
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Pronto: o MyStream PC Boost inicia com o macOS. Logs: $LOG"
echo "Na 1ª vez o macOS pode perguntar se o app aceita conexões de rede: clique em Permitir."
