// Copyright (C) 2026 MyStream contributors — GPL-2.0

const parseStream = require('../src/services/AutoSource/parseStream');
const scoreStream = require('../src/services/AutoSource/scoreStream');
const selectStreams = require('../src/services/AutoSource/selectStreams');

const TV_1080 = { maxResolution: 1080, hevc: true, av1: false, hdr: false, torrents: true, nativePlayer: false };
const TV_NO_SERVER = { ...TV_1080, torrents: false };

describe('parseStream', () => {
    test('lê formato do Torrentio', () => {
        const p = parseStream({ name: 'Torrentio\n1080p', title: 'Movie.2026.1080p.WEB-DL.DUAL.x265 PT-BR\n👤 152 💾 2.4 GB ⚙️ TPB', infoHash: 'abc' });
        expect(p).toMatchObject({ kind: 'torrent', resolution: 1080, dual: true, dubbed: true, hevc: true, seeders: 152 });
        expect(Math.round(p.sizeMb)).toBe(2458);
    });

    test('legendado com PT-BR não vira dublado', () => {
        const p = parseStream({ name: 'Addon BR', title: 'Filme 720p LEGENDADO PT-BR', url: 'https://x/y.mp4' });
        expect(p).toMatchObject({ kind: 'http', resolution: 720, subbedPt: true, dubbed: false });
    });

    test('detecta debrid em cache e CAM', () => {
        expect(parseStream({ name: '[RD+] Comet 4K', url: 'https://x' }).cached).toBe(true);
        expect(parseStream({ name: 'Filme HDCAM', url: 'https://x' }).cam).toBe(true);
    });
});

describe('scoreStream', () => {
    test('idioma é filtro obrigatório', () => {
        const dub = parseStream({ title: 'Filme 1080p DUBLADO', url: 'https://x' });
        const original = parseStream({ title: 'Movie 1080p WEB', url: 'https://x' });
        expect(scoreStream(dub, { audio: 'sub', device: TV_1080 })).toBe(-Infinity);
        expect(scoreStream(original, { audio: 'dub', device: TV_1080 })).toBe(-Infinity);
        expect(scoreStream(dub, { audio: 'dub', device: TV_1080 })).toBeGreaterThan(0);
    });

    test('torrent sem streaming server ou sem seeds é descartado', () => {
        const t = parseStream({ title: 'Movie 1080p DUAL\n👤 40', infoHash: 'a' });
        expect(scoreStream(t, { audio: 'dub', device: TV_NO_SERVER })).toBe(-Infinity);
        const dead = parseStream({ title: 'Movie 1080p DUAL\n👤 0', infoHash: 'b' });
        expect(scoreStream(dead, { audio: 'dub', device: TV_1080 })).toBe(-Infinity);
    });

    test('4K numa TV 1080p não vence um 1080p equivalente', () => {
        const uhd = parseStream({ title: 'Filme 2160p DUBLADO', url: 'https://a' });
        const fhd = parseStream({ title: 'Filme 1080p DUBLADO', url: 'https://b' });
        const ctx = { audio: 'dub', device: TV_1080 };
        expect(scoreStream(fhd, ctx)).toBeGreaterThan(scoreStream(uhd, ctx));
    });
});

describe('selectStreams', () => {
    const groups = [
        { addon: { name: 'A' }, streams: [
            { title: 'Filme 1080p DUBLADO', url: 'https://slow/1.mp4' },
            { title: 'Filme 1080p DUBLADO', url: 'https://fast/2.mp4' },
            { title: 'Filme 720p LEGENDADO', url: 'https://c/3.mp4' },
        ] },
        { addon: { name: 'Brazuca Torrents' }, streams: [
            { title: 'Filme 1080p DUAL\n👤 3', infoHash: 'h1' },
            { title: 'Filme 1080p DUAL\n👤 3', infoHash: 'h1' }, // duplicado
        ] },
    ];

    test('mede latência e reordena; remove duplicados e idioma errado', async () => {
        const fetchImpl = (url) => new Promise((resolve) => {
            setTimeout(() => resolve({ ok: true, status: 206 }), url.includes('slow') ? 600 : 5);
        });
        const latency = { candidates: 3, timeoutMs: 1000 };
        const result = await selectStreams(groups, { audio: 'dub', device: TV_1080, probe: latency, fetchImpl });
        expect(result.map((r) => r.stream.url || r.stream.infoHash)).toEqual(['https://fast/2.mp4', 'https://slow/1.mp4', 'h1']);
    });

    test('fonte que não responde vai para o fim', async () => {
        const fetchImpl = (url) => (url.includes('fast') ? Promise.reject(new Error('down')) : Promise.resolve({ ok: true, status: 206 }));
        const result = await selectStreams(groups, { audio: 'dub', device: TV_1080, fetchImpl });
        expect(result[result.length - 1].stream.url).toBe('https://fast/2.mp4');
    });
});

