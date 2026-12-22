// Copyright (C) 2026 MyStream contributors — GPL-2.0

const { searchAccountSubtitles, hasAccounts, toSubtitles } = require('../src/routes/Player/accountSubtitles');
const { matchSubtitles } = require('../src/routes/Player/subtitleMatch');
const { portugueseSubtitles } = require('../src/routes/Player/nativeStream');
const { SITES, siteLine } = require('../src/routes/MyStreamSettings/subtitleAccountsText');

const account = (id, release, hi = false) => ({ url: `mystream-sub://subsource/${id}`, release, hi });
const fakeWindow = (answer) => {
    const target = new EventTarget();
    target.MyStreamTV = {
        searchAccountSubtitles: (requestId, videoId) => {
            target.asked = videoId;
            setTimeout(() => {
                const send = (detail) => target.dispatchEvent(Object.assign(new Event('mystream-account-subtitles'), { detail }));
                send({ requestId: requestId + 100, subtitles: [account(9, 'de outro pedido')] });
                send({ requestId, subtitles: answer });
            }, 0);
        },
    };
    return target;
};

describe('legendas das contas (Legendas.net e SubSource)', () => {
    test('pede ao app nativo e espera a resposta deste pedido', async () => {
        const target = fakeWindow([account(1, 'A-SURDOS', true), account(2, 'B')]);
        const list = await searchAccountSubtitles('tt1:1:2', target);
        expect(target.asked).toBe('tt1:1:2');
        expect(list.map(({ movieReleaseName }) => movieReleaseName)).toEqual(['B', 'A-SURDOS']);
        expect(list[0]).toMatchObject({ lang: 'pob', url: 'mystream-sub://subsource/2' });
    });

    test('sem app da TV, ou título sem id do IMDb: nada', async () => {
        await expect(searchAccountSubtitles('tt1', {})).resolves.toEqual([]);
        await expect(searchAccountSubtitles('kitsu:1:1', fakeWindow([account(1, 'x')]))).resolves.toEqual([]);
        expect(toSubtitles([{ url: 'https://outro.site/x' }, null])).toEqual([]);
    });

    test('conta ligada: só "on" e sem limite estourado', () => {
        const target = (status) => ({ MyStreamTV: { subtitleAccounts: () => JSON.stringify(status) } });
        expect(hasAccounts(target({ legendas: { state: 'on' }, subsource: { state: 'off' } }))).toBe(true);
        expect(hasAccounts(target({ legendas: { state: 'on', limited: true }, subsource: { state: 'error' } }))).toBe(false);
        expect(hasAccounts({})).toBe(false);
    });

    test('linha dos Ajustes', () => {
        const [legendas, subsource] = SITES;
        expect(siteLine(legendas, undefined)).toContain('legendas.net');
        expect(siteLine(legendas, { state: 'on', account: 'a@b.c' })).toContain('a@b.c');
        expect(siteLine(legendas, { state: 'on', limited: true })).toContain('limite');
        expect(siteLine(subsource, { state: 'error', error: 'Chave recusada.' })).toBe('Chave recusada.');
    });
});

describe('contas junto com os addons de legenda', () => {
    const addons = [{ transportUrl: 'https://os.test/manifest.json', manifest: { resources: ['subtitles'], types: ['movie'], idPrefixes: ['tt'] } }];
    const release = (id, lang, name) => ({ id, lang, url: `https://subs.test/${id}`, movieReleaseName: name });
    const run = (subtitles, accounts) => {
        const requested = [];
        return matchSubtitles({
            addons,
            type: 'movie',
            videoId: 'tt11995650',
            stream: { title: 'I Play Rocky 2026 1080p WEBRip 10Bit DDP5.1 x265-NeoNoir' },
            fetchImpl: async (url) => {
                requested.push(url);
                return { ok: true, json: async () => ({ subtitles }), text: async () => '' };
            },
            searchAccounts: async () => toSubtitles(accounts),
        }).then((list) => ({ list, urls: list.map(({ url }) => url), requested }));
    };
    const neonoir = account(1, 'I.Play.Rocky.2026.1080p.WEBRip.10bit.DDP5.1.X265-NeoNoir');

    test('só há de Portugal nos addons: a do Brasil vai antes, e a de Portugal fica de reserva', async () => {
        const { list, urls } = await run([release('pt', 'por', 'I.Play.Rocky.2026.1080p.AMZN.WEB-DL-playWEB')], [neonoir]);
        expect(urls).toEqual([neonoir.url, 'https://subs.test/pt']);
        // limite do dia estourado na hora de baixar: o player ainda tem a de Portugal
        expect(portugueseSubtitles([list]).map(({ url }) => url)).toEqual(urls);
    });

    test('mesma versão do vídeo ganha; empate fica com o addon, que não gasta o limite', async () => {
        const other = release('br', 'pob', 'I.Play.Rocky.2026.HDTV');
        expect((await run([other], [neonoir])).urls).toEqual([neonoir.url, 'https://subs.test/br']);
        const same = release('br', 'pob', neonoir.release);
        expect((await run([same], [neonoir])).urls).toEqual(['https://subs.test/br', neonoir.url]);
    });

    test('nunca baixa uma de conta para medir, e manda no máximo 4', async () => {
        const many = Array.from({ length: 9 }, (_, index) => account(index + 1, 'I.Play.Rocky.2026.1080p.WEB-DL'));
        const { list, requested } = await run([release('br', 'pob', 'I.Play.Rocky.2026.HDTV'), release('en', 'eng', neonoir.release)], many);
        expect(list).toHaveLength(5);
        expect(requested.some((url) => url.startsWith('mystream-sub'))).toBe(false);
    });
});
