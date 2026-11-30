# checklist

O checklist é um to-do compartilhado por sessão do Claude Code.
O orquestrador (o agente principal) registra os subagentes e os itens de cada um.
Cada subagente atualiza o próprio progresso no checklist.
O orquestrador lê só o resumo: uma linha por subagente.

```
Checklist 19c16cab · 2 ativos de 3
A1 · Criar endpoint de login · 3/10 · agora: Escrever testes · há 4 min
A2 · Revisar docs · 0/2 · próximo: Ler README · há 1 min · 1 recado não lido
A3 · Corrigir build · 5/5 · concluído: build verde · há 12 min
```

Esta pasta é a cópia canônica. O instalador cria o atalho `checklist-agents` no PATH (`~/.local/bin/checklist-agents` e `checklist-agents.cmd`).
O atalho acha a sessão (env `CLAUDE_CODE_SESSION_ID`) e o projeto (índice global) sozinho, de qualquer pasta:

```bash
checklist-agents ajuda
# sem o atalho:
node "C:/Users/Lenovo/Documents/Personal/j-skills/ferramentas/checklist-agents/checklist-agents.mjs" ajuda
```

## Por que existe

Sem o checklist, o orquestrador tem dois jeitos de saber em que ponto um subagente está:

1. Ler o transcript do subagente. O transcript enche o contexto do orquestrador.
2. Mandar mensagem ao subagente. A mensagem interrompe o subagente e gasta tokens dos dois lados.

Com o checklist, o orquestrador roda `checklist-agents ver` e recebe poucas linhas.
Com 3 agentes × 10 itens, o resumo tem cerca de 400 caracteres.
O checklist guarda só resumo. O CLI recusa texto longo.

## Peças

| Arquivo | Papel |
|---|---|
| `checklist-agents.mjs` | CLI. Os agentes usam o checklist por ele. |
| `lib/nucleo.mjs` | Caminhos, trava, escrita atômica, regras, visões e texto do protocolo. O CLI e os hooks usam este arquivo. |
| `hooks/checklist-agents-hook.mjs` | Um script para todos os hooks. Ele lê o evento no stdin. |
| `hooks/fixtures/` | Entradas reais dos hooks, capturadas no Claude Code 2.1.332. |
| `instalar.mjs` | Junta os hooks no `~/.claude/settings.json` e cria o atalho `checklist-agents`. Tem `--dry-run` e `--remover`. |
| `secao-claude-md.md` | Texto da seção para o `~/.claude/CLAUDE.md` global. |
| `*.test.mjs`, `testes/` | Testes (`node --test`) e prompts dos testes de ponta a ponta. |

Sem dependências: só Node 18+.

## Fluxo de ponta a ponta

```
 Orquestrador                     Hooks (checklist-agents-hook.mjs)                 Subagente
 ────────────                     ───────────────────────                 ─────────
 checklist-agents agente --tarefa T
   --item I1 --item I2  ────────► checklist.json: A1 "pendente" (1ª escrita: cria a pasta)
 checklist-agents recado A1 "..." ────────► A1.recados += 1 (não lido)
 Agent(prompt "[checklist-agents A1] ...")
        │
        └──► PreToolUse(Agent) ─► reserva A1 (guarda tool_use_id e o hash do prompt;
                                  sem checklist no projeto: no rascunho do índice)
                                  NÃO muda o input; avisa o orquestrador
                                  "este subagente é A1" (additionalContext)
             SubagentStart ─────► liga agent_id → A1 (fila de reservas, FIFO)
                                  A1 "ativo"; entrega PROTOCOLO + recados ► contexto inicial
             PreToolUse(Bash) ──► 1º comando "checklist-agents --eu A1": confere ◄── checklist-agents --eu A1 ver/agente ...
                                  pelo meta.json/prompt; rótulo errado:
                                  recusa (deny) e diz o certo
                                                                          checklist-agents --eu A1 item inicio 1
                                                                          checklist-agents --eu A1 item feito 1 --nota "..."
                                                                            (a saída traz recados novos)
                                                                          checklist-agents --eu A1 fase "..."
                                                                          checklist-agents --eu A1 fim concluido --nota "..."
             PreToolUse(SubagentHandback) ─► sem "fim"? recusa UMA vez ──► atualiza o checklist e entrega de novo
             SubagentStop ──────► confirma A1 pelo meta.json/prompt
                                  sem "fim"? bloqueia UMA vez ───────────► atualiza o checklist e repete
                                  de novo sem "fim"? marca                 a resposta final
                                  "encerrou sem atualizar"
 Usuário: "em que pé está?"
        └──► UserPromptSubmit ──► há agente ativo e o checklist mudou?
                                  injeta o resumo (poucas linhas)
 checklist-agents ver  (quando precisar)
```

