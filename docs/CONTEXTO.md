# MyStream — contexto do projeto (até 26/11/2026)

> Arquivo para retomar o trabalho em outra ferramenta (ex.: Claude Code). Resume tudo que foi decidido na conversa: objetivo, design escolhido, preferências, o que já está no repositório e os próximos passos.

## 1. Quem sou e como gosto de trabalhar

- Desenvolvedor, principalmente **C# e Delphi**.
- Prefiro **respostas diretas, seguidas de uma explicação**.
- Idioma: **português (BR)**.

## 2. O projeto

- **MyStream**: versão própria do **Stremio** focada em **Smart TV**, com uso por **controle remoto** e **busca pela TV**.
- Repositório: **https://github.com/amaytu/MyStream** (branch `main`).
- Base: fork do **Stremio Web** (`Stremio/stremio-web`, commit `39897a6`, licença **GPL-2.0**). A UI é em React; o "cérebro" é o `@stremio/stremio-core-web` (Rust → WASM), que vem do npm.
- Obrigações da GPL: manter `LICENSE.md` e os cabeçalhos de copyright. Arquivos novos em `src/` começam com:
  `// Copyright (C) 2026 MyStream contributors — GPL-2.0` (o teste `tests/copyright.spec.js` verifica).
- "Stremio" é marca da Smart Code OOD: os logos/ícones em `assets/` ainda são do Stremio e **precisam ser trocados** antes de publicar.

## 3. Design escolhido: direção **A · Cinema**

Inspirado em Netflix + Apple TV. Foram feitas 3 propostas (A Cinema, B Vidro, C Painel); **escolhi a A · Cinema** como objetivo principal.

Canvas com todas as propostas: https://claude.ai/artifact/5pgWqUwDaxgiZJ13412XuD

