// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Link de uso único (FrostStream) não é medido, e addon fora do ar não esconde título.

const { selectStreams } = require('../src/services/AutoSource');
const { requestBadge, cached } = require('../src/services/AudioBadges/audioBadges');

const TV = { maxResolution: 1080, hevc: true, hevc10: true, av1: true, hdr: true, torrents: true, nativePlayer: true, audio: {} };
const video = (url) => ({ name: '1080p', title: 'Filme 1080p Dublado', url });

test('o link do FrostStream só é aberto pelo player; os outros continuam medidos', async () => {
    const asked = [];
    const fetchImpl = async (url) => {
        asked.push(url);
        return { ok: true, status: 206 };
    };
    // o core entrega o addon com o id no manifesto
    const ranked = await selectStreams([
        { addon: { manifest: { id: 'com.froststream', name: 'FrostStream' } }, streams: [video('https://frost.test/1')] },
        { addon: { manifest: { id: 'com.fenixflix', name: 'FenixFlix' } }, streams: [video('https://fenix.test/1')] },
    ], { audio: 'dub', device: TV, fetchImpl });
    expect(ranked).toHaveLength(2);
    expect(asked).toEqual(['https://fenix.test/1']);
});

describe('título sem versão achada', () => {
    const addon = (name) => ({ transportUrl: `https://${name}.test/manifest.json`, manifest: { id: name, name, types: ['movie'], idPrefixes: ['tt'], resources: ['stream'] } });
    const empty = { ok: true, status: 200, json: async () => ({ streams: [] }) };

    test('um addon não respondeu: fica em dúvida (a tela mostra)', async () => {
        const fetchImpl = async (url) => {
            if (url.includes('caiu')) throw new Error('fora do ar');
            return empty;
        };
        await requestBadge([addon('ok'), addon('caiu')], 'movie', 'tt9000001', fetchImpl, null);
        expect(cached('movie:tt9000001')).toEqual({ badge: null, unknown: true });
    });

    test('todos responderam: não tem mesmo (a tela esconde)', async () => {
        await requestBadge([addon('ok'), addon('ok2')], 'movie', 'tt9000002', async () => empty, null);
        expect(cached('movie:tt9000002')).toEqual({ badge: null, unknown: false });
    });
});
