#!/bin/sh
# Copyright (C) 2026 MyStream contributors - GPL-2.0
# Faz o MyStream PC Boost iniciar com o seu usuário (serviço systemd --user) e já liga agora.
# Uso: sh instalar-linux.sh        (para remover: sh instalar-linux.sh --remover)
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
UNIT_DIR="$HOME/.config/systemd/user"
UNIT="$UNIT_DIR/mystream-boost.service"

if [ "$1" = "--remover" ]; then
    systemctl --user disable --now mystream-boost.service 2>/dev/null || true
    rm -f "$UNIT"
    systemctl --user daemon-reload
    echo "MyStream PC Boost removido da inicialização."
    exit 0
fi

chmod +x "$DIR/mystream-boost.sh"
mkdir -p "$UNIT_DIR"
cat > "$UNIT" <<UNIT
[Unit]
Description=MyStream PC Boost (add-on local para a TV)
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=$DIR/mystream-boost.sh
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now mystream-boost.service
# continua rodando mesmo sem sessão aberta (PC ligado, ninguém logado)
loginctl enable-linger "$USER" 2>/dev/null || true

# firewall (se usar ufw): porta do add-on, BitTorrent e mDNS só da rede local
if command -v ufw >/dev/null 2>&1 && sudo -n true 2>/dev/null; then
    for net in 192.168.0.0/16 10.0.0.0/8 172.16.0.0/12; do
        sudo ufw allow from "$net" to any port 7000 proto tcp >/dev/null
        sudo ufw allow from "$net" to any port 5353 proto udp >/dev/null
    done
    sudo ufw allow 6881 >/dev/null
fi
echo "Pronto: o MyStream PC Boost inicia com o sistema. Logs: journalctl --user -u mystream-boost -f"
