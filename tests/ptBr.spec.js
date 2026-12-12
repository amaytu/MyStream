// Copyright (C) 2026 MyStream contributors — GPL-2.0

const { supports, parseMeta, applyPt, cachedName, loadPt, resetForTests } = require('../src/services/PtBr');

const response = (meta, status = 200) => async () => ({ ok: status === 200, status, json: async () => ({ meta }) });

describe('Português (TMDB pelo ElfHosted)', () => {
    beforeEach(() => resetForTests());

    test('só filmes e séries com id do IMDb', () => {
        expect(supports('movie', 'tt123')).toBe(true);
        expect(supports('series', 'tt123')).toBe(true);
        expect(supports('series', 'kitsu:1')).toBe(false);
        expect(supports('movie', 'tt123:1:2')).toBe(false);
        expect(supports('tv', 'tt123')).toBe(false);
    });

    test('lê nome, sinopse, logo menor e episódios; texto em outro alfabeto fica de fora', () => {
        const pt = parseMeta({
            meta: {
                name: 'Parasita',
                description: 'A família de Ki-taek…',
                logo: 'https://image.tmdb.org/t/p/original/abc.png',
                videos: [
                    { id: 'tt1:1:1', name: 'Piloto', overview: 'Começa tudo.' },
                    { id: 'tt1:1:2', name: '기생충', overview: '' },
                    { id: 'tt1:1:3', title: 'Final', description: 'Acaba.' },
                    { id: 'tt1:1:4', name: 'Episódio 4', overview: 'Algo acontece.' },
                ],
            },
        });
        expect(pt.name).toBe('Parasita');
        expect(pt.logo).toBe('https://image.tmdb.org/t/p/w500/abc.png');
        expect(pt.videos['tt1:1:1']).toEqual({ title: 'Piloto', overview: 'Começa tudo.' });
        expect(pt.videos['tt1:1:2']).toBeUndefined();
        expect(pt.videos['tt1:1:3']).toEqual({ title: 'Final', overview: 'Acaba.' });
        expect(pt.videos['tt1:1:4']).toEqual({ title: null, overview: 'Algo acontece.' }); // nome genérico: fica o original
        expect(parseMeta({ meta: { name: '기생충' } }).name).toBeNull();
        expect(parseMeta({})).toBeNull();
    });

    test('sem tradução, fica tudo original (e a mesma referência)', () => {
        const item = { id: 'tt1', type: 'series', name: 'Original', description: 'Text', logo: 'l', videos: [{ id: 'tt1:1:1', title: 'Pilot', overview: 'x' }] };
        expect(applyPt(item, null)).toBe(item);
        const pt = { name: null, description: 'Texto', logo: null, videos: { 'tt1:1:1': { title: 'Piloto', overview: null } } };
        const translated = applyPt(item, pt);
        expect(translated.name).toBe('Original');
        expect(translated.description).toBe('Texto');
        expect(translated.logo).toBe('l');
        expect(translated.videos[0]).toEqual({ id: 'tt1:1:1', title: 'Piloto', overview: 'x' });
    });

    test('busca uma vez, guarda o nome e reaproveita', async () => {
        const fetchImpl = jest.fn(response({ name: 'Duna', description: 'Paul Atreides…' }));
        const [a, b] = await Promise.all([loadPt('movie', 'tt1160419', { fetchImpl }), loadPt('movie', 'tt1160419', { fetchImpl })]);
        expect(a.name).toBe('Duna');
        expect(b).toBe(a);
        await loadPt('movie', 'tt1160419', { fetchImpl });
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        expect(cachedName('movie', 'tt1160419')).toBe('Duna');
    });

    test('título desconhecido: sem tradução (nome vazio guardado)', async () => {
        const fetchImpl = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ meta: {} }) }));
        expect(await loadPt('movie', 'tt9', { fetchImpl })).toBeNull();
        expect(cachedName('movie', 'tt9')).toBe('');
    });

    test('serviço fora do ar: pausa depois de 3 falhas seguidas', async () => {
        let clock = 1000;
        const now = () => clock;
        const fetchImpl = jest.fn(async () => {
            throw new Error('offline');
        });
        for (const id of ['tt1', 'tt2', 'tt3']) {
            expect(await loadPt('movie', id, { fetchImpl, now })).toBeNull();
        }
        expect(await loadPt('movie', 'tt4', { fetchImpl, now })).toBeNull();
        expect(fetchImpl).toHaveBeenCalledTimes(3);
        expect(cachedName('movie', 'tt1')).toBeUndefined(); // falha não vira "sem tradução"
        clock += 11 * 60 * 1000;
        await loadPt('movie', 'tt4', { fetchImpl, now });
        expect(fetchImpl).toHaveBeenCalledTimes(4);
    });
});