describe('cópia com propaganda de aposta', () => {
    const TV = { ...TV_1080, nativePlayer: true, hevc10: true, audio: { ac3: true, eac3: true } };
    const video = (name, title, url) => ({ name, title, url, behaviorHints: { notWebReady: true } });
    const hollymovies = video('FenixFlix 720p', 'Paper Tiger\n🇧🇷 Dublado\n⭐️ Hollymovies', 'https://f/holly');
    const zeus = video('FenixFlix 1080p', 'Paper Tiger\n🇧🇷 Dublado\n⚡ Zeus', 'https://f/zeus');
    const cam = (n) => ({ name: 'Torrentio', title: `Paper.Tiger.2026.720p.HDCAM.${n}\n👤 50`, infoHash: `cam${n}` });
    const home = (n) => ({ name: 'Torrentio', title: `Paper.Tiger.2026.1080p.WEB-DL.${n}\n👤 50`, infoHash: `web${n}` });
    const urls = async (fenix, torrentio) => (await selectStreams([{ addon: { name: 'FenixFlix' }, streams: fenix }, { addon: { name: 'Torrentio' }, streams: torrentio }], { audio: 'dub', device: TV, probe: false }))
        .map(({ stream }) => stream.url || stream.infoHash);

    test('a limpa vem antes, mesmo com nota menor; a com propaganda continua de reserva', async () => {
        const clean = { name: 'Torrentio', title: 'Paper.Tiger.2026.480p.WEB-DL.DUBLADO\n👤 2', infoHash: 'limpa' };
        const branded = { name: 'Torrentio', title: 'Paper Tiger 2026 1080p WEB-DL DUBLADO 1XBET\n👤 900', infoHash: 'aposta' };
        const ranked = await urls([hollymovies], [branded, clean]);
        expect(ranked[0]).toBe('limpa');
        expect([...ranked].sort()).toEqual(['aposta', 'https://f/holly', 'limpa']);
        // é a única dublada: toca
        expect(await urls([hollymovies], [])).toEqual(['https://f/holly']);
    });

    test('vídeo pronto em 720p de filme com gravações de cinema é suspeito; o de 1080p e o de filme antigo não', async () => {
        const plain = video('FenixFlix 720p', 'Paper Tiger\n🇧🇷 Dublado\n⚡ Zeus', 'https://f/720');
        const cams = [cam(1), cam(2), cam(3)];
        const homes = Array.from({ length: 5 }, (_, i) => home(i));
        const adsOf = async (list, torrentio) => (await selectStreams([{ addon: { name: 'FenixFlix' }, streams: list }, { addon: { name: 'Torrentio' }, streams: torrentio }], { audio: 'dub', device: TV, probe: false })).map(({ ads }) => ads);
        expect(await adsOf([plain], [...cams, ...homes])).toEqual([true]);
        expect(await adsOf([zeus], [...cams, ...homes])).toEqual([false]);
        expect(await adsOf([plain], homes)).toEqual([false]);
    });

    test('nome de filme não é confundido com casa de aposta', () => {
        const ads = (title) => parseStream({ title, url: 'https://x' }, { name: 'Torrentio' }).ads;
        expect(ads('The Alphabet Murders 1080p WEB-DL')).toBe(false);
        expect(ads('Elizabeth 1998 1080p BluRay')).toBe(false);
        expect(ads('Better Man 2024 1080p')).toBe(false);
        expect(ads('Clayface 2026 1080p WEB-DL [1xBet]')).toBe(true);
        expect(ads('Clayface 2026 1080p MostBet')).toBe(true);
    });
});

describe('fonte que pede cabeçalhos (FrostStream)', () => {
    const { withStandardHeaders, wrapFetch } = require('../src/core/streamHeaders');
    const frost = { name: 'Frost', url: 'https://site.test/v.mp4', headers: { Referer: 'https://site.test/', 'User-Agent': 'UA' }, behaviorHints: { notWebReady: true, bingeGroup: 'x' } };

    test('"headers" solto vai para o lugar padrão, que o core conhece', () => {
        expect(withStandardHeaders(frost)).toEqual({
            name: 'Frost',
            url: 'https://site.test/v.mp4',
            behaviorHints: { notWebReady: true, bingeGroup: 'x', proxyHeaders: { request: frost.headers } },
        });
        const plain = { url: 'https://a', behaviorHints: { notWebReady: true } };
        expect(withStandardHeaders(plain)).toBe(plain);
        // o addon já manda no padrão: não mexe
        const standard = { url: 'https://a', headers: { Referer: 'errado' }, behaviorHints: { proxyHeaders: { request: { Referer: 'certo' } } } };
        expect(withStandardHeaders(standard).behaviorHints).toEqual(standard.behaviorHints);
    });

    test('só mexe na resposta de fontes que traz "headers"', async () => {
        const body = (json) => async () => new Response(JSON.stringify(json), { status: 200 });
        const read = async (response) => (await response).json();
        const out = await read(wrapFetch(body({ streams: [frost] }))('https://f.test/x/stream/movie/tt1.json'));
        expect(out.streams[0].behaviorHints.proxyHeaders.request.Referer).toBe('https://site.test/');
        const other = { metas: [{ headers: { a: 'b' } }] };
        expect(await read(wrapFetch(body(other))({ url: 'https://f.test/catalog/movie/x.json' }))).toEqual(other);
        const broken = wrapFetch(async () => new Response('{"headers"', { status: 200 }))('https://f.test/stream/movie/tt1.json');
        expect(await (await broken).text()).toBe('{"headers"');
    });

    test('sem o player nativo, não dá para mandar cabeçalhos: fica de fora', () => {
        const parsed = parseStream({ ...withStandardHeaders(frost), title: 'Filme 1080p DUBLADO', behaviorHints: { proxyHeaders: { request: frost.headers } } });
        expect(scoreStream(parsed, { audio: 'dub', device: TV_1080 })).toBe(-Infinity);
        expect(scoreStream(parsed, { audio: 'dub', device: { ...TV_1080, nativePlayer: true, audio: {} } })).toBeGreaterThan(0);
    });
});