Passo a passo:

1. O orquestrador registra cada subagente com `agente`. O CLI devolve o rótulo (A1, A2…).
2. O orquestrador põe `[checklist-agents A1]` no prompt do subagente e dispara o subagente.
   Sem a marca, o hook reserva o próximo rótulo livre. A descrição da chamada vira a tarefa.
3. O hook PreToolUse reserva o rótulo e avisa o orquestrador. Ele não muda o prompt.
   Se o projeto ainda não tem checklist, a reserva fica no rascunho do índice global (fora do projeto).
4. O hook SubagentStart entrega o protocolo curto (~360 caracteres) ao subagente como contexto inicial:
   `checklist-agents --eu A1 <comando>`. Sem o atalho instalado, o protocolo traz o caminho completo, com `--sessao` e `--raiz`.
   O detalhe fica no `checklist-agents ajuda`.
5. No 1º comando do checklist, o hook de Bash confere o rótulo. Rótulo errado: ele recusa o comando e diz o certo.
6. O subagente atualiza o checklist a cada item e lê os recados na saída do CLI.
7. O subagente roda `fim` antes da resposta final.
   Se ele esquece, o hook recusa o SubagentHandback uma vez (ou o SubagentStop bloqueia o fim uma vez) e pede a atualização.
8. O orquestrador lê `checklist-agents ver` quando precisa. O UserPromptSubmit injeta o resumo quando há agente ativo.

## Interface do CLI

Opções globais (valem em qualquer posição):

| Opção | Efeito |
|---|---|
| `--sessao ID` | Sessão do checklist. |
| `--raiz DIR` | Raiz do projeto. |
| `--eu A1` | Quem roda é o subagente A1. O comando mostra e marca os recados dele. Autor das mudanças = A1. |
| `--agente A1` | Agente alvo, quando quem roda é o orquestrador. Autor = `orq` (ou `--por NOME`). |

Comandos:

| Comando | Quem usa | Efeito |
|---|---|---|
| `criar` | orquestrador | Cria o checklist da sessão. Idempotente. |
| `agente [A?] --tarefa T --item I ...` | os dois | Registra o agente. O rótulo é automático. Cria o checklist se faltar. O subagente usa para completar a reserva do hook. |
| `item inicio N` | subagente | Item N → fazendo. |
| `item feito N --nota "..."` | subagente | Item N → feito. A nota é obrigatória. |
| `item bloqueado N --nota "..."` | subagente | Item N → bloqueado. A nota é obrigatória. |
| `item aberto N` | os dois | Item N volta para aberto. |
| `item add "texto" --motivo "..."` | os dois | Inclui item. O motivo é obrigatório para o subagente. |
| `item rm N --motivo "..."` | os dois | Remove item (fica riscado, com autor e motivo). O motivo é obrigatório para o subagente. |
| `fase "nota"` | subagente | Nota de fim de fase. |
| `fim concluido\|parcial\|falhou --nota "..."` | subagente | Encerra o agente. |
| `recado A1\|todos "texto"` | orquestrador | Deixa recado. `todos` = agentes não encerrados. |
| `ver` | orquestrador | Resumo: uma linha por agente. |
| `ver --ativos` | orquestrador | Só ativos; encerrados numa linha. |
| `ver --agente A1` | os dois | Itens de um agente. |
| `ver --json` | ferramentas | Checklist inteiro em JSON. |
| `sessoes` | orquestrador | Checklists do projeto. |
| `limpar [--dias N] [--dry-run]` | orquestrador | Apaga checklists do projeto e sessões do índice sem agente ativo há mais de N dias (padrão 14) e reservas órfãs (hook, sem início, mais de 1 h). Nunca apaga sessão com agente ativo. Registra em `~/.claude-tools/checklist-agents/poda.log`. |

