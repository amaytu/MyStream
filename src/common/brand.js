// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Símbolo do MyStream (identidade "Cinema Tátil"): moldura anamórfica de TV, feixe de projeção
// champagne e o prisma de play, sobre um quadrado carbon. Vetor embutido: nítido em qualquer
// tamanho e sem arquivo de imagem extra.

const SYMBOL_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" fill="none">'
    + '<rect x="4" y="4" width="112" height="112" rx="28" fill="#14161A" stroke="rgba(255,255,255,0.14)" stroke-width="2"/>'
    + '<rect x="24" y="34" width="72" height="52" rx="12" stroke="#F4F4F6" stroke-width="4.5"/>'
    + '<path d="M43 46V74" stroke="#D8D2C7" stroke-width="4.5" stroke-linecap="round"/>'
    + '<path d="M56 50.5L76 60L56 69.5V50.5Z" fill="#F4F4F6"/>'
    + '</svg>';

const MYSTREAM_SYMBOL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SYMBOL_SVG)}`;

module.exports = { MYSTREAM_SYMBOL };
