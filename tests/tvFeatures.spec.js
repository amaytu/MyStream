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
    const { nativeStreamUrl, resumeTime } = require('../src/routes/Player/nativeStream');

    test('HTTP/debrid usa a própria URL', () => {
        expect(nativeStreamUrl({ url: 'https://cdn/x.mp4' }, 'http://127.0.0.1:11470/')).toBe('https://cdn/x.mp4');
    });

    test('torrent vai para o servidor local com trackers', () => {
        const url = nativeStreamUrl({ infoHash: 'ABC', fileIdx: 2, sources: ['tracker:udp://t.example:80/announce', 'dht:abc'] }, 'http://127.0.0.1:11470');
        expect(url).toBe('http://127.0.0.1:11470/abc/2?tr=udp%3A%2F%2Ft.example%3A80%2Fannounce');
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
