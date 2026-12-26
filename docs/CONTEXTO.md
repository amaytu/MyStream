# MyStream — contexto do projeto (26/12/2026, versão 1.6.1)

> Para retomar o trabalho em outra sessão ou ferramenta: o que é o projeto, as regras, como está e o que falta. Os detalhes ficam nos documentos citados.

## 1. Quem sou e como gosto de trabalhar

- Desenvolvedor, principalmente **C# e Delphi**.
- Prefiro **respostas diretas, seguidas de uma explicação**, em **português (BR)**.

## 2. O projeto

- **MyStream**: versão própria do **Stremio** para **Smart TV** com Android, usada só com o controle remoto e didática como a Netflix.
- Repositório: https://github.com/amaytu/MyStream (branch `main`).
- Base: fork do **Stremio Web** (commit `39897a6`, licença **GPL-2.0**). A tela é em React; o "cérebro" é o `@stremio/stremio-core-web` (Rust → WASM), do npm.
- GPL: manter `LICENSE.md` e os cabeçalhos de copyright. Arquivos novos em `src/` começam com `// Copyright (C) 2026 MyStream contributors — GPL-2.0` (`tests/copyright.spec.js` verifica).
- TV de teste: Xiaomi MiTV, 32 bits (`armeabi-v7a`), Android 11, painel 720p.

## 3. Regras que valem sempre

- **Design**: direção Cinema, 80% desempenho e 20% animação ([DESIGN-TV.md](DESIGN-TV.md)). Anime só `transform`/`opacity`, sem blur.
- **Addons são invisíveis**: a pessoa escolhe o título e **Dublado** ou **Legendado**; o app escolhe a fonte ([AUTO-SOURCE.md](AUTO-SOURCE.md)).
- **Só aparece o que dá para assistir**: dublado, ou legendado com a legenda existindo. Na dúvida, mostra.
- **Legenda só do Brasil**. A de Portugal não conta nem entra.
- **Sem gravação de cinema** (CAM, TS). Cópia com propaganda de aposta na imagem não é barrada, mas só toca se não houver outra.
- **Plataformas**: Android TV (o app) e Windows (PC Boost, opcional). Nada para Mac.
- **Nunca** no git: `config/default-addons.json` (tem tokens), a chave de assinatura e `android/google.properties`.

## 4. Como funciona

| Parte | Onde |
|---|---|
| App Android: WebView, player nativo (ExoPlayer) e motor de torrent **Rivulet** embutido | `android/`, [INSTALAR-NA-TV.md](INSTALAR-NA-TV.md) |
| Ponte entre a página e o Android (`window.MyStreamTV`) | `TvBridge.java` |
| Escolha da fonte, reservas e próximo episódio | `src/services/AutoSource`, `PlayerActivity.java` |
| Filtro das telas e selo dub/leg | `src/services/Watchable`, `src/services/AudioBadges` |
| Legendas: melhor versão, acerto de tempo, contas Legendas.net e SubSource | `src/routes/Player/subtitle*.js`, `SubtitleProviders.java` |
| Início, perfis, perfil infantil e atualização | [PERFIS-E-INICIO.md](PERFIS-E-INICIO.md) |
| Textos em português (TMDB) | `src/services/PtBr` |
| Login Google e sincronização pelo Drive da pessoa | [CONTA-GOOGLE.md](CONTA-GOOGLE.md) |
| Top 10 | [TOP-10.md](TOP-10.md) |
| Regras do player e das listas | [FUNCOES-TV.md](FUNCOES-TV.md) |
| PC Boost (o PC baixa e a TV assiste). Parado: não está em uso | [PC-BOOST.md](PC-BOOST.md) |

**Fontes embutidas** (sem conta): Torrentio, TorrentsDB, FenixFlix, Mico-Leão Dublado, HdHub e OpenSubtitles v3 (`src/App/defaultAddonRules.js`). Brazuca e FrostStream entram pelo `config/default-addons.json` e ficam fora das consultas de fundo: o primeiro tem 5 consultas por dia, o segundo bloqueia quem consulta em série.

## 5. Rodar, testar e publicar

```bash
pnpm install
pnpm start          # http://localhost:8080 (Node 22+, pnpm 11+)
pnpm test           # testes da página
pnpm lint           # sem erros nem avisos
pnpm typecheck      # tipos do TypeScript
```

O CI (`.github/workflows/build.yml`) roda os quatro, mais os testes e o lint do Android. Para publicar: Actions → Release → Run workflow com **Publicar** marcado ([PERFIS-E-INICIO.md](PERFIS-E-INICIO.md), "Atualização automática").

## 6. O que falta

Depende do dono do projeto (contas e chaves):

- **Cópia da chave de assinatura** fora do PC: `scripts/backup-chave.ps1`.
- **Login Google nas Releases**: cadastrar os segredos `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no GitHub.
- **Testar Legendas.net e SubSource com contas de verdade**. Os testes usam um servidor que imita os dois.

Conhecido e aceito:

- A propaganda é estimada pelo nome da fonte; o app não analisa a imagem.
- O perfil infantil não tem senha nem usa classificação indicativa.
- Título dublado só no Brazuca ou só no FrostStream não aparece nas listas (dá para achar abrindo o título por outro caminho).
