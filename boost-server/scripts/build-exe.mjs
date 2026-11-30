// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Gera um executável único do PC Boost (Node SEA: o Node vai dentro do arquivo).
//
//   npm run build:exe                 -> dist/MyStream-Boost.exe   (Windows x64, padrão)
//   npm run build:exe -- linux-x64    -> dist/MyStream-Boost       (Linux x64)
//
// O blob do SEA precisa da MESMA versão do Node que vai dentro do executável: o script usa a
// versão que o está rodando e baixa o node.exe correspondente de nodejs.org.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { inject } from 'postject';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist');
const WORK = path.join(OUT, 'exe');
const TARGETS = {
    'win-x64': { prebuild: 'win32-x64', file: 'MyStream-Boost.exe', node: 'win-x64/node.exe' },
    'linux-x64': { prebuild: 'linux-x64', file: 'MyStream-Boost', node: null },
};

const targetName = process.argv[2] || 'win-x64';
const target = TARGETS[targetName];
if (!target) throw new Error(`alvo desconhecido: ${targetName} (use ${Object.keys(TARGETS).join(', ')})`);
if (target.node === null && `${process.platform}-${process.arch}` !== targetName.replace('win', 'win32')) {
    throw new Error(`${targetName} só pode ser gerado numa máquina ${targetName}`);
}

/**
 * Tira a assinatura Authenticode do node.exe: injetar o blob a invalida, e uma assinatura
 * quebrada é pior que nenhuma (o Windows passa a tratar o arquivo como adulterado).
 */
const unsignPe = (buffer) => {
    const pe = buffer.readUInt32LE(0x3c);
    if (buffer.toString('latin1', pe, pe + 4) !== 'PE\0\0') throw new Error('node.exe inválido');
    const optional = pe + 24;
    if (buffer.readUInt16LE(optional) !== 0x20b) throw new Error('node.exe não é PE32+');
    const security = optional + 112 + 4 * 8; // DataDirectory[IMAGE_DIRECTORY_ENTRY_SECURITY]
    const offset = buffer.readUInt32LE(security);
    const size = buffer.readUInt32LE(security + 4);
    if (offset === 0 || size === 0) return buffer;
    buffer.writeUInt32LE(0, security);
    buffer.writeUInt32LE(0, security + 4);
    // o certificado fica no fim do arquivo: corta
    return offset + size >= buffer.length - 8 ? buffer.subarray(0, offset) : buffer;
};

const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
fs.mkdirSync(WORK, { recursive: true });

// 1. Um único .cjs com o servidor e as dependências
const natives = {
    name: 'exe-natives',
    setup(build) {
        // WebRTC (peers de navegador) usa node-datachannel, nativo e com top-level await, que não
        // cabe no .exe: sem ele o WebTorrent segue com TCP + uTP, que é o que os PCs usam.
        build.onResolve({ filter: /^webrtc-polyfill$/ }, () => ({ path: 'webrtc-polyfill', namespace: 'stub' }));
        build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = {};', loader: 'js' }));
        build.onResolve({ filter: /binding(\.js)?$/ }, (args) => (
            /[\\/]utp-native([\\/]|$)/.test(args.resolveDir) ?
                { path: path.join(ROOT, 'scripts', 'exe', 'utp-binding.cjs') } :
                undefined
        ));
    },
};
const bundle = path.join(WORK, 'boost.cjs');
await esbuild.build({
    entryPoints: [path.join(ROOT, 'scripts', 'exe', 'entry.cjs')],
    outfile: bundle,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    // opcionais do ws (aceleradores nativos): sem eles ele usa JS puro
    external: ['bufferutil', 'utf-8-validate'],
    define: { __BOOST_VERSION__: JSON.stringify(version) },
    plugins: [natives],
    logLevel: 'warning',
    // import.meta só é lido quando roda pelo código-fonte (MYSTREAM_BOOST_ROOT ausente)
    logOverride: { 'empty-import-meta': 'silent' },
});

// 2. Blob do SEA (código + config de exemplo + módulo nativo do uTP)
const blob = path.join(WORK, 'sea-prep.blob');
const seaConfig = path.join(WORK, 'sea-config.json');
fs.writeFileSync(seaConfig, JSON.stringify({
    main: bundle,
    output: blob,
    disableExperimentalSEAWarning: true,
    useSnapshot: false,
    useCodeCache: false,
    assets: {
        'config.example.json': path.join(ROOT, 'config.example.json'),
        'utp-native.node': path.join(ROOT, 'node_modules', 'utp-native', 'prebuilds', target.prebuild, 'node.napi.node'),
    },
}, null, 2));
execFileSync(process.execPath, ['--experimental-sea-config', seaConfig], { stdio: 'inherit' });

// 3. Binário do Node da mesma versão
const output = path.join(OUT, target.file);
if (target.node) {
    const cached = path.join(WORK, `node-${process.version}-${targetName}${path.extname(target.file)}`);
    if (!fs.existsSync(cached)) {
        const url = `https://nodejs.org/dist/${process.version}/${target.node}`;
        console.log(`baixando ${url}`);
        const response = await fetch(url);
        if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
        fs.writeFileSync(cached, Buffer.from(await response.arrayBuffer()));
    }
    fs.writeFileSync(output, unsignPe(fs.readFileSync(cached)));
} else {
    fs.copyFileSync(process.execPath, output);
}

// 4. Injeta o blob
await inject(output, 'NODE_SEA_BLOB', fs.readFileSync(blob), {
    sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
});
fs.chmodSync(output, 0o755);
console.log(`pronto: ${path.relative(process.cwd(), output)} (${(fs.statSync(output).size / 1048576).toFixed(1)} MB, Node ${process.version})`);
