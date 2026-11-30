// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Substitui utp-native/lib/binding.js no .exe: carrega o .node extraído por entry.cjs.
// Se falhar, o WebTorrent desliga o uTP e segue só com TCP.

const path = require('node:path');

const file = path.join(path.dirname(process.execPath), 'data', 'native', 'utp-native.node');
const mod = { exports: {} };
process.dlopen(mod, file);
module.exports = mod.exports;