Formato da linha do `ver`: `rótulo · tarefa · feitos/total · estado · há X`.
O estado é `agora: <item>`, `próximo: <item>`, `BLOQUEADO: <item> (<nota>)`,
`aguardando início`, `concluído: <nota>`, `parcial: …`, `falhou: …`,
`encerrou sem atualizar` ou `sem Bash`. Recados não lidos aparecem no fim.

Códigos de saída: `0` ok · `1` erro inesperado · `2` uso inválido (argumento, limite) · `3` estado inválido (sessão sem checklist, agente ou item inexistente, agente encerrado) · `4` trava ocupada.
A mensagem de erro vai para o stderr. A saída normal vai para o stdout.

### Sessão e raiz

- **Sessão:** `--sessao` → env `CHECKLIST_AGENTS_SESSAO` → env `CLAUDE_CODE_SESSION_ID` → sessão mais recente do projeto (pasta com o `checklist.json` mais novo).
  O Claude Code põe `CLAUDE_CODE_SESSION_ID` no ambiente do Bash. O subagente recebe o mesmo id do orquestrador.
  `criar` e `agente` não adivinham a sessão: sem id, eles dão erro.
- **Raiz:** `--raiz` → raiz da sessão no índice global → raiz git da pasta atual → a pasta atual.
  Num worktree (`.git` é arquivo), a raiz é o repositório principal.
  O hook grava a raiz no índice no 1º evento do orquestrador (UserPromptSubmit ou chamada Agent) ou no SubagentStart. A primeira raiz vale para a sessão inteira.
  Assim, o atalho `checklist-agents` acha o checklist certo de qualquer pasta, mesmo num worktree.

### Limites

| Campo | Máximo |
|---|---|
| tarefa | 100 caracteres |
| item, nota, motivo | 80 caracteres |
| recado | 160 caracteres |
| itens por agente | 30 |
| recados não lidos por agente | 20 |

O CLI junta espaços e quebras de linha numa linha só. Texto vazio ou acima do limite dá erro `2`:
`erro: tarefa com 101 caracteres; o limite é 100. Escreva só o resumo, sem detalhes.`

## Dados

Pasta: `<projeto>/.claude/checklist-agents/<session_id>/`. Ela só nasce na 1ª escrita do CLI (o orquestrador registra um agente, ou o subagente registra a si mesmo ou atualiza o checklist).
Na primeira vez, o checklist cria `<projeto>/.claude/checklist-agents/.gitignore` com `*`.

Índice global (fora do projeto), uma pasta por sessão: `~/.claude-tools/checklist-agents/sessoes/<session_id>/sessao.json` (env `CHECKLIST_AGENTS_INDICE`).
Ele guarda a `raiz` da sessão e, até a 1ª escrita, o `rascunho`: o checklist só com as reservas dos hooks, e os eventos dele.
Na 1ª escrita, o CLI cria o checklist do projeto a partir do rascunho (evento `materializar`) e o rascunho sai do índice.
Subagente que nunca usa o checklist não deixa rastro no projeto. O `checklist-agents ver` mostra o rascunho enquanto não há projeto.
Poda: `~/.claude-tools/checklist-agents/poda.json` (última poda automática por projeto) e `poda.log` (o que foi apagado).

