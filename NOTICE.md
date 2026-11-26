# NOTICE

MyStream é um trabalho derivado do **Stremio Web**.

- Projeto original: https://github.com/Stremio/stremio-web
- Copyright © 2017-2026 Smart Code OOD
- Licença: GNU General Public License v2.0 (ver `LICENSE.md`)
- Importado a partir do commit `39897a627acbcb6226c453e600af2766256f3316` (branch `development`, 26/11/2026)

"Stremio" é marca da Smart Code OOD. MyStream não é afiliado, endossado ou mantido pela Smart Code OOD.

## Alterações em relação ao original

- Nome/branding: `package.json`, `manifest.json` (PWA), `src/index.html` (título), `Dockerfile` e `README.md`.
- Removido `.well-known/apple-app-site-association` (vinculado ao app iOS oficial do Stremio) e a cópia dele no `webpack.config.js`.
- Removidos workflows de GitHub Pages/release/auto-assign e templates de issue do upstream; o workflow `build.yml` agora roda build, testes e lint na branch `main`.

Os cabeçalhos de copyright originais nos arquivos-fonte foram mantidos, como exige a GPL.
