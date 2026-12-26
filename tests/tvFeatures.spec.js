// Copyright (C) 2026 MyStream contributors — GPL-2.0

const { holdSpeed, holdSeekOffset } = require('../src/routes/Player/holdSeek');
const { isWatchLater, isFinished, keepInContinueWatching } = require('../src/services/WatchLater');

const MIN = 60 * 1000;
const state = (overrides = {}) => ({ timeOffset: 0, timeWatched: 0, timesWatched: 0, flaggedWatched: 0, duration: 0, ...overrides });

describe('busca segurando ◀▶', () => {
    test('velocidade sobe de 1x a 5x pelo tempo segurando', () => {
        expect([0, 599, 600, 1200, 1800, 2400, 10000].map(holdSpeed)).toEqual([1, 1, 2, 3, 4, 5, 5]);
    });

    test('toque curto anda o passo fixo, nos dois sentidos', () => {
        expect(holdSeekOffset(1, 10000, 0, 0)).toBe(10000);
        expect(holdSeekOffset(-1, 10000, 0, 0)).toBe(-10000);
    });

    test('segurando, anda proporcional ao tempo e à marcha', () => {
        const at1x = holdSeekOffset(1, 10000, 300, 50);
        const at5x = holdSeekOffset(1, 10000, 3000, 50);
        expect(at5x).toBe(at1x * 5);
        expect(holdSeekOffset(-1, 10000, 3000, 50)).toBe(-at5x);
    });

    test('pausa longa entre repetições não vira salto gigante', () => {
        expect(holdSeekOffset(1, 10000, 3000, 5000)).toBe(holdSeekOffset(1, 10000, 3000, 250));
    });
});

describe('assistir mais tarde', () => {
    test('item salvo e não iniciado fica na lista', () => {
        expect(isWatchLater({ type: 'movie', removed: false, state: state() })).toBe(true);
    });

    test('sai da lista quando começa a ser assistido', () => {
        expect(isWatchLater({ type: 'movie', removed: false, state: state({ timeOffset: 1000, duration: 90 * MIN }) })).toBe(false);
        expect(isWatchLater({ type: 'series', removed: false, state: state({ timesWatched: 1 }) })).toBe(false);
    });

    test('removido não aparece', () => {
        expect(isWatchLater({ type: 'movie', removed: true, state: state() })).toBe(false);
    });
});

describe('terminou de assistir (créditos)', () => {
    const movie = (minutes, total = 120) => ({ type: 'movie', state: state({ duration: total * MIN, timeOffset: minutes * MIN }) });
    const episode = (minutes, total = 45) => ({ type: 'series', state: state({ duration: total * MIN, timeOffset: minutes * MIN }) });

    test('filme: termina com 92% ou faltando 7 min', () => {
        expect(isFinished(movie(110))).toBe(false); // 91,7% e faltam 10 min
        expect(isFinished(movie(111))).toBe(true); // 92,5%
        expect(isFinished(movie(80, 88))).toBe(false); // faltam 8 min, 90,9%
        expect(isFinished(movie(81, 88))).toBe(true); // faltam 7 min
    });

    test('episódio: termina com 95% ou faltando 2 min', () => {
        expect(isFinished(episode(42))).toBe(false); // 93%, faltam 3 min
        expect(isFinished(episode(43))).toBe(true); // faltam 2 min
    });

    test('sem duração conhecida nunca conta como terminado', () => {
        expect(isFinished({ type: 'movie', state: state({ timeOffset: 5 * MIN }) })).toBe(false);
    });

    test('continuar assistindo tira só filme terminado; série segue o core', () => {
        expect(keepInContinueWatching(movie(30))).toBe(true);
        expect(keepInContinueWatching(movie(115))).toBe(false);
        expect(keepInContinueWatching(episode(44))).toBe(true);
    });
});

