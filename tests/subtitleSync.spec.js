// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Acerto da legenda pela régua. Só tempos inventados (nenhum texto de legenda): uma "régua" com
// falas em instantes aleatórios e "traduções" dela com parte das falas, marcação um pouco
// diferente, falas a mais e o tempo levado para outra versão do vídeo.

const { parseCueStarts, alignCues, sameTiming, shiftAt, applyShift } = require('../src/routes/Player/subtitleSync');
const { alignRanked, referencesFor, matchSubtitles, videoRelease } = require('../src/routes/Player/subtitleMatch');

const random = (seed) => () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
};

// ~480 falas em ~23 min
const timeline = (seed, count = 480) => {
    const next = random(seed);
    const times = [];
    let time = 2000;
    for (let index = 0; index < count; index++) {
        time += 700 + Math.round(next() * 4300);
        times.push(time);
    }
    return times;
};

// 60% das falas da régua (±60 ms de marcação), 15% de falas a mais, no tempo de outra versão
const translate = (truth, seed, toCandidate) => {
    const next = random(seed);
    const kept = [];
    truth.forEach((time) => {
        if (next() < 0.6) kept.push([time, Math.round(toCandidate(time + Math.round((next() - 0.5) * 120)))]);
    });
    const last = truth[truth.length - 1];
    const extra = Array.from({ length: Math.round(truth.length * 0.15) }, () => Math.round(toCandidate(next() * last)));
    return { kept, times: kept.map(([, time]) => time).concat(extra).sort((a, b) => a - b) };
};

// proporção das falas traduzidas que, acertadas, caem a até 150 ms do instante certo
const accuracy = (result, kept) => kept
    .filter(([truth, time]) => Math.abs(time + shiftAt(result.shift, time) - truth) <= 150).length / kept.length;

const TRUTH = timeline(1);

describe('instantes das falas', () => {
    test('SRT, WebVTT (hora opcional) e SSA/ASS', () => {
        const srt = '1\n00:00:01,500 --> 00:00:03,000\n-\n\n2\n01:02:03,04 --> 01:02:05,000\n-\n';
        expect(parseCueStarts(srt)).toEqual([1500, 3723040]);
        const vtt = 'WEBVTT\n\n00:01.250 --> 00:02.000\n-\n\n00:01:02.500 --> 00:01:03.000\n-\n';
        expect(parseCueStarts(vtt)).toEqual([1250, 62500]);
        const ass = '[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:01.50,0:00:03.00,Default,-\nDialogue: 0,1:00:00.05,1:00:01.00,Default,-\n';
        expect(parseCueStarts(ass)).toEqual([1500, 3600050]);
    });

    test('falas empilhadas no mesmo instante contam uma vez; texto sem tempos dá lista vazia', () => {
        const srt = '1\n00:00:05,000 --> 00:00:06,000\n-\n\n2\n00:00:05,020 --> 00:00:06,000\n-\n\n3\n00:00:01,000 --> 00:00:02,000\n-\n';
        expect(parseCueStarts(srt)).toEqual([1000, 5000]);
        expect(parseCueStarts('<html>erro</html>')).toEqual([]);
        expect(parseCueStarts(null)).toEqual([]);
    });
});

describe('mapa de acerto', () => {
    test('interpola entre as marcas e fica no valor da ponta fora delas', () => {
        const shift = [[10000, 1000], [20000, 2000]];
        expect(shiftAt(shift, 0)).toBe(1000);
        expect(shiftAt(shift, 15000)).toBe(1500);
        expect(shiftAt(shift, 30000)).toBe(2000);
        expect(shiftAt([], 5000)).toBe(0);
        expect(applyShift([[0, -500]], [1000, 2000])).toEqual([500, 1500]);
    });
});

