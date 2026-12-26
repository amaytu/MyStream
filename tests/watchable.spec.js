// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Só aparece o que dá para assistir em português, e nada gravado no cinema.

const { splitWatchable, LOOKAHEAD } = require('../src/services/Watchable/watchable');
const { computeBadgeReport } = require('../src/services/AudioBadges/compute');
const { requestBadge, cached, checkable } = require('../src/services/AudioBadges/audioBadges');
const { availableAudio, selectStreams, parseStream } = require('../src/services/AutoSource');
const { withBuiltIn, BUILT_IN } = require('../src/App/defaultAddonRules');

const TV = { maxResolution: 1080, hevc: true, hevc10: true, av1: true, hdr: true, torrents: true, nativePlayer: true, audio: {} };
let hash = 0;
const torrent = (title, name = 'Torrentio\n1080p') => ({ name, title, infoHash: `h${hash += 1}` });

describe('lista da tela', () => {
    const items = ['a', 'b', 'c', 'd'].map((id) => ({ id, type: 'movie' }));
    const ids = (list) => list.map(({ id }) => id);

    test('esconde o que não dá para assistir e para no primeiro que falta conferir', () => {
        const known = { a: true, b: false, d: true };
        const result = splitWatchable(items, ({ id }) => known[id]);
        expect(ids(result.items)).toEqual(['a']); // "d" espera "c": nada entra no meio depois
        expect(ids(result.next)).toEqual(['c']);
        expect(result.pending).toBe(true);
        expect(ids(splitWatchable(items, ({ id }) => ({ ...known, c: true })[id]).items)).toEqual(['a', 'c', 'd']);
    });

    test('com a tela cheia não consulta mais nada; pede poucos por vez', () => {
        expect(splitWatchable(items, () => true, 2)).toEqual({ items: items.slice(0, 2), next: [], pending: false });
        const many = Array.from({ length: 50 }, (_, index) => ({ id: `${index}`, type: 'movie' }));
        expect(splitWatchable(many, () => undefined).next).toHaveLength(LOOKAHEAD);
        expect(splitWatchable(null, () => true)).toEqual({ items: [], next: [], pending: false });
    });
});

describe('gravação de cinema não entra', () => {
    const cams = Array.from({ length: 12 }, () => torrent('Avengers Doomsday 2026 1080p HDTS x264', 'Torrentio\nTeleSync'));

    test('etiquetas de gravação, inclusive juntas ou com ponto', () => {
        ['HDCAM', 'CAMRip', 'HQ CAM', 'HD-TS', 'TELESYNC', 'HDTC', 'PreDVD', 'DVDScr', 'New.CAM.V2'].forEach((tag) => {
            expect([tag, parseStream({ title: `Filme 2026 1080p ${tag} x264` }).cam]).toEqual([tag, true]);
        });
        ['WEB-DL', 'BluRay DTS-HD MA', 'WEBRip TrueHD', 'HDTV'].forEach((tag) => {
            expect([tag, parseStream({ title: `Filme 2026 1080p ${tag} x264` }).cam]).toEqual([tag, false]);
        });
        // o filme "Cam", de 2018
        expect(parseStream({ title: 'Cam.2018.1080p.WEB-DL.x264' }).cam).toBe(false);
    });

    test('gravação sem etiqueta também sai, enquanto o filme só está no cinema', async () => {
        const groups = [
            { addon: { name: 'Torrentio' }, streams: [...cams, torrent('Avengers Doomsday (2026) (1080P) - V2'), torrent('Avengers.2026.1080p.WEB.h264\nreadme/readme.mkv')] },
            { addon: { name: 'FenixFlix' }, streams: [{ name: 'FenixFlix 1080p', title: 'Vingadores\n🇧🇷 Dublado', url: 'https://x/1' }] },
        ];
        expect(availableAudio(groups, TV)).toEqual({ dub: false, sub: false, subbed: false });
        await expect(selectStreams(groups, { audio: 'dub', device: TV, probe: false })).resolves.toEqual([]);
    });

    test('um CAM perdido não esconde filme antigo', () => {
        const groups = [{ addon: { name: 'Torrentio' }, streams: [cams[0], torrent('Filme Antigo 720p Dublado')] }];
        expect(availableAudio(groups, TV).dub).toBe(true);
    });

    test('saiu a versão de casa: ela entra e as gravações continuam fora', async () => {
        const groups = [{ addon: { name: 'Torrentio' }, streams: [...cams, torrent('Avengers.Doomsday.2026.1080p.WEB-DL.x264-A'), torrent('Avengers.Doomsday.2026.1080p.BluRay.x264-B')] }];
        const ranked = await selectStreams(groups, { audio: 'sub', device: TV, probe: false });
        expect(ranked).toHaveLength(2);
        expect(ranked.every(({ cam }) => !cam)).toBe(true);
    });
});

