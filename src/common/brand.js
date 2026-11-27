// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Símbolo do MyStream (quadrado violeta arredondado com "play" branco), no lugar do símbolo do
// Stremio. Vetor embutido: nítido em qualquer tamanho e sem arquivo de imagem extra.

const SYMBOL_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
    + '<rect width="64" height="64" rx="16" fill="#7B61FF"/>'
    + '<path d="M25 19.5v25a2 2 0 0 0 3 1.7l20-12.5a2 2 0 0 0 0-3.4l-20-12.5a2 2 0 0 0-3 1.7z" fill="#FFFFFF"/>'
    + '</svg>';

const MYSTREAM_SYMBOL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SYMBOL_SVG)}`;

module.exports = { MYSTREAM_SYMBOL };