describe('teclado da busca', () => {
    const { LETTERS, SYMBOLS, applyKey, filterSuggestions, MAX_LENGTH } = require('../src/routes/Search/TvKeyboard/keyboardText');

    test('teclado de letras e teclado 123 cabem em 4 linhas de 7', () => {
        expect(LETTERS).toHaveLength(26);
        expect(SYMBOLS.slice(0, 10).join('')).toBe('1234567890');
        expect(SYMBOLS.length).toBeLessThanOrEqual(28);
    });

    test('digita, apaga e limpa', () => {
        expect(['f', 'a', 'r'].reduce(applyKey, '')).toBe('far');
        expect(applyKey('far', 'backspace')).toBe('fa');
        expect(applyKey('far', 'clear')).toBe('');
    });

    test('espaço não duplica nem começa o texto', () => {
        expect(applyKey('', 'space')).toBe('');
        expect(applyKey('farol', 'space')).toBe('farol ');
        expect(applyKey('farol ', 'space')).toBe('farol ');
    });

    test('limita o tamanho', () => {
        expect(applyKey('a'.repeat(MAX_LENGTH), 'b')).toHaveLength(MAX_LENGTH);
    });

    test('sugestões pelo começo, sem acento e sem repetir', () => {
        const history = ['Faroeste', 'farol', 'Farol', 'Matrix', 'Faraó'];
        expect(filterSuggestions(history, 'far')).toEqual(['Faroeste', 'farol', 'Faraó']);
        expect(filterSuggestions(history, 'farao')).toEqual([]);
        expect(filterSuggestions(history, '')).toEqual([]);
    });
});

describe('navegação ▲▼ entre fileiras', () => {
    const { pickClosest } = require('../src/common/rowNavigation');
    const card = (left, width = 180, height = 270) => ({ left, width, height });

    test('escolhe o cartão mais alinhado na horizontal', () => {
        expect(pickClosest(card(400), [card(150), card(375), card(600)])).toBe(1);
    });

    test('ignora itens escondidos', () => {
        expect(pickClosest(card(400), [card(400, 0, 0), card(700)])).toBe(1);
    });

    test('empate: prefere o maior (cartão, não botão pequeno)', () => {
        expect(pickClosest(card(400), [{ left: 470, width: 40, height: 40 }, card(400)])).toBe(1);
    });

    test('fileira vazia', () => {
        expect(pickClosest(card(400), [])).toBe(-1);
    });
});

describe('selo dub/leg dos cartões', () => {
    const { requestBadge, supportsStreams, streamUrl, streamIdFor } = require('../src/services/AudioBadges/audioBadges');
    const torrentio = { transportUrl: 'https://torrentio.example/manifest.json', manifest: { name: 'T', types: ['movie', 'series'], resources: [{ name: 'stream', types: ['movie', 'series'], idPrefixes: ['tt'] }] } };
    const catalogOnly = { transportUrl: 'https://cat.example/manifest.json', manifest: { name: 'C', types: ['movie'], resources: ['catalog', 'meta'] } };

    test('usa só addons que servem streams para o tipo e o id', () => {
        expect(supportsStreams(torrentio.manifest, 'movie', 'tt123')).toBe(true);
        expect(supportsStreams(torrentio.manifest, 'movie', 'kitsu:1')).toBe(false);
        expect(supportsStreams(catalogOnly.manifest, 'movie', 'tt123')).toBe(false);
    });

    test('monta a URL e o id do 1º episódio da série', () => {
        expect(streamUrl(torrentio.transportUrl, 'series', 'tt1:1:1')).toBe('https://torrentio.example/stream/series/tt1%3A1%3A1.json');
        expect(streamIdFor('series', 'tt1')).toBe('tt1:1:1');
        expect(streamIdFor('movie', 'tt1')).toBe('tt1');
    });

    test('consulta os addons e devolve o selo (e reaproveita o resultado)', async () => {
        const fetchImpl = jest.fn(async () => ({ ok: true, json: async () => ({ streams: [{ title: 'Filme 1080p DUAL PT-BR', url: 'https://x/1.mp4' }] }) }));
        await expect(requestBadge([torrentio, catalogOnly], 'movie', 'tt999', fetchImpl)).resolves.toBe('dub/leg');
        await expect(requestBadge([torrentio, catalogOnly], 'movie', 'tt999', fetchImpl)).resolves.toBe('dub/leg');
        expect(fetchImpl).toHaveBeenCalledTimes(1);
    });

    test('addon fora do ar não quebra: sem selo', async () => {
        const fetchImpl = jest.fn(async () => { throw new Error('offline'); });
        await expect(requestBadge([torrentio], 'movie', 'tt404', fetchImpl)).resolves.toBeNull();
    });
});