| Arquivo | Conteúdo |
|---|---|
| `checklist.json` | Fonte da verdade. |
| `checklist.md` | Visão legível, regenerada a cada escrita. |
| `eventos.jsonl` | Log: uma linha por mudança (`em`, `por`, `acao`, `agente`, …). |
| `contexto.json` | Assinatura do último resumo injetado pelo hook. |
| `.trava/` | Existe só durante uma escrita. |
| `../hook-erros.log` | Erros dos hooks (nunca chegam à sessão). |

`checklist.json`:

```jsonc
{
  "versao": 1, "sessao": "…", "raiz": "C:\\proj", "criado_em": 0, "atualizado_em": 0,
  "seq": 2,                                   // último número de rótulo usado
  "agentes": {
    "A1": {
      "rotulo": "A1", "tarefa": "…", "status": "ativo",   // pendente|ativo|concluido|parcial|falhou|sem-atualizar|sem-bash
      "criado_por": "orq", "criado_em": 0, "atualizado_em": 0, "inicio_em": 0, "fim_em": null,
      "nota_fim": null, "fase": { "nota": "…", "em": 0, "por": "A1" },
      "agent_id": "a35…", "agent_type": "general-purpose", "tool_use_id": "toolu_…", "reservado_em": 0, "pai": null,
      "bloqueio_stop": false,
      "itens": [ { "id": 1, "texto": "…", "status": "feito", "nota": "…", "por": "orq", "motivo": null, "em": 0,
                   "removido_por": null, "motivo_rm": null } ],
      "recados": [ { "id": 1, "de": "orq", "texto": "…", "em": 0, "lido_em": null } ]
    }
  }
}
```

Tempos em milissegundos (epoch). O id do item não muda. Item removido fica na lista com `status: "removido"`.

## Concorrência

Vários subagentes escrevem ao mesmo tempo. As regras:

1. **Trava:** `mkdir .trava` é atômico. Quem cria a pasta tem a trava. Os outros esperam com recuo exponencial (até 5 s no CLI, 2 s nos hooks).
2. **Trava velha:** uma trava com mais de 15 s é quebrada. O processo renomeia a pasta para um nome único e confere o token do dono. Se o token mudou, outro processo pegou a trava no meio: o processo devolve a pasta.
3. **Escrita atômica:** o processo grava num `.tmp-*` e renomeia por cima. No Windows, o rename falha (`EPERM`/`EBUSY`) se outro processo lê o arquivo naquele instante. O processo tenta de novo.
4. **Leitura sem trava:** `ver` e os hooks de leitura não travam. A escrita atômica garante JSON completo.
5. **Transação:** cada comando trava, lê, muda, grava `checklist.json` + `checklist.md` + `eventos.jsonl` e solta.

Teste: 16 processos × 22 escritas = 352 escritas em ~2,7 s. Nenhuma escrita perdida. 0 leituras inválidas.

## Hooks

### Entradas observadas (Claude Code 2.1.332)

Capturadas com `claude -p` e hooks que só gravam o stdin (ver `hooks/fixtures/`):

- A ferramenta de subagente se chama **`Agent`**. `tool_input` = `{description, prompt, subagent_type, run_in_background}`. Tem `tool_use_id`.
- Todo hook disparado **dentro** do subagente traz `agent_id` e `agent_type`. No orquestrador, esses campos não existem.
- **`SubagentStart`** existe: `session_id, transcript_path, cwd, agent_id, agent_type`. Não traz prompt nem `tool_use_id`. O `additionalContext` dele chega ao subagente.
- **`SubagentStop`** existe: `stop_hook_active, agent_id, agent_type, agent_transcript_path, last_assistant_message, background_tasks`.
  `{"decision":"block","reason":…}` faz o subagente continuar. Na volta seguinte, `stop_hook_active` = `true`.
