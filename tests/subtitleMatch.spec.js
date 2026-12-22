// Copyright (C) 2026 MyStream contributors — GPL-2.0

const { matchSubtitles, rankSubtitles, videoRelease, subtitlesUrl, supportsSubtitles } = require('../src/routes/Player/subtitleMatch');

// Legendas PT-BR que o OpenSubtitles devolve para Brooklyn Nine-Nine T1E1, na ordem dele.
// As da HDTV entram ~1 s antes das da WEB-DL (medido nos arquivos).
const B99 = [
    { id: '5184132', lang: 'pob', m: 'i', url: 'https://subs.test/5184132', releaseFormat: 'HDTV', movieReleaseName: 'Brooklyn.Nine.Nine.S01E01.HDTV.x264-LOL', subtitleFileName: 'Brooklyn.Nine.Nine.S01E01.HDTV.x264-LOL.srt', fpsMilli: 25000 },
    { id: '5184225', lang: 'pob', m: 'i', url: 'https://subs.test/5184225', releaseFormat: 'WEB-DL', movieReleaseName: 'WEB-DL: 720p-NTb + 1080p-NTb', subtitleFileName: 'Brooklyn.Nine.Nine.S01E01.720p-1080p.WEB-DL.DD5.1.H.264-NTb.srt', fpsMilli: 23976 },
    { id: '5231956', lang: 'pob', m: 'i', url: 'https://subs.test/5231956', releaseFormat: 'WEB-DL', movieReleaseName: 'Brooklyn.Nine-Nine.S01E01.1080p.WEB-DL.DD5.1.H.264-HKD', subtitleFileName: 'Brooklyn.Nine-Nine.S01E01.1080p.WEB-DL.DD5.1.H.264-HKD.srt', fpsMilli: 23976 },
    { id: '5184223', lang: 'pob', m: 'i', url: 'https://subs.test/5184223', releaseFormat: 'HDTV', movieReleaseName: 'HDTV: AFG + EVO + FUM + mSD + LOL + DIMENSION', subtitleFileName: 'Brooklyn.Nine.Nine.S01E01.HDTV.x264-LOL.srt', fpsMilli: 23976 },
];
const ids = (list) => list.map((subtitle) => subtitle.id);
const torrentio = (release) => ({ infoHash: 'abc', fileIdx: 0, name: 'Torrentio\n1080p', title: `${release}\n👤 25 💾 1.2 GB ⚙️ ThePirateBay`, behaviorHints: { bingeGroup: 'x' } });

describe('legenda da mesma versão do vídeo', () => {
    test('WEB-DL do NTb: a legenda do NTb primeiro, depois outra WEB-DL, HDTV por último', () => {
        const video = videoRelease({ behaviorHints: { filename: 'Brooklyn.Nine-Nine.S01E01.1080p.WEB-DL.DD5.1.H.264-NTb.mkv' } });
        expect(ids(rankSubtitles(B99, video))).toEqual(['5184225', '5231956', '5184132', '5184223']);
    });

    test('HDTV do DIMENSION: a legenda que lista o DIMENSION primeiro', () => {
        const video = videoRelease(torrentio('Brooklyn.Nine-Nine.S01E01.720p.HDTV.X264-DIMENSION'));
        expect(ids(rankSubtitles(B99, video))).toEqual(['5184223', '5184132', '5184225', '5231956']);
    });

    test('Blu-ray sem legenda própria: WEB-DL antes de HDTV', () => {
        const video = videoRelease(torrentio('Brooklyn.Nine-Nine.S01E01.1080p.BluRay.x264-SHORTBREHD'));
        expect(ids(rankSubtitles(B99, video)).slice(0, 2)).toEqual(['5231956', '5184225']);
    });

    test('achada pelo hash do arquivo vem antes de tudo', () => {
        const hashed = { ...B99[0], id: 'hash', m: 'h' };
        const video = videoRelease({ behaviorHints: { filename: 'Brooklyn.Nine-Nine.S01E01.1080p.WEB-DL.DD5.1.H.264-NTb.mkv' } });
        expect(ids(rankSubtitles([...B99, hashed], video))[0]).toBe('hash');
    });

    test('sem saber a versão do vídeo, mantém a ordem do addon', () => {
        expect(ids(rankSubtitles(B99, videoRelease({ name: 'Brazuca', title: 'Brooklyn Nine-Nine' })))).toEqual(ids(B99));
        expect(ids(rankSubtitles(B99, videoRelease(null)))).toEqual(ids(B99));
    });

    test('lê a versão do nome do arquivo e do título da fonte', () => {
        expect(videoRelease({ behaviorHints: { filename: 'Show.S02E03.1080p.NF.WEB-DL.DDP5.1.x264-NTb[rarbg].mkv' } }))
            .toMatchObject({ group: 'ntb', source: 'web', service: 'nf', resolution: '1080p' });
        // "WEB-DL" no fim não é grupo; "Web" do título não é a família (o DVD é)
        expect(videoRelease({ title: 'Show S01E01 1080p WEB-DL' }).group).toBeNull();
        expect(videoRelease({ title: 'Charlottes.Web.2006.DVDRip.XviD-XYZ' })).toMatchObject({ source: 'dvd', group: 'xyz' });
        expect(videoRelease({ title: 'Brooklyn Nine-Nine S01E01 1080p WEB-DL DUAL 5.1' })).toMatchObject({ source: 'web', group: null });
    });
});

