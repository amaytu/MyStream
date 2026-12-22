# MyStream PC Boost

Servidor pessoal que roda no seu computador e acelera o MyStream na TV:

- **Seus arquivos**: filmes/séries das pastas que você escolher (e, opcional, do qBittorrent) aparecem na TV e tocam direto do disco do PC.
- **Torrents via PC**: quando a TV vai tocar um torrent, o PC baixa com a banda e o disco dele e entrega pela rede de casa — começa mais rápido, não trava e o avanço/retrocesso é instantâneo (HTTP Range).
- **Continua semeando**: o que o PC baixou fica no disco (até o limite de cache) e na próxima vez já está inteiro.
- **Anime e legendas**: animes do catálogo Anime Kitsu também passam pelo PC, e as legendas `.srt`/`.vtt` ao lado dos vídeos vão junto (convertidas para UTF-8).
- **qBittorrent**: o que já terminou vira arquivo na TV; o que ainda está baixando também aparece e toca enquanto baixa.
- **Zero configuração na TV**: o app acha o PC sozinho (mDNS) e manda para ele os add-ons de torrent instalados. Em **Ajustes → PC Boost** aparecem o sinal de conexão e o botão **Vincular PC**. Com o PC desligado, a TV volta a usar só o motor dela, sem travar.

Arquitetura completa: [docs/PC-BOOST.md](../docs/PC-BOOST.md).

## Instalar (Windows)

**Jeito mais simples: `MyStream-Boost.exe`.** Um arquivo só, com o Node dentro.

