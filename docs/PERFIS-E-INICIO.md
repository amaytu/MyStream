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

Depois de **Continuar assistindo**:

- **Novos episódios**: um cartão por série/anime da sua biblioteca que ganhou episódio novo, já com "T2 · E5" e abrindo direto no episódio. Quem descobre os episódios é o core (notificações puxadas na abertura); o app só busca nome e capa (guardados por 12 h).
- **Porque você assistiu X**: para os 2 títulos vistos por último, os populares dos gêneros dele (até 3 gêneros, pelo Cinemeta). Quem aparece em mais de um gênero sobe; fica de fora o que você já está vendo. Guardado por 24 h.

Como o Top 10, essas fileiras **só aparecem prontas**: o que falta é buscado em segundo plano e entra na próxima visita ao Início (nenhuma fileira surge no meio da navegação).

## Atualização automática

A TV consulta a última Release do GitHub (no máximo a cada 6 h, ao voltar para o app). Com versão nova, aparece o aviso **"Nova versão do MyStream"** com as novidades da Release:

- **Atualizar agora**: baixa o `MyStream.apk` (com a barra de progresso) e abre o instalador do Android. Na primeira vez, a TV pede para permitir "instalar apps desconhecidos" para o MyStream.
- **Depois**: o aviso daquela versão some por 1 dia.
- **Ajustes → Sobre**: versão instalada, situação e **Procurar atualização**.

Para publicar uma versão: suba `versionName` em `android/app/build.gradle`, crie a tag (`git tag v1.4.0 && git push origin v1.4.0`) e o workflow de Release anexa o `MyStream.apk`. O APK precisa ser assinado com a **mesma chave** (segredo `ANDROID_KEYSTORE_BASE64`), senão o Android não instala por cima.

Código: `AppUpdater.java` (GitHub, download, instalador), `src/services/AppUpdate`, `src/App/TvUpdatePrompt.tsx`.
