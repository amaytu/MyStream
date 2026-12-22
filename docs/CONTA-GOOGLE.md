# Conta Google — entrar com QR code e sincronizar o histórico

Ao abrir o app, quem ainda não entrou vê a **tela de login**: QR code + código, com pôsteres de filmes e séries passando ao lado e no fundo. No celular, a pessoa lê o QR (ou abre `google.com/device`), digita o código, escolhe a conta e permite. A TV entra sozinha, mostra "Olá, fulano!", traz o histórico e abre o Início. Quem já entrou vai direto para o Início. Nenhuma senha é digitada na TV.

| Situação | O que a tela faz |
|---|---|
| Abriu o app pela 1ª vez | Gera o código sozinha |
| Escolheu **Agora não** | Abre o Início sem conta, com o histórico só nesta TV, e não pergunta de novo. Para entrar depois: Ajustes → Conta Google |
| O código expirou (30 min) | Gera outro sozinha |
| O Google recusou o ID de cliente do app | Avisa e não fica tentando: use **Agora não** |
| Sem internet | Avisa e tenta de novo a cada 10 s |
| Recusou no celular | Mostra o botão **Gerar outro código** |
| Saiu da conta em Ajustes, ou revogou o acesso no Google | Volta para a tela de login |
| APK gerado sem o ID de cliente / navegador de desenvolvimento | Não pede login: abre direto |

Em **Ajustes → Conta Google** ficam a conta conectada, **Sincronizar agora** e **Sair**.

## O que é sincronizado

| Dado | Onde fica no app | Sincroniza? |
|---|---|---|
| Continuar assistindo, progresso de cada filme/episódio, vistos | biblioteca do core (`library_recent` + `library`) | sim |
| Assistir mais tarde | biblioteca do core | sim |
| Dublado/Legendado escolhido por série | `mystream.audioPreference` | sim |
| Qualidade máxima, PC vinculado, selos dub/leg | cada TV | não (são da TV) |

Os dados vão para o **Google Drive da própria pessoa**, na pasta oculta do app (`appDataFolder`): só o MyStream enxerga, ela não aparece no Drive e não ocupa espaço perceptível (um JSON de alguns KB). **Não existe servidor do MyStream.**

## Como funciona

```
 TV                                          Google
 ──                                          ──────
 Ajustes → Entrar com Google
   GoogleAccount.java  ── device/code ─────► oauth2.googleapis.com
                       ◄── user_code + URL ──
   mostra QR + código
                                   celular → google.com/device → código → Permitir
   consulta a cada 5 s ── token ───────────► (authorization_pending … até liberar)
                       ◄── access + refresh token, id_token (nome, e-mail, foto)

 Abertura do app (src/index.js)
   GoogleSync.beforeCoreInit()  ── googlePull ─► Drive appDataFolder/mystream-sync.json
   junta item a item (vence o _mtime mais novo) e grava no localStorage
   ↓ só então o core inicia e lê a biblioteca já atualizada (espera máx. 2,5 s)

 Durante o uso
   player fechou (+4 s) · a cada 3 min com mudanças · app em 2º plano
   → baixa, junta e envia (googlePush): nunca apaga o que outra TV mandou
```

- **Tokens só no lado nativo** (`SharedPreferences` do app); a página recebe apenas nome, e-mail, foto e o estado.
- **Remoções sincronizam**: o core marca o item como `removed` com um `_mtime` novo, então a remoção "vence" a cópia antiga.
- **Instalação nova**: o core apaga a biblioteca na 1ª inicialização (cria o armazenamento). Por isso, numa TV nova, o histórico entra logo depois da 1ª abertura e o app recarrega uma vez.
- **Sair** revoga o acesso no Google; o histórico desta TV continua nela.

Arquivos: `android/.../GoogleAccount.java` (login, tokens, Drive, QR com ZXing), `TvBridge.java` (ponte `google*`), `src/App/LoginGate.tsx` + `loginGateRules.js` (quem vê o login), `src/routes/Login/` (tela de login e pôsteres), `src/services/GoogleSync/` (junção e gatilhos), `src/routes/MyStreamSettings/GoogleAccount.tsx` (Ajustes).

## Tela de login (desempenho)

Os pôsteres vêm do Cinemeta (os mais populares de filmes e séries), ficam guardados por uma semana e, sem internet nem cache, viram blocos de cor. São 10 colunas no fundo (inclinadas, 38% de opacidade) e 2 colunas nítidas ao lado, cada uma um trilho que só anima `transform` (`translate3d`, camada da GPU). O escurecimento é um gradiente estático, sem blur. É a única tela com animação contínua (exceção consciente à regra 8 do `DESIGN-TV.md`): a pessoa só fica nela enquanto entra. Com `prefers-reduced-motion`, fica tudo parado.

## Configurar (uma vez, no Google Cloud)

1. Em [console.cloud.google.com](https://console.cloud.google.com) crie um projeto (ex.: "MyStream").
2. **APIs e serviços → Biblioteca**: ative a **Google Drive API**.
3. **Google Auth Platform → Branding**: nome do app, e-mail de suporte. **Público-alvo**: Externo.
4. **Acesso a dados → Adicionar escopos**: `openid`, `email`, `profile` e `.../auth/drive.appdata`. Todos são **não sensíveis**: não precisam de verificação do Google.
5. **Público-alvo → Publicar app** ("Em produção"). **Importante:** em "Teste", o Google expira o acesso em 7 dias e a TV pede login de novo toda semana.
6. **Clientes → Criar cliente → tipo "TVs e dispositivos de entrada limitada"**. Copie o **ID do cliente** e a **chave secreta**.
7. Entregue os dois ao build do APK, de um destes jeitos:
   - arquivo `android/google.properties` (fora do git):
     ```properties
     GOOGLE_CLIENT_ID=123-abc.apps.googleusercontent.com
     GOOGLE_CLIENT_SECRET=GOCSPX-...
     ```
   - ou segredos do GitHub `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` (usados pelo workflow de Release).

Sem isso o app não pede login (abre direto, sem sincronizar) e a linha "Conta Google" dos Ajustes avisa que esta versão foi gerada sem o ID de cliente.

> A "chave secreta" do tipo TV não é um segredo de verdade (fica dentro do APK, como em qualquer app de TV); o Google trata esse tipo de cliente como público. O que protege a conta é a autorização feita no celular.
