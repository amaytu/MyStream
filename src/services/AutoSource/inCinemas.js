// Copyright (C) 2026 MyStream contributors — GPL-2.0

// O filme ainda está só no cinema?
//
// Nem toda gravação de cinema se identifica: "Avengers Doomsday (2026) (1080P) - V2", ou só
// "Dublado 1080p" num addon brasileiro. As outras fontes denunciam: na semana da estreia, 48 das 55
// do Torrentio eram CAM/TS e nenhuma era WEB-DL ou Blu-ray. Quando sai a versão de casa, aparecem
// dezenas delas de uma vez.

// lançamento falso isolado ("WEB-DL" com 50 gravações em volta) não conta como versão de casa
const MIN_HOME_SHARE = 0.1;
// um ou dois CAM perdidos num filme antigo não dizem nada
const MIN_CINEMA = 3;

/** @param {object[]} parsed fontes já analisadas (parseStream) de todos os addons */
const inCinemas = (parsed) => {
    const cinema = parsed.filter((item) => item.cam && item.local !== 'file').length;
    if (cinema < MIN_CINEMA) return false;
    const home = parsed.filter((item) => item.homeRelease && !item.cam && !item.fake).length;
    return home < cinema * MIN_HOME_SHARE;
};

/** Fontes que podem entrar: do filme que está no cinema, só o arquivo que a pessoa tem no PC. */
const withoutCinema = (parsed) => (inCinemas(parsed) ? parsed.filter((item) => item.local === 'file') : parsed);

module.exports = { inCinemas, withoutCinema };