describe('selectStreams sem medição possível', () => {
    test('mantém a ordem quando nenhuma sonda responde (ex.: CORS)', async () => {
        const groups = [{ addon: { name: 'A' }, streams: [
            { title: 'Filme 720p DUBLADO', url: 'https://a/720.mp4' },
            { title: 'Filme 1080p DUBLADO', url: 'https://a/1080.mp4' },
            { title: 'Filme 480p DUBLADO', url: 'https://a/480.mp4' },
            { title: 'Filme DUBLADO', url: 'https://a/sem-resolucao.mp4' },
        ] }];
        const failing = () => Promise.reject(new Error('CORS'));
        const ranked = await selectStreams(groups, { audio: 'dub', device: TV_1080, fetchImpl: failing });
        expect(ranked.map((item) => item.resolution)).toEqual([1080, 720, null, 480]);
    });
});

describe('audioPreference', () => {
    const { getAudioPreference, setAudioPreference } = require('../src/services/AutoSource/audioPreference');
    const memoryStorage = () => {
        const data = {};
        return { getItem: (key) => (key in data ? data[key] : null), setItem: (key, value) => { data[key] = String(value); } };
    };

    test('padrão é dublado', () => {
        expect(getAudioPreference('tt1', memoryStorage())).toBe('dub');
    });

    test('lembra por título e usa a última escolha nos demais', () => {
        const storage = memoryStorage();
        setAudioPreference('tt1', 'sub', storage);
        expect(getAudioPreference('tt1', storage)).toBe('sub');
        expect(getAudioPreference('tt2', storage)).toBe('sub');
        setAudioPreference('tt2', 'dub', storage);
        expect(getAudioPreference('tt1', storage)).toBe('sub');
        expect(getAudioPreference('tt2', storage)).toBe('dub');
    });

    test('storage corrompido ou bloqueado não quebra', () => {
        expect(getAudioPreference('tt1', { getItem: () => '{oops' })).toBe('dub');
        expect(() => setAudioPreference('tt1', 'sub', { getItem: () => null, setItem: () => { throw new Error('quota'); } })).not.toThrow();
    });
});

describe('escolha de áudio por série', () => {
    const { setAudioPreference, hasAudioChoice } = require('../src/services/AutoSource/audioPreference');
    const memory = () => {
        const data = {};
        return { getItem: (key) => (key in data ? data[key] : null), setItem: (key, value) => { data[key] = value; } };
    };

    it('só conta como escolhida depois que o usuário escolhe para aquele título', () => {
        const storage = memory();
        expect(hasAudioChoice('serie-a', storage)).toBe(false);
        setAudioPreference('serie-b', 'sub', storage);
        expect(hasAudioChoice('serie-a', storage)).toBe(false);
        setAudioPreference('serie-a', 'dub', storage);
        expect(hasAudioChoice('serie-a', storage)).toBe(true);
    });
});

describe('availableAudio / audioBadge', () => {
    const { availableAudio, audioBadge } = require('../src/services/AutoSource/availableAudio');
    const group = (...titles) => [{ addon: { name: 'A' }, streams: titles.map((title, i) => ({ title, url: `https://a/${i}.mp4` })) }];

    test('só dublado', () => {
        const available = availableAudio(group('Filme 1080p DUBLADO'), TV_1080);
        expect(available).toEqual({ dub: true, sub: false, subbed: false });
        expect(audioBadge(available)).toBe('dub');
    });

    test('só legendado', () => {
        const available = availableAudio(group('Filme 1080p LEGENDADO'), TV_1080);
        expect(available).toEqual({ dub: false, sub: true, subbed: true });
        expect(audioBadge(available)).toBe('leg');
    });

    test('DUAL serve para os dois', () => {
        expect(audioBadge(availableAudio(group('Filme 720p DUAL PT-BR'), TV_1080))).toBe('dub/leg');
    });

    test('torrent sem servidor não conta', () => {
        const groups = [{ addon: {}, streams: [{ title: 'Filme DUBLADO 👤 50', infoHash: 'x' }] }];
        expect(availableAudio(groups, TV_NO_SERVER)).toEqual({ dub: false, sub: false, subbed: false });
        expect(audioBadge({ dub: false, sub: false })).toBeNull();
    });
});

