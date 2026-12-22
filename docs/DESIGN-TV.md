# MyStream TV — guia de design (direção "Cinema")

Direção escolhida: **A · Cinema** — hero imersivo do título em foco + fileiras de capas, menu de ícones à esquerda. Referência visual: [canvas de design](https://claude.ai/artifact/5pgWqUwDaxgiZJ13412XuD).

**Prioridade: 80% desempenho, 20% animação.** Smart TVs têm CPU fraca e pouca memória. Uma animação que derruba frames é pior que nenhuma.

## Tokens

| Token | Valor | Uso |
|---|---|---|
| `bg` | `#0C0D10` | Fundo |
| `surface` | `#14161A` / `#1E2128` | Teclas, chips, cartões vazios |
| `text` | `#F4F4F6` | Texto principal |
| `text-muted` | `#8E929F` | Metadados (contraste 6,2:1 no fundo) |
| `accent` | `#D8D2C7` (champagne) | Progresso, opção ligada, etiquetas |
| `focus` | `#FFFFFF` | Anel de foco |
| Display | Bricolage Grotesque | Títulos do hero e das telas |
| Números | JetBrains Mono | Tempo no player |
| Texto | Plus Jakarta Sans 400–700 | Todo o resto; **mínimo 20 px** a 1080p |

Layout pensado em 1920×1080; escalar pela `font-size` da raiz para TVs que expõem viewport 1280×720. Área segura de overscan: 96 px nas laterais e 54 px em cima e embaixo para conteúdo essencial.

## Navegação por controle

- Toda tela tem **um** elemento focado, sempre visível; o foco inicial é previsível (ex.: botão "Assistir").
- Navegação espacial (◀▶▲▼) via `spatial-navigation-polyfill`, que já vem no projeto. Voltar sempre sobe um nível; no Início, Voltar abre o menu.
- Fileiras rolam para manter o item focado na 2ª posição visível, não no centro.
- Busca: teclado A–Z/0–9 em grade 6×6, sugestões com autocompletar, **Mic** para busca por voz.
- Rodapé de dicas (◀▶▲▼ Navegar · OK Selecionar · Voltar · Mic) só nas telas de nível superior.

## Regras de desempenho (obrigatórias)

1. **Animar só `transform` e `opacity`.** Nunca `width/height/top/left`, `box-shadow`, `filter` ou `background`.
2. **Sem `backdrop-filter` e sem `blur`.** Gradientes de escurecimento do hero são estáticos.
3. **Foco:** `transform: scale(1.08)` + anel. A sombra fica num pseudo-elemento pré-renderizado e só a `opacity` dele muda.
4. **Fileiras virtualizadas:** renderizar só os itens visíveis + 2 de cada lado. A rolagem é `translate3d` no trilho, não `scrollLeft`.
5. **Tecla segurada:** acima de ~8 movimentos/s, desliga transições (classe `is-fast-nav`) e só atualiza o hero quando o usuário para (debounce de 250 ms).
6. **Imagens:** pedir o tamanho certo (capa ≈ 300 px de largura, backdrop ≤ 1280 px), `loading="lazy"`, `decoding="async"`, cor sólida de placeholder, no máximo ~60 imagens decodificadas em memória.
7. `will-change` apenas no item focado e no trilho que está se movendo; `contain: layout paint` em cada cartão e fileira.
8. Nada de animação em loop ou autoplay de trailer na grade. (Exceção: a tela de login da abertura, com colunas de pôsteres que só animam `transform` — ver `docs/CONTA-GOOGLE.md`.)

## Animações (os 20%)

| Elemento | Duração | Curva |
|---|---|---|
| Foco (escala + anel) | 150 ms | `cubic-bezier(0.2, 0, 0, 1)` |
| Rolagem da fileira | 200 ms | mesma |
| Troca do hero (crossfade) | 250 ms, após o debounce | `ease-out` |
| Abrir detalhes/tela | 200 ms (fade + 16 px de translate) | mesma |
| Frase do carregamento do player | troca a cada 2,8 s, com fade de 180 ms | padrão |

**Textos de carregamento:** enquanto o player carrega, aparecem frases de cinema ("Calibrando o projetor…", "Estourando a pipoca…"), nunca avisos de erro. A troca automática de fonte vai só para o log. Mensagem de erro na tela só quando o player desiste e fecha.

**Modo desempenho** (Ajustes, e automático com `prefers-reduced-motion` ou TV fraca): desliga o crossfade do hero e as transições de tela; mantém só a escala do foco.

## Metas

- 60 fps na navegação; nunca abaixo de 30 fps na TV mais fraca suportada.
- Resposta ao controle < 100 ms.
- Tela inicial utilizável em < 3 s após o carregamento.
- Memória do app < 300 MB.
