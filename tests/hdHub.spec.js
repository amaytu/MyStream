// Copyright (C) 2026 MyStream contributors — GPL-2.0

// HdHub: só o que abre vídeo, com o áudio original na frente. Nomes copiados do add-on.

const { selectStreams } = require('../src/services/AutoSource');
const { skipInBackground } = require('../src/services/AutoSource/limitedAddons');

const TV = { maxResolution: 1080, hevc: true, hevc10: true, av1: true, hdr: true, torrents: true, nativePlayer: true, audio: {} };
const HDHUB = { manifest: { id: 'com.stremio.HdHub', name: 'HdHub' } };
const r2 = (name) => `https://627377acb8894c8504c5f1d9a0b6008b.r2.cloudflarestorage.com/${name}`;
const video = (title, url) => ({ name: '4KHDHub 1080p', title, url });
const pick = async (streams, audio = 'sub', addon = HDHUB) =>
    (await selectStreams([{ addon, streams }], { audio, device: TV, probe: false })).map(({ stream }) => stream.url);

const english = video('[💾 2.1GB] I.Play.Rocky.2026.1080p.English.WEB-DL.5.1.ESub.x264.mkv', r2('en'));

test('links que abrem uma página ficam de fora; Cloudflare e PixelDrain ficam', async () => {
    const pixel = video('[💾 3 GB] I.Play.Rocky.2026.1080p.English.mkv', 'https://pixeldrain.dev/api/file/x');
    const pages = ['https://hubcloud.mov/video/x', 'https://hubdrive.blog/file/1', 'https://video-downloads.googleusercontent.com/x']
        .map((url) => video('[💾 2 GB] I.Play.Rocky.2026.1080p.English.mkv', url));
    expect((await pick([...pages, english, pixel])).sort()).toEqual([english.url, pixel.url].sort());
    // em outro add-on o mesmo endereço não é julgado
    expect(await pick([pages[2]], 'sub', { manifest: { id: 'outro', name: 'Outro' } })).toHaveLength(1);
});

test('só hindi vai para o fim, mas não some; hindi com inglês cortado no nome conta como original', async () => {
    const hindi = video('[💾 900MB] RRR.2022.1080p.WEB-DL.Hindi.ESub.x265.mkv', r2('hi'));
    const both = video('[💾 3 GB] Avengers Endgame (2019) 1080p [Org Hindi DDP 5.1 ~ 640Kbps + Engl', r2('both'));
    expect((await pick([hindi, both, english])).pop()).toBe(hindi.url);
    expect(await pick([hindi])).toEqual([hindi.url]);
});

test('na mesma resolução, a cópia de 2 GB ganha da de 19 GB', async () => {
    const huge = video('[💾 19.84 GB] Michael (2026) 1080p BluRay [Hindi + English]', r2('huge'));
    expect((await pick([huge, english]))[0]).toBe(english.url);
});

test('não conta como dublado e fica fora das consultas de fundo', async () => {
    expect(await pick([english], 'dub')).toEqual([]);
    expect(skipInBackground(HDHUB, { storage: null })).toBe(true);
});
