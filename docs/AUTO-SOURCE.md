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
         probe: mede latência real dos 3 melhores (HTTP Range 0-0, 1,5 s; sem CORS, mede de novo em no-cors)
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
| Fora sempre | Gravação de cinema (CAM, TS, telecine, screener) e torrent-isca (`readme.mkv`). |
| Propaganda gravada na imagem | −250: fica atrás de todas as limpas, mas não sai da lista (às vezes é a única dublada). Detalhes abaixo. |
| Penalidades | HDR em tela SDR −20, arquivo > 20 GB −20, vídeo pronto acima de 6 GB até −20, só áudio indiano (HdHub) −250. |

O resultado é uma **lista ordenada**: o primeiro toca, os demais ficam prontos como fallback.

### Cópias com propaganda de aposta

Algumas cópias têm a marca de uma casa de aposta ou de um site gravada na imagem. `adCopies.js` marca (e joga para o fim da fila):

- nome com a marca: 1xBet, MostBet, 4rabet, Melbet, Parimatch…;
- servidor **Hollymovies** do FenixFlix (em dez/2026, 6 dos 7 vídeos abertos tinham propaganda na tela);
- vídeo pronto (FenixFlix, IracemaFlix, FrostStream) em 720p ou sem resolução, de um filme com 3 ou mais gravações de cinema circulando.

É uma estimativa pelo nome: o app não analisa a imagem. Uma cópia suja sem nenhum desses sinais ainda pode tocar.

### Link que pede cabeçalhos

Alguns links só abrem com `Referer`/`User-Agent` certos. O padrão do Stremio é `behaviorHints.proxyHeaders.request`; o FrostStream manda `headers` solto, que o core descartaria.

1. `src/core/worker.js` ajusta a resposta do addon antes de o core ler (`streamHeaders.js`).
2. O core troca o link por `…/proxy/d=<site>&h=<cabeçalho>/caminho`, do streaming server do Stremio. O motor da TV não tem esse proxy: `unproxied` (`nativeStream.js`) volta ao link original.
3. O player nativo manda os cabeçalhos ele mesmo (`StreamHeaders.java`), também nas reservas e no próximo episódio.

## Addons padrão

- Lista em `config/default-addons.example.json`. Copie para `config/default-addons.json` (fora do git, porque URLs configuradas carregam tokens pessoais de debrid/OpenSubtitles) e preencha as URLs.
- `pnpm addons:check` testa cada URL e diz se está **OK**, precisa **CONFIGURAR** ou está fora do ar.
- No build, o webpack embute a lista; `DefaultAddonsInstaller` instala em silêncio no primeiro boot (e não reinstala um addon removido).
- A aba e o menu de Addons foram removidos da navegação.

### Embutidos (sem conta nem chave)

`src/App/defaultAddonRules.js` completa a lista do build com Torrentio, TorrentsDB, FenixFlix, Mico-Leão Dublado, HdHub e OpenSubtitles v3. Se `default-addons.json` já traz o mesmo endereço com outra configuração, vale a dele.

**HdHub** (`hdHub.js`): vídeo pronto com áudio original, só para o **legendado**; não tem português. Os links do HubCloud, HubDrive e Google são descartados (abrem uma página, não o vídeo), arquivo só com áudio indiano fica por último, e ele não entra nas consultas de fundo.

Exigem conta, então só entram pelo `default-addons.json` de cada pessoa: PenguPlay, BestCine, Sessão Fechada e LAT-ADD (este em espanhol).

Testados em dez/2026 e deixados de fora: FrostStream (exige conta: a URL de cada pessoa vai no `default-addons.json` dela; com conta, achou dublado em 71 de 118 títulos, só 5 que os outros não tinham), CineTorrent (vazio em 4 títulos), IracemaFlix (responde em até 11 s e não diz o áudio), Peerflix (espanhol), Comet (recusou), ThePirateBay+ (não respondeu).

## Só aparece o que dá para assistir

Início, Explorar, Top 10 e Busca mostram só filmes e séries com versão **dublada**, ou **legendada com a legenda existindo**. "Continuar assistindo" e "Assistir mais tarde" ficam inteiros. Código: `services/Watchable` (lista da tela) e `services/AudioBadges` (consulta e cache, os mesmos do selo dub/leg).