describe('navegação ▲▼ em grade', () => {
    const { pickVertical } = require('../src/common/gridNavigation');
    const box = (left, top, width = 100, height = 150) => ({ left, top, width, height, bottom: top + height });
    // grade 3×3
    const grid = [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => box(col * 120, row * 200)));

    test('desce para a linha de baixo, mesma coluna (mesmo fora da tela)', () => {
        expect(pickVertical(grid[1], grid, 'down')).toBe(4);
        expect(pickVertical(grid[4], grid, 'down')).toBe(7);
    });

    test('sobe para a linha de cima, mesma coluna', () => {
        expect(pickVertical(grid[8], grid, 'up')).toBe(5);
    });

    test('sem linha acima/abaixo: -1', () => {
        expect(pickVertical(grid[0], grid, 'up')).toBe(-1);
        expect(pickVertical(grid[7], grid, 'down')).toBe(-1);
    });

    test('lista vertical (episódios)', () => {
        const list = [box(0, 0, 600, 80), box(0, 90, 600, 80), box(0, 180, 600, 80)];
        expect(pickVertical(list[0], list, 'down')).toBe(1);
        expect(pickVertical(list[2], list, 'up')).toBe(1);
    });
});

describe('player nativo', () => {
    const { nativeStreamUrl, nativeHeaders, unproxied, resumeTime } = require('../src/routes/Player/nativeStream');

    test('HTTP/debrid usa a própria URL', () => {
        expect(nativeStreamUrl({ url: 'https://cdn/x.mp4' }, 'http://127.0.0.1:11470/')).toBe('https://cdn/x.mp4');
    });

    test('torrent vai para o servidor local com trackers', () => {
        const url = nativeStreamUrl({ infoHash: 'ABC', fileIdx: 2, sources: ['tracker:udp://t.example:80/announce', 'dht:abc'] }, 'http://127.0.0.1:11470');
        expect(url).toBe('http://127.0.0.1:11470/abc/2?tr=udp%3A%2F%2Ft.example%3A80%2Fannounce');
    });

    test('link que pede cabeçalhos: o original com eles, não o proxy que o core monta', () => {
        // endereço que o core devolveu de verdade para uma fonte com proxyHeaders
        const stream = unproxied({
            name: 'Frost 1080p',
            url: 'http://127.0.0.1:11470/proxy/d=https%3A%2F%2Fsite.test&h=User-Agent%3AMozilla%2F5.0+(TV)&h=Referer%3Ahttps%3A%2F%2Fsite.test%2F/v.mp4?t=1',
            deepLinks: { externalPlayer: { streaming: 'http://127.0.0.1:11470/proxy/x' } },
        });
        const url = 'https://site.test/v.mp4?t=1';
        expect(nativeStreamUrl(stream, 'http://127.0.0.1:11470/')).toBe(url);
        expect(nativeHeaders([stream, { url: 'https://limpo.test/v.mp4' }], 'http://s/')).toEqual({ [url]: { 'User-Agent': 'Mozilla/5.0 (TV)', Referer: 'https://site.test/' } });
        const plain = { url: 'https://cdn/proxy/filme.mp4' };
        expect(unproxied(plain)).toBe(plain);
        expect(unproxied(null)).toBeNull();
    });

    test('sem fonte válida: null', () => {
        expect(nativeStreamUrl({ ytId: 'x' }, 'http://s/')).toBeNull();
    });

    test('continua do ponto salvo só se for o mesmo vídeo', () => {
        const player = { libraryItem: { state: { video_id: 'tt1', timeOffset: 90000 } }, selected: { streamRequest: { path: { id: 'tt1' } } } };
        expect(resumeTime(player)).toBe(90000);
        expect(resumeTime({ ...player, selected: { streamRequest: { path: { id: 'tt2' } } } })).toBe(0);
    });
});