describe('idioma e áudio (regras da TV)', () => {
    test('DUAL sem indício de português não é dublado (ex.: lançamento russo)', () => {
        const p = parseStream({ title: 'Матрица The Matrix 1999 1080p DUAL\n👤 40', infoHash: 'r' }, { name: 'Torrentio' });
        expect(p.dubbed).toBe(false);
    });

    test('DUAL de addon brasileiro é dublado', () => {
        expect(parseStream({ title: 'Filme 2024 1080p DUAL', infoHash: 'b' }, { name: 'Brazuca Torrents' }).dubbed).toBe(true);
    });

    test('reconhece o codec de áudio', () => {
        expect(parseStream({ title: 'Filme 1080p DTS-HD MA 5.1', url: 'https://x' }).audioCodec).toBe('dts');
        expect(parseStream({ title: 'Filme 1080p DDP5.1', url: 'https://x' }).audioCodec).toBe('eac3');
        expect(parseStream({ title: 'Filme 1080p AC3 5.1', url: 'https://x' }).audioCodec).toBe('ac3');
        expect(parseStream({ title: 'Filme 1080p AAC', url: 'https://x' }).audioCodec).toBeNull();
    });

    test('áudio que o player não toca é descartado; no player nativo passa', () => {
        const dts = parseStream({ title: 'Filme 1080p DUBLADO DTS', url: 'https://x' });
        const web = { ...TV_1080, audio: { ac3: false, eac3: false, dts: false, truehd: false } };
        const native = { ...TV_1080, nativePlayer: true, audio: { ac3: true, eac3: true, dts: true, truehd: false } };
        expect(scoreStream(dts, { audio: 'dub', device: web })).toBe(-Infinity);
        expect(scoreStream(dts, { audio: 'dub', device: native })).toBeGreaterThan(0);
    });
});

describe('fontes reserva e qualidade máxima', () => {
    const { rememberFallbacks, fallbacksFor } = require('../src/services/AutoSource/playSession');
    const { capResolution, getMaxQuality, setMaxQuality } = require('../src/services/AutoSource/userSettings');

    it('guarda até 3 reservas pela fonte escolhida (torrent ou link)', () => {
        const chosen = { infoHash: 'ABC', fileIdx: 1 };
        rememberFallbacks(chosen, [{ url: 'https://a' }, null, { url: 'https://b' }, { url: 'https://c' }, { url: 'https://d' }]);
        expect(fallbacksFor({ infoHash: 'abc', fileIdx: 1 }).map((stream) => stream.url)).toEqual(['https://a', 'https://b', 'https://c']);
        expect(fallbacksFor({ infoHash: 'abc', fileIdx: 2 })).toEqual([]);
    });

    it('limita a resolução ao que foi escolhido em Ajustes', () => {
        expect(capResolution(1080, 'auto')).toBe(1080);
        expect(capResolution(1080, '720')).toBe(720);
        expect(capResolution(720, '1080')).toBe(720);
        const data = {};
        const store = { getItem: (key) => data[key] ?? null, setItem: (key, value) => { data[key] = value; } };
        expect(getMaxQuality(store)).toBe('auto');
        setMaxQuality('720', store);
        expect(getMaxQuality(store)).toBe('720');
        setMaxQuality('4k', store);
        expect(getMaxQuality(store)).toBe('720');
    });
});

describe('pular abertura (IntroDB / AniSkip)', () => {
    const { parseIntroDb, parseAniSkip, lookupFor } = require('../src/services/SkipTimes/skipTimes');

    it('lê abertura, resumo e créditos da IntroDB', () => {
        const parsed = parseIntroDb({ intro: { start_ms: 216000, end_ms: 232000 }, recap: null, outro: { start_ms: 2770000, end_ms: 2828000 } });
        expect(parsed).toEqual({ intro: { startMs: 216000, endMs: 232000 }, recap: null, outro: { startMs: 2770000, endMs: 2828000 } });
        expect(parseIntroDb({ intro: null, recap: null, outro: null })).toBeNull();
        expect(parseIntroDb({ intro: { start_ms: 0, end_ms: 1000 } })).toBeNull(); // curto demais
    });

    it('lê abertura e encerramento da AniSkip', () => {
        const parsed = parseAniSkip({ found: true, results: [
            { skipType: 'op', interval: { startTime: 28.783, endTime: 118.783 } },
            { skipType: 'ed', interval: { startTime: 1387.996, endTime: 1500 } },
        ] });
        expect(parsed.intro).toEqual({ startMs: 28783, endMs: 118783 });
        expect(parsed.outro).toEqual({ startMs: 1387996, endMs: 1500000 });
        expect(parseAniSkip({ found: false, results: [] })).toBeNull();
    });

    it('escolhe a base pelo tipo de ID', () => {
        expect(lookupFor({ type: 'series', id: 'tt0903747', video: { season: 2, episode: 3 } }).source).toBe('introdb');
        expect(lookupFor({ type: 'series', id: 'kitsu:12', video: { season: 1, episode: 5 } })).toEqual({ source: 'aniskip', kitsuId: '12', episode: 5 });
        expect(lookupFor({ type: 'movie', id: 'tt1', video: null })).toBeNull();
        expect(lookupFor({ type: 'series', id: 'tt1', video: { season: 0, episode: 1 } })).toBeNull();
    });
});

