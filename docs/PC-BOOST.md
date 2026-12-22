# MyStream PC Boost — arquitetura híbrida TV + PC

O app da TV funciona sozinho (motor de torrent embutido). Quando o **MyStream PC Boost** está rodando no computador da mesma rede, o PC vira um "debrid pessoal": entrega pela LAN, via HTTP com Range, os seus arquivos e os torrents que ele mesmo baixa e semeia com a banda, a CPU e o disco dele. Se o PC estiver desligado, o app nem percebe.

## 1. Diagrama

### PC ligado

```
                      ┌──────────────────────── TV (Android TV) ───────────────────────────┐
                      │                                                                     │
                      │  WebView (React + stremio-core WASM)                                │
                      │   │ pede streams a TODOS os add-ons em paralelo                     │
                      │   ├──────────► add-ons públicos (Torrentio, Brazuca, debrid…) ──────┼──► Internet
                      │   │                                                                 │
                      │   └──────────► http://127.0.0.1:11471  (LocalBoost.java, proxy)     │
                      │                  │ mDNS _mystream._tcp → acha o IP do PC            │
                      │                  │ conecta em ≤ 1000 ms                             │
                      │                  ▼                                                  │
                      │  AutoSource: [pc-file] +200 › [pc-boost] +70+seeds › debrid › torrent│
                      │   │                                                                 │
                      │  Player nativo (ExoPlayer) ── HTTP Range 206 ──┐                    │
                      └────────────────────────────────────────────────┼────────────────────┘
                                                                       │ LAN (cabo/Wi-Fi)
                      ┌──────────────────────── PC (boost-server) ─────▼────────────────────┐
                      │  Express :7000                                                      │
                      │   /manifest.json   /stream/:type/:id.json   /health                 │
                      │   /library/:id     ← arquivos do disco (pastas vigiadas, qBittorrent)│
                      │   /boost/:hash/:i  ← WebTorrent: baixa sequencial, cabeça+cauda      │
                      │                      primeiro, cache progressivo, segue semeando     │
                      │   consulta Torrentio/Brazuca para montar as fontes [pc-boost] ───────┼──► Internet / peers
                      └─────────────────────────────────────────────────────────────────────┘
```

### PC desligado (ou fora da rede)

```
  TV ── core pede streams ──► add-ons públicos ──► fontes HTTP/debrid/torrent  (igual a antes)
   │
   └──► 127.0.0.1:11471 (proxy) ── PC sem resposta em 1000 ms (ou já marcado offline)
                                    └─► responde {"streams":[]} em ~2 ms  → nada trava

  Torrents tocam no motor da TV (Rivulet, 127.0.0.1:11470) com o perfil ajustado (seção 4).
  Se o PC cair NO MEIO de um filme, o player troca sozinho para a próxima fonte reserva.
```

## 2. Servidor do PC (`boost-server/`)

| Arquivo | Papel |
|---|---|
| `src/server.js` | Rotas HTTP, proteção "só LAN", chave da TV, CORS (só a página do app), inicialização |
| `src/pairing.js` | Código de 6 números, chave da TV e prova HMAC |
| `src/addon.js` | Manifest + handler (JS puro, sem o SDK do Stremio). Marca fontes com `[pc-file]` / `[pc-boost]` |
| `src/library.js` | Varre pastas (`fs.watch` + varredura periódica), acha o IMDb no Cinemeta, índice em `data/library.json` |
| `src/engine.js` | WebTorrent: `deselect` + arquivo único + sequencial + peças críticas no começo/fim, cache com limite (LRU) |
| `src/rangeStream.js` | `Range: bytes=a-b`, `bytes=a-`, `bytes=-n` → 206 / 416, HEAD |
| `src/upstream.js` | Busca torrents nos add-ons públicos e escolhe os melhores (dublado e original) |
| `src/network.js` | Anúncio mDNS/Bonjour, filtro de IP privado |
| `src/qbittorrent.js` | (opcional) qBittorrent: completos viram arquivo; em andamento tocam enquanto baixam (sequencial + espera da peça verificada) |

