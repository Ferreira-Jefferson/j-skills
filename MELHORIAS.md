# Melhorias

Este arquivo registra as melhorias no meu ambiente do Claude Code. Cada entrada diz o
que mudou, por que mudou e o benefício. O detalhe e a instalação ficam no README da
pasta de cada item.

Para registrar uma melhoria nova, ponha a entrada no topo, com a data.

---

## 2026-11-30 — Compact em 300 mil, com opção de segurar até 500 mil

**Pasta:** [configuracoes/compact/](configuracoes/compact/) (antes `compact-200k`)

**Problema.** Em sessões com muita leitura de arquivo, 200 mil tokens enchiam rápido.
O compact vinha cedo demais. Um limite fixo maior, porém, encarece toda mensagem,
mesmo na conversa comum.

**O que mudou.**

- `autoCompactWindow: 333000`: o compact automático dispara em ~300 mil tokens.
- Comando `segurar-compact` e hook `PreCompact`: numa tarefa que precisa de muito
  contexto literal, o Claude marca a sessão. O hook bloqueia o compact automático
  dessa sessão até 500 mil tokens. No teto, ou com `segurar-compact soltar`, o
  compact volta ao normal.
- Regra [segurar.md](configuracoes/compact/segurar.md), importada no `CLAUDE.md`
  global: diz ao Claude quando segurar e quando soltar.
- A pasta mudou de `compact-200k` para `compact`. O instalador passou a criar o
  atalho e o hook.

**Benefício.** A conversa comum fica enxuta. A tarefa pesada ganha até 500 mil
tokens literais, sem mudar as outras sessões. Um teste com janela de 100 mil e o
hook bloqueando chegou a 310 mil tokens sem compact. O custo é 1 linha na tela depois
de cada compact automático (`PreCompact [segurar-compact hook] completed
successfully`).

---

## 2026-11-30 — levantar-solicitacoes: transcrição na GPU e privacidade sem marca

**Pasta:** [levantar-solicitacoes/](levantar-solicitacoes/)

**Problema.**

- A transcrição de uma reunião de 77 min levava perto de 73 min na CPU. A skill
  prometia 2x a 3x mais rápido do que a medida real.
- Com o `--prompt`, o Whisper às vezes copiava o prompt em vez de transcrever.
- Uma tela fora do assunto virava "(trecho omitido: motivo)" no relatório. A marca
  chamava atenção para o que devia sumir. A folha de contato ainda mostrava a tela.
- A transcrição no relatório tinha um tempo por linha e ficava pesada de ler.

**O que mudou.**

- `transcrever.py`: usa a GPU NVIDIA quando o venv tem cuBLAS e cuDNN. Sem GPU, roda
  4 pedaços na CPU, com corte num silêncio e retomada por pedaço. Detecta o eco do
  prompt e refaz o trecho sem prompt.
- `frames.py --pular <ID>:<de>-<ate>`: o trecho sai das folhas, e o `shot` recusa o
  intervalo. As folhas mostram o intervalo de cada página.
- `montar_relatorio.py`: apaga as falas de `omitir` sem marca. A transcrição sai em
  parágrafos de 5 min. O tempo exato fica só na pasta de trabalho.
- Campo novo `decisoes`, para reunião que responde regras em vez de pedir mudança.
- Seção "Privacidade" no SKILL.md: tela fora do assunto, fala fora do assunto e dado
  sensível na tela.
- `evals/`: 2 casos com mídia fictícia (voz sintetizada) e o gerador da mídia.

**Benefício.** Na GPU de 2 GB, a reunião de 77 min cai para perto de 26 min, com a
mesma qualidade (o teste mediu a diferença de palavras). O benchmark descartou lote,
beam 1 e pedaços de 30 s: os três perderam de 10% a 40% das palavras. O relatório não
mostra nem cita o trecho fora do assunto.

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

**Pasta:** [configuracoes/compact/](configuracoes/compact/)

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

**Pasta:** [configuracoes/compact/](configuracoes/compact/)

**Problema.** Com janela de 1 milhão, o Claude Code só compactava perto de 967 mil
tokens. O compact por inatividade só dispara depois de cerca de 54 minutos parado.
A conversa crescia até 900 mil antes de qualquer compact.

**O que mudou.**

- `autoCompactWindow: 233000`: o compact automático dispara em ~200 mil tokens.
- [instrucoes.md](configuracoes/compact/instrucoes.md): o resumo guarda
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