describe('corrida de fontes', () => {
    const { raceTorrents, runnersFor, resetRaces } = require('../src/services/AutoSource/raceSources');
    const torrent = (hash, resolution = 1080) => ({ kind: 'torrent', resolution, stream: { infoHash: hash, fileIdx: 0 } });

    beforeEach(() => resetRaces());

    it('só concorrem torrents da mesma resolução da melhor, sem repetir', () => {
        const ranked = [torrent('A'), torrent('B'), torrent('C', 720), torrent('a'), torrent('D'), torrent('E')];
        expect(runnersFor(ranked).map((item) => item.stream.infoHash)).toEqual(['A', 'B', 'D']);
        expect(runnersFor([{ kind: 'http', resolution: 1080, stream: { url: 'https://x' } }, torrent('B')])).toEqual([]);
    });

    it('fica com a primeira que conecta', async () => {
        const delays = { a: 300, b: 50, d: 100 };
        const fetchImpl = (url) => new Promise((resolve) => setTimeout(() => resolve({ ok: true }), delays[url.split('/')[3]]));
        const calls = [];
        const tracking = (url, options) => {
            calls.push(url);
            return url.endsWith('/remove') ? Promise.resolve({ ok: true }) : fetchImpl(url, options);
        };
        const winner = await raceTorrents([torrent('A'), torrent('B'), torrent('D')], 'http://127.0.0.1:11470/', { fetchImpl: tracking });
        expect(winner.stream.infoHash).toBe('B');
        expect(winner.index).toBe(1);
        await new Promise((resolve) => setTimeout(resolve, 0));
        // as que perderam saem do servidor
        expect(calls.filter((url) => url.endsWith('/remove')).sort()).toEqual(['http://127.0.0.1:11470/a/remove', 'http://127.0.0.1:11470/d/remove']);
    });

    it('todas falham ou sem corrida possível: null', async () => {
        const failing = () => Promise.resolve({ ok: false });
        expect(await raceTorrents([torrent('A'), torrent('B')], 'http://s/', { fetchImpl: failing })).toBeNull();
        expect(await raceTorrents([torrent('A')], 'http://s/', { fetchImpl: failing })).toBeNull();
    });
});

describe('pickNextEpisode', () => {
    const { pickNextEpisode } = require('../src/services/AutoSource/prewarmNext');
    const addon = { transportUrl: 'https://addon.test/manifest.json', manifest: { name: 'Teste', id: 'teste', types: ['series'], resources: ['stream'] } };

    test('entrada inválida: nenhuma fonte', async () => {
        expect(await pickNextEpisode({ addons: null, type: 'series', videoId: 'tt1:1:2' })).toEqual([]);
    });

    test('devolve as fontes do próximo episódio no áudio escolhido, melhor primeiro', async () => {
        const fetchImpl = jest.fn(async (url) => ({
            ok: true,
            json: async () => (url.includes('/stream/series/tt1%3A1%3A2.json') ? {
                streams: [
                    { title: 'Serie.S01E02.720p.DUAL PT-BR\n👤 50', infoHash: 'h720' },
                    { title: 'Serie.S01E02.1080p.DUAL PT-BR\n👤 50', infoHash: 'h1080' },
                ],
            } : { streams: [] }),
        }));
        const ranked = await pickNextEpisode({ addons: [addon], type: 'series', videoId: 'tt1:1:2', audio: 'dub', device: TV_1080, fetchImpl });
        expect(ranked.map((stream) => stream.infoHash)).toEqual(['h1080', 'h720']);
        // só escolhe: não cria torrent no servidor (quem aquece é o player, perto do fim)
        expect(fetchImpl.mock.calls.every(([url]) => url.startsWith('https://addon.test/'))).toBe(true);
    });

    test('lembra de qual addon veio cada fonte (para abrir o player do próximo direto)', async () => {
        const { streamOrigin } = require('../src/services/AutoSource/prewarmNext');
        const fetchImpl = jest.fn(async () => ({
            ok: true,
            json: async () => ({ streams: [{ title: 'Serie.S01E02.1080p.DUAL PT-BR\n👤 50', infoHash: 'h1080' }] }),
        }));
        const [best] = await pickNextEpisode({ addons: [addon], type: 'series', videoId: 'tt1:1:2', audio: 'dub', device: TV_1080, fetchImpl });
        expect(streamOrigin(best)).toBe('https://addon.test/manifest.json');
        expect(streamOrigin({ infoHash: 'outra' })).toBeNull();
        expect(streamOrigin(null)).toBeNull();
    });
});