Instalação e configuração: [`boost-server/README.md`](../boost-server/README.md).

## 3. Integração no app da TV

Ponte nativa (`window.MyStreamTV`): `boostStatus()`, `boostLink({name,url})`, `setBoostServer(endereço)`, `boostPair(código)`, `boostUnlink()`, `boostRescan()`, `boostWatch()`, `boostUpstreams([urls])`.

| Requisito | Como foi feito |
|---|---|
| **Descoberta** sem configurar IP | `LocalBoost.java` usa `NsdManager` (mDNS `_mystream._tcp`, com `MulticastLock`). O último PC achado fica salvo e é testado já na abertura. Rede que bloqueia multicast: `MyStreamTV.setBoostServer('192.168.0.10:7000')`. |
| **Pareamento** | O PC mostra um código de 6 números (novo a cada início); a TV troca o código por uma chave (`POST /pair`) e a manda em todo pedido. Antes de mandar a chave ou os add-ons, a TV confere se quem respondeu é mesmo o PC pareado: `GET /health?nonce=…` devolve `HMAC-SHA256(chave, nonce)`. O tráfego é HTTP comum na rede de casa: a chave impede outros aparelhos e sites de abrir os seus arquivos, mas não protege contra alguém que esteja espionando a rede. |
| **Endereço estável** para o core | O add-on instalado é sempre `http://127.0.0.1:11471/manifest.json` (instalado em silêncio pelo `DefaultAddonsInstaller`). Trocou o IP do PC? Nada muda no core. |
| **Timeout curto / falha silenciosa** | Conexão com o PC: 1000 ms. Saúde a cada 20 s. Depois de uma falha, 10 s respondendo vazio sem nem tentar. Resposta vazia é `200 {"streams":[]}`: o core trata como "add-on sem fontes", sem erro na tela. |
| **Priorização** | `parseStream` lê `[pc-file]`/`[pc-boost]` (campo `local`); `scoreStream` dá +200 a arquivo do PC e +70+seeds a torrent via PC; `selectStreams` não mede latência das fontes do PC (estão na LAN). |
| **Pré-aquecimento** | `prewarm.js` pede o 1º e o último byte de `/boost/...` enquanto o usuário está na tela do título: o PC já busca peers, metadados, cabeçalho e índice. |
| **Ajustes → PC Boost** | Sinal verde/amarelo/vermelho com o nome do PC e quantos vídeos ele tem. **Vincular PC** abre a lista dos PCs achados na rede (fixa um pelo nome: vale mesmo se o IP mudar), **Procurar de novo** e **Digitar endereço** (teclado numérico na tela; os números do controle também digitam). **Desvincular** volta ao automático. Com os Ajustes abertos, a TV verifica o PC a cada 5 s. |
| **Anime (Kitsu)** | O proxy e o servidor aceitam IDs `kitsu:`; o PC busca no Torrentio com o mesmo ID e casa os arquivos das pastas marcadas `anime: true` pelo catálogo Anime Kitsu. |
| **Add-ons da TV no PC** | `PcBoostUpstreams` manda para o PC (via ponte → `POST /upstreams`) os add-ons de streams instalados. O PC passa as fontes deles na frente, com a sua configuração. As URLs podem ter tokens: elas só trafegam na rede local, para o seu próprio PC. |
| **Legendas do PC** | `.srt`/`.vtt` ao lado do vídeo vão em `stream.subtitles`; o player nativo já escolhe a PT-BR. |
| **Fallback no meio do vídeo** | As fontes seguintes da lista vão como reserva para o player nativo (`playSession`), que troca sozinho se a do PC parar. |

Exemplo independente (JS puro, testado) da agregação em paralelo com timeout curto para o PC: [`boost-server/examples/aggregateStreams.mjs`](../boost-server/examples/aggregateStreams.mjs).

## 4. Tuning do motor da TV (checklist)