describe('legenda contra a régua', () => {
    test('adiantada 1,5 s o episódio inteiro: atrasa 1,5 s', () => {
        const { kept, times } = translate(TRUTH, 2, (time) => time - 1500);
        const result = alignCues(TRUTH, times);
        expect(result.confident).toBe(true);
        expect(result.shift.every(([, delta]) => Math.abs(delta - 1500) <= 60)).toBe(true);
        expect(accuracy(result, kept)).toBeGreaterThan(0.95);
    });

    test('atrasada 2 s: adianta 2 s', () => {
        const { kept, times } = translate(TRUTH, 3, (time) => time + 2000);
        const result = alignCues(TRUTH, times);
        expect(result.confident).toBe(true);
        expect(accuracy(result, kept)).toBeGreaterThan(0.95);
    });

    test('degraus nos intervalos comerciais (cada versão tem pausas de duração diferente)', () => {
        const offset = (time) => (time < 400000 ? 1000 : time < 800000 ? 1800 : 2600);
        const { kept, times } = translate(TRUTH, 4, (time) => time - offset(time));
        const result = alignCues(TRUTH, times);
        expect(result.confident).toBe(true);
        expect(result.shift.length).toBeGreaterThan(2);
        expect(accuracy(result, kept)).toBeGreaterThan(0.9);
    });

    test('escorrega aos poucos ao longo do episódio', () => {
        const { kept, times } = translate(TRUTH, 5, (time) => (time - 800) / 1.0015);
        const result = alignCues(TRUTH, times);
        expect(result.confident).toBe(true);
        expect(accuracy(result, kept)).toBeGreaterThan(0.9);
    });

    test('feita para 25 quadros por segundo num vídeo de 23,976', () => {
        const { kept, times } = translate(TRUTH, 6, (time) => time * 23.976 / 25);
        const result = alignCues(TRUTH, times);
        expect(result.confident).toBe(true);
        expect(accuracy(result, kept)).toBeGreaterThan(0.9);
    });

    describe('filme de ~2 h (falas mais espaçadas)', () => {
        // ~1100 falas em ~110 min
        const FILM = (() => {
            const next = random(41);
            const times = [];
            let time = 60000;
            for (let index = 0; index < 1100; index++) {
                time += 1500 + Math.round(next() * 9000);
                times.push(time);
            }
            return times;
        })();

        test('degraus que se acumulam (1 s → 2,5 s → 4 s): o fim do filme também acerta', () => {
            const offset = (time) => (time < 2400000 ? 1000 : time < 4800000 ? 2500 : 4000);
            const { kept, times } = translate(FILM, 42, (time) => time - offset(time));
            const result = alignCues(FILM, times);
            expect(result.confident).toBe(true);
            expect(accuracy(result, kept)).toBeGreaterThan(0.95);
        });

        test('degrau grande numa troca de rolo (6 s)', () => {
            const { kept, times } = translate(FILM, 43, (time) => time - (time < 3600000 ? 1000 : 7000));
            const result = alignCues(FILM, times);
            expect(result.confident).toBe(true);
            expect(accuracy(result, kept)).toBeGreaterThan(0.95);
        });

        test('25 quadros por segundo com degrau: a velocidade não vira escada', () => {
            const { kept, times } = translate(FILM, 44, (time) => (time - (time < 3000000 ? 0 : 2000)) * 23.976 / 25);
            const result = alignCues(FILM, times);
            expect(result.confident).toBe(true);
            expect(accuracy(result, kept)).toBeGreaterThan(0.95);
        });

        test('vinhetas de outra edição: 40 s adiantada, em 25 quadros por segundo', () => {
            const { kept, times } = translate(FILM, 45, (time) => time * 23.976 / 25 - 40000);
            const result = alignCues(FILM, times);
            expect(result.confident).toBe(true);
            expect(accuracy(result, kept)).toBeGreaterThan(0.95);
        });

        test('o mapa cabe no limite do player (400 marcas)', () => {
            const { times } = translate(FILM, 46, (time) => time / 1.0018 - 2000);
            const result = alignCues(FILM, times);
            expect(result.confident).toBe(true);
            expect(result.shift.length).toBeLessThanOrEqual(400);
        });

        test('legenda de outro filme não casa', () => {
            for (const seed of [47, 48, 49]) {
                const next = random(seed);
                const other = [];
                let time = 30000;
                for (let index = 0; index < 900; index++) {
                    time += 1500 + Math.round(next() * 8000);
                    other.push(time);
                }
                expect(alignCues(FILM, other).confident).toBe(false);
            }
        });
    });

    test('legenda de outro episódio não casa', () => {
        for (const seed of [11, 12, 13]) {
            const result = alignCues(TRUTH, timeline(seed, 420));
            expect(result.confident).toBe(false);
        }
    });

    test('poucas falas: não arrisca', () => {
        expect(alignCues(TRUTH, TRUTH.slice(0, 10)).confident).toBe(false);
        expect(alignCues([], TRUTH).confident).toBe(false);
    });

    test('duas réguas da mesma versão concordam; de versões diferentes, não', () => {
        const other = translate(TRUTH, 7, (time) => time + 100).times;
        const shifted = translate(TRUTH, 8, (time) => time - 1500).times;
        expect(sameTiming(TRUTH, other, 500)).toBe(true);
        expect(sameTiming(TRUTH, shifted, 500)).toBe(false);
    });
});

