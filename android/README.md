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

## Streaming server (pendente)

1. Compilar o **stremio-server-go** para a ABI da TV (`arm64-v8a` ou `armeabi-v7a` — ver os dados levantados por ADB, seção 7 do contexto):
   `GOOS=android GOARCH=arm64 CGO_ENABLED=0 go build -o libstremioserver.so`
2. Copiar para `android/app/src/main/jniLibs/arm64-v8a/libstremioserver.so` (pasta fora do git).
3. **A verificar:** as variáveis de ambiente que o servidor lê (`APP_PATH`, `CACHE_PATH`, `NO_CORS` foram copiadas do `server.js` oficial) e se ele sobe na porta 11470.

## Pendências

- Ícone e banner são provisórios ("MS" em laranja); trocar pela identidade final.
- Assinatura: o release usa a chave de debug. Para distribuir, criar uma keystore própria.
- Não testado em aparelho ainda.
