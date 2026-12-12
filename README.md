# MyStream

O MyStream é uma versão do **[Stremio](https://github.com/Stremio/stremio-web)** feita para a **TV**. Ele foi pensado para o controle remoto e para ser simples como os apps de streaming: você escolhe o filme, a série ou o anime, aperta **Assistir dublado** ou **Assistir legendado**, e o app encontra sozinho a melhor fonte e começa a tocar. Não precisa configurar addon nem escolher link. Tudo aparece em português: títulos, sinopses, episódios e legendas. Quando algo não existe em português, aparece o original. É código aberto (GPL-2.0), baseado no Stremio Web.

![Início do MyStream](docs/screenshots/inicio.png)

## Como funciona

| | |
|---|---|
| ![Quem está assistindo?](docs/screenshots/perfis.png) | ![Início](docs/screenshots/inicio.png) |
| **1. Escolha o perfil.** Cada pessoa da casa tem o próprio Continuar assistindo e a própria lista. | **2. Início.** ◀ ▶ passam os destaques; ▼ desce para as fileiras. |
| ![Menu lateral](docs/screenshots/menu.png) | ![Fileiras do Início](docs/screenshots/fileiras.png) |
| **3. Menu.** ◀ abre o menu: Buscar, Filmes, Séries, Animes, Temas, Assistir mais tarde e Ajustes. | **4. Continue de onde parou** e veja os filmes, séries e animes mais recentes. |
| ![Filmes](docs/screenshots/filmes.png) | ![Busca](docs/screenshots/busca.png) |
| **5. Navegue.** Cada capa já diz se tem `dub`, `leg` ou os dois. | **6. Busque** com o teclado feito para o controle. |
| ![Tela de um filme](docs/screenshots/filme.png) | ![Tela de uma série](docs/screenshots/serie.png) |
| **7. Escolha dublado ou legendado.** O app acha a melhor fonte (idioma, qualidade e velocidade) e já abre o player. | **8. Séries:** temporadas e episódios. Escolheu o áudio uma vez, os próximos episódios já abrem tocando. |

![Player](docs/screenshots/player.png)

**9. Assista.** O player mostra o tempo que falta e a hora em que termina. As legendas em português entram sozinhas, e o botão **Próximo episódio** aparece nos créditos.

## Como instalar na TV

Funciona em TVs e aparelhos com **Android TV / Google TV**: Sony, TCL, Philips, Xiaomi, Chromecast com Google TV, TV box etc. TVs Samsung (Tizen) e LG (webOS) **não** rodam o app.

### Pela própria TV (sem computador)

1. Na TV, abra a **Play Store** e instale o app **Downloader** (da AFTVnews).
2. Abra o **Downloader**, digite este endereço e confirme:

   ```
   https://github.com/amaytu/MyStream/releases/latest/download/MyStream.apk
   ```

3. Quando o download terminar, toque em **Instalar**. Na primeira vez, a TV avisa que o Downloader não tem permissão para instalar apps: toque em **Configurações**, ative o **Downloader** na lista **Instalar apps desconhecidos**, volte e toque em **Instalar** de novo.
   Se o aviso não aparecer, essa lista fica em **Configurações → Preferências do dispositivo → Segurança e restrições** (no Google TV: **Configurações → Apps → Segurança e restrições**).
4. Toque em **Abrir**. Na primeira vez aparece um **QR code**: aponte a câmera do celular e entre com a sua conta Google. O histórico (Continuar assistindo, Assistir mais tarde, episódios vistos) fica salvo na sua conta e aparece em qualquer TV com o app.
5. Escolha ou crie o seu **perfil**. Pronto! Se quiser, apague o arquivo baixado no Downloader.

Depois disso, o MyStream **se atualiza sozinho**: quando sai uma versão nova, a TV avisa e instala com um clique.

### Pelo computador

1. Na TV, ligue o **modo desenvolvedor**: em **Configurações → Preferências do dispositivo → Sobre** (no Google TV: **Configurações → Sistema → Sobre**), clique 7 vezes em **Build do SO do Android TV** (perto do fim da lista).
2. Em **Configurações → Preferências do dispositivo → Opções do desenvolvedor**, ligue a **Depuração USB** (ou **Depuração de rede**).
3. Com o computador e a TV na mesma rede, baixe este repositório e rode o script. Ele acha a TV na rede, baixa a última versão e instala:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\install-tv.ps1
   ```

   No macOS ou Linux: `bash scripts/install-tv.sh`.
4. Na TV, aceite **Permitir depuração** quando aparecer. O app abre sozinho no fim.

O passo a passo completo, inclusive para compilar o app, está em [docs/INSTALAR-NA-TV.md](docs/INSTALAR-NA-TV.md).
