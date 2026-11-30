# entregas-antigas

Hook de `SessionStart` que avisa sobre entregas antigas em `<projeto>/.claude/`.

- **O que faz:** ao abrir a sessão, lista as pastas de `.claude/` sem mudança há mais de 1 dia. Injeta o aviso no contexto do Claude. Ele avisa o usuário e oferece a limpeza.
- **O que não faz:** não apaga nada.
- **Ignora:** `agents`, `rules`, `skills`, `versionado`, `commands`, `hooks`, `checklist-agents` e `vigia`. As duas últimas se podam sozinhas.
- **Prazo:** a variável `ENTREGAS_ANTIGAS_DIAS` muda o padrão de 1 dia.
- **Instalação:** adicione `node "<caminho>/entregas-antigas.mjs"` ao grupo `SessionStart` de `~/.claude/settings.json`.
