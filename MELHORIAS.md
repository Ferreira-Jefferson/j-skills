# Melhorias

Este arquivo registra as melhorias no meu ambiente do Claude Code. Cada entrada diz o
que mudou, por que mudou e o benefício. O detalhe e a instalação ficam no README da
pasta de cada item.

Para registrar uma melhoria nova, ponha a entrada no topo, com a data.

---

## 2026-11-30 — Compact automático em 200 mil tokens

**Pasta:** [configuracoes/compact-200k/](configuracoes/compact-200k/)

**Problema.** Com janela de 1 milhão, o Claude Code só compactava perto de 967 mil
tokens. O compact por inatividade só dispara depois de cerca de 54 minutos parado.
A conversa crescia até 900 mil antes de qualquer compact.

**O que mudou.**

- `autoCompactWindow: 233000`: o compact automático dispara em ~200 mil tokens.
- Hook `PreCompact` com [instrucoes.md](configuracoes/compact-200k/instrucoes.md): o
  resumo guarda objetivo, decisões, correções, arquivos, pendências, erros e termos.
- Instalador (`instalar.mjs`) para aplicar a regra em outro computador com um comando.

**Benefício.** O contexto fica sempre enxuto. Cada mensagem custa menos, e as
respostas têm mais foco. O resumo guarda o que importa para continuar. A última
resposta continua inteira depois do compact.

---

## 2026-11-30 — Ferramentas vigia e quadro no repositório

**Pastas:** [ferramentas/vigia/](ferramentas/vigia/) e [ferramentas/quadro/](ferramentas/quadro/)

**Problema.** As duas ferramentas existiam só numa pasta local (`study/JSkills`). Num
computador novo, elas não existiam.

**O que mudou.** As duas ferramentas entraram no repositório, com testes e README.

- **vigia:** observa um processo longo sem gastar LLM. Age uma vez só, quando o
  processo termina ou trava.
- **quadro:** to-do compartilhado entre o agente principal e os subagentes. O
  agente principal lê uma linha por subagente, em vez do transcript inteiro.

**Benefício.** Menos gasto de contexto e de tokens em tarefas longas e com
subagentes. As ferramentas viajam com o repositório.

---

## 2026-11-30 — Skills portugues-estruturado e levantar-solicitacoes

**Pastas:** [portugues-estruturado/](portugues-estruturado/) e
[levantar-solicitacoes/](levantar-solicitacoes/)

**O que mudou.** As duas skills entraram no repositório.

- **portugues-estruturado:** o Claude escreve em português técnico simples, inspirado
  no ASD-STE100. Inclui um script que mede o texto.
- **levantar-solicitacoes:** transforma vídeos e áudios de um cliente num relatório
  de solicitações (bug, melhoria, feature), com prints, criticidade e critério de
  aceite.

**Benefício.** Respostas e documentos mais claros, e pedidos de cliente organizados
sem trabalho manual. As skills viajam com o repositório.