Prints da interface atual: [README](../README.md#como-funciona).

**Estrutura**
- Barra de ícones fina à esquerda: Buscar, Início, Filmes, Séries, Minha lista, Ajustes.
- Hero em tela cheia com o título **em foco** (título grande, metadados, sinopse, botões Assistir / Detalhes / +).
- Fileiras abaixo: "Continuar assistindo" (cartões 16:9 com barra de progresso) e fileira de capas 2:3.
- Foco: o item cresce (`scale 1.08`) e ganha anel branco. O hero atualiza para o item focado.
- Rodapé com dicas do controle: ◀▶▲▼ Navegar · OK Selecionar · Voltar · Mic Buscar por voz.
- Busca: teclado A–Z/0–9 em grade 6×6, sugestões com autocompletar, resultados em grade, **busca por voz (Mic)**.
- Ajuste pendente: a fileira "Em alta nos seus addons" deve virar só **"Em alta"** (o usuário não vê addons).

**Tokens**

| Token | Valor |
|---|---|
| Fundo | `#0C0D10` |
| Superfícies | `#14161A` / `#1E2128` |
| Texto | `#F4F4F6` |
| Texto secundário | `#8E929F` |
| Destaque | `#D8D2C7` (champagne) |
| Foco | `#FFFFFF` |
| Fonte de títulos | Bricolage Grotesque |
| Fonte de texto | Plus Jakarta Sans (mínimo 20 px a 1080p) |

Layout base 1920×1080, escalando pela `font-size` da raiz. Área segura: 96 px nas laterais, 54 px em cima e embaixo.

## 4. Prioridade técnica: **80% desempenho / 20% animações fluidas**

App **leve e fluido**, sem perder desempenho em TV fraca.

1. Animar **só `transform` e `opacity`**. Nunca `width/height/top/left`, `box-shadow`, `filter`.
2. **Sem `blur` / `backdrop-filter`.**
3. Sombra do foco num pseudo-elemento pré-renderizado (anima só a opacidade).
4. **Fileiras virtualizadas** (só os visíveis + 2 de cada lado); rolagem com `translate3d`.
5. Tecla segurada (> ~8 movimentos/s): desliga transições e atualiza o hero só quando parar (debounce de 250 ms).
6. Imagens no tamanho certo (capa ≈ 300 px, backdrop ≤ 1280 px), `lazy` + `decoding="async"`, no máximo ~60 imagens em memória.
7. `will-change` só no item focado; `contain: layout paint` nos cartões.
8. Nada de animação em loop nem trailer automático.

Animações: foco 150 ms, rolagem 200 ms, crossfade do hero 250 ms, troca de tela 200 ms. Curva `cubic-bezier(0.2, 0, 0, 1)`.
**Modo desempenho** (manual ou automático): mantém só a escala do foco.
**Metas:** 60 fps (mínimo 30), resposta ao controle < 100 ms, abrir em < 3 s, memória < 300 MB.

## 5. Experiência sem addons: **AutoSource**

**Regra de produto:** o usuário **nunca vê nem escolhe addons**. O fluxo é:

> escolher a série/filme → **Dublado** ou **Legendado** → escolher o episódio (ou "Assistir") → o app escolhe sozinho a melhor fonte (qualidade + velocidade naquele momento).

Como o motor (`src/services/AutoSource`) decide:
1. Junta os streams de todos os addons e remove duplicados.
2. **Descarta**: idioma errado, codec que a TV não toca, torrent sem streaming server, torrent com 0 seeds, CAM/TS.
3. **Pontua**: qualidade (limitada pela resolução da tela), velocidade (debrid em cache > HTTP direto > torrent pelos seeds).
4. **Mede ao vivo** a latência das 3 melhores (pede 1 byte, limite de 2,5 s).
5. Toca a 1ª; as demais ficam como **fallback automático**.

Detecção de idioma: Dublado = DUBLADO / DUAL / NACIONAL (PT-BR ou bandeira só contam se não estiver escrito "legendado"). Legendado = áudio original (DUAL também serve) + melhor legenda PT-BR.

## 6. Addons padrão (pré-instalados, invisíveis)

**Conteúdo:** Brazuca Torrents, Torrentio, Mico-Leão Dublado, FenixFlix, Iracemaflix, CineTorrent, FrostStream, MediaFusion, Comet, KnightCrawler, Jackettio, Orion, Anime Kitsu.

**Legendas:** OpenSubtitles v3, OpenSubtitles PRO, SubDL Subtitles, SubSource Subtitles, SubSense, Stremio Community Subtitles, SubMaker, Subtito.

- Lista em `config/default-addons.example.json` → copiar para `config/default-addons.json` (**fora do git**, porque as URLs configuradas têm tokens).
- URLs já preenchidas, ainda **sem verificação**: Brazuca Torrents, Torrentio, Anime Kitsu, OpenSubtitles v3. As demais precisam ser preenchidas.
- Precisam de URL já configurada (conta/token/debrid): Comet, MediaFusion, Jackettio, Orion, KnightCrawler, OpenSubtitles PRO, SubDL.
- `pnpm addons:check` testa cada URL (OK / CONFIGURAR / fora do ar).
- Riscos: distribuir o app com addons de torrent pré-instalados tem risco jurídico. Para testes, o arquivo local resolve.

## 7. Streaming server (torrents)

- App web **não fala BitTorrent**; precisa de um streaming server, que também converte formatos que a TV não toca.
- Sem ele, só funcionam as fontes HTTP/debrid (provavelmente FenixFlix, FrostStream, Iracemaflix; Torrentio, Comet, MediaFusion, Jackettio e Orion **com debrid**).
- O `server.js` oficial do Stremio é **fechado**. Alternativa aberta: **stremio-server-go** (licença MIT, API compatível, compila para ARM sem CGO).
- **Minha TV é praticamente um Android puro**, então o plano é **embutir o servidor no app Android TV**.
- Acesso à TV: **ADB pelo Wi-Fi** (mesmo método do repositório https://github.com/gathin23/cleanyourtv), com a depuração ativa. Ainda falta levantar: versão do Android/WebView, ABI (arm64/armv7), RAM, espaço livre, resolução e codecs (HEVC, AV1, Dolby Vision, DTS/AC3).

Comandos para levantar os dados da TV:

```powershell
adb connect <IP-da-TV>:5555
adb -s <IP-da-TV>:5555 shell "getprop ro.build.version.release; getprop ro.build.version.sdk; getprop ro.product.model; getprop ro.product.cpu.abilist; grep -E 'MemTotal|MemAvailable' /proc/meminfo; df -h /data; wm size; dumpsys package com.google.android.webview | grep versionName"
adb -s <IP-da-TV>:5555 shell "cat /vendor/etc/media_codecs*.xml" | Select-String -Pattern "hevc|av01|vp9|dolby|dts|ac3|eac3" | Select-Object -First 25
```

## 8. O que já está no repositório

| Arquivo | O quê |
|---|---|
| `README.md`, `NOTICE.md` | Documentação em PT-BR, origem do código e lista de mudanças |
| `CLAUDE.md` | Regras do projeto para assistentes de código |
| `docs/DESIGN-TV.md` | Guia de design Cinema + regras de desempenho |
| `docs/AUTO-SOURCE.md` | Especificação do AutoSource |
| `config/default-addons.example.json` | Lista dos addons padrão |
| `scripts/check-addons.js` | `pnpm addons:check` |
| `src/App/DefaultAddonsInstaller.js` | Instala os addons em silêncio no 1º boot |
| `src/services/AutoSource/*` | parseStream, scoreStream, selectStreams, deviceCapabilities |
| `tests/autoSource.spec.js` | Testes do motor (passando) |
| Navegação | Aba e menu de Addons **removidos** |
| `.github/workflows/build.yml` | Build + testes + lint na `main` (passando) |

Rodar localmente: `pnpm install && pnpm start` → http://localhost:8080 (Node 22+, pnpm 11+).

## 9. Próximos passos

O plano original está feito (situação em dezembro de 2026):

| Passo | Como ficou |
|---|---|
| Levantar os dados da TV via ADB (seção 7) | Feito. A TV testada é uma Xiaomi MiTV de 32 bits (`armeabi-v7a`) com Android 11. |
| App **Android TV**: WebView + servidor de torrents embutido | Feito. O motor embutido é o **Rivulet Engine** (MIT), no lugar do stremio-server-go: como compilar em `docs/INSTALAR-NA-TV.md`. |
| Tela de **Detalhes** no estilo Cinema: **Dublado/Legendado** + Assistir | Feito (`src/routes/Details/AutoPlay`, que chama o `selectStreams`). |
| Player troca de fonte quando a atual falha | Feito (`PlayerActivity`): no erro, ou sem imagem em 15 s (20 s nas reservas; até 45 s, ou 90 s em torrent, se a fonte já está recebendo dados), passa para a próxima fonte do mesmo áudio. |
| Legendas PT-BR automáticas e preferência por série | Feito. A legenda é a da mesma versão do vídeo (`docs/AUTO-SOURCE.md`); Dublado/Legendado fica guardado por título (`audioPreference.js`). |
| Início e Busca da direção Cinema | Feito (`docs/DESIGN-TV.md`, `docs/PERFIS-E-INICIO.md`). |
| Identidade do MyStream no lugar do Stremio | Feito. |

Ideias para depois: botão "Áudio e legendas" no player; cena do episódio no cartão focado do Continuar assistindo; botão "Assistir" no banner do Início; perfil infantil.