describe('navegação ◀▶', () => {
    const { pickHorizontal } = require('../src/common/gridNavigation');
    const box = (left, top, width = 100, height = 150) => ({ left, top, width, height, bottom: top + height });
    const row = [box(0, 0), box(120, 0), box(240, 0), box(0, 200)];

    test('vizinho da mesma linha', () => {
        expect(pickHorizontal(row[1], row, 'right')).toBe(2);
        expect(pickHorizontal(row[1], row, 'left')).toBe(0);
    });

    test('não pula para outra linha', () => {
        expect(pickHorizontal(row[2], row, 'right')).toBe(-1);
        expect(pickHorizontal(row[3], row, 'right')).toBe(-1);
    });
});

describe('próximo episódio', () => {
    const { nextEpisode } = require('../src/routes/Player/nativeStream');
    const videos = [
        { id: 's:1:2', season: 1, episode: 2 },
        { id: 's:0:1', season: 0, episode: 1 },
        { id: 's:2:1', season: 2, episode: 1 },
        { id: 's:1:1', season: 1, episode: 1 },
    ];

    it('segue a ordem temporada/episódio e passa para a próxima temporada', () => {
        expect(nextEpisode(videos, 's:1:1').id).toBe('s:1:2');
        expect(nextEpisode(videos, 's:1:2').id).toBe('s:2:1');
    });

    it('não tem próximo no último episódio, em especiais soltos nem em filmes', () => {
        expect(nextEpisode(videos, 's:2:1')).toBeNull();
        // ainda não lançado: não oferece; no dia, passa a oferecer
        const airing = [{ id: 'x:1:1', season: 1, episode: 1 }, { id: 'x:1:2', season: 1, episode: 2, released: '2026-06-10T00:00:00Z' }];
        expect(nextEpisode(airing, 'x:1:1', Date.parse('2026-06-09T00:00:00Z'))).toBeNull();
        expect(nextEpisode(airing, 'x:1:1', Date.parse('2026-06-10T00:00:00Z')).id).toBe('x:1:2');
        expect(nextEpisode(videos, 's:0:1')).toBeNull();
        expect(nextEpisode([{ id: 'tt1' }], 'tt1')).toBeNull();
    });

    const { playerPath, episodePath, sameEpisode } = require('../src/routes/Player/nativeStream');

    it('abre o player do próximo direto, no formato do deepLinks.player do core', () => {
        expect(playerPath({
            encodedStream: 'eJx+a/b=',
            streamTransportUrl: 'https://addon.test/manifest.json',
            metaTransportUrl: 'https://meta.test/manifest.json',
            type: 'series',
            id: 'tt1',
            videoId: 'tt1:1:2',
        })).toBe('/player/eJx%2Ba%2Fb%3D/https%3A%2F%2Faddon.test%2Fmanifest.json/https%3A%2F%2Fmeta.test%2Fmanifest.json/series/tt1/tt1%3A1%3A2');
    });

    it('sem o addon da fonte não monta a rota (o core não salvaria o progresso)', () => {
        expect(playerPath({ encodedStream: 'x', streamTransportUrl: null, metaTransportUrl: 'm', type: 'series', id: 'tt1', videoId: 'tt1:1:2' })).toBeNull();
        expect(playerPath({ encodedStream: '', streamTransportUrl: 's', metaTransportUrl: 'm', type: 'series', id: 'tt1', videoId: 'tt1:1:2' })).toBeNull();
    });

    it('tela do episódio', () => {
        expect(episodePath({ type: 'series', id: 'tt1', videoId: 'tt1:1:3' })).toBe('/detail/series/tt1/tt1%3A1%3A3');
    });

    it('o tempo de um episódio não vai para outro', () => {
        expect(sameEpisode({ episode: 'T1EP2' }, 'T1EP2')).toBe(true);
        expect(sameEpisode({ episode: 'T1EP3' }, 'T1EP2')).toBe(false);
        // app antigo (sem etiqueta) e filmes (etiqueta vazia)
        expect(sameEpisode({ timeMs: 1 }, 'T1EP2')).toBe(true);
        expect(sameEpisode({ episode: '' }, '')).toBe(true);
    });
});