- **Dublado**: além de "Dublado"/"PT-BR" no nome, conta o "DUAL" do BluDV, Comando e Mico-Leão dentro do Torrentio.
- **Legendado**: algum addon de legenda tem português **do Brasil**, ou o torrent já diz "Legendado". Legenda de Portugal não conta. O rótulo "Legendado" dos sites de vídeo pronto (FenixFlix) também não: em 3 dos 4 vídeos conferidos em 25/12/2026 não havia legenda em português. Sem nenhuma, "legendado" some do selo, da tela do título e, se não houver dublado, o título some. Faltando só a legenda, o app ainda procura nas contas de legenda, uma a cada 4 s; se achar, o título aparece na próxima vez que a tela abrir.
- **Ainda no cinema** (`inCinemas.js`): 3 ou mais gravações de cinema e quase nenhuma versão de casa (WEB-DL, WEBRip, Blu-ray, DVDRip): menos de 1 para cada 10 gravações. Aí nenhuma fonte vale, nem as que não dizem CAM no nome.
- **Na dúvida, mostra**: nada foi achado mas algum addon de fontes não respondeu, addon de legenda fora do ar, canal, ou anime do Kitsu (nenhum addon de legenda atende pelo id dele).
- **Série**: confere o 1º episódio; se ele não tem as duas versões, soma o que achar no último lançado há mais de 3 dias (o dublado e a legenda levam uns dias para sair). Basta um dos dois para a série aparecer.
- **Ordem**: a lista cresce pelo fim, na ordem do catálogo; nada entra no meio nem sai enquanto a tela está aberta.
- **Custo**: 3 títulos por vez, só com o controle parado. Guardado por 7 dias (dub e leg), 2 dias (um dos dois) ou 12 h (nenhum); falha, 10 min. Ajustes → "Recalcular selos dub/leg" refaz tudo.
- **O que pode sumir sem dever**: título dublado só no Brazuca (5 consultas por dia) ou só no FrostStream (bloqueia quem consulta em série): os dois ficam fora desta conferência.

Medido em 22/12/2026 com 60 títulos do Cinemeta (populares e lançamentos): 53 continuam aparecendo e nenhum addon respondeu 429.

## Limitações conhecidas

- **Torrents precisam do streaming server** (o `server.js` do Stremio rodando na rede). Sem ele, o AutoSource só usa fontes HTTP/debrid. Isso afeta Brazuca Torrents, Torrentio, Mico-Leão, KnightCrawler etc. sem debrid.
- **Brazuca Torrents tem cota de 5 consultas por dia por casa.** Ele mesmo informa isso (`X-RateLimit-Limit: 5`, janela de 24 h). Depois da 5ª consulta, só responde `429 Too Many Requests` até o dia seguinte, e cada episódio aberto gasta uma. Por isso as consultas de fundo não usam o Brazuca: Top 10, selo dub/leg dos cartões e fonte do próximo episódio. Também deixam de fora o PC Boost, que repassa a consulta a ele pelo mesmo endereço de internet. Assim a cota fica para os episódios que a pessoa abre. Um addon que responder 429 a uma consulta de fundo sai delas por 12 h (`src/services/AutoSource/limitedAddons.js`).
- Em algumas operadoras o endereço do Torrentio não resolve (bloqueio do provedor). Nessa rede, as fontes vêm só dos outros addons.
- Comet, MediaFusion, Jackettio, Orion, OpenSubtitles PRO e SubDL só funcionam com a URL já configurada (token/conta).
- A detecção de idioma e qualidade é heurística sobre o texto que cada addon escreve. Ajuste os padrões em `parseStream.js` e cubra com teste em `tests/autoSource.spec.js`.

## Integração com o app (feita)

1. Tela de Detalhes (TV): seletor Dublado/Legendado + botão Assistir chamam `selectStreams` com os streams do `MetaDetails` (`src/routes/Details/AutoPlay/useAutoSource.ts`).
2. Player: no erro, ou sem imagem em 15 s (20 s nas reservas; até 45 s, ou 90 s em torrent, se a fonte já está recebendo dados), troca para o próximo stream do mesmo áudio (`PlayerActivity`). Travou no meio: troca depois de 45 s sem receber nada, ou 2 min parado.
3. Legendas: a PT-BR da mesma versão do vídeo, pelo nome do release e pelo hash; sem ela, a PT-BR acertada por uma régua de outra língua (seção "Legenda da mesma versão do vídeo").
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

### Acerto pela régua (sem legenda do Brasil da mesma versão)

Quase nunca há legenda do Brasil feita para um Blu-ray: as que existem são da HDTV ou da WEB-DL. Em Brooklyn Nine-Nine T2E17 (Blu-ray), a melhor PT-BR entrava 1,5 s antes das falas, e outra começava 1 s adiantada e chegava a 2,9 s no fim. Mas o OpenSubtitles quase sempre tem, em outra língua, uma legenda feita para a mesma versão do vídeo. Ela vira a **régua** (`src/routes/Player/subtitleSync.js`):