// ---------------------------------------------------------------- escolha da régua e da legenda

const BLURAY = videoRelease({ behaviorHints: { filename: 'Show (2013) - S02E17 - Title (1080p BluRay x265 Silence).mkv' } });
const sub = (url, lang, releaseFormat, movieReleaseName) => ({ id: url, url, lang, m: 'i', releaseFormat, movieReleaseName, subtitleFileName: `${movieReleaseName}.srt` });

const ENG_BLURAY = sub('eng-bd', 'eng', 'BluRay', 'Show.S02E17.1080p.BluRay.x264-BTN');
const NLD_BLURAY = sub('nld-bd', 'nld', 'BluRay', 'Show.S02E17.1080p.Bluray.x265-HiQVE');
const ENG_WEB = sub('eng-web', 'eng', 'WEB-DL', 'Show.S02E17.1080p.WEB-DL.DD5.1.H.264-NTb');
const POB_HDTV = sub('pob-hdtv', 'pob', 'HDTV', 'Show.S02E17.720p.HDTV.x264-DIMENSION');
const POB_PLAIN = sub('pob-plain', 'pob', undefined, 'Show 2x17');
const POB_OTHER = sub('pob-e18', 'pob', 'HDTV', 'Show S02E18 HDTV.XviD-FUM');

describe('régua e legenda escolhidas', () => {
    const cues = new Map([
        ['eng-bd', TRUTH],
        ['nld-bd', translate(TRUTH, 21, (time) => time + 150).times],
        ['eng-web', translate(TRUTH, 22, (time) => time - 1200).times],
        ['pob-hdtv', translate(TRUTH, 23, (time) => time - 1560).times],
        ['pob-plain', translate(TRUTH, 24, (time) => time - (time < 600000 ? 1000 : 2500)).times],
        ['pob-e18', timeline(25, 300)],
    ]);
    const ranked = [POB_PLAIN, POB_HDTV, POB_OTHER];

    test('régua: só da mesma família do vídeo, a original (inglês) primeiro', () => {
        const references = referencesFor([POB_HDTV, NLD_BLURAY, ENG_WEB, ENG_BLURAY], BLURAY);
        expect(references.map(({ subtitle }) => subtitle.url)).toEqual(['eng-bd', 'nld-bd']);
        // HDTV de outro grupo não é régua de HDTV (cada grupo corta a captura num ponto)
        const hdtv = videoRelease({ behaviorHints: { filename: 'Show.S02E17.720p.HDTV.x264-LOL.mkv' } });
        expect(referencesFor([POB_HDTV], hdtv)).toEqual([]);
    });

    test('acerta as do Brasil pela régua confirmada e tira a de outro episódio', () => {
        const references = referencesFor([ENG_BLURAY, NLD_BLURAY, ENG_WEB], BLURAY);
        const result = alignRanked(ranked, references, cues, BLURAY);
        expect(result.map(({ url }) => url).sort()).toEqual(['pob-hdtv', 'pob-plain']);
        const hdtv = result.find(({ url }) => url === 'pob-hdtv');
        expect(hdtv.shift.every(([, delta]) => Math.abs(delta - 1560) <= 80)).toBe(true);
        const plain = result.find(({ url }) => url === 'pob-plain');
        expect(Math.abs(shiftAt(plain.shift, 100000) - 1000)).toBeLessThanOrEqual(80);
        expect(Math.abs(shiftAt(plain.shift, 1000000) - 2500)).toBeLessThanOrEqual(80);
    });

    test('Blu-ray sozinha serve de régua; WEB sozinha, não (pode estar com o nome errado)', () => {
        expect(alignRanked(ranked, referencesFor([ENG_BLURAY], BLURAY), cues, BLURAY)[0].shift).toBeDefined();
        const web = videoRelease({ behaviorHints: { filename: 'Show.S02E17.1080p.WEB-DL.H.264-XYZ.mkv' } });
        expect(alignRanked(ranked, referencesFor([ENG_WEB], web), cues, web)).toBe(ranked);
    });

    test('réguas que discordam entre si: fica como estava', () => {
        const disagree = new Map(cues);
        disagree.set('nld-bd', translate(TRUTH, 26, (time) => time - 1800).times);
        const references = referencesFor([ENG_BLURAY, NLD_BLURAY], BLURAY);
        expect(alignRanked(ranked, references, disagree, BLURAY)).toBe(ranked);
    });

    test('nenhuma legenda casa com a régua: fica como estava', () => {
        const only = [POB_OTHER];
        expect(alignRanked(only, referencesFor([ENG_BLURAY], BLURAY), cues, BLURAY)).toBe(only);
    });
});

