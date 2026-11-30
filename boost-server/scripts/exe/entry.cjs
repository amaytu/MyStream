// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Ponto de entrada do MyStream-Boost.exe (Node SEA). Tudo fica na pasta do executável:
// config.json (criado na 1ª vez), data/ e o módulo nativo do uTP.

const fs = require('node:fs');
const path = require('node:path');
const sea = require('node:sea');

const root = path.dirname(process.execPath);
process.env.MYSTREAM_BOOST_ROOT = root;
process.env.MYSTREAM_BOOST_VERSION = __BOOST_VERSION__;
process.title = 'MyStream PC Boost';
// avisos de API antiga das dependências (ex.: punycode) só confundem quem abre a janela
process.noDeprecation = true;

const extract = (asset, target) => {
    const data = Buffer.from(sea.getAsset(asset));
    try {
        if (fs.statSync(target).size === data.length) return;
    } catch (_) { /* ainda não existe */ }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
};

extract('config.example.json', path.join(root, 'config.example.json'));
try {
    extract('utp-native.node', path.join(root, 'data', 'native', 'utp-native.node'));
} catch (error) {
    console.warn('[exe] uTP indisponível:', error.message);
}

const pause = () => {
    // janela aberta por duplo clique: deixa o erro visível antes de fechar
    if (process.stdin.isTTY) {
        console.log('\nEnter para fechar');
        process.stdin.resume();
        process.stdin.once('data', () => process.exit(1));
    } else {
        process.exit(1);
    }
};

require('../../src/server.js').main().catch((error) => {
    console.error(error);
    pause();
});
