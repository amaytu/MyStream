# Instalar o MyStream numa Smart TV (Android TV) pela depuração

Guia para uma **IA assistente** (ou pessoa) instalar o MyStream numa TV com Android TV / Google TV, do zero. Siga na ordem. Cada etapa diz **o que verificar** antes de seguir.

> **Regras para a IA**
> - Algumas etapas só o usuário pode fazer **na TV, com o controle** (ativar o modo desenvolvedor, aceitar a autorização de depuração). Peça e espere ele confirmar.
> - Peça permissão antes de baixar/instalar ferramentas no computador do usuário.
> - **Nunca** faça commit de `config/default-addons.json` (as URLs dos addons podem ter tokens pessoais). Ele já está no `.gitignore`; confira com `git check-ignore -v config/default-addons.json`.
> - Não invente o IP da TV nem URLs de addons: pergunte ao usuário.

---

## Caminho rápido (recomendado): instalar a versão pronta

Não precisa compilar nada. O APK de cada versão fica nas [Releases do GitHub](https://github.com/amaytu/MyStream/releases/latest) (`MyStream.apk`), e o script de instalação acha a TV na rede sozinho.

**Precisa de:** o computador e a TV **na mesma rede** (Wi-Fi ou cabo), o `adb` instalado ([Android SDK Platform-Tools](https://developer.android.com/tools/releases/platform-tools)) e a depuração ligada na TV (etapa 2 abaixo).

```powershell
# Windows (na pasta do repositório clonado)
powershell -ExecutionPolicy Bypass -File scripts\install-tv.ps1
```

```bash
# Linux
bash scripts/install-tv.sh
```

O script:
1. baixa o APK da última versão;
2. procura na rede local aparelhos com a depuração aberta (porta 5555) e confirma que é uma TV Android;
3. espera o usuário **aceitar "Permitir depuração" na TV** (só na 1ª vez; peça ao usuário e aguarde);
4. instala (por cima da versão anterior, **mantendo os dados**: Continuar assistindo, Assistir mais tarde, escolhas de áudio) e abre o app.

Opções: IP da TV (`-Ip 192.168.0.50` / `bash scripts/install-tv.sh 192.168.0.50`), APK local (`-Apk caminho\MyStream.apk` / `APK=... bash ...`) e, só se aparecer o aviso de assinatura diferente, `-Reinstall` / `REINSTALL=1` (desinstala antes e **apaga os dados do app** naquela TV — confirme com o usuário).

**Verificar:** o script termina com `Pronto: MyStream instalado e aberto em <IP>:5555`, e `adb -s <IP>:5555 shell dumpsys package app.mystream.tv | grep versionName` mostra a versão da Release.

Se o script não achar a TV, siga as etapas abaixo (ligar a depuração, achar o IP, conectar à mão). Para **compilar** o app em vez de usar a versão pronta, siga da etapa 1 em diante.

---

## 0. O que perguntar ao usuário primeiro

1. Qual é a TV (marca/modelo) e se é Android TV / Google TV. (Tizen da Samsung e webOS da LG **não** rodam este APK.)
2. Vai ligar por **cabo USB** ou pela **rede (Wi-Fi/cabo de rede)**? Veja a nota da etapa 2: na maioria das TVs só a rede funciona.
3. Se ele já tem o arquivo `config/default-addons.json` (lista de addons). Sem ele, o app abre, mas não acha fontes.
4. Sistema do computador (Windows ou Linux). Os comandos abaixo usam PowerShell (Windows); no Linux troque `\` por `/` e `.\gradlew` por `./gradlew`.

---

## 1. Ferramentas no computador

| Ferramenta | Para quê | Verificar |
|---|---|---|
| Node.js 22+ (com `corepack`) | build da interface | `node -v` |
| pnpm 11 (via corepack) | dependências | `corepack pnpm -v` |
| Android Studio (traz o JDK 21 em `jbr` e o SDK) | build do APK | `"<Android Studio>\jbr\bin\java" -version` |
| Android SDK Platform 35 + Build-Tools | build do APK | pasta `%LOCALAPPDATA%\Android\Sdk\platforms\android-35` |
| Android SDK Platform-Tools (`adb`) | falar com a TV | `adb version` (no Windows fica em `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe`) |
| Go 1.27+ e Android NDK r27c | **só** se for compilar o servidor de torrents (etapa 4) | `go version` |

O Gradle precisa saber onde está o SDK. Crie `android/local.properties` (já ignorado pelo git) se não existir:

```properties
sdk.dir=C\:\\Users\\<usuario>\\AppData\\Local\\Android\\Sdk
```

---

## 2. Preparar a TV (o usuário faz, com o controle)

1. **Modo desenvolvedor:** Configurações → Preferências do dispositivo → Sobre → clicar **7 vezes** em "Build" (em algumas TVs: Configurações → Sobre → Build). Aparece "Você agora é um desenvolvedor".
2. **Ativar a depuração:** Configurações → Preferências do dispositivo → **Opções do desenvolvedor**:
   - **Depuração USB** (ou "Depuração ADB"): ligar.
   - Para ligar pela rede: **Depuração de rede / ADB pela rede**, se existir. Em várias TVs a "Depuração USB" já libera a porta de rede `5555`.
3. Anotar o **IP da TV**: Configurações → Rede → (rede conectada) → Endereço IP.

> **Cabo USB x rede.** As portas USB das TVs quase sempre são só "host" (para pendrive), então a depuração **por cabo** não funciona na maioria dos modelos. Funciona em TV box/dongles com porta micro-USB/USB-C de dados e em algumas TVs com porta de serviço. Se `adb devices` não mostrar a TV pelo cabo, use a rede (é o caminho testado neste projeto).

### 2a. Pelo cabo USB

```powershell
adb devices
```

A TV mostra **"Permitir depuração USB?"** com a impressão digital do computador. O usuário marca "Sempre permitir deste computador" e confirma. Depois:

```powershell
adb devices        # deve listar o aparelho como "device" (não "unauthorized")
```

### 2b. Pela rede

Computador e TV na mesma rede:

```powershell
adb connect <IP-da-TV>:5555
adb devices        # deve listar <IP-da-TV>:5555  device
```

Na primeira vez a TV pede para **permitir a depuração**; o usuário confirma (e, se aparecer, marca "Sempre permitir"). Se ficar `unauthorized`, rode `adb disconnect` e `adb connect` de novo depois de aceitar.

**Verificar** a arquitetura da TV (importa para o servidor de torrents):

```powershell
adb -s <serial> shell getprop ro.product.cpu.abilist
```

Ex.: `armeabi-v7a,armeabi` (TV de 32 bits, como a Xiaomi MiTV testada) ou `arm64-v8a,armeabi-v7a,armeabi`.

> Use sempre `-s <serial>` (o serial é o que aparece em `adb devices`, ex. `192.168.0.50:5555`) quando houver mais de um aparelho.

---

## 3. Configurar os addons

```powershell
copy config\default-addons.example.json config\default-addons.json
```

Peça ao usuário as URLs dos addons que ele usa (algumas exigem configuração no site do addon e trazem um token na URL) e preencha `transportUrl`. Para conferir:

```powershell
corepack pnpm install
corepack pnpm addons:check
```

O build embute essa lista no app, e ele instala os addons sozinho na primeira abertura.

---

## 4. Servidor de torrents (opcional, mas recomendado)

Sem ele o app só toca fontes HTTP/debrid. O binário **não fica no git** (`android/app/src/main/jniLibs/`). Se o usuário não tiver o arquivo `libstremioserver.so`, compile o [Rivulet Engine](https://github.com/rivulet-kodi/rivulet-engine) (MIT) com o NDK. Para TV **32 bits** (`armeabi-v7a`):

```powershell
git clone --depth 1 https://github.com/rivulet-kodi/rivulet-engine.git
cd rivulet-engine
$ndk = "$env:LOCALAPPDATA\Android\Sdk\ndk\android-ndk-r27c\toolchains\llvm\prebuilt\windows-x86_64\bin"
$env:CGO_ENABLED = "1"; $env:GOOS = "android"; $env:GOARCH = "arm"; $env:GOARM = "7"
$env:CC = "$ndk\armv7a-linux-androideabi24-clang.cmd"; $env:CXX = "$ndk\armv7a-linux-androideabi24-clang++.cmd"
go build -trimpath -ldflags '-s -w -checklinkname=0 -linkmode=external -extldflags "-pie -lm -static-libstdc++"' -o libstremioserver.so ./cmd/rivulet-engine
```

Copie para `android/app/src/main/jniLibs/armeabi-v7a/libstremioserver.so`.

O `MyStream.apk` da Release já traz os dois (32 e 64 bits).

TV **64 bits** que não lista `armeabi-v7a`: compile com `GOARCH=arm64` (sem `GOARM`), `CC=aarch64-linux-android24-clang.cmd` e coloque em `jniLibs/arm64-v8a/`. Se a TV lista `armeabi-v7a`, o binário de 32 bits funciona.

---

## 5. Gerar o APK

Na raiz do repositório:

```powershell
corepack pnpm install
corepack pnpm build
cd android
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
.\gradlew assembleRelease
```

**Verificar:** existe `android/app/build/outputs/apk/release/app-release.apk` (~26 MB com o servidor de torrents).

> **Cópia da chave.** `powershell -ExecutionPolicy Bypass -File scripts\backup-chave.ps1 -Destino E:\Backup` copia a chave das Releases para outro disco e confere a cópia. Sem ela, se o PC pifar, as TVs param de aceitar atualizações.

> **Assinatura.** Um APK compilado em outra máquina sai com outra assinatura, e o Android não deixa atualizar por cima de uma versão assinada com outra chave (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`): seria preciso desinstalar, o que apaga os dados do app. Para TVs que já têm o MyStream da Release, prefira o **caminho rápido**. A chave das Releases fica fora do git (`android/keystore.properties`). A tarefa `copyWebBuild` copia a pasta `build/` para dentro do APK; sempre rode `pnpm build` antes do Gradle quando mudar a interface.

---

## 6. Instalar e abrir

```powershell
adb -s <serial> install -r app\build\outputs\apk\release\app-release.apk
adb -s <serial> shell am start -n app.mystream.tv/.MainActivity
```

**Verificar:**

```powershell
adb -s <serial> shell pidof app.mystream.tv                 # mostra um número = app rodando
adb -s <serial> logcat -d | findstr "MyStreamServer"        # "Streaming server iniciado."
```

O MyStream também aparece na lista de apps da TV. Peça ao usuário para conferir na tela: abre no **Início** com a barra "Buscar · Início · Filmes · Séries…".

Teste rápido de reprodução: abrir um filme → **Assistir dublado/legendado** → deve aparecer a tela preta com a logo e o carregamento, depois o vídeo. Torrents pouco compartilhados podem levar até ~1 minuto na primeira vez.

---

## Problemas comuns

| Sintoma | Causa / solução |
|---|---|
| `adb devices` vazio pelo cabo | A porta USB da TV é só host. Use a rede (etapa 2b). |
| `unauthorized` | O usuário não aceitou o aviso na TV. Peça para aceitar; `adb kill-server` e conectar de novo. |
| `failed to connect ... 5555` | Depuração desligada, IP errado ou TV/PC em redes diferentes. A TV pode ter mudado de IP (reserve um IP fixo no roteador). |
| `INSTALL_FAILED_UPDATE_INCOMPATIBLE` | Há uma versão assinada com outra chave. `adb -s <serial> uninstall app.mystream.tv` e instale de novo (apaga os dados do app). |
| `INSTALL_FAILED_INSUFFICIENT_STORAGE` | Pouco espaço na TV. Libere espaço; o app usa cache só na RAM para os torrents. |
| Abre, mas não acha fontes | `config/default-addons.json` vazio ou URLs erradas no momento do build. Corrija e gere o APK de novo. |
| Só tocam fontes HTTP / "precisam do servidor" | Falta o `libstremioserver.so` para a arquitetura da TV (etapa 4). |
| Git Bash no Windows estraga caminhos em `adb shell` | Prefixe com `MSYS_NO_PATHCONV=1` ou use o PowerShell. |
| Ver o que a TV está mostrando | `adb -s <serial> exec-out screencap -p > tela.png` |
| Depurar a interface (WebView) | Só no APK de debug (`gradlew assembleDebug`): `adb -s <serial> forward tcp:9222 localabstract:webview_devtools_remote_<pid>` e abrir `chrome://inspect` no Chrome do PC. |

## Atualizar depois

Para uma versão nova: `git pull`, repetir as etapas 5 e 6 (`install -r` mantém os dados: Continuar assistindo, Assistir mais tarde e as escolhas de áudio).
