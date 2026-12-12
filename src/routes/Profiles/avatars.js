// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Fotos de perfil geradas pelo DiceBear (https://www.dicebear.com). A URL já é a imagem: a
// galeria abre na hora, sem baixar lista nenhuma, e a mesma semente dá sempre o mesmo boneco
// em todas as TVs. Só estilos de licença livre (CC0 ou "uso pessoal e comercial"), para não
// precisar de créditos na tela; os CC BY (adventurer, fun-emoji, big-smile…) ficam de fora.

const API = 'https://api.dicebear.com/9.x';

// fundos claros e quentes: contrastam com o tema escuro sem brigar com o pôster em destaque
const BACKGROUNDS = 'b6e3f4,c0aede,d1d4f9,ffd5dc,ffdfbf,c1f4c5';

const STYLES = [
    { id: 'avataaars', title: 'Personagem' },
    { id: 'lorelei', title: 'Ilustração' },
    { id: 'notionists', title: 'Rabisco' },
    { id: 'pixel-art', title: 'Pixel' },
    { id: 'bottts', title: 'Robô' },
    { id: 'thumbs', title: 'Carinha' },
];

const SEEDS = ['Luna', 'Theo', 'Maya', 'Bento', 'Nina', 'Caio'];

const avatarUrl = (style, seed) =>
    `${API}/${style}/svg?seed=${encodeURIComponent(seed)}&backgroundColor=${BACKGROUNDS}`;

/** Galeria fixa: cada estilo em sequência (a grade fica organizada por "família"). */
const avatarGallery = () => STYLES.flatMap((style) =>
    SEEDS.map((seed) => ({ url: avatarUrl(style.id, seed), title: style.title })));

module.exports = { avatarGallery, avatarUrl };
