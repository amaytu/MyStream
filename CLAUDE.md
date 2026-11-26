# MyStream — instruções do projeto

- App para Smart TV baseado no Stremio Web (GPL-2.0). Mantenha os cabeçalhos de copyright; arquivos novos em `src/` começam com `// Copyright (C) 2026 MyStream contributors — GPL-2.0` (verificado por `tests/copyright.spec.js`).
- Design: siga `docs/DESIGN-TV.md` (direção Cinema, 80% desempenho / 20% animação). Anime só `transform`/`opacity`; sem blur.
- Addons são invisíveis ao usuário: a escolha de fonte é do AutoSource (`docs/AUTO-SOURCE.md`, `src/services/AutoSource`). Não reintroduza telas de gerenciamento de addons.
- Nunca faça commit de `config/default-addons.json` (contém tokens).