describe('aquecer o torrent antes do Play', () => {
    const { prewarmTorrent, resetPrewarm } = require('../src/services/AutoSource/prewarm');
    const stream = { infoHash: 'ABC', fileIdx: 2, sources: ['tracker:udp://t/announce', 'dht:abc'] };

    beforeEach(() => resetPrewarm());

    it('cria o torrent no servidor local e pede o começo do arquivo', async () => {
        const calls = [];
        const fetchImpl = (url, options) => {
            calls.push({ url, options });
            return Promise.resolve({ ok: true });
        };
        expect(prewarmTorrent(stream, 'http://127.0.0.1:11470/', fetchImpl, 0)).toBe(true);
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(calls[0].url).toBe('http://127.0.0.1:11470/abc/create');
        expect(JSON.parse(calls[0].options.body).peerSearch.sources).toEqual(stream.sources);
        expect(calls[1].url).toBe('http://127.0.0.1:11470/abc/2');
        expect(calls[1].options.headers.Range).toBe('bytes=0-0');
        expect(calls[2].options.headers.Range).toBe('bytes=-1');
    });

    it('não repete o mesmo torrent enquanto ele ainda está aquecido', () => {
        const fetchImpl = () => Promise.resolve({ ok: true });
        expect(prewarmTorrent(stream, 'http://s/', fetchImpl, 0)).toBe(true);
        expect(prewarmTorrent(stream, 'http://s/', fetchImpl, 60 * 1000)).toBe(false);
        expect(prewarmTorrent(stream, 'http://s/', fetchImpl, 5 * 60 * 1000)).toBe(true);
        expect(prewarmTorrent({ url: 'https://cdn/x.mp4' }, 'http://s/', fetchImpl, 0)).toBe(false);
    });
});

