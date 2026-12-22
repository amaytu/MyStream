// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Quais versões existem (e tocam nesta TV) para um título: dublada, legendada ou as duas.
// Usado para mostrar só os botões que fazem sentido e o selo "dub" / "leg" / "dub/leg".

const parseStream = require('./parseStream');
const scoreStream = require('./scoreStream');
const { withoutCinema } = require('./inCinemas');

/**
 * @param {Array<{ addon: object, streams: object[] }>} groups streams agrupados por addon
 * @param {object} device capacidades da TV (deviceCapabilities)
 * @returns {{ dub: boolean, sub: boolean, subbed: boolean }} subbed: alguma legendada já traz a
 *   legenda em português (as outras dependem dos addons de legenda)
 */
const availableAudio = (groups, device) => {
    const result = { dub: false, sub: false, subbed: false };
    const all = groups.flatMap(({ addon, streams }) => (streams || []).map((stream) => parseStream(stream, addon)));
    for (const parsed of withoutCinema(all)) {
        if (!result.dub && scoreStream(parsed, { audio: 'dub', device }) !== -Infinity) result.dub = true;
        if (!result.subbed && (!result.sub || parsed.subbedPt) && scoreStream(parsed, { audio: 'sub', device }) !== -Infinity) {
            result.sub = true;
            result.subbed = parsed.subbedPt;
        }
        if (result.dub && result.subbed) break;
    }
    return result;
};

// Texto do selo: "dub", "leg", "dub/leg" ou null.
const audioBadge = ({ dub, sub }) => {
    if (dub && sub) return 'dub/leg';
    if (dub) return 'dub';
    if (sub) return 'leg';
    return null;
};

module.exports = { availableAudio, audioBadge };
