#!/bin/sh
# Copyright (C) 2026 MyStream contributors - GPL-2.0
# Inicia o MyStream PC Boost. Usa o Node do pacote (./node) se existir; senão, o do sistema.
DIR="$(cd "$(dirname "$0")" && pwd)"
if [ -d "$DIR/app" ]; then APP="$DIR/app"; else APP="$(cd "$DIR/.." && pwd)"; fi
if [ -x "$DIR/node" ]; then NODE="$DIR/node"; else NODE="$(command -v node)"; fi
if [ -z "$NODE" ]; then
    echo "Node.js 22+ não encontrado. Instale em https://nodejs.org ou use o pacote da Release." >&2
    exit 1
fi
cd "$APP" && exec "$NODE" src/server.js
