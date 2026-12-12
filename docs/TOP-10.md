# Top 10 — os mais assistidos agora

No topo de **Filmes**, **Séries**, **Animes**, de cada **Tema** (Ação, Terror, Suspense, Romance…) e de **Lançamentos** aparece a fileira **TOP 10** com números grandes ao lado da capa.

## Como a lista é montada

1. **Candidatos**: os 30 primeiros do próprio catálogo da tela (Cinemeta "Popular"/"Lançamentos", já filtrado pelo gênero do Tema, ou o catálogo do Anime Kitsu).
2. **O que está sendo visto agora**: filme → as fontes do próprio filme; série/anime → as fontes do **episódio lançado mais recentemente** (o app lê a lista de episódios no add-on do catálogo; episódios futuros e especiais ficam de fora).
3. **Quantas pessoas**: pergunta aos add-ons de torrent instalados (até 4, sem o PC Boost e sem os de cota pequena, como o Brazuca; veja [AUTO-SOURCE.md](AUTO-SOURCE.md)) e soma os seeds das **5 maiores fontes distintas** (o mesmo torrent em dois add-ons conta uma vez). Assim, um título com 80 lançamentos minúsculos não passa na frente de um com 3 enormes.
4. **Ordem**: mais seeds primeiro; empate segue a ordem do catálogo. Com menos de 5 títulos com seeds, a fileira não aparece.

## Custo na TV

- 2 consultas por vez, 6 s de limite cada, só com o controle parado (não disputa com a navegação).
- Resultado guardado por **6 horas** por catálogo/tema: nas próximas visitas a fileira aparece na hora.
- Na 1ª visita a uma categoria/tema a conta roda em segundo plano e a fileira **não aparece**; ela aparece pronta a partir da **próxima visita** (nunca surge no meio da navegação, empurrando a grade).

Código: `src/services/TopTen/` (regras puras em `score.js`, testadas em `tests/topTen.spec.js`) e `src/routes/Discover/TopTen/` (fileira).