describe('dublado e legendado de verdade', () => {
    const dual = torrent('Oppenheimer 2023 BluRay 1080p x264 DUAL 5.1\n👤 16 💾 4.13 GB ⚙️ BluDV\nDual Audio / 🇬🇧 / 🇵🇹');
    const original = torrent('Filme.2025.1080p.WEB-DL.x264-GRP\n👤 90 ⚙️ 1337x');
    const addon = (id, resource) => ({ transportUrl: `https://${id}.test/manifest.json`, manifest: { id, name: id, resources: [resource], types: ['movie', 'series'], idPrefixes: ['tt'] } });
    const answer = (streams, subtitles) => jest.fn(async (url) => ({ ok: subtitles !== null || !url.includes('/subtitles/'), status: 200, json: async () => (url.includes('/subtitles/') ? { subtitles } : { streams }) }));
    const report = (streams, subtitles) => computeBadgeReport([{ url: 'https://t.test/stream/movie/tt1.json', addon: {} }], answer(streams, subtitles), ['https://s.test/subtitles/movie/tt1.json']);

    test('BluDV e Comando dentro do Torrentio: "DUAL" é dublado, mesmo no fim de uma lista grande', async () => {
        expect(parseStream(dual, { name: 'Torrentio' })).toMatchObject({ dubbed: true, dual: true });
        expect(parseStream(torrent('Filme 2023 1080p DUAL\n⚙️ Rutor'), { name: 'Torrentio' }).dubbed).toBe(false);
        const long = Array.from({ length: 300 }, () => original);
        expect((await report([...long, dual], [{ lang: 'pob' }])).badge).toBe('dub/leg');
    });

    test('áudio original sem legenda em português: não é "legendado"', async () => {
        expect(await report([original], [{ lang: 'eng' }])).toMatchObject({ badge: null, missingSubtitles: true, failed: false });
        // de Portugal não conta
        expect(await report([original], [{ lang: 'eng' }, { lang: 'por' }, { lang: 'pt-PT' }])).toMatchObject({ badge: null, missingSubtitles: true });
        expect((await report([original], [{ lang: 'por' }, { lang: 'pob' }])).badge).toBe('leg');
        expect((await report([original, torrent('Filme 2025 1080p WEB-DL DUBLADO')], [])).badge).toBe('dub');
    });

    test('o torrent já é legendado: nem pergunta aos addons de legenda', async () => {
        const fetchImpl = answer([torrent('Filme 2025 1080p WEB-DL LEGENDADO')], []);
        const result = await computeBadgeReport([{ url: 'https://t.test/stream/movie/tt1.json', addon: { name: 'Torrentio' } }], fetchImpl, ['https://s.test/subtitles/movie/tt1.json']);
        expect(result.badge).toBe('leg');
        expect(fetchImpl).toHaveBeenCalledTimes(1);
    });

    test('"Legendado" do FenixFlix (I Play Rocky) não garante a legenda: só vale com uma do Brasil', async () => {
        const fenix = [{ name: 'FenixFlix 1080p', title: 'Eu Sou o Rocky\n🇺🇸 Legendado\n⚡ Zeus', url: 'https://x/1' }];
        const ask = (subtitles) => computeBadgeReport([{ url: 'https://f.test/stream/movie/tt1.json', addon: { name: 'FenixFlix' } }], answer(fenix, subtitles), ['https://s.test/subtitles/movie/tt1.json']);
        expect(await ask([{ lang: 'por' }])).toMatchObject({ badge: null, missingSubtitles: true });
        expect((await ask([{ lang: 'pob' }])).badge).toBe('leg');
        // continua sendo áudio original, e o ⚡ do nome do servidor não é debrid
        expect(parseStream(fenix[0], { name: 'FenixFlix' })).toMatchObject({ dubbed: false, subbedPt: false, cached: false });
        expect(parseStream({ name: 'Comet [RD⚡] 1080p', url: 'https://x' }, { name: 'Comet' }).cached).toBe(true);
    });

    test('addon de legenda fora do ar não esconde o título', async () => {
        expect(await report([original], null)).toMatchObject({ badge: 'leg', failed: true });
    });

    test('nenhum addon respondeu: fica como "não sei", e a tela mostra', async () => {
        await requestBadge([addon('fora', 'stream')], 'movie', 'tt900', async () => ({ ok: false, status: 503 }));
        expect(cached('movie:tt900')).toEqual({ badge: null, unknown: true });
        await requestBadge([addon('vazio', 'stream')], 'movie', 'tt901', answer([], []));
        expect(cached('movie:tt901')).toEqual({ badge: null, unknown: false });
    });

    test('legenda só nas contas: não segura a fila, e o título aparece na próxima vez', async () => {
        const search = jest.fn(async () => [{ lang: 'pob' }]);
        const addons = [addon('fontes', 'stream'), addon('legendas', 'subtitles')];
        await expect(requestBadge(addons, 'movie', 'tt902', answer([original], [{ lang: 'eng' }]), search)).resolves.toBeNull();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(search).toHaveBeenCalledWith('tt902');
        expect(cached('movie:tt902').badge).toBe('leg');
    });

    describe('série além do 1º episódio', () => {
        const NOW = Date.parse('2026-12-26T00:00:00Z');
        const meta = { meta: { videos: [
            { id: 'tt5:1:1', season: 1, episode: 1, released: '2020-01-01T00:00:00Z' },
            { id: 'tt5:3:4', season: 3, episode: 4, released: '2026-12-10T00:00:00Z' },
            { id: 'tt5:3:5', season: 3, episode: 5, released: '2026-12-25T00:00:00Z' }, // saiu ontem: o dublado ainda não
        ] } };
        // episódio → fontes e legendas
        const site = (streams, subtitles = {}, metaAnswer = meta) => jest.fn(async (url) => {
            const id = (/(tt5:\d+:\d+)/.exec(decodeURIComponent(url)) || [])[1];
            if (url.includes('/meta/')) return { ok: metaAnswer !== null, status: metaAnswer !== null ? 200 : 503, json: async () => metaAnswer };
            return { ok: true, status: 200, json: async () => (url.includes('/subtitles/') ? { subtitles: subtitles[id] || [] } : { streams: streams[id] || [] }) };
        });
        const ask = (fetchImpl) => computeBadgeReport([{ url: 'https://t.test/stream/series/tt5%3A1%3A1.json', addon: {} }], fetchImpl, ['https://s.test/subtitles/series/tt5:1:1.json'], { videoId: 'tt5:1:1', metaUrl: 'https://m.test/meta/series/tt5.json' }, NOW);
        const dub = torrent('Serie.S03E04.1080p.WEB-DL.DUBLADO\n👤 9');

        test('só a temporada nova tem versão: a série aparece', async () => {
            expect(await ask(site({ 'tt5:3:4': [dub] }))).toMatchObject({ badge: 'dub', failed: false });
            // soma os dois episódios: legendado no 1º, dublado no último
            expect((await ask(site({ 'tt5:1:1': [original], 'tt5:3:4': [dub] }, { 'tt5:1:1': [{ lang: 'pob' }] }))).badge).toBe('dub/leg');
        });

        test('só falta a legenda: diz em qual episódio', async () => {
            const result = await ask(site({ 'tt5:3:4': [original] }));
            expect(result).toMatchObject({ badge: null, missingSubtitles: true, missingId: 'tt5:3:4' });
        });

        test('1º episódio completo: nenhuma consulta a mais', async () => {
            const fetchImpl = site({ 'tt5:1:1': [dual] }, { 'tt5:1:1': [{ lang: 'pob' }] });
            expect((await ask(fetchImpl)).badge).toBe('dub/leg');
            expect(fetchImpl.mock.calls.some(([url]) => url.includes('/meta/') || url.includes('3%3A4'))).toBe(false);
        });

        test('sem a lista de episódios, "nada" não é resposta definitiva', async () => {
            expect(await ask(site({}, {}, null))).toMatchObject({ badge: null, failed: true });
            expect(await ask(site({ 'tt5:1:1': [dub] }, {}, null))).toMatchObject({ badge: 'dub', failed: false });
        });

        test('o endereço da lista vem do addon que atende o id', async () => {
            const cinemeta = { transportUrl: 'https://m.test/manifest.json', manifest: { id: 'cinemeta', name: 'Cinemeta', resources: ['catalog', 'meta'], types: ['movie', 'series'], idPrefixes: ['tt'] } };
            const fetchImpl = site({ 'tt5:3:4': [dub] });
            await expect(requestBadge([cinemeta, addon('fontes', 'stream')], 'series', 'tt5', fetchImpl, null)).resolves.toBe('dub');
            expect(fetchImpl.mock.calls.map(([url]) => url)).toContain('https://m.test/meta/series/tt5.json');
        });
    });

    test('sem addon para perguntar, ou canal: não dá para conferir', () => {
        expect(checkable([addon('x', 'stream')], 'movie', 'tt1')).toBe(true);
        expect(checkable([addon('x', 'stream')], 'tv', 'tt1')).toBe(false);
        expect(checkable([addon('x', 'subtitles')], 'movie', 'tt1')).toBe(false);
    });
});

describe('addons embutidos', () => {
    test('completam a lista do build; a configuração da pessoa vale mais', () => {
        expect(withBuiltIn([])).toEqual(BUILT_IN);
        const mine = { name: 'Torrentio', transportUrl: 'https://torrentio.strem.fun/sort=seeders/manifest.json' };
        const list = withBuiltIn([mine]);
        expect(list[0]).toBe(mine);
        expect(list.filter(({ name }) => name === 'Torrentio')).toHaveLength(1);
        expect(list).toHaveLength(BUILT_IN.length);
    });
});
