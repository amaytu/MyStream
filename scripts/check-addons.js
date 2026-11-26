#!/usr/bin/env node
// Copyright (C) 2026 MyStream contributors — GPL-2.0
// Testa cada addon de config/default-addons.json (ou do .example) e mostra se está pronto para uso.
// Uso: pnpm addons:check

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const local = path.join(root, 'config', 'default-addons.json');
const example = path.join(root, 'config', 'default-addons.example.json');
const file = process.env.MYSTREAM_ADDONS_CONFIG || (fs.existsSync(local) ? local : example);
const config = JSON.parse(fs.readFileSync(file, 'utf8'));

const check = async ({ name, transportUrl }, group) => {
    if (!transportUrl) return { group, name, status: 'SEM URL', detail: '' };
    const started = Date.now();
    try {
        const response = await fetch(transportUrl, { signal: AbortSignal.timeout(10000) });
        const ms = Date.now() - started;
        if (!response.ok) return { group, name, status: `HTTP ${response.status}`, detail: `${ms} ms` };
        const manifest = await response.json();
        const resources = (manifest.resources || []).map((r) => (typeof r === 'string' ? r : r.name)).join(',');
        const needsConfig = manifest.behaviorHints?.configurationRequired;
        return { group, name, status: needsConfig ? 'CONFIGURAR' : 'OK', detail: `v${manifest.version} · ${resources} · ${ms} ms` };
    } catch (error) {
        return { group, name, status: 'ERRO', detail: error.message };
    }
};

(async () => {
    console.log(`Arquivo: ${path.relative(root, file)}\n`);
    const jobs = [
        ...(config.content || []).map((a) => check(a, 'conteúdo')),
        ...(config.subtitles || []).map((a) => check(a, 'legendas'))
    ];
    const results = await Promise.all(jobs);
    console.table(results);
    const ok = results.filter((r) => r.status === 'OK').length;
    console.log(`\n${ok}/${results.length} prontos para instalar.`);
})();
