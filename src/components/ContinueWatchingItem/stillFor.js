// Copyright (C) 2026 MyStream contributors — GPL-2.0

/**
 * Episódio em que a pessoa parou e a cena dele (imagem pública do Metahub, a mesma do Cinemeta).
 * @param {{ metaDetailsStreams?: string, player?: string }} deepLinks
 * @returns {{ label: string, src: string }|null} null em filme ou série sem id do IMDb
 */
const episodeStill = (deepLinks) => {
    const link = deepLinks && typeof deepLinks.metaDetailsStreams === 'string' ? deepLinks.metaDetailsStreams : '';
    let video;
    try {
        video = decodeURIComponent(link.split('?')[0].split('/').pop());
    } catch (_) {
        return null;
    }
    const match = /^(tt\d+):(\d+):(\d+)$/.exec(video);
    if (match === null) return null;
    const [, id, season, episode] = match;
    return { label: `T${season}EP${episode}`, src: `https://episodes.metahub.space/${id}/${season}/${episode}/w780.jpg` };
};

module.exports = episodeStill;