describe('MyStream PC Boost (servidor no computador)', () => {
    const PC = { manifest: { id: 'community.mystream.boost', name: 'MyStream PC' } };
    const { prewarmTorrent, resetPrewarm } = require('../src/services/AutoSource/prewarm');

    test('arquivo local do PC vai para o topo, sem medir latência', async () => {
        const fetchImpl = jest.fn(async () => ({ ok: true, status: 206 }));
        const ranked = await selectStreams([
            { addon: { manifest: { name: 'Debrid' } }, streams: [{ name: '[RD+] 1080p', title: 'Filme 1080p DUBLADO', url: 'https://debrid/x.mkv' }] },
            { addon: PC, streams: [{ name: 'MyStream PC\n1080p', title: 'Filme.1080p.mkv\nDUBLADO PT-BR\n💾 2 GB 🖥️ Local [pc-file]', url: 'http://192.168.0.10:7000/library/a/Filme.mkv' }] },
        ], { audio: 'dub', device: { ...TV_1080, nativePlayer: true }, fetchImpl });
        expect(ranked[0].local).toBe('file');
        expect(fetchImpl.mock.calls.some(([url]) => url.includes('192.168.0.10'))).toBe(false);
    });

    test('torrent via PC ganha do mesmo torrent na TV; sem seeds é descartado', () => {
        const device = { ...TV_1080, nativePlayer: true };
        const tv = parseStream({ title: 'Filme 1080p DUAL PT-BR\n👤 40', infoHash: 'h' });
        const pc = parseStream({ name: 'MyStream PC ⚡', title: 'Filme 1080p DUAL PT-BR\n👤 40\n⚙️ Brazuca Torrents 🖥️ PC [pc-boost]', url: 'http://pc/boost/h/0' }, PC);
        expect(pc.local).toBe('boost');
        expect(scoreStream(pc, { audio: 'dub', device })).toBeGreaterThan(scoreStream(tv, { audio: 'dub', device }));
        const dead = parseStream({ title: 'Filme 1080p DUAL PT-BR\n👤 0 [pc-boost]', url: 'http://pc/boost/h/0' }, PC);
        expect(scoreStream(dead, { audio: 'dub', device })).toBe(-Infinity);
    });

    test('DUAL vindo do Brazuca pelo PC conta como dublado', () => {
        const p = parseStream({ title: 'Filme 1080p DUAL\n👤 9\n⚙️ Brazuca Torrents 🖥️ PC [pc-boost]', url: 'http://pc/boost/h/0' }, PC);
        expect(p.dubbed).toBe(true);
    });

    test('aquece o torrent no PC pedindo começo e fim do arquivo', () => {
        resetPrewarm();
        const fetchImpl = jest.fn(async () => ({ ok: true }));
        const url = `http://192.168.0.10:7000/boost/${'a'.repeat(40)}/0?id=tt1`;
        expect(prewarmTorrent({ url }, 'http://127.0.0.1:11470/', fetchImpl)).toBe(true);
        expect(fetchImpl.mock.calls.map(([, init]) => init.headers.Range)).toEqual(['bytes=0-0', 'bytes=-1']);
        expect(prewarmTorrent({ url }, 'http://127.0.0.1:11470/', fetchImpl)).toBe(false);
    });
});

