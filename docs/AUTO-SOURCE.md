# AutoSource — seleção automática de fonte

**Regra de produto:** o usuário nunca vê nem escolhe addons. Ele escolhe o título, **Dublado** ou **Legendado**, o episódio (ou "Assistir") — e o app decide de onde tocar.

## Fluxo

```
Detalhes ──► [Dublado | Legendado] ──► Episódio / Assistir
                                            │
             streams de todos os addons ◄───┘  (core: MetaDetails → streams)
                         │
         parseStream → scoreStream → filtra/ordena
                         │
         probe: mede latência real dos 3 melhores (HTTP Range 0-0, 2,5 s)
                         │
         toca o 1º ──falhou/travou──► próximo da lista (fallback silencioso)
                         │
         legenda (se Legendado): melhor PT-BR dos addons de legenda
```

## Pontuação (`src/services/AutoSource`)

| Critério | Efeito |
|---|---|
| Idioma | **Filtro.** Dublado exige DUBLADO/DUAL/NACIONAL (PT-BR/bandeira só contam se não for "legendado"). Legendado exige áudio original (DUAL serve). |
| Compatibilidade | **Filtro.** HEVC/AV1 que a TV não decodifica, torrent sem streaming server, torrent com 0 seeds, `notWebReady` sem player nativo. |
| Qualidade | 2160 = 100, 1080 = 80, 720 = 55, 480 = 25, desconhecida = 40. Acima do que a tela mostra vale a nota da tela − 10 (gasta banda à toa). |
| PC Boost | Arquivo no PC (`[pc-file]`) +200 · torrent baixado pelo PC (`[pc-boost]`) +70 + seeds. Sem medição de latência (LAN). Veja [PC-BOOST.md](PC-BOOST.md). |
| Velocidade | Debrid em cache +60, HTTP direto +40, torrent até +50 (log dos seeds). |
| Latência medida | < 0,5 s +30 · < 1,5 s +15 · < 3 s 0 · lenta −30 · sem resposta −200. |
| Penalidades | CAM/TS −300, HDR em tela SDR −20, arquivo > 20 GB −20. |

O resultado é uma **lista ordenada**: o primeiro toca, os demais ficam prontos como fallback.

## Addons padrão

- Lista em `config/default-addons.example.json`. Copie para `config/default-addons.json` (fora do git, porque URLs configuradas carregam tokens pessoais de debrid/OpenSubtitles) e preencha as URLs.
- `pnpm addons:check` testa cada URL e diz se está **OK**, precisa **CONFIGURAR** ou está fora do ar.
- No build, o webpack embute a lista; `DefaultAddonsInstaller` instala em silêncio no primeiro boot (e não reinstala um addon removido).
- A aba e o menu de Addons foram removidos da navegação.

## Limitações conhecidas

- **Torrents precisam do streaming server** (o `server.js` do Stremio rodando na rede). Sem ele, o AutoSource só usa fontes HTTP/debrid. Isso afeta Brazuca Torrents, Torrentio, Mico-Leão, KnightCrawler etc. sem debrid.
- **Brazuca Torrents tem cota de 5 consultas por dia por casa.** Ele mesmo informa isso (`X-RateLimit-Limit: 5`, janela de 24 h). Depois da 5ª consulta, só responde `429 Too Many Requests` até o dia seguinte, e cada episódio aberto gasta uma. Por isso as consultas de fundo não usam o Brazuca: Top 10, selo dub/leg dos cartões e fonte do próximo episódio. Também deixam de fora o PC Boost, que repassa a consulta a ele pelo mesmo endereço de internet. Assim a cota fica para os episódios que a pessoa abre. Um addon que responder 429 a uma consulta de fundo sai delas por 12 h (`src/services/AutoSource/limitedAddons.js`).
- Em algumas operadoras o endereço do Torrentio não resolve (bloqueio do provedor). Nessa rede, as fontes vêm só dos outros addons.
- Comet, MediaFusion, Jackettio, Orion, OpenSubtitles PRO e SubDL só funcionam com a URL já configurada (token/conta).
- A detecção de idioma e qualidade é heurística sobre o texto que cada addon escreve. Ajuste os padrões em `parseStream.js` e cubra com teste em `tests/autoSource.spec.js`.

## Integração com o app (feita)

1. Tela de Detalhes (TV): seletor Dublado/Legendado + botão Assistir chamam `selectStreams` com os streams do `MetaDetails` (`src/routes/Details/AutoPlay/useAutoSource.ts`).
2. Player: no erro, ou sem imagem em 15 s (20 s nas reservas; até 45 s se a fonte já está recebendo dados), troca para o próximo stream do mesmo áudio (`PlayerActivity`).
3. Legendas: a PT-BR da mesma versão do vídeo, pelo nome do release e pelo hash (seção "Legenda da mesma versão do vídeo").
4. A preferência Dublado/Legendado fica guardada por título (`src/services/AutoSource/audioPreference.js`).

## Vídeo que a TV não decodifica (tela preta com áudio)

Alguns lançamentos vêm em **Dolby Vision perfil 5** (só "DV", sem HDR10) ou **HEVC 10-bit**. Numa TV sem decodificador para isso o ExoPlayer não dá erro: toca o áudio com a tela preta.

- O app da TV informa os decodificadores reais (`MyStreamTV.videoCodecs()`, via `MediaCodecList`): `hevc`, `hevc10`, `av1`, `dolbyVision`.
- `scoreStream` descarta "DV" sem HDR10 numa TV sem Dolby Vision e HEVC 10-bit/HDR num decodificador só 8-bit; "DV HDR10" (perfil 8) fica, com −15 pontos.
- Rede de segurança no player (`PlayerActivity.checkVideoDecodable`): se o arquivo tem vídeo mas nenhuma faixa decodificável, troca para a próxima fonte ("Esta TV não toca o vídeo desta fonte…").

## Legenda da mesma versão do vídeo (legendado)

Cada versão de um episódio começa num ponto diferente (a HDTV tem os cortes da emissora, a WEB-DL não), então uma legenda sincronizada para outra versão aparece adiantada ou atrasada o episódio inteiro. Em Brooklyn Nine-Nine T1E1, por exemplo, a legenda da HDTV entra cerca de 1 s antes da fala num vídeo WEB-DL.

- O OpenSubtitles diz em cada legenda para qual versão ela foi feita (`movieReleaseName`, `releaseFormat`), mas o core do Stremio descarta esse dado. O player nativo pede as legendas direto aos addons de legenda, com o nome do arquivo nos extras (`src/routes/Player/subtitleMatch.js`).
- Ordem: achada pelo hash do arquivo (se o addon mandar) → mesmo grupo de lançamento (ex.: `-NTb`) → mesma família (WEB, Blu-ray, HDTV, DVD; WEB e Blu-ray contam como próximas) → mesmo serviço (NF, AMZN…). Empate mantém a ordem do addon.
- O hash não é calculado de propósito: num torrent ele baixa o último pedaço do arquivo enquanto o vídeo ainda está começando.
- A busca dura até 4 s, junto com o vídeo carregando; sem resposta, o player fica com as legendas que o core trouxer.
- Se o próprio arquivo tem legenda do Brasil completa (não a "forçada"), ela ganha: foi feita para aquele arquivo. Se as faixas do vídeo chegam depois da baixada (comum em torrent), o player troca para a embutida assim que elas chegam (`PlayerActivity.preferEmbeddedBrazil`). A baixada fica de reserva para o caso de trocar de fonte. O logcat (`MyStreamPlayer`) diz qual está na tela: `legenda: embutida` ou `legenda: baixada`.
