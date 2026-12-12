// Copyright (C) 2026 MyStream contributors — GPL-2.0

const { newEpisodesCount, newEpisodesLabel } = require('../src/services/NewEpisodes');

const NOW = Date.parse('2026-12-12T12:00:00Z');
const notifications = {
    items: {
        tt8398600: [
            { metaId: 'tt8398600', videoId: 'tt8398600:3:7', videoReleased: '2026-12-10T00:00:00Z' },
            { metaId: 'tt8398600', videoId: 'tt8398600:3:8', videoReleased: '2026-12-11T00:00:00Z' },
        ],
        tt2467372: [
            { metaId: 'tt2467372', videoId: 'tt2467372:8:9', videoReleased: '2026-12-12T08:00:00Z' },
            // ainda não saiu: não acende o selo
            { metaId: 'tt2467372', videoId: 'tt2467372:8:10', videoReleased: '2026-12-19T08:00:00Z' },
        ],
        tt0903747: [
            { metaId: 'tt0903747', videoId: 'tt0903747:6:1', videoReleased: '2026-12-30T00:00:00Z' },
        ],
    },
};

describe('Selo "Novo episódio"', () => {
    it('conta só os episódios já lançados da série', () => {
        expect(newEpisodesCount(notifications, 'tt8398600', NOW)).toBe(2);
        expect(newEpisodesCount(notifications, 'tt2467372', NOW)).toBe(1);
        expect(newEpisodesCount(notifications, 'tt0903747', NOW)).toBe(0);
    });

    it('série sem aviso, sem id ou sem avisos carregados: sem selo', () => {
        expect(newEpisodesCount(notifications, 'tt0000001', NOW)).toBe(0);
        expect(newEpisodesCount(notifications, undefined, NOW)).toBe(0);
        expect(newEpisodesCount(undefined, 'tt8398600', NOW)).toBe(0);
        expect(newEpisodesCount({ items: null }, 'tt8398600', NOW)).toBe(0);
        expect(newEpisodesCount({ items: { tt8398600: {} } }, 'tt8398600', NOW)).toBe(0);
        expect(newEpisodesCount(notifications, 'constructor', NOW)).toBe(0);
    });

    it('aviso sem data conta (o core só guarda o que já saiu)', () => {
        const semData = { items: { tt1: [{ metaId: 'tt1', videoId: 'tt1:1:2', videoReleased: null }] } };
        expect(newEpisodesCount(semData, 'tt1', NOW)).toBe(1);
    });

    it('texto no singular e no plural', () => {
        expect(newEpisodesLabel(1)).toBe('Novo episódio');
        expect(newEpisodesLabel(2)).toBe('Novos episódios');
        expect(newEpisodesLabel(12)).toBe('Novos episódios');
    });
});