- **`updatedInput` quebra o auto mode.** O classificador do auto mode revisa o input ANTES do hook. Se o hook muda o input, a chamada é recusada ("a hook changed this call's input after auto mode reviewed it"). Por isso, nenhum hook do checklist devolve `updatedInput`. O `additionalContext` do PreToolUse chega ao orquestrador. O `deny` (`permissionDecision`) funciona no auto mode.
- **Ordem dos eventos.** No modo padrão, cada chamada Agent roda PreToolUse e SubagentStart em sequência. No auto mode, os PreToolUse das chamadas paralelas vêm antes, e os SubagentStart vêm depois, na mesma ordem (visto 3 vezes).
- **`meta.json` (`toolUseId`)** não existe no SubagentStart, mas já existe no 1º comando do subagente (visto nas 5 execuções reais). Ele liga `agent_id` → `tool_use_id` sem adivinhar.
- O hook pode filtrar o Bash pelo campo `if` (sintaxe das regras de permissão, ex.: `Bash(*checklist-agents.mjs*)`). Assim, o processo do hook só abre nos comandos do checklist.
- No auto mode, o subagente entrega a resposta pela ferramenta **`SubagentHandback`**, que termina o subagente. O bloqueio do SubagentStop não o faz continuar. O `deny` no PreToolUse do `SubagentHandback` faz.
- `SessionStart` traz `source` (`startup`, `resume`, `compact`…). O `--resume` mantém o mesmo `session_id`.
- O Bash do subagente tem `CLAUDE_CODE_SESSION_ID` igual ao da sessão principal.
- O `agent-<id>.jsonl` nasce logo **depois** do SubagentStart. A 1ª linha `user` é o prompt da chamada Agent, sem mudança.

### O que cada hook faz

| Evento | Matcher | Ação |
|---|---|---|
| `PreToolUse` | `Agent\|Task` | Reserva o rótulo no checklist do projeto ou, se ele não existe, no rascunho do índice (não cria pasta no projeto). Reserva o rótulo (o da marca `[checklist-agents A1]`, se o orquestrador registrou; senão o próximo). Guarda `tool_use_id`, `agent_type` e o hash do prompt. **Não muda o input.** Avisa o orquestrador do rótulo. Pula: prompt com `[sem-checklist]`, prompt que já tem o protocolo, tipos ignorados. Não aprova a chamada: as permissões seguem normais. |
| `PreToolUse` | `Bash` / `PowerShell` com `if` `*checklist-agents*` | Só dentro do subagente (`agent_id`) e só numa chamada real do CLI com `--eu`: `checklist-agents` ou `node …/checklist-agents.mjs` no começo de um comando (texto que só cita o comando, como heredoc ou echo, não conta). Confere o rótulo pela prova (`meta.json` → hash do prompt no transcript → marca `[checklist-agents A1]`). Rótulo certo: liga `agent_id` → rótulo e marca "verificado" (os comandos seguintes passam direto). Rótulo errado: `deny` com o rótulo certo e o 1º passo dele. |
| `PreToolUse` | `SubagentHandback` | Sem `fim`: `deny` UMA vez com os comandos exatos. Na 2ª vez deixa passar. |
| `SubagentStart` | — | Liga `agent_id` → rótulo pela fila de reservas (FIFO do mesmo tipo; reserva com mais de 60 s só entra se não há outra). Marca "ativo". Entrega o **protocolo** e os recados como contexto. Fila ambígua: o protocolo diz "rótulo provisório" e os recados esperam o 1º comando do CLI. Até o 1º comando conferir, `ver --agente` mostra "rótulo por ordem". |
| `SubagentStop` | — | Confirma o rótulo pela prova e corrige o mapa, se a fila errou. Sem `fim`: bloqueia uma vez com os comandos exatos e pede para repetir a resposta final. Com `stop_hook_active` ou já bloqueado: marca `encerrou sem atualizar` e deixa terminar. Resposta com `CHECKLIST-AGENTS-SEM-BASH`: marca `sem Bash`. |
| `UserPromptSubmit` | — | Grava a raiz da sessão no índice, se falta. Com checklist no projeto, agente ativo e checklist mudado desde a última injeção (ou mais de 15 min): injeta o resumo (`ver --ativos`). Sem agente ativo: nada. |
| `SessionStart` | `startup\|resume\|compact` | `startup`: poda automática (`limpar` com 14 dias), no máximo uma vez por dia por projeto, sem saída. `resume`/`compact`: com agente ativo, injeta o resumo. |

