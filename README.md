# MyStream

App de filmes, séries e animes para **Android TV**, pensado para o controle remoto e para ser simples como a Netflix. Você escolhe o título, aperta **Assistir dublado** ou **Assistir legendado**, e o app encontra sozinho a melhor fonte (qualidade + velocidade) e começa a tocar.

É um fork do **[Stremio Web](https://github.com/Stremio/stremio-web)** (GPL-2.0), com interface nova, player nativo e um servidor de torrents embutido.

![Início](docs/screenshots/inicio.png)

## O que ele faz

- **Sem escolher fonte nem addon.** Só "dublado" ou "legendado"; o app pontua as fontes pelo idioma, pela qualidade que a TV mostra (prioriza 1080p numa TV Full HD) e pela velocidade, e toca a melhor.
- **Selo `dub` / `leg` / `dub/leg`** em cada capa, para saber antes de abrir.
- **Séries no automático.** Escolheu o áudio uma vez, os episódios já abrem tocando. Botão **Próximo episódio**, que também aparece sozinho nos créditos.
- **Pular abertura** (dados da [IntroDB](https://introdb.app/) e da AniSkip).
- **Player nativo minimalista** (ExoPlayer): toca AC3/E-AC3/DTS e HEVC, legendas PT-BR automáticas, segurar ◀▶ acelera a busca.
- **Troca de fonte sozinho** quando uma falha.
- **Início estilo streaming de TV**: banner de destaques que anda com ◀▶ (o próximo aparece ao lado), depois **Recomendado pra você**, **Continuar assistindo** e **Filmes, Séries e Animes recentes**.
- **Menu lateral flutuante**: fechado mostra só os ícones; ◀ na borda abre com perfil, Buscar, Início, Filmes, Séries, Animes, Temas, Assistir mais tarde e Ajustes.
- **Navegação de controle remoto**: card a card, teclado de busca próprio.
- **Continuar assistindo** e **Assistir mais tarde**.
- **Perfis** ("Quem está assistindo?"): cada pessoa da casa com o próprio histórico. O **Recomendado pra você** usa o que você viu por último. Veja [docs/PERFIS-E-INICIO.md](docs/PERFIS-E-INICIO.md).
- **Atualização automática**: a TV avisa quando sai versão nova no GitHub e instala com um clique.
- **Top 10 mais assistidos agora** em Filmes, Séries, Animes e em cada Tema: os títulos com mais gente semeando o lançamento mais recente. Veja [docs/TOP-10.md](docs/TOP-10.md).
- **Login com Google por QR code**: ao abrir, a TV mostra um QR code (com filmes e séries passando ao lado); você entra pelo celular e o histórico (Continuar assistindo, progresso, vistos, Assistir mais tarde) fica salvo no seu Google Drive e aparece em qualquer TV com o app. Veja [docs/CONTA-GOOGLE.md](docs/CONTA-GOOGLE.md).
- **PC Boost (opcional)**: com o servidor do MyStream rodando no computador da mesma rede, a TV toca seus arquivos do PC e recebe os torrents já baixados pelo PC, por HTTP — começa mais rápido e não trava. PC desligado? A TV segue sozinha, sem esperar. Veja [docs/PC-BOOST.md](docs/PC-BOOST.md).

## Telas

| | |
|---|---|
| ![Menu lateral](docs/screenshots/menu.png) | ![Fileiras do Início](docs/screenshots/fileiras.png) |
| **Menu lateral**: abre com ◀, escurece o conteúdo | **Início**: Continuar assistindo e lançamentos |
| ![Perfis](docs/screenshots/perfis.png) | ![Filmes](docs/screenshots/filmes.png) |
| **Perfis**: "Quem está assistindo?" | **Filmes**: populares em grade |
| ![Filme](docs/screenshots/filme.png) | ![Série](docs/screenshots/serie.png) |
| **Filme**: só dublado/legendado e "Assistir mais tarde" | **Série**: abas de temporada e progresso dos episódios |
| ![Busca](docs/screenshots/busca.png) | ![Player](docs/screenshots/player.png) |
| **Busca** com teclado próprio para o controle | **Player**: título, episódio, próximo episódio e pular abertura |
| ![Carregando](docs/screenshots/carregando.png) | ![Ajustes](docs/screenshots/ajustes.png) |
| **Carregando**: direto do clique para o player | **Ajustes**: áudio padrão e qualidade máxima |

## Como é feito

| Parte | O quê |
|---|---|
| `src/` | Interface em React (do Stremio Web, bem modificada). O "cérebro" é o `stremio-core` em WASM. |
| `src/services/AutoSource` | Escolhe a fonte: idioma, qualidade, codecs que a TV toca, velocidade. |
| `boost-server/` | **MyStream PC Boost**: add-on Stremio + motor WebTorrent para rodar no computador (Node.js). Entrega arquivos e torrents pela LAN com HTTP Range. |
| `android/` | App Android TV: WebView com a interface, **player nativo** (ExoPlayer) e o **servidor de torrents** ([Rivulet Engine](https://github.com/rivulet-kodi/rivulet-engine), MIT) rodando na própria TV. |

O app não traz conteúdo nem addons: as fontes vêm dos addons que você configura em `config/default-addons.json` (fora do git, porque as URLs podem ter tokens pessoais; veja o modelo em `config/default-addons.example.json`).

## Instalar na TV

**Versão pronta:** baixe o `MyStream.apk` da [última Release](https://github.com/amaytu/MyStream/releases/latest). Com o computador e a TV na mesma rede e a depuração ligada na TV, o script acha a TV e instala sozinho:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-tv.ps1   # Windows
```

```bash
bash scripts/install-tv.sh                                          # macOS / Linux
```

**PC Boost (opcional):** baixe `MyStream-Boost-windows-x64.zip` da mesma Release, extraia e rode `instalar-windows.ps1` (botão direito → Executar com o PowerShell). A TV acha o PC sozinha. Linux/macOS: baixe o `.tar.gz` da sua plataforma e rode `instalar-linux.sh` ou `instalar-macos.sh`. Na TV, **Ajustes → PC Boost** mostra se o PC está conectado e tem o botão **Vincular PC**. Detalhes em [boost-server/README.md](boost-server/README.md).

O passo a passo completo (ligar a depuração na TV, instalar pelo cabo ou pela rede, compilar do código) está em **[docs/INSTALAR-NA-TV.md](docs/INSTALAR-NA-TV.md)**. Ele foi escrito para que outra pessoa, ou outra IA, consiga seguir do zero.

Desenvolvimento da interface no navegador: `corepack pnpm start` (http://localhost:8080). Testes: `corepack pnpm test`.

## Licença e créditos

GPL-2.0 — veja [LICENSE.md](LICENSE.md) e [NOTICE.md](NOTICE.md). Baseado no Stremio Web (© Smart Code OOD). Servidor de torrents: Rivulet Engine (MIT). Tempos de abertura: IntroDB e AniSkip. Qualquer versão distribuída precisa manter a licença, os avisos de copyright e o código-fonte disponível.