- **Régua**: legenda de qualquer língua achada pelo hash ou do mesmo grupo do vídeo; senão, da mesma família (Blu-ray, DVD, WEB do mesmo serviço) **confirmada por uma segunda** que bata com ela (até 0,5 s de diferença; cada tradutor marca as falas um pouco diferente). Blu-ray sozinha vale (sai sempre do mesmo disco). HDTV só do mesmo grupo (cada grupo corta a captura num ponto). WEB não é régua de Blu-ray: os intervalos comerciais têm durações diferentes.
- **Medida**: as falas começam nos mesmos instantes em qualquer língua. Um histograma das diferenças entre as falas das duas legendas acha o deslocamento (até ±15 s, também em outra velocidade: 25 × 23,976 quadros, ou escorregando aos poucos). Depois a medida é refeita em trechos de 2 min, porque versões diferentes costumam ter pausas entre os atos de durações diferentes: o deslocamento muda em degraus, e cada degrau é posto na pausa entre falas que casa mais falas.
- **Confiança**: só acerta se boa parte das falas casar (≥ 30%, até 150 ms) e o resultado for pelo menos 2× melhor que ele mesmo deslocado alguns segundos. Legenda de outro episódio casa por acaso, e casa igual em qualquer posição: sai da lista (no T2E17 havia uma do T2E18 com o nome do T2E17). Medido com as legendas reais do T2E17: as do mesmo episódio casam 50–69% (separação ≥ 3,2); as de outro episódio e falas ao acaso, até 36% (separação ≤ 1,7).
- **Escolha**: das 4 primeiras PT-BR, a que casa mais falas com a régua vai na frente, com o acerto (`shift`: `[[instante, ms], …]`, positivo atrasa). Sem régua confiável, sem tempo (a lista acertada tem de chegar em até 6 s, porque o player espera a legenda até 7 s) ou se nenhuma casar, a lista fica como antes. Se a 1ª PT-BR já é do mesmo grupo do vídeo, nada é baixado.
- **Player**: o `SubtitleLoader` desloca os tempos do SRT/WebVTT/SSA antes de entregar ao ExoPlayer (`SubtitleShift`; cada fala anda o deslocamento do seu começo). O logcat (`MyStreamSubtitles`) mostra `legenda acertada pela régua (+1449 a +1644 ms, 19 marcas)`.
- **Resultado no T2E17**: com a régua Blu-ray, 55% das falas da PT-BR ficam a até 150 ms do vídeo e 72% a até 300 ms (antes: 11% e 22%).
- **Legenda de Portugal nunca entra**, nem baixada nem embutida no arquivo, mesmo quando é a única (comum em lançamento). Sem nenhuma do Brasil, o vídeo toca sem legenda e o player avisa na tela. Quem quiser a embutida escolhe no painel "Áudio e legendas".
- Se o próprio arquivo tem legenda do Brasil completa (não a "forçada"), ela ganha: foi feita para aquele arquivo. Se as faixas do vídeo chegam depois da baixada (comum em torrent), o player troca para a embutida assim que elas chegam (`PlayerActivity.preferEmbeddedBrazil`). A baixada fica de reserva para o caso de trocar de fonte. O logcat (`MyStreamPlayer`) diz qual está na tela: `legenda: embutida` ou `legenda: baixada`.

## Contas de legenda (Legendas.net e SubSource)

Os addons quase só têm o OpenSubtitles; lançamento costuma sair antes nestes dois sites. Em **Ajustes** a pessoa entra com a conta do Legendas.net e/ou digita a chave do SubSource (as duas grátis). E-mail, senha e chave são digitados numa janela do Android, ficam cifrados pelo Android Keystore naquela TV e nunca passam pela página.

- `SubtitleProviders.java`: busca e download nos dois sites (episódio pelo nome, arquivo certo do zip). `SubtitleAccounts.java`: contas, limites e cache. `routes/Player/accountSubtitles.js`: pede ao app e espera até 4,6 s.
- **Ordem**: sem legenda do Brasil nos addons, vale a das contas. Havendo do Brasil nos addons, a da conta só passa quando é a da mesma versão do vídeo e a do addon não é. No máximo 4 por vídeo.
- **Limite do dia** (Legendas.net grátis: 15 downloads): a conta pausa até meia-noite, e o player usa a próxima legenda da lista.
- Os testes usam um servidor local que imita as duas APIs; falta conferir com contas de verdade.