Regras de todos: `try/catch` em volta de tudo, saída `0` sempre, erro no `hook-erros.log`, nada no stdout quando não há o que dizer.
Tempo medido do processo inteiro (Windows, Node 26): 50–190 ms, conforme a carga da máquina. A meta é ficar abaixo de 300 ms.

### Configuração

| Variável / marca | Efeito |
|---|---|
| `CHECKLIST_AGENTS_DESLIGADO=1` | Todos os hooks ficam em silêncio. |
| `CHECKLIST_AGENTS_IGNORAR_TIPOS` | Tipos de subagente sem checklist. Padrão: `web-fetch,claude-code-guide,statusline-setup` (não têm Bash). |
| `[sem-checklist]` no prompt | Esta chamada Agent fica fora do checklist. |
| `CHECKLIST_AGENTS_SESSAO` | Sessão padrão do CLI. |
| `CHECKLIST_AGENTS_INDICE` | Pasta do índice global (padrão `~/.claude-tools/checklist-agents/sessoes`). |
| `CHECKLIST_AGENTS_BIN` | Pasta do atalho que o hook procura (padrão `~/.local/bin`). Sem o atalho, o protocolo usa o caminho completo. |

## Instalar e remover

Atenção: o instalador muda o `~/.claude/settings.json`. Ele faz backup antes (`settings.json.bak-checklist-agents-<data>`).

1. Veja o diff: `node instalar.mjs --dry-run`
2. Instale: `node instalar.mjs`. Ele também cria `~/.local/bin/checklist-agents` (Git Bash) e `checklist-agents.cmd` (PowerShell/cmd).
3. Ponha o texto de `secao-claude-md.md` no `~/.claude/CLAUDE.md` (troque a seção antiga, se houver).
4. Abra uma sessão nova do Claude Code. Os hooks valem a partir dela.

Remover: `node instalar.mjs --remover` (tira só os hooks e o atalho do checklist; os outros ficam).
Outro arquivo: `--settings <caminho>`. Outra pasta para o atalho: `--bin <pasta>`.
O instalador não pisa num `checklist-agents` que ele não criou (o atalho tem uma marca).
O instalador é idempotente: rodar de novo mostra "nada a mudar".

## Testar

```bash
cd j-skills/ferramentas/checklist-agents
node --test            # CLI, concorrência, hooks, índice/poda e instalador
```

`CHECKLIST_AGENTS_TESTE_TMP=<pasta>` escolhe onde os testes criam pastas temporárias.
Os testes usam um índice e uma pasta de atalho temporários (`testes/apoio.mjs`); eles nunca tocam os reais.
Os testes de tempo e de concorrência dependem da carga da máquina. Com a CPU em 100%, eles falham também na versão anterior.

Ponta a ponta (gasta tokens; use um repo git de teste e um settings de teste, nunca o global):

```bash
node --input-type=module -e "import {aplicar} from 'file:///C:/Users/Lenovo/Documents/Personal/j-skills/ferramentas/checklist-agents/instalar.mjs'; import fs from 'node:fs'; fs.writeFileSync('settings-e2e.json', JSON.stringify(aplicar({}),null,2))"
cd repo-de-teste
claude -p "$(cat ../testes/e2e/turno1-registrado-e-esquecido.txt)" --model sonnet \
  --setting-sources project,local --settings ../settings-e2e.json --allowedTools "Bash Agent" --output-format json
claude -p "Sem ferramentas: qual agente do checklist está ativo?" --resume <session_id> ... (mesmas opções)
```

`--setting-sources project,local` deixa de fora os hooks do usuário (ex.: voz). O `--settings` continua valendo.

