# Perfis, Início e atualização automática

## Perfis ("Quem está assistindo?")

A cada abertura do app (depois do login), a TV pergunta **quem está assistindo**. Cada perfil tem o próprio **Continuar assistindo**, progresso, vistos, **Assistir mais tarde** e escolhas Dublado/Legendado. Até 5 perfis.

- **Adicionar perfil**: nome digitado no teclado da tela (as iniciais viram maiúsculas sozinhas). O perfil novo já ganha uma **foto sorteada**.
- **Gerenciar perfis → escolher um** (como na Netflix): tela **Editar perfil** com
  - **Trocar foto**: grade com imagens dos filmes e séries em alta (a mesma lista do Cinemeta da tela de login, guardada por uma semana), recortadas no quadrado; **Sortear** escolhe uma ao acaso e **Só a inicial** volta para a letra sobre a cor;
  - **nome** (abre o teclado da tela);
  - **Excluir perfil** (não dá para excluir o perfil em uso: entre em outro antes).
  Nada muda até apertar **Salvar**. Edições e exclusões chegam às outras TVs: na sincronização vale a edição mais nova (`updatedAt` do perfil). Se uma foto não carregar (sem internet), aparece a inicial.
- **Ajustes → Perfil → Trocar perfil**: volta para a escolha.
- O primeiro perfil recebe o primeiro nome da conta Google e fica com o histórico que a TV já tinha.

Como funciona: o core do Stremio só conhece uma biblioteca (`library_recent`/`library` no localStorage). O perfil em uso mora nessas chaves e os outros ficam guardados em `mystream.profile.<id>`. Trocar de perfil marca a troca e recarrega o app; **antes de o core iniciar**, os dados trocam de lugar (`src/services/Profiles`). Escolher o perfil que já está em uso não recarrega nada.

Com a conta Google, todos os perfis sincronizam (arquivo da nuvem v2; o formato antigo v1 vira o perfil "Principal").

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
- **Ajustes → Sobre**: versão instalada, situação e **Procurar atualização**.

Para publicar uma versão: suba `versionName` em `android/app/build.gradle`, crie a tag (`git tag v1.4.0 && git push origin v1.4.0`) e o workflow de Release anexa o `MyStream.apk` (sem o segredo da chave, ele falha com o motivo: as TVs não receberiam nada). O APK precisa ser assinado com a **mesma chave** (segredo `ANDROID_KEYSTORE_BASE64`), senão o Android não instala por cima.

Código: `AppUpdater.java` (GitHub, download, instalador), `src/services/AppUpdate`, `src/App/TvUpdatePrompt.tsx`.