describe('PC Boost: Ajustes e add-ons enviados ao PC', () => {
    const { statusLine, modeLine } = require('../src/routes/MyStreamSettings/pcBoostStatus');
    const { streamAddonUrls } = require('../src/App/pcBoostAddons');
    const base = { mode: 'auto', server: null, name: null, linkedName: null, online: false, checking: false, library: 0, version: '', found: [] };

    test('sinal: fora da TV, conectado, procurando e desligado', () => {
        expect(statusLine(null).tone).toBe('none');
        const on = statusLine({ ...base, server: 'http://192.168.0.10:7000', name: 'MyStream PC (SALA)', online: true, library: 42 });
        expect(on.tone).toBe('on');
        expect(on.text).toContain('MyStream PC (SALA)');
        expect(on.text).toContain('42 vídeos');
        expect(statusLine({ ...base, checking: true }).tone).toBe('wait');
        expect(statusLine({ ...base, server: 'http://192.168.0.10:7000', name: 'PC' }).tone).toBe('off');
        expect(statusLine({ ...base }).tone).toBe('none');
    });

    test('sinal: PC sem parear pede o código; PC antigo pede atualização', () => {
        const found = { ...base, server: 'http://192.168.0.10:7000', name: 'PC' };
        const waiting = statusLine({ ...found, needsPairing: true });
        expect(waiting.tone).toBe('wait');
        expect(waiting.text).toMatch(/código/);
        expect(statusLine({ ...found, outdated: true }).text).toMatch(/Atualize/);
    });

    test('modo: automático, vinculado e endereço fixo', () => {
        expect(modeLine(base)).toMatch(/Automático/);
        expect(modeLine({ ...base, mode: 'linked', linkedName: 'PC' })).toBe('Vinculado a PC.');
        expect(modeLine({ ...base, mode: 'manual', server: 'http://10.0.0.2:7000' })).toBe('Endereço fixo: 10.0.0.2:7000.');
    });

    test('só add-ons de streams, sem o próprio PC Boost nem endereços locais', () => {
        const urls = streamAddonUrls([
            { transportUrl: 'https://torrentio.strem.fun/opts/manifest.json', manifest: { id: 'torrentio', resources: ['stream'] } },
            { transportUrl: 'https://subs.example/manifest.json', manifest: { id: 'subs', resources: ['subtitles'] } },
            { transportUrl: 'https://mico.example/manifest.json', manifest: { id: 'mico', resources: [{ name: 'stream', types: ['movie'] }] } },
            { transportUrl: 'http://127.0.0.1:11471/manifest.json', manifest: { id: 'community.mystream.boost', resources: ['stream'] } },
        ]);
        expect(urls).toEqual(['https://torrentio.strem.fun/opts/manifest.json', 'https://mico.example/manifest.json']);
    });

    test('fonte via PC de qualquer add-on brasileiro conta DUAL como dublado', () => {
        const PC = { manifest: { id: 'community.mystream.boost', name: 'MyStream PC' } };
        const p = parseStream({ title: 'Filme 1080p DUAL\n👤 9\n⚙️ mico-leao-dublado 🖥️ PC [pc-boost]', url: 'http://pc/boost/h/0' }, PC);
        expect(p.dubbed).toBe(true);
        const other = parseStream({ title: 'Movie 1080p DUAL\n👤 9\n⚙️ torrentio 🖥️ PC [pc-boost]', url: 'http://pc/boost/h/0' }, PC);
        expect(other.dubbed).toBe(false);
    });
});

describe('correções da corrida, do CORS e do .ts', () => {
    const { raceTorrents, keepOpen, resetRaces } = require('../src/services/AutoSource/raceSources');
    const { selectStreams } = require('../src/services/AutoSource');

    test('a corrida não fecha o torrent que já está tocando', async () => {
        resetRaces();
        const hash = (letter) => letter.toLowerCase().repeat(40);
        const item = (letter) => ({ stream: { infoHash: hash(letter), fileIdx: 0 }, parsed: { resolution: 1080, torrent: true }, score: 100 });
        const removed = [];
        const fetchImpl = async (url) => {
            const target = /([0-9a-f]{40})/.exec(url)[1];
            if (url.endsWith('/remove')) {
                removed.push(target);
                return { ok: true, json: async () => ({}) };
            }
            await new Promise((resolve) => setTimeout(resolve, target === hash('b') ? 1 : 30));
            return { ok: true, status: 206, json: async () => ({}), body: null };
        };
        keepOpen({ infoHash: hash('a') });
        await raceTorrents([item('a'), item('b')], 'http://s/', { fetchImpl });
        await new Promise((resolve) => setTimeout(resolve, 60));
        expect(removed).not.toContain(hash('a'));
        resetRaces();
    });

    test('.ts é formato de vídeo, não gravação de cinema', () => {
        expect(parseStream({ title: 'Filme 1080p DUBLADO', behaviorHints: { filename: 'Filme.1080p.ts' } }).cam).toBe(false);
        expect(parseStream({ title: 'Filme.2026.1080p.ts\n💾 2 GB' }).cam).toBe(false);
        expect(parseStream({ title: 'Filme 2026 HDTS DUBLADO' }).cam).toBe(true);
        expect(parseStream({ title: 'Filme.2026.TS.1080p.mkv' }).cam).toBe(true);
    });

    test('servidor sem CORS que responde não perde para um pior', async () => {
        const fetchImpl = async (url, init = {}) => {
            if (url.includes('semcors') && init.mode !== 'no-cors') throw new TypeError('CORS');
            return { ok: true, status: 206 };
        };
        const streams = [
            { title: 'Filme 480p DUBLADO', url: 'https://ok.example/a.mp4' },
            { title: 'Filme 1080p DUBLADO', url: 'https://semcors.example/b.mp4' },
        ];
        const [first] = await selectStreams([{ addon: { id: 'x', name: 'X' }, streams }], { audio: 'dub', device: TV_1080, fetchImpl });
        expect(first.stream.url).toContain('semcors');
    });
});

