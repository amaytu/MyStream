# Perfis, Início e atualização automática

## Perfis ("Quem está assistindo?")

A cada abertura do app (depois do login), a TV pergunta **quem está assistindo**. Cada perfil tem o próprio **Continuar assistindo**, progresso, vistos, **Assistir mais tarde** e escolhas Dublado/Legendado. Até 5 perfis.

- **Adicionar perfil**: nome digitado no teclado da tela (as iniciais viram maiúsculas sozinhas). O perfil novo já ganha uma **foto sorteada**.
- **Gerenciar perfis → escolher um** (como na Netflix): tela **Editar perfil** com
  - **Trocar foto**: grade com imagens dos filmes e séries em alta (a mesma lista do Cinemeta da tela de login, guardada por uma semana), recortadas no quadrado; **Sortear** escolhe uma ao acaso e **Só a inicial** volta para a letra sobre a cor;
  - **nome** (abre o teclado da tela);
  - **Excluir perfil** (não dá para excluir o perfil em uso: entre em outro antes).
  Nada muda até apertar **Salvar**. Edições e exclusões chegam às outras TVs: na sincronização vale a edição mais nova (`updatedAt` do perfil). Se uma foto não carregar (sem internet), aparece a inicial.
- **Perfil infantil**: liga e desliga ao criar o perfil ou em Editar perfil. Detalhes abaixo.
- **Ajustes → Perfil → Trocar perfil**: volta para a escolha.
- O primeiro perfil recebe o primeiro nome da conta Google e fica com o histórico que a TV já tinha.

Como funciona: o core do Stremio só conhece uma biblioteca (`library_recent`/`library` no localStorage). O perfil em uso mora nessas chaves e os outros ficam guardados em `mystream.profile.<id>`. Trocar de perfil marca a troca e recarrega o app; **antes de o core iniciar**, os dados trocam de lugar (`src/services/Profiles`). Escolher o perfil que já está em uso não recarrega nada.

Com a conta Google, todos os perfis sincronizam (arquivo da nuvem v2; o formato antigo v1 vira o perfil "Principal").

### Perfil infantil

Início, Filmes, Busca e Top 10 mostram só o que é para criança ou para a família, e que também dá para assistir em português. O menu fica com Buscar, Início, Filmes, Assistir mais tarde e Ajustes.

- **Como decide**: pelos gêneros do TMDB, que vêm junto com o nome em português. Filme precisa ter "Família"; série, "Kids" ou "Animação" com "Família". Terror, crime, suspense e guerra nunca entram. Os gêneros do Cinemeta não servem: "Toy Story" e "Festa da Salsicha" têm os mesmos.
- **Na dúvida, esconde**: título sem gênero, anime do Kitsu ou serviço fora do ar.
- **O que não faz**: não pede senha para trocar de perfil nem para abrir os Ajustes, e não usa classificação indicativa (o serviço não informa). Alguns títulos livres ficam de fora por não terem "Família" no TMDB, como Harry Potter.
- **Continuar assistindo** e **Assistir mais tarde** não são filtrados: ligar o modo infantil num perfil antigo mantém o que já estava lá. Prefira criar um perfil novo.
- **Início**: filmes de Família e Animação (Cinemeta) e o catálogo "Kids" do TMDB para séries, guardados à parte (`services/HomeCatalogs/kids.js`).

Código: `services/Kids` (regra e cache) e `services/Watchable` (filtro das telas). A marca `kids` fica no perfil e sincroniza com ele.

## Início

O menu fica à esquerda (◀ abre, ▶ volta para o conteúdo) e o Início tem, nesta ordem:

- **Banner de destaques**: os populares do momento (filmes e séries intercalados). ◀ ▶ trocam de destaque, o próximo aparece à direita e **Assistir** (OK) abre o título, com Dublado/Legendado em foco.
- **Recomendado pra você**: primeiro, títulos parecidos com os 2 que você viu por último (os populares dos gêneros de cada um, até 3 gêneros, pelo Cinemeta; quem aparece em mais de um gênero sobe). Depois, completando, os populares. Fica de fora o que você já está vendo. As recomendações ficam guardadas por 24 h.
- **Continuar assistindo**. O cartão em foco mostra a cena do episódio em que você parou (Metahub, só séries com id do IMDb; desligada quando "ocultar spoilers" está ligado). Série com episódio novo já lançado ganha na capa o selo **"Novo episódio"** (ou "Novos episódios"); ele também aparece em "Assistir mais tarde" e nas outras fileiras, e no lugar do selo de "assistido". Conta o episódio lançado depois da última vez que você assistiu à série. Para as séries salvas em "Assistir mais tarde", quem descobre os episódios é o core, na abertura do app (no máximo a cada 6 h). O core ignora as séries que estão só no Continuar assistindo (vistas sem salvar). Para essas, a página faz a mesma conta, sem contar o episódio em que você está (`src/services/NewEpisodes/continueWatching.js`): um pedido ao catálogo de últimos episódios (Cinemeta, ou Kitsu para animes) para todas elas, guardado por 6 h. O selo some quando você abre a série no player.
- **Filmes recentes** e **Séries recentes**: lançamentos do ano (e do anterior, no começo do ano), pelo Cinemeta.
- **Animes recentes**: os animes em exibição (Kitsu).

Todas as fileiras, menos "Continuar assistindo", só mostram o que dá para assistir em português ([AUTO-SOURCE.md](AUTO-SOURCE.md)); na primeira vez elas vão se completando aos poucos.

Banner e lançamentos ficam guardados por 6 h (`services/HomeCatalogs`). Com algo guardado, o Início abre na hora e atualiza por trás para a próxima visita (nada troca enquanto você navega).

### Em português

Títulos, sinopses, logos e episódios vêm em português do TMDB, pelo addon público do ElfHosted, sem chave (`services/PtBr`). O nome de cada cartão é buscado quando ele aparece na tela e fica guardado na TV. Sem tradução, fica o texto original. Se o serviço falhar 3 vezes seguidas, o app para de tentar por 10 min.

## Atualização automática

A TV consulta a última Release do GitHub (no máximo a cada 6 h, ao voltar para o app). Com versão nova, aparece o aviso **"Nova versão do MyStream"** com as novidades da Release:

- **Atualizar agora**: baixa o `MyStream.apk` (com a barra de progresso) e abre o instalador do Android. Na primeira vez, a TV pede para permitir "instalar apps desconhecidos" para o MyStream.
- **Depois**: o aviso daquela versão some por 1 dia.
- **Ajustes → Sobre**: versão instalada, situação com o dia e a hora da última conferência, e **Procurar atualização**. O app só oferece uma versão mais nova que a instalada.

Para publicar uma versão:

1. suba `versionCode` e `versionName` em `android/app/build.gradle` (e `version` em `package.json`);
2. no GitHub, **Actions → Release → Run workflow** na `main`, com **Publicar** marcado. Ou, pelo terminal, `gh workflow run release.yml --ref main -f publicar=true`.

O workflow cria a tag e a Release com o `MyStream.apk`. O pacote do PC Boost (Windows) entra depois; se ele falhar, a TV recebe a atualização do mesmo jeito. Sem o segredo da chave, o workflow falha com o motivo: as TVs não receberiam nada.

O APK precisa ser assinado com a **mesma chave** das versões anteriores (segredo `ANDROID_KEYSTORE_BASE64`), senão o Android não instala por cima. O segredo não pode ser lido de volta: guarde uma cópia da chave fora do PC com `scripts/backup-chave.ps1`.

Código: `AppUpdater.java` (GitHub, download, instalador), `src/services/AppUpdate`, `src/App/TvUpdatePrompt.tsx`.
