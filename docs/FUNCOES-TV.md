# MyStream TV — funções pedidas

> Princípio: app **didático como a Netflix**. Qualquer pessoa usa sem explicação; tudo intuitivo e responsivo no controle remoto. Na dúvida, menos opções.

## Ordem de trabalho

1. Telas principais utilizáveis na TV (Início, Busca, Filmes, Séries, **Assistir mais tarde**, Detalhes, Player).
2. App Android TV (WebView + Rivulet Engine embutido).
3. Funções abaixo.

## 1. Assistir mais tarde

- Botão **+** nos Detalhes (e no hero do Início) salva filme ou série.
- **Assistir mais tarde** é item do menu lateral, ao lado de Filmes, Séries e Buscar (substitui "Minha lista").

## 2. Saída automática da lista

- Começou a assistir um item da lista: ele **sai de Assistir mais tarde** e vai para **Continuar assistindo**.
- Terminou: sai das duas. "Terminou" não é 100% da duração, por causa dos créditos:
  - filme: ≥ 92% assistido **ou** faltando ≤ 7 min (o que vier primeiro);
  - episódio: ≥ 95% **ou** faltando ≤ 2 min; série só sai quando o último episódio disponível termina.
  - Se o addon informar início dos créditos, isso tem prioridade sobre as regras acima.

## 3. Avançar/voltar segurando ◀ ▶

- Toque curto: ±10 s.
- Segurando: o salto cresce a cada segundo pressionado, de **10 s até 2 min** por passo (10, 20, 30, 45, 60, 90, 120 s), para frente (▶) e para trás (◀).
- Durante a busca mostra só a barra de progresso com a posição-alvo; o vídeo salta para a posição ao soltar (não reproduz acelerado, que pesa na TV fraca).

## 4. Player limpo

- À vista, só: **pausar/continuar** e **avançar/voltar**. O conteúdo já é PT-BR dublado ou legendado, escolhido antes de tocar.
- **Áudio e legendas** (▼ com a barra aparecendo, MENU ou a tecla de legendas): lista as faixas do arquivo e permite desligar a legenda. Para quando a faixa escolhida sozinha não é a certa.
- Barra de progresso aparece ao apertar qualquer tecla e some em 3 s.
- **Episódio na tela**: ao lado do nome da série aparece a etiqueta e o nome do episódio, "T1EP1 · Piloto" (em português quando o TMDB tem). Sem nome de verdade no addon ("Episode 1"), fica só "T1EP1". O nome vai num campo separado (`episodeTitle`): a etiqueta continua sendo a chave de qual episódio está tocando.
- **Progresso salvo enquanto toca**: o player nativo manda o ponto atual para a página a cada 15 s e na hora em que o app sai da tela (Home, TV desligando). O Continuar assistindo não depende de o player fechar pelo Voltar. Logo depois do "Próximo episódio" o player já toca o seguinte: o tempo só é salvo no episódio que a página tem carregado (etiqueta "T2EP4"), nunca no anterior.
- **Próximo episódio**: com a fonte já escolhida (30 s depois de começar), a página vai direto para o player do próximo, com a mesma fonte que o player nativo já está tocando. Sem fonte pronta, a tela do episódio escolhe e começa sozinha (mesmo sem Dublado/Legendado salvo para o título). Se em 45 s nada chegar, o player avisa e volta para a tela do episódio, com os botões para escolher.
- Opções que podem ser adicionadas depois (só se o usuário pedir):
  - **Próximo episódio** automático nos créditos (com "Pular" de 10 s);
  - **Pular abertura** (quando houver marcação);
  - **Trocar fonte** escondido, só se a atual travar (hoje o AutoSource já troca sozinho).
