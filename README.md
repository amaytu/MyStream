# MyStream

Media center pessoal baseado no **[Stremio Web](https://github.com/Stremio/stremio-web)** — uma interface React que roda addons de catálogo, biblioteca, "Continuar assistindo", legendas e Chromecast, instalável como PWA.

> Este projeto é um fork do Stremio Web (© 2017-2026 Smart Code OOD), distribuído sob a licença **GPL-2.0**. Veja [NOTICE.md](NOTICE.md) para a origem do código e o que foi alterado.

## Como rodar

Requisitos: [Node.js](https://nodejs.org) 22+ e [pnpm](https://pnpm.io/installation) 11+.

```bash
pnpm install
pnpm start          # dev server em http://localhost:8080
```

| Comando | Descrição |
|---|---|
| `pnpm start` | Servidor de desenvolvimento com hot reload |
| `pnpm run start-prod` | Servidor de desenvolvimento em modo produção |
| `pnpm run build` | Build de produção (pasta `build/`) |
| `pnpm test` | Testes (Jest) |
| `pnpm run lint` | ESLint |

### Docker

```bash
docker build -t mystream .
docker run -p 8080:8080 mystream
```

## Arquitetura

```mermaid
flowchart LR
    UI["React UI<br>(este repo)"] <--> Core["stremio-core<br>Rust → WASM, Web Worker"]
    Core <--> API["API de contas/sync"]
    Core <--> Addons["Addons"]
    UI --> Video["stremio-video"]
```

- **`src/`** — UI em React (rotas em `src/routes`, componentes em `src/components`, serviços em `src/services`).
- **`@stremio/stremio-core-web`** — o "cérebro" (estado, protocolo de addons, biblioteca, sync), em Rust compilado para WASM. Vem do npm.
- **`@stremio/stremio-video`** — abstração de player.

A conta, a sincronização e o catálogo de addons continuam usando a API do Stremio através do `stremio-core-web`.

## Sincronizar com o upstream

O código foi importado a partir do commit registrado em [NOTICE.md](NOTICE.md). Para trazer novidades do Stremio:

```bash
git remote add upstream https://github.com/Stremio/stremio-web.git
git fetch upstream development
git merge upstream/development --allow-unrelated-histories   # só na primeira vez precisa da flag
```

Resolva os conflitos mantendo o branding do MyStream (`package.json`, `manifest.json`, `src/index.html`, `README.md`).

## Licença

GPL-2.0 — veja [LICENSE.md](LICENSE.md). Qualquer versão distribuída do MyStream precisa manter esta licença, os avisos de copyright nos arquivos e disponibilizar o código-fonte.
