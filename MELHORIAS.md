# Melhorias

Este arquivo registra as melhorias no meu ambiente do Claude Code. Cada entrada diz o
que mudou, por que mudou e o benefício. O detalhe e a instalação ficam no README da
pasta de cada item.

Para registrar uma melhoria nova, ponha a entrada no topo, com a data.

---

## 2026-11-30 — Ferramenta quadro vira checklist-agents

**Pasta:** [ferramentas/checklist-agents/](ferramentas/checklist-agents/)

**Problema.** O nome "quadro" não dizia o que a ferramenta faz. Ela é um to-do por
sessão que mostra o andamento de cada subagente. O nome se confundia com o vigia.

**O que mudou.** A ferramenta, o comando, os hooks e as pastas de estado agora se
chamam `checklist-agents`. A tag do prompt passou de `[quadro A1]` para
`[checklist-agents A1]`. A pasta de estado nos projetos passou de `.claude/quadro/`
para `.claude/checklist-agents/`. O instalador tira sozinho os hooks e os atalhos do
nome antigo.

**Benefício.** O nome diz o que a ferramenta é. O orquestrador e os subagentes usam o
mesmo termo em todo lugar.

---

## 2026-11-30 — Instruções do compact sem texto na tela

**Pasta:** [configuracoes/compact-200k/](configuracoes/compact-200k/)

**Problema.** O hook `PreCompact` mandava as instruções ao resumo. Mas o Claude Code
mostrava o texto inteiro do hook depois do compact, e esse texto ficava no contexto.
O usuário não precisa ver o que acontece por baixo.

**O que mudou.** O hook saiu. As instruções viraram uma seção
`# Compact Instructions`, importada no `~/.claude/CLAUDE.md`. O compact lê essa seção
sozinho. O instalador tira o hook antigo.

**Benefício.** Depois do compact, a tela mostra só `Compacted`. O resumo continua a
seguir as instruções, e o contexto fica sem o texto repetido.

---

## 2026-11-30 — Compact automático em 200 mil tokens

**Pasta:** [configuracoes/compact-200k/](configuracoes/compact-200k/)

**Problema.** Com janela de 1 milhão, o Claude Code só compactava perto de 967 mil
tokens. O compact por inatividade só dispara depois de cerca de 54 minutos parado.
A conversa crescia até 900 mil antes de qualquer compact.

**O que mudou.**

- `autoCompactWindow: 233000`: o compact automático dispara em ~200 mil tokens.
- [instrucoes.md](configuracoes/compact-200k/instrucoes.md): o resumo guarda
  objetivo, decisões, correções, arquivos, pendências, erros e termos. A primeira
  versão usava um hook `PreCompact`. A entrada acima explica por que ele saiu.
- Instalador (`instalar.mjs`) para aplicar a regra em outro computador com um comando.

**Benefício.** O contexto fica sempre enxuto. Cada mensagem custa menos, e as
respostas têm mais foco. O resumo guarda o que importa para continuar. A última
resposta continua inteira depois do compact.

---

## 2026-11-30 — Ferramentas vigia e checklist-agents no repositório

**Pastas:** [ferramentas/vigia/](ferramentas/vigia/) e [ferramentas/checklist-agents/](ferramentas/checklist-agents/)

**Problema.** As duas ferramentas existiam só numa pasta local (`study/JSkills`). Num
computador novo, elas não existiam.

**O que mudou.** As duas ferramentas entraram no repositório, com testes e README.

- **vigia:** observa um processo longo sem gastar LLM. Age uma vez só, quando o
  processo termina ou trava.
- **checklist-agents:** to-do compartilhado entre o agente principal e os subagentes. O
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