describe('fileira infinita do Início', () => {
    const { rotate, slideStep } = require('../src/components/MetaRow/infiniteRow');
    const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

    it('depois do último cartão volta o primeiro, nos dois sentidos', () => {
        expect(rotate(items, 1)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 1]);
        expect(rotate(items, 9)).toEqual([10, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
        expect(rotate(items, -1)).toEqual([10, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
        expect(rotate(items, 10)).toBe(items);
        expect(rotate([], 3)).toEqual([]);
    });

    it('desliza a distância entre dois cartões', () => {
        expect(slideStep([{ left: 64, width: 150 }, { left: 230, width: 150 }])).toBe(166);
        expect(slideStep([{ left: 0, width: 150 }])).toBe(150);
        expect(slideStep([])).toBe(0);
    });
});

describe('etiqueta do episódio no player', () => {
    const { episodeTag, videoFromHref } = require('../src/routes/Player/nativeStream');

    it('mostra temporada e episódio no formato T1EP2', () => {
        expect(episodeTag({ season: 1, episode: 2 })).toBe('T1EP2');
        expect(episodeTag({ season: 0, episode: 3 })).toBe('Especial EP3');
        expect(episodeTag({ id: 'tt1' })).toBe('');
        expect(episodeTag(null)).toBe('');
    });

    it('acha o episódio pelo link da tela dele', () => {
        const videos = [{ id: 'tt1:2:3' }, { id: 'tt1:2:4' }];
        expect(videoFromHref(videos, '#/detail/series/tt1/tt1%3A2%3A4').id).toBe('tt1:2:4');
        expect(videoFromHref(videos, '#/detail/series/tt1?season=2')).toBeNull();
    });

    const { episodeTitle } = require('../src/routes/Player/nativeStream');

    it('nome do episódio ao lado da etiqueta, quando o addon tem um de verdade', () => {
        expect(episodeTitle({ season: 1, episode: 1, title: '  Piloto ' })).toBe('Piloto');
        expect(episodeTitle({ season: 1, episode: 1, name: 'O começo' })).toBe('O começo');
        expect(episodeTitle({ season: 1, episode: 1, title: 'Episode 1: The Beginning' })).toBe('Episode 1: The Beginning');
    });

    it('sem nome de verdade fica só a etiqueta', () => {
        ['Episode 1', 'Episódio 12', 'Ep. 3', 'E03', '7', 'T1EP1', '', null].forEach((title) => {
            expect(episodeTitle({ season: 1, episode: 1, title })).toBe('');
        });
        expect(episodeTitle({ id: 'tt1', title: 'Filme' })).toBe('');
        expect(episodeTitle(null)).toBe('');
    });
});

describe('◀▶ sem item na mesma altura', () => {
    const { pickHorizontal, pickHorizontalLoose } = require('../src/common/gridNavigation');
    const rect = (left, top, width = 100, height = 40) => ({ left, top, width, height, bottom: top + height });

    it('na mesma faixa não há vizinho: a regra estrita não pula', () => {
        expect(pickHorizontal(rect(600, 100), [rect(20, 400), rect(250, 420)], 'left')).toBe(-1);
    });

    it('saindo de coluna, vai para o mais próximo daquele lado (lista -> botões)', () => {
        expect(pickHorizontalLoose(rect(600, 100), [rect(20, 400), rect(250, 420), rect(700, 100, 100, 0)], 'left')).toBe(1);
        expect(pickHorizontalLoose(rect(20, 100), [rect(600, 100, 100, 0)], 'left')).toBe(-1);
    });
});

describe('faixa de áudio: dublado em português, legendado no original', () => {
    const { audioLanguagesFor, languageForCountry } = require('../src/routes/Player/audioLanguage');

    it('dublado sempre português', () => {
        expect(audioLanguagesFor({ audio: 'dub', id: 'kitsu:3936', type: 'series' })).toEqual(['pt-BR', 'pt']);
        expect(audioLanguagesFor({ audio: 'dub', id: 'tt0816692', type: 'movie', country: 'USA' })).toEqual(['pt-BR', 'pt']);
    });

    it('legendado: anime em japonês, os outros na língua do país de origem', () => {
        expect(audioLanguagesFor({ audio: 'sub', id: 'kitsu:3936', type: 'series' })).toEqual(['ja']);
        expect(audioLanguagesFor({ audio: 'sub', id: 'tt0816692', type: 'movie', country: 'USA, UK' })).toEqual(['en']);
        expect(audioLanguagesFor({ audio: 'sub', id: 'tt6751668', type: 'movie', country: 'South Korea' })).toEqual(['ko', 'en']);
        expect(audioLanguagesFor({ audio: 'sub', id: 'tt1', type: 'movie', country: 'Brazil' })).toEqual(['pt-BR', 'pt']);
        expect(audioLanguagesFor({ audio: 'sub', id: 'tt1', type: 'movie', country: null })).toEqual(['en']);
    });

    it('lê o 1º país da lista', () => {
        expect(languageForCountry('France, Belgium')).toBe('fr');
        expect(languageForCountry('Atlantis')).toBeNull();
    });
});

describe('legendas do player nativo', () => {
    const { brazilianSubtitles } = require('../src/routes/Player/nativeStream');

    it('fica só com as do Brasil (sem as de Portugal)', () => {
        const list = brazilianSubtitles([[
            { url: 'u1', lang: 'por' },
            { url: 'u2', lang: 'pob' },
            { url: 'u3', lang: 'pt' },
            { url: 'u4', lang: 'pt-BR' },
            { url: 'u5', lang: 'eng' },
            { url: 'u2', lang: 'pob' },
        ]]);
        expect(list.map((subtitle) => subtitle.url)).toEqual(['u2', 'u4']);
    });

    it('só há de Portugal: fica sem nenhuma', () => {
        const por = [{ url: 'u1', lang: 'por' }, { url: 'u2', lang: 'eng' }, { url: 'u3', lang: 'pt-PT' }];
        expect(brazilianSubtitles([por])).toEqual([]);
        expect(brazilianSubtitles([por, [{ url: 'u4', lang: 'Portuguese (Brazil)' }]]).map(({ url }) => url)).toEqual(['u4']);
        expect(brazilianSubtitles([[{ url: 'u2', lang: 'eng' }, null]])).toEqual([]);
    });

    it('leva o acerto pela régua junto (e só ele)', () => {
        const list = brazilianSubtitles([[
            { url: 'u1', lang: 'pob', shift: [[1000, 1500]], releaseFormat: 'HDTV' },
            { url: 'u2', lang: 'pob', shift: [] },
        ]]);
        expect(list).toEqual([{ url: 'u1', lang: 'pob', shift: [[1000, 1500]] }, { url: 'u2', lang: 'pob' }]);
    });
});

describe('selo dub/leg com addon fora do ar', () => {
    const { computeBadgeReport } = require('../src/services/AudioBadges/compute');

    test('avisa que está incompleto (não é guardado por dias)', async () => {
        const ok = async () => ({ ok: true, status: 200, json: async () => ({ streams: [] }) });
        const down = async () => ({ ok: false, status: 503 });
        const sources = [{ url: 'https://a/stream/movie/tt1.json', manifest: { id: 'a', name: 'a' } }];
        expect((await computeBadgeReport(sources, ok)).failed).toBe(false);
        expect((await computeBadgeReport(sources, down)).failed).toBe(true);
    });
});

describe('addons padrão: endereço novo na versão nova', () => {
    const { toReplace } = require('../src/App/defaultAddonRules');
    const old = { transportUrl: 'https://velho/manifest.json', manifest: { id: 'x' } };
    const defaults = new Set(['https://novo/manifest.json']);

    test('troca o que o app instalou; não mexe no que é da pessoa', () => {
        expect(toReplace('x', [], defaults, () => true)).toEqual([]); // não instalado: instala
        expect(toReplace('x', [old], defaults, () => true)).toEqual([old]);
        expect(toReplace('x', [old], defaults, () => false)).toBeNull();
        expect(toReplace('x', [old], new Set([old.transportUrl]), () => true)).toBeNull();
        expect(toReplace('x', [{ ...old, flags: { protected: true } }], defaults, () => true)).toBeNull();
    });
});

describe('Continuar assistindo: cena do episódio', () => {
    const episodeStill = require('../src/components/ContinueWatchingItem/stillFor');

    test('série com id do IMDb tem cena; filme e anime do Kitsu não', () => {
        expect(episodeStill({ metaDetailsStreams: '#/detail/series/tt123/tt123%3A2%3A4' }))
            .toEqual({ label: 'T2EP4', src: 'https://episodes.metahub.space/tt123/2/4/w780.jpg' });
        expect(episodeStill({ metaDetailsStreams: '#/detail/movie/tt123/tt123' })).toBeNull();
        expect(episodeStill({ metaDetailsStreams: '#/detail/anime/kitsu%3A1/kitsu%3A1%3A5' })).toBeNull();
        expect(episodeStill(undefined)).toBeNull();
    });
});