describe('vídeo que a TV não decodifica (tela preta com áudio)', () => {
    const NATIVE = { ...TV_1080, nativePlayer: true, hevc10: true, dolbyVision: false };
    const dub = (title) => parseStream({ title, url: 'https://x/y.mkv' });

    test('Dolby Vision só (perfil 5) numa TV sem DV fica de fora', () => {
        expect(scoreStream(dub('Resident Evil 2026 1080p WEB-DL DV DUBLADO x265'), { audio: 'dub', device: NATIVE })).toBe(-Infinity);
        expect(scoreStream(dub('Resident Evil 2026 1080p WEB-DL DV DUBLADO x265'), { audio: 'dub', device: { ...NATIVE, dolbyVision: true } })).not.toBe(-Infinity);
    });

    test('DV com HDR10 junto ainda toca, mas perde para o SDR', () => {
        const hybrid = scoreStream(dub('Filme 1080p WEB-DL DV HDR10 DUBLADO x265'), { audio: 'dub', device: NATIVE });
        const sdr = scoreStream(dub('Filme 1080p WEB-DL DUBLADO x265'), { audio: 'dub', device: NATIVE });
        expect(hybrid).not.toBe(-Infinity);
        expect(sdr).toBeGreaterThan(hybrid);
    });

    test('HEVC 10-bit num decodificador só 8-bit fica de fora', () => {
        const device = { ...NATIVE, hevc10: false };
        expect(scoreStream(dub('Filme 1080p 10bit DUBLADO x265'), { audio: 'dub', device })).toBe(-Infinity);
        expect(scoreStream(dub('Filme 1080p DUBLADO x265'), { audio: 'dub', device })).not.toBe(-Infinity);
    });
});

describe('Mi TV 720p: lançamento russo 4K escolhido como dublado', () => {
    const NATIVE = { ...TV_1080, nativePlayer: true, hevc10: true, dolbyVision: false };
    const torrentio = (title, label = '4k') => parseStream({ name: `Torrentio\n${label}`, title, infoHash: 'a'.repeat(40) }, { name: 'Torrentio' });

    test('"Dub" de lançamento russo não é dublado em português', () => {
        const russian = torrentio('Обитель зла / Resident Evil (2026) WEB-DL 2160p | SDR | Dub\nResident Evil (2026) WEB-DL SDR 2160p.mkv\n👤 40 💾 17.8 GB 🇷🇺 / 🇺🇦 / 🇬🇧');
        expect(russian.dubbed).toBe(false);
        expect(scoreStream(russian, { audio: 'dub', device: NATIVE })).toBe(-Infinity);
        // com indício de português, "Dub" continua valendo
        expect(torrentio('Resident Evil 2026 1080p Dub PT-BR').dubbed).toBe(true);
        expect(parseStream({ title: 'Resident Evil 2026 1080p Dub' }, { name: 'Brazuca Torrents' }).dubbed).toBe(true);
    });

    test('4K numa TV que não é 4K fica por último (abaixo até do 480p)', () => {
        const uhd = scoreStream(torrentio('Filme 2026 2160p DUBLADO x265\n👤 50'), { audio: 'dub', device: NATIVE });
        const sd = scoreStream(torrentio('Filme 2026 480p DUBLADO\n👤 50', '480p'), { audio: 'dub', device: NATIVE });
        expect(uhd).not.toBe(-Infinity);
        expect(sd).toBeGreaterThan(uhd);
        // TV 4K: o 4K não sofre o corte
        const tv4k = { ...NATIVE, maxResolution: 2160 };
        expect(scoreStream(torrentio('Filme 2026 2160p DUBLADO x265\n👤 50'), { audio: 'dub', device: tv4k })).toBeGreaterThan(uhd + 50);
    });
});

describe('Enxame pequeno: arquivo grande com poucos seeders perde pontos', () => {
    const torrentio = (title) => parseStream({ name: 'Torrentio\n1080p', title, infoHash: 'b'.repeat(40) }, { name: 'Torrentio' });
    const score = (title) => scoreStream(torrentio(title), { audio: 'dub', device: TV_1080 });

    test('6 GB com 14 seeders perde para 2 GB com os mesmos seeders', () => {
        const big = score('Clayface 2026 1080p WEB-DL DUAL PT-BR\n👤 14 💾 6.03 GB');
        const small = score('Clayface 2026 1080p WEB-DL DUAL PT-BR\n👤 14 💾 2 GB');
        expect(big).not.toBe(-Infinity);
        expect(small - big).toBeGreaterThan(5);
        expect(small - big).toBeLessThanOrEqual(20);
    });

    test('com 25+ seeders o tamanho não pesa', () => {
        expect(score('Filme 2026 1080p DUBLADO\n👤 40 💾 8 GB')).toBe(score('Filme 2026 1080p DUBLADO\n👤 40 💾 2 GB'));
    });
});