1. Baixe `MyStream-Boost.exe` da [última Release](https://github.com/amaytu/MyStream/releases/latest) e coloque numa pasta só dele (ex.: `C:\MyStream-Boost`). O `config.json` e a pasta `data` são criados ao lado do `.exe`.
2. Dê dois cliques. Como o arquivo não é assinado, o Windows pode mostrar "O Windows protegeu o computador": clique em **Mais informações → Executar assim mesmo**. Quando o firewall perguntar, permita em **Redes privadas**.
3. Opcional: para iniciar junto com o Windows, coloque o `instalar-windows.ps1` na mesma pasta e rode com o botão direito → **Executar com o PowerShell**.

Para gerar o `.exe` a partir do código: `npm ci && npm run build:exe` (sai em `dist/MyStream-Boost.exe`; funciona no Windows, Linux ou macOS). No `.exe` o WebTorrent usa TCP + uTP; só a conexão WebRTC com peers de navegador fica de fora.

**Pacote portátil (zip):**

1. Baixe `MyStream-Boost-windows-x64.zip` da [última Release](https://github.com/amaytu/MyStream/releases/latest) e extraia (ex.: `C:\MyStream-Boost`).
2. Clique com o botão direito em `instalar-windows.ps1` → **Executar com o PowerShell** (pede administrador). Ele libera o firewall só na rede Privada e coloca o servidor para iniciar com o Windows.
3. Pronto. Para rodar à mão: `MyStream-Boost.cmd`.

Deixe a sua rede do Windows como **Privada** (Configurações → Rede → propriedades da conexão).

## Instalar (Linux / macOS)

1. Baixe `MyStream-Boost-linux-x64.tar.gz` ou `MyStream-Boost-macos-arm64.tar.gz` da [última Release](https://github.com/amaytu/MyStream/releases/latest) e extraia (`tar xzf …`).
2. Rode o instalador, que coloca o servidor para iniciar com o sistema e já o liga:
   - Linux: `sh MyStream-Boost/instalar-linux.sh` (serviço `systemd --user`; logs com `journalctl --user -u mystream-boost -f`). Se você usa `ufw` com sudo sem senha, as portas são liberadas só para a rede local; senão libere 7000/TCP, 6881 e 5353/UDP à mão.
   - macOS: `sh MyStream-Boost/instalar-macos.sh` (LaunchAgent; logs em `~/Library/Logs/MyStream-Boost.log`). Na 1ª vez, permita conexões de rede quando o macOS perguntar.
3. Para remover: o mesmo script com `--remover`.

## Rodar pelo código-fonte

```bash
cd boost-server
npm install
npm start          # ou: sh scripts/mystream-boost.sh
```

Precisa do Node 22+. Na 1ª execução é criado o `config.json`.

## Vincular na TV

Em **Ajustes → PC Boost** a TV mostra o sinal (verde = conectado, com o nome do PC e quantos vídeos ele tem). Por padrão ela usa sozinha o PC que achar na rede. **Vincular PC** abre a lista dos PCs encontrados (escolha um para fixar, mesmo que o IP mude) e a opção **Digitar endereço**, com teclado numérico, para redes que bloqueiam a descoberta automática. O IP aparece na janela do servidor (`add-on: http://192.168.x.x:7000/manifest.json`).

### Código de pareamento

Na 1ª vez, a TV pede um **código de 6 números**. Ele muda a cada início do servidor e aparece:

- na janela do servidor (`Código para parear a TV (Ajustes > PC Boost): 123456`);
- no arquivo `data/codigo-tv.txt` (útil quando o servidor inicia com o sistema, sem janela);
- no Linux, também em `journalctl --user -u mystream-boost`.

Na TV: **Ajustes → PC Boost → Digitar código**. Só precisa uma vez por TV. Sem o código, nenhum aparelho da rede lista ou abre os seus arquivos. Depois de 5 erros, o servidor espera 1 minuto. Para desvincular todas as TVs, feche o servidor e apague `data/pairing.json`.

**Atualizando da versão 1.1 ou anterior:** o app novo não conversa com o PC Boost antigo. Atualize os dois e pareie de novo.

## Configurar (`config.json`)

| Chave | Padrão | O quê |
|---|---|---|
| `port` | `7000` | Porta do add-on na LAN |
| `library.folders` | `~/Videos`, `~/Downloads` | Pastas com vídeos. `audio`: `dub`, `sub`, `dual` ou `auto` (lê "DUBLADO", "DUAL"… do nome) |
| `library.folders[].anime` | — | `true` numa pasta de animes: identifica pelo catálogo Anime Kitsu (numeração absoluta, ex.: `Frieren - 05.mkv`) |
| `library.resolveImdb` | `true` | Descobre o título pelo nome (Cinemeta / Kitsu). Para forçar, ponha o ID no nome: `Filme (2020) [tt1234567].mkv` ou `Anime [kitsu-1376]/…` |
| `library.defaultSubtitleLang` | `pob` | Idioma das legendas sem idioma no nome (`Filme.srt`). Com sufixo, ele é lido: `Filme.pt-BR.srt`, `Filme.eng.srt` |
| `torrent.downloadDir` | `~/MyStream-Boost/torrents` | Onde o PC guarda os torrents baixados para a TV |
| `torrent.maxCacheGB` | `200` | Limite de disco; os mais antigos saem |
| `torrent.maxActive` | `8` | Quantos torrents ficam conectados/semeando ao mesmo tempo; os outros ficam pausados no disco e voltam quando a TV pede |
| `torrent.maxConnections` | `120` | Conexões por torrent |
| `torrent.port` | `6881` | Porta BitTorrent (libere/encaminhe no roteador para mais peers) |
| `torrent.headPercent` / `tailPercent` | `3` / `1` | Começo e fim do arquivo baixados primeiro |
| `boost.upstreamAddons` | Torrentio, Brazuca | Add-ons de torrent consultados para montar as fontes via PC. Os add-ons instalados na TV são somados sozinhos (a TV manda) e substituem os desta lista do mesmo servidor |
| `qbittorrent.enabled` | `false` | Liga a integração com o qBittorrent (ative a Web UI em Ferramentas → Opções → Web UI). Completos viram arquivo; em andamento tocam enquanto baixam: o PC liga o download sequencial, a 1ª/última peça primeiro e a prioridade máxima do arquivo, e só entrega cada pedaço depois que a peça estiver baixada e verificada |

Nomes que funcionam bem: `Série/Season 1/Serie.S01E02.1080p.mkv`, `Série Dublado/S01E02.mkv`, `Animes/Frieren/[Grupo] Frieren - 05 (1080p).mkv`.

Legendas: `Filme.2020.mkv` + `Filme.2020.pt-BR.srt` (mesmo nome), ou uma subpasta `Subs`/`Legendas` ao lado do vídeo.

## Endpoints

Todas pedem a chave da TV (`Authorization: Bearer …` ou `?k=…`), menos `/manifest.json`, `/health` e `/pair`.

| Rota | |
|---|---|
| `POST /pair` | `{ "code": "123456" }` → a chave da TV; `403` código errado, `429` espere 1 min |
| `GET /manifest.json` | Manifest Stremio (`community.mystream.boost`) |
| `GET /stream/:type/:id.json` | Fontes: arquivos (`[pc-file]`) + torrents via PC (`[pc-boost]`) |
| `GET/HEAD /library/:id/:nome` | Arquivo do disco, `206 Partial Content` |
| `GET/HEAD /boost/:infoHash/:fileIdx?tr=…&id=…` | Torrent baixado pelo PC, `206`, cache progressivo |
| `GET /subtitle/:id/:n` | Legenda do vídeo, sempre em UTF-8 (converte Latin-1/Windows-1252) |
| `POST /upstreams` | A TV manda os add-ons de streams instalados (`{ "addons": [urls] }`) |
| `GET /health` | Estado. Sem a chave, só nome, versão e a prova de que é o PC pareado (`?nonce=`) |


## Testes

```bash
npm test
```
