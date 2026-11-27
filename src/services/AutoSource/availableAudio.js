// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Quais versões existem (e tocam nesta TV) para um título: dublada, legendada ou as duas.
// Usado para mostrar só os botões que fazem sentido e o selo "dub" / "leg" / "dub/leg".

const parseStream = require('./parseStream');
const scoreStream = require('./scoreStream');

/**
 * @param {Array<{ addon: object, streams: object[] }>} groups streams agrupados por addon
 * @param {object} device capacidades da TV (deviceCapabilities)
 * @returns {{ dub: boolean, sub: boolean }}
 */
const availableAudio = (groups, device) => {
    const result = { dub: false, sub: false };
    for (const { addon, streams } of groups) {
        for (const stream of streams || []) {
            const parsed = parseStream(stream, addon);
            if (!result.dub && scoreStream(parsed, { audio: 'dub', device }) !== -Infinity) result.dub = true;
            if (!result.sub && scoreStream(parsed, { audio: 'sub', device }) !== -Infinity) result.sub = true;
            if (result.dub && result.sub) return result;
        }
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