describe('pedido de legendas aos addons', () => {
    const opensubtitles = { transportUrl: 'https://opensubtitles.test/manifest.json', manifest: { id: 'os', resources: ['subtitles'], types: ['movie', 'series'], idPrefixes: ['tt'] } };
    const catalog = { transportUrl: 'https://catalog.test/manifest.json', manifest: { id: 'cat', resources: ['catalog', 'meta'], types: ['series'] } };

    test('só addons de legenda que atendem o tipo e o id', () => {
        expect(supportsSubtitles(opensubtitles, 'series', 'tt2467372:1:1')).toBe(true);
        expect(supportsSubtitles(opensubtitles, 'series', 'kitsu:1:1')).toBe(false);
        expect(supportsSubtitles(opensubtitles, 'channel', 'tt1')).toBe(false);
        expect(supportsSubtitles(catalog, 'series', 'tt1')).toBe(false);
        const scoped = { transportUrl: 'https://s.test/manifest.json', manifest: { resources: [{ name: 'subtitles', types: ['movie'], idPrefixes: ['tt'] }], types: ['series'] } };
        expect(supportsSubtitles(scoped, 'movie', 'tt1')).toBe(true);
        expect(supportsSubtitles(scoped, 'series', 'tt1')).toBe(false);
    });

    test('endereço com o nome, o hash e o tamanho do vídeo, como o Stremio pede', () => {
        const video = videoRelease({ behaviorHints: { filename: 'B99 S01E01.mkv', videoHash: 'ab12', videoSize: 1234 } });
        expect(subtitlesUrl(opensubtitles.transportUrl, 'series', 'tt2467372:1:1', video))
            .toBe('https://opensubtitles.test/subtitles/series/tt2467372:1:1/filename=B99%20S01E01.mkv&videoHash=ab12&videoSize=1234.json');
        expect(subtitlesUrl(opensubtitles.transportUrl, 'movie', 'tt1', videoRelease({}))).toBe('https://opensubtitles.test/subtitles/movie/tt1.json');
    });

    test('pede, deixa só as do Brasil e ordena pela versão', async () => {
        const requested = [];
        const fetchImpl = (url) => {
            requested.push(url);
            return Promise.resolve({ ok: true, json: () => Promise.resolve({ subtitles: [{ id: 'en', lang: 'eng', url: 'https://subs.test/en' }, { id: 'pt', lang: 'por', url: 'https://subs.test/pt' }, ...B99] }) });
        };
        const result = await matchSubtitles({
            addons: [catalog, opensubtitles],
            type: 'series',
            videoId: 'tt2467372:1:1',
            stream: { behaviorHints: { filename: 'Brooklyn.Nine-Nine.S01E01.1080p.WEB-DL.DD5.1.H.264-NTb.mkv' } },
            fetchImpl,
        });
        expect(requested).toHaveLength(1);
        expect(requested[0]).toContain('https://opensubtitles.test/subtitles/series/tt2467372:1:1/filename=');
        expect(ids(result)).toEqual(['5184225', '5231956', '5184132', '5184223']);
    });

    test('addon fora do ar, com erro ou lento: devolve vazio sem travar', async () => {
        jest.useFakeTimers();
        try {
            const base = { addons: [opensubtitles], type: 'series', videoId: 'tt1:1:1', stream: {} };
            await expect(matchSubtitles({ ...base, fetchImpl: () => Promise.reject(new Error('rede')) })).resolves.toEqual([]);
            await expect(matchSubtitles({ ...base, fetchImpl: () => Promise.resolve({ ok: false }) })).resolves.toEqual([]);
            const slow = matchSubtitles({ ...base, timeoutMs: 4000, fetchImpl: () => new Promise(() => {}) });
            jest.advanceTimersByTime(4000);
            await expect(slow).resolves.toEqual([]);
        } finally {
            jest.useRealTimers();
        }
    });
});

describe('lançamento só com legenda de Portugal (I Play Rocky, dez/2026)', () => {
    test('escolhe a de Portugal da mesma versão do vídeo', async () => {
        const release = (id, lang, name) => ({ id, lang, m: 'i', url: `https://subs.test/${id}`, movieReleaseName: name, subtitleFileName: `${name}.srt` });
        const subtitles = [
            release('en', 'eng', 'I.Play.Rocky.2026.1080p.AMZN.WEB-DL.DD_5.1.H.264-playWEB'),
            release('atmos', 'por', 'I.Play.Rocky.2026.1080p.AMZN.WEB-DL.DDP5.1.Atmos.H.264'),
            release('playweb', 'por', 'I.Play.Rocky.2026.1080p.AMZN.WEB-DL.DD_5.1.H.264-playWEB'),
        ];
        const list = await matchSubtitles({
            addons: [{ transportUrl: 'https://os.test/manifest.json', manifest: { resources: ['subtitles'], types: ['movie'], idPrefixes: ['tt'] } }],
            type: 'movie',
            videoId: 'tt11995650',
            stream: { title: 'I Play Rocky 2026 1080p AMZN WEB-DL DD 5 1 H 264-playWEB' },
            fetchImpl: async () => ({ ok: true, json: async () => ({ subtitles }), text: async () => '' }),
        });
        expect(ids(list)).toEqual(['playweb', 'atmos']);
    });
});
