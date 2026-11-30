# MyStream PC Boost

Servidor pessoal que roda no seu computador e acelera o MyStream na TV:

- **Seus arquivos**: filmes/séries das pastas que você escolher (e, opcional, do qBittorrent) aparecem na TV e tocam direto do disco do PC.
- **Torrents via PC**: quando a TV vai tocar um torrent, o PC baixa com a banda e o disco dele e entrega pela rede de casa — começa mais rápido, não trava e o avanço/retrocesso é instantâneo (HTTP Range).
- **Continua semeando**: o que o PC baixou fica no disco (até o limite de cache) e na próxima vez já está inteiro.
- **Zero configuração na TV**: o app acha o PC sozinho (mDNS). Com o PC desligado, a TV volta a usar só o motor dela, sem travar.

Arquitetura completa: [docs/PC-BOOST.md](../docs/PC-BOOST.md).

## Instalar (Windows)

1. Baixe `MyStream-Boost-windows-x64.zip` da [última Release](https://github.com/amaytu/MyStream/releases/latest) e extraia (ex.: `C:\MyStream-Boost`).
2. Clique com o botão direito em `instalar-windows.ps1` → **Executar com o PowerShell** (pede administrador). Ele libera o firewall só na rede Privada e coloca o servidor para iniciar com o Windows.
3. Pronto. Para rodar à mão: `MyStream-Boost.cmd`.

Deixe a sua rede do Windows como **Privada** (Configurações → Rede → propriedades da conexão).

## Instalar (Linux / macOS / Windows com Node)

```bash
cd boost-server
npm install
npm start
```

Precisa do Node 22+. Na 1ª execução é criado o `config.json`.

## Configurar (`config.json`)

| Chave | Padrão | O quê |
|---|---|---|
| `port` | `7000` | Porta do add-on na LAN |
| `library.folders` | `~/Videos`, `~/Downloads` | Pastas com vídeos. `audio`: `dub`, `sub`, `dual` ou `auto` (lê "DUBLADO", "DUAL"… do nome) |
| `library.resolveImdb` | `true` | Descobre o filme/série pelo nome no Cinemeta. Para forçar, ponha o ID no nome: `Filme (2020) [tt1234567].mkv` |
| `torrent.downloadDir` | `~/MyStream-Boost/torrents` | Onde o PC guarda os torrents baixados para a TV |
| `torrent.maxCacheGB` | `200` | Limite de disco; os mais antigos saem |
| `torrent.maxConnections` | `120` | Conexões por torrent |
| `torrent.port` | `6881` | Porta BitTorrent (libere/encaminhe no roteador para mais peers) |
| `torrent.headPercent` / `tailPercent` | `3` / `1` | Começo e fim do arquivo baixados primeiro |
| `boost.upstreamAddons` | Torrentio, Brazuca | Add-ons de torrent consultados para montar as fontes via PC |
| `qbittorrent.enabled` | `false` | Indexa os torrents completos do qBittorrent (ligue a Web UI) |

Nomes de série que funcionam bem: `Série/Season 1/Serie.S01E02.1080p.mkv` ou `Série Dublado/S01E02.mkv`.

## Endpoints

| Rota | |
|---|---|
| `GET /manifest.json` | Manifest Stremio (`community.mystream.boost`) |
| `GET /stream/:type/:id.json` | Fontes: arquivos (`[pc-file]`) + torrents via PC (`[pc-boost]`) |
| `GET/HEAD /library/:id/:nome` | Arquivo do disco, `206 Partial Content` |
| `GET/HEAD /boost/:infoHash/:fileIdx?tr=…&id=…` | Torrent baixado pelo PC, `206`, cache progressivo |
| `GET /health` | Estado (a TV usa para saber se o PC está ligado) |


## Testes

```bash
npm test
```
