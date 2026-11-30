# MyStream — app Android TV

Casca nativa mínima: um **WebView em tela cheia** com o app web empacotado nos assets, mais o **streaming server** como processo local (opcional).

## Gerar o APK

Pré-requisitos: Node 22+ com pnpm (via `corepack`), Android SDK (platform 34) e o JDK 21 do Android Studio.

```powershell
corepack pnpm build
cd android
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
.\gradlew assembleDebug
```

O APK sai em `android/app/build/outputs/apk/debug/app-debug.apk`. A tarefa `copyWebBuild` copia `../build` para os assets a cada build — rode `pnpm build` antes sempre que mudar o app web.

## Instalar na TV (ADB pelo Wi-Fi)

Com a depuração ativa na TV:

```powershell
adb connect <IP-da-TV>:5555
adb -s <IP-da-TV>:5555 install -r app\build\outputs\apk\debug\app-debug.apk
```

O MyStream aparece no launcher da TV (categoria `LEANBACK_LAUNCHER`).

## Como funciona

| Parte | O quê |
|---|---|
| `MainActivity` | WebView em `https://appassets.androidplatform.net/assets/web/index.html` (os assets servidos como https: o core em WASM e o worker precisam de contexto seguro). Tela cheia, tela sempre ligada. |
| Controle | Setas e OK chegam como teclado. **Voltar** volta uma tela; na raiz, sai do app. **Mic/Busca** abre o reconhecimento de voz do Android (pt-BR) e joga o texto na Busca. |
| `StreamingServerService` | Se existir `jniLibs/<abi>/libstremioserver.so`, roda o servidor em `127.0.0.1:11470` enquanto o app está aberto. Sem ele, o AutoSource usa só fontes HTTP/debrid. |

## Streaming server (Rivulet Engine)

O servidor de torrents é o [Rivulet Engine](https://github.com/rivulet-kodi/rivulet-engine) (MIT), compatível com o `server.js` do Stremio. O binário fica em `app/src/main/jniLibs/armeabi-v7a/libstremioserver.so` (fora do git) e roda em `127.0.0.1:11470` com cache só em RAM (128 MB), porque a TV tem pouco espaço livre.

Para compilar (precisa de Go 1.27+ e do Android NDK r27c):

```powershell
git clone --depth 1 https://github.com/rivulet-kodi/rivulet-engine.git
cd rivulet-engine
$ndk = "$env:LOCALAPPDATA\Android\Sdk\ndk\android-ndk-r27c\toolchains\llvm\prebuilt\windows-x86_64\bin"
$env:CGO_ENABLED = "1"; $env:GOOS = "android"; $env:GOARCH = "arm"; $env:GOARM = "7"
$env:CC = "$ndk\armv7a-linux-androideabi24-clang.cmd"; $env:CXX = "$ndk\armv7a-linux-androideabi24-clang++.cmd"
go build -trimpath -ldflags '-s -w -checklinkname=0 -linkmode=external -extldflags "-pie -lm -static-libstdc++"' -o libstremioserver.so ./cmd/rivulet-engine
```

Copie `libstremioserver.so` para `android/app/src/main/jniLibs/armeabi-v7a/`.

## Conta Google

`GoogleAccount` faz o login sem teclado (OAuth para TVs: QR code + código no celular) e guarda o histórico no Drive do usuário (pasta oculta do app). O ID do cliente vem de `android/google.properties` (fora do git) ou das variáveis `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`. Passo a passo: [docs/CONTA-GOOGLE.md](../docs/CONTA-GOOGLE.md).

## Player nativo

`PlayerActivity` (ExoPlayer/Media3) toca os vídeos: decodifica no hardware AC3/E-AC3/DTS e HEVC, que o WebView da TV não toca. Interface mínima: fundo preto com a logo enquanto carrega; OK mostra a barra de tempo e, de novo, pausa; ◀/▶ segurado anda 10 s → 20 s → 30 s → 45 s → 60 s → 90 s → 2 min por passo. Ao fechar, devolve o ponto onde parou para o app web salvar (Continuar assistindo).

## Pendências

Passo a passo completo de instalação (inclusive para outra IA seguir): [docs/INSTALAR-NA-TV.md](../docs/INSTALAR-NA-TV.md).


- Assinatura: `assembleRelease` assina com a chave de `android/keystore.properties` (fora do git: `storeFile`, `storePassword`, `keyAlias`, `keyPassword`). **Guarde essa chave**: só APKs assinados com ela atualizam as TVs que já têm o app (sem ela, é preciso desinstalar, o que apaga os dados). Sem o arquivo, o build usa a chave de debug da máquina.
- Publicar uma versão: subir `versionCode`/`versionName` em `app/build.gradle`, `pnpm build`, `gradlew assembleRelease` e anexar o APK como `MyStream.apk` numa Release do GitHub (o script `scripts/install-tv.*` baixa sempre a última).
- Testado numa Xiaomi MiTV (Android 11, armeabi-v7a, painel 1080p).