Execuções reais de 26/11/2026 (Claude Code 2.1.332, `--model sonnet`, 2 subagentes general-purpose em paralelo):

| # | Prompt | Modo | Resultado |
|---|---|---|---|
| 1 | `paralelo-protocolo-no-inicio.txt` | padrão | protocolo pelo SubagentStart; A1 e A2 certos; SubagentStop cobrou o `fim` do A2 |
| 2 | idem | auto | Agent sem recusa; fila (reserva mais nova) trocou os rótulos; o 1º comando de cada um foi recusado e corrigido; `SubagentHandback` ignorou o bloqueio do Stop |
| 3 | idem | auto | idem, já com o `deny` no `SubagentHandback`: cobrou o `fim` do A2 |
| 4 | `paralelo-sem-marca.txt` | auto | sem marca e sem registro: FIFO certo; sem pasta até a 1ª escrita; protocolo curto; `fim` cobrado nos dois |
| 5 | idem | padrão | atalho `checklist-agents --eu A2` usado; conferido pelo `meta.json`; SubagentStop cobrou o `fim` dos dois |

## Integração com o vigia

O vigia (`j-skills/ferramentas/vigia/`) detecta progresso de dois jeitos: linhas novas no log (com filtro) ou arquivo novo na pasta de saída.
O checklist serve para os dois, sem mudar o vigia:

- **Pasta de saída:** passe `<projeto>/.claude/checklist-agents/<session_id>` como `<pasta_saida>`. Cada escrita recria o `checklist.json` (rename), então o arquivo fica "novo" a cada atualização.
- **Log com filtro:** passe `eventos.jsonl` como `<log>` e `"agente":"A1"` como `[filtro]`. Assim, o vigia vê só o progresso do A1.

Sugestão para o vigia (não implementada): um modo `--checklist <sessao> <rótulo>` que termina com "sucesso" quando o agente chega a `concluido` e com "falha" em `falhou` ou `encerrou sem atualizar`.

## Limitações conhecidas

- **Mapa no início:** no SubagentStart, o `meta.json` e o transcript do subagente ainda não existem. O hook usa a fila de reservas (FIFO). Se a fila erra, o subagente recebe o protocolo de outro rótulo. O 1º comando do checklist corrige isso (um comando recusado). Os recados esperam esse comando. Nas execuções reais 4 e 5, a fila FIFO acertou. Nas 2 e 3, a fila antiga (reserva mais nova) errou, e o 1º comando corrigiu.
- **Limitação aceita — bloqueio custa uma volta:** o subagente que esquece o `fim` faz mais uma volta. Se ele não repetir a resposta final, o orquestrador recebe só a última mensagem curta.
- **Limitação aceita — sessão nova no fork:** `--fork-session` gera outro `session_id` e outro checklist.
- **Protocolo no contexto:** ~360 caracteres com o atalho (~600 sem ele).
- **Atalho e sessão:** o atalho usa o `CLAUDE_CODE_SESSION_ID` do ambiente. Fora do Claude Code, passe `--sessao`. Uma sessão iniciada antes da instalação só ganha a raiz no índice no próximo evento do orquestrador.
- **Texto que cita o comando:** o hook de Bash só confere chamadas no começo de um comando. Uma chamada escondida (ex.: dentro de `bash -c "…"`) não é conferida; o SubagentStop ainda corrige o mapa.
- **Sessão com agente "ativo" para sempre** (sessão morta no meio): a poda nunca apaga sessão com agente ativo. Apague a pasta à mão.
- **Subagente sem Bash** (ex.: revisores só de leitura): o protocolo pede `CHECKLIST-AGENTS-SEM-BASH`. Se ele não escrever, leva um bloqueio e termina como `encerrou sem atualizar`.
- **Quebra de trava velha:** existe uma janela mínima em que dois processos quebram a mesma trava. O token reduz o risco, mas não zera.
- Os formatos acima foram vistos no Claude Code 2.1.332. Outra versão pode mudar nomes de campos. Os fixtures e os testes mostram a diferença.
