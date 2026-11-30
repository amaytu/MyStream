// Copyright (C) 2026 MyStream contributors — GPL-2.0

// Integração opcional com o qBittorrent (Web API v2): os torrents COMPLETOS entram na biblioteca
// como pastas extras. Assim tudo que você já baixou/semeia no qBittorrent aparece na TV.

export const qbittorrentRoots = (config) => async () => {
    const qb = config.qbittorrent;
    if (!qb || !qb.enabled) return [];
    const base = qb.url.replace(/\/$/, '');
    const login = await fetch(`${base}/api/v2/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: base },
        body: new URLSearchParams({ username: qb.username, password: qb.password }),
        signal: AbortSignal.timeout(5000),
    });
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    if (!login.ok || !cookie) throw new Error('login no qBittorrent falhou');
    const list = await fetch(`${base}/api/v2/torrents/info?filter=completed`, {
        headers: { Cookie: cookie, Referer: base },
        signal: AbortSignal.timeout(5000),
    });
    if (!list.ok) throw new Error(`qBittorrent HTTP ${list.status}`);
    return (await list.json())
        .filter((torrent) => typeof torrent.content_path === 'string')
        .map((torrent) => ({ path: torrent.content_path, audio: 'auto' }));
};
