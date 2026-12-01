// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Carrega config.json (cria a partir do exemplo na 1ª execução) e resolve caminhos com ~.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// No .exe (scripts/build-exe.mjs) a pasta do programa é a do executável: config.json e data/ ficam ao lado dele.
export const APP_ROOT = process.env.MYSTREAM_BOOST_ROOT ?
    path.resolve(process.env.MYSTREAM_BOOST_ROOT) :
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const expandHome = (value) => (typeof value === 'string' && value.startsWith('~') ?
    path.join(os.homedir(), value.slice(1)) :
    value);

const deepMerge = (base, extra) => {
    if (Array.isArray(base) || typeof base !== 'object' || base === null) return extra === undefined ? base : extra;
    const out = { ...base };
    for (const [key, value] of Object.entries(extra || {})) {
        out[key] = key in base ? deepMerge(base[key], value) : value;
    }
    return out;
};

export const loadConfig = ({ file = process.env.MYSTREAM_BOOST_CONFIG || path.join(APP_ROOT, 'config.json') } = {}) => {
    const examplePath = path.join(APP_ROOT, 'config.example.json');
    const example = JSON.parse(fs.readFileSync(examplePath, 'utf8'));
    if (!fs.existsSync(file)) {
        fs.copyFileSync(examplePath, file);
        console.log(`[config] criado ${file} (edite as pastas da biblioteca se quiser)`);
    }
    const config = deepMerge(example, JSON.parse(fs.readFileSync(file, 'utf8')));
    if (process.env.PORT) config.port = Number(process.env.PORT);

    config.dataDir = path.join(APP_ROOT, 'data');
    fs.mkdirSync(config.dataDir, { recursive: true });
    config.library.folders = config.library.folders
        .map((folder) => (typeof folder === 'string' ? { path: folder, audio: 'auto' } : folder))
        .map((folder) => ({ ...folder, path: path.resolve(expandHome(folder.path)) }));
    config.torrent.downloadDir = path.resolve(expandHome(config.torrent.downloadDir));
    return config;
};