O motor da TV é o [Rivulet Engine](https://github.com/rivulet-kodi/rivulet-engine) (base anacrolix/torrent), configurado por variáveis de ambiente em `StreamingServerService.java` + `EngineProfile.java`.

**Peças (cabeça e cauda primeiro)**
- [x] Leitura sequencial: o Rivulet prioriza as peças à frente da posição que o player lê (readahead) — não há chave para isso, é o comportamento padrão.
- [x] Cabeçalho + índice: `prewarm.js` pede `bytes=0-0` e `bytes=-1` assim que a fonte é escolhida, antes do Play. O MP4 com `moov` no fim e o MKV com `Cues` no fim ficam prontos antes da 1ª imagem.
- [x] Corrida de fontes (`raceSources.js`): até 3 torrents da mesma resolução abrem juntos, fica o 1º que trouxer metadados; os outros são fechados (libera conexões e RAM).
- [x] `RIVULET_CREATE_METADATA_TIMEOUT=30` (padrão 90): torrent sem metadados em 30 s cede lugar à reserva.

**Memória (RAM em vez de flash)**
- [x] `RIVULET_MEMORY_CACHE_SIZE` = 128 MB (TV ≤ 1,5 GB), 192 MB (≤ 2,5 GB), 256 MB (maior). Peças só em RAM, como buffer circular: as antigas saem quando o cache enche. Nada de gravar na flash (lenta, gasta e quase cheia).
- [x] `RIVULET_MEM_LIMIT` = cache + 72–88 MB: o GC do Go trabalha antes de o Android matar o processo.
- [x] `RIVULET_TORRENT_IDLE_TIMEOUT` padrão (300 s): casa com a janela de 4 min do pré-aquecimento.

**Rede P2P**
- [x] `RIVULET_PEERS_PER_TORRENT` = **100 no cabo**, **35 no Wi-Fi** (meia-abertas = metade). Chips Wi-Fi de TV (muitas vezes 1×1, 2,4 GHz) perdem vazão com conexões demais disputando o rádio.
- [x] `RIVULET_MAX_SEED_RATIO=1.0` só no Wi-Fi: upload e download dividem o mesmo canal half-duplex.
- [x] `RIVULET_TRACKERS_MAX=15` (padrão 5): mais trackers rápidos no começo.
- [x] Limites de velocidade do perfil Stremio removidos (`btDownloadSpeedHardLimit/SoftLimit = 0`).
- [x] DHT e PEX: sempre ligados no Rivulet (não há chave para desligar).
- [x] WebTorrent/WebRTC desligado (padrão `RIVULET_DISABLE_WEBTORRENT=on`): economiza RAM.
- [ ] **LPD (Local Peer Discovery)**: o Rivulet não oferece. Na TV ele seria pouco útil de qualquer forma: o ganho de LAN vem do PC Boost por HTTP, que é mais rápido que BitTorrent entre dois aparelhos da casa. No PC, o WebTorrent roda com LSD (BEP 14) ligado.

**No PC (`config.json` → `torrent`)**
- `maxConnections: 120`, `port: 6881` (libere no roteador/UPnP para receber peers), `dht`, `lsd`, `utp` ligados.
- `headPercent: 3` (8–64 MB) e `tailPercent: 1` (2–16 MB) viram peças críticas.
- `maxCacheGB: 200`: acima disso, os torrents usados há mais tempo saem do disco.
- `maxActive: 8`: só os 8 usados mais recentemente ficam conectados e semeando; os outros ficam pausados no disco e voltam na hora em que a TV pede.

**Rede de casa**
- TV no cabo sempre que possível. No Wi-Fi, 5 GHz.
- PC no cabo: a LAN entrega 1080p (~10 Mb/s) e 4K (~40–80 Mb/s) com folga.
- Firewall do Windows: `instalar-windows.ps1` libera 7000/TCP, 6881/TCP+UDP e 5353/UDP (mDNS) só na rede **Privada**.

## 5. Segurança

- O servidor do PC não tem senha: aceita só IPs privados (`10.x`, `172.16–31.x`, `192.168.x`, loopback) e o firewall libera só a rede Privada.
- `/library` entrega apenas arquivos indexados (por ID), nunca caminhos arbitrários.
- O proxy da TV escuta só em `127.0.0.1`.
