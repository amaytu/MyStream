// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Cópias com propaganda gravada na imagem (casas de aposta, sites piratas).
//
// Elas não são barradas: às vezes são a única dublada. Mas vão para o fim da fila, e só tocam se
// não houver uma limpa. Sinais, do mais certo para o menos:
//   - o nome do torrent diz a casa de aposta ("1XBET", "MostBet"…);
//   - o servidor "Hollymovies" do FenixFlix: conferido em dez/2026 abrindo os vídeos, 6 de 7 tinham
//     marca de aposta ou de site na tela;
//   - vídeo pronto em 720p ou sem dizer a resolução, de um filme que tem gravações de cinema
//     circulando: costuma ser a gravação, e é ela que vem com a propaganda.

const BRANDS = /1x ?bet|mostbet|melbet|4rabet|betwinner|parimatch|(^|[^a-z0-9])1win([^a-z0-9]|$)/;
const SERVERS = /hollymovies/;
const MIN_CINEMA = 3;

/** @param {string} text nome e descrição da fonte, em minúsculas e sem acento */
const saysAds = (text) => BRANDS.test(text) || SERVERS.test(text);

/** Marca (ads) as que têm cara de gravação de cinema pelo resto da lista. */
const markAdCopies = (parsed) => {
    if (parsed.filter((item) => item.cam && item.local !== 'file').length < MIN_CINEMA) return parsed;
    return parsed.map((item) => {
        const suspect = item.videoSite && !item.homeRelease && (item.resolution === null || item.resolution <= 720);
        return suspect && !item.ads ? { ...item, ads: true } : item;
    });
};

module.exports = { saysAds, markAdCopies };