describe('busca completa', () => {
    const opensubtitles = { transportUrl: 'https://opensubtitles.test/manifest.json', manifest: { id: 'os', resources: ['subtitles'], types: ['series'], idPrefixes: ['tt'] } };
    const srt = (times) => times.map((time, index) => {
        const clock = (ms) => new Date(ms).toISOString().slice(11, 23).replace('.', ',');
        return `${index + 1}\n${clock(time)} --> ${clock(time + 1000)}\n-\n`;
    }).join('\n');
    const files = {
        'https://subs.test/eng-bd': srt(TRUTH),
        'https://subs.test/pob-hdtv': srt(translate(TRUTH, 31, (time) => time - 1500).times),
    };
    const listing = [
        { ...ENG_BLURAY, url: 'https://subs.test/eng-bd' },
        { ...POB_HDTV, url: 'https://subs.test/pob-hdtv' },
    ];
    const fetchWith = (download) => (url) => (url.startsWith('https://opensubtitles.test/') ?
        Promise.resolve({ ok: true, json: () => Promise.resolve({ subtitles: listing }) }) :
        download(url));
    const stream = { behaviorHints: { filename: 'Show (2013) - S02E17 - Title (1080p BluRay x265 Silence).mkv' } };

    test('baixa a régua e a legenda e entrega a legenda acertada', async () => {
        const result = await matchSubtitles({
            addons: [opensubtitles],
            type: 'series',
            videoId: 'tt1:2:17',
            stream,
            fetchImpl: fetchWith((url) => Promise.resolve({ ok: true, text: () => Promise.resolve(files[url]) })),
        });
        expect(result).toHaveLength(1);
        expect(result[0].url).toBe('https://subs.test/pob-hdtv');
        expect(result[0].shift.every(([, delta]) => Math.abs(delta - 1500) <= 80)).toBe(true);
    });

    test('sem conseguir baixar, ou sem tempo: a lista vai sem acerto', async () => {
        const base = { addons: [opensubtitles], type: 'series', videoId: 'tt1:2:17', stream };
        const failed = await matchSubtitles({ ...base, fetchImpl: fetchWith(() => Promise.resolve({ ok: false })) });
        expect(failed.map(({ url }) => url)).toEqual(['https://subs.test/pob-hdtv']);
        expect(failed[0].shift).toBeUndefined();
        const downloads = [];
        const late = await matchSubtitles({ ...base, budgetMs: 0, fetchImpl: fetchWith((url) => {
            downloads.push(url);
            return Promise.reject(new Error('sem tempo'));
        }) });
        expect(downloads).toEqual([]);
        expect(late[0].shift).toBeUndefined();
    });
});
