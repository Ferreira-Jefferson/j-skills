# compact

Esta configuração faz o Claude Code compactar a conversa perto de **200 mil tokens**.
Numa tarefa que precisa de mais contexto literal, o Claude **segura** o compact até
**500 mil tokens**. A configuração também define o que o resumo do compact guarda.

## O problema

- Com janela de 1 milhão, o Claude Code só compacta perto de 967 mil tokens.
- Uma conversa longa fica pesada muito antes disso. Cada mensagem relê todo o
  contexto, e a resposta perde foco quando o contexto cresce demais.
- O compact por inatividade (`idleCompaction`) ajuda pouco. Ele só dispara depois de
  cerca de **54 minutos** parado.
- Um limite fixo baixo atrapalha a tarefa que precisa ver muito texto exato ao mesmo
  tempo, como comparar arquivos grandes.

## A solução

| Onde | O quê | Efeito |
|---|---|---|
| `~/.claude/settings.json` | `autoCompactWindow: 233000` | O compact automático dispara em 233 mil − 33 mil de margem = **200 mil**. |
| `~/.claude/CLAUDE.md` | `@~/.claude-tools/compact/instrucoes.md` | Põe a seção `# Compact Instructions` no contexto. O resumo segue [instrucoes.md](instrucoes.md) sem mostrar nada ao usuário. |
| `~/.claude/CLAUDE.md` | `@~/.claude-tools/compact/segurar.md` | A regra [segurar.md](segurar.md) diz ao Claude quando segurar o compact. |
| `~/.claude/settings.json` | hook `PreCompact` (matcher `auto`): `segurar-compact hook` | Bloqueia o compact automático da sessão segurada até o teto. |
| `~/.local/bin` | atalho `segurar-compact` | Comando que o Claude roda para segurar e soltar. Chama [segurar.mjs](segurar.mjs). |
| `~/.claude/settings.json` | `idleCompaction: true` e `env.CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS: "200000"` | Compact por inatividade como reserva. |

### Como fica no uso

1. A conversa chega a 200 mil tokens.
2. Antes da próxima chamada ao modelo, o Claude Code compacta. Isso pode acontecer no
   meio de uma tarefa ou quando você manda a próxima pergunta.
3. O resumo segue [instrucoes.md](instrucoes.md). Ele guarda o objetivo, as decisões,
   as suas correções, os arquivos, as pendências, os erros e os termos definidos.
4. A **última resposta do assistente continua inteira** depois do resumo. O Claude
   Code faz isso sozinho. Em 6 compacts conferidos no transcript, a última resposta
   sobreviveu literal em todos.

### Segurar o compact

1. O Claude vê que a tarefa precisa de muito contexto literal, ou você pede.
2. O Claude roda `segurar-compact marcar --motivo "<tarefa>"` e avisa em 1 linha.
   O comando grava uma marca com o ID da sessão (`CLAUDE_CODE_SESSION_ID`) em
   `~/.claude-tools/compact/segurar/`.
3. Acima de 200 mil, o hook bloqueia o compact automático dessa sessão. As outras
   sessões seguem normais.
4. A marca sai de 3 jeitos:
   - o Claude roda `segurar-compact soltar` no fim da tarefa;
   - a conversa chega ao teto (500 mil), e o hook apaga a marca e deixa o compact
     rodar;
   - a marca fica 30 dias sem uso e sai na limpeza.
5. O `/compact` manual nunca é bloqueado.

Outros comandos: `segurar-compact marcar 600000` (outro teto) e `segurar-compact ver`
(lista as sessões seguradas).

### O que aparece na tela

O Claude Code mostra a saída de todo hook `PreCompact`. Não existe opção para esconder.

- Depois de cada compact automático: `PreCompact [segurar-compact hook] completed successfully`.
  É 1 linha, cerca de 20 tokens no contexto.
- A cada compact bloqueado: o aviso amarelo `compaction blocked by PreCompact hook`.
  O aviso fica só na tela, não no contexto.
- O `/compact` manual não chama o hook, então não mostra nada.

## Benefícios

- **Contexto enxuto.** A conversa comum não passa muito de 200 mil tokens.
- **Menos consumo.** Cada mensagem relê um contexto menor. O limite de uso do plano
  dura mais.
- **Respostas com mais foco.** O modelo não se perde num histórico enorme.
- **Contexto grande quando precisa.** A tarefa pesada ganha até 500 mil tokens
  literais, sem mudar as outras sessões.
- **Resumo útil.** O resumo guarda decisões, motivos, pendências e erros já
  resolvidos. A última resposta fica literal.

## Instalar num computador novo

Pré-requisito: Node.js e Claude Code instalados. A pasta `~/.local/bin` precisa estar
no PATH. O instalador nativo do Claude Code já põe essa pasta no PATH.

1. Clone este repositório. O atalho aponta para o `segurar.mjs` do clone. Não mova o
   clone depois de instalar.
2. Veja o resultado antes de gravar:
   ```
   node configuracoes/compact/instalar.mjs --simular
   ```
3. Instale:
   ```
   node configuracoes/compact/instalar.mjs
   ```
   Para outro limite, passe `--limite 300000`. O mínimo é 100000.
4. Abra uma sessão nova do Claude Code e rode `/context`. A linha de tokens deve
   mostrar `/ 233k`.

O instalador:

- copia `instrucoes.md` e `segurar.md` para `~/.claude-tools/compact/`;
- põe os 2 imports no fim do `~/.claude/CLAUDE.md`, se ainda não tem;
- cria o atalho `segurar-compact` (Git Bash) e `segurar-compact.cmd` (cmd e
  PowerShell) em `~/.local/bin`;
- faz backup do `CLAUDE.md` e do `settings.json` (`<arquivo>.bak-compact-<data>`);
- grava só as chaves e o hook da tabela acima e não mexe nos outros hooks;
- tira o hook `PreCompact` da primeira versão desta regra (`instrucoes.mjs`);
- não duplica nada se você rodar de novo;
- mantém o seu `instrucoes.md` ou `segurar.md` se ele já existe e é diferente.

Para mudar o que o resumo guarda, edite `~/.claude-tools/compact/instrucoes.md`.
Para mudar quando o Claude segura, edite `~/.claude-tools/compact/segurar.md`.

## Onde vale

A regra vale para todo Claude Code que roda **na máquina onde você instalou**:

| Onde | Vale? |
|---|---|
| Terminal (`claude`) | Sim |
| Extensão do VS Code | Sim |
| Claude Desktop, aba Code, sessão local | Sim |
| Claude Desktop, aba Code, sessão por SSH | Não: vale o `settings.json` da máquina remota |
| Chat comum do claude.ai ou do Claude Desktop | Não: é outro produto, sem `settings.json` nem hooks |
| Claude Code na nuvem (claude.ai/code) | Não: roda numa máquina da Anthropic |

## Detalhes técnicos

Medido no Claude Code 2.1.332, com Opus e janela de 1 milhão. Confira de novo depois
de uma atualização grande.

- **Margem de 33 mil.** Com `CLAUDE_CODE_AUTO_COMPACT_WINDOW` em 200000 e em 240000,
  o `/context` mostrou o mesmo `Autocompact buffer` de 33k. O compact dispara em
  "janela − 33 mil".
- **Por que 200 mil e não mais.** Um limite maior não faz a conversa encher mais
  devagar, só adia o compact. Cada mensagem relê todo o contexto: com 500 mil fixos,
  cada mensagem custa 2,5 vezes o custo de 200 mil. O teto de 500 mil fica só para a
  tarefa que precisa.
- **O hook segura acima da janela configurada.** O `PreCompact` que sai com código 2
  bloqueia o compact automático. Num teste com janela de 100 mil e um hook que
  sempre bloqueia, a sessão chegou a 310 mil tokens sem nenhum compact. Perto do
  limite real do modelo, o Claude Code compacta mesmo com o bloqueio, então a sessão
  não trava.
- **Tokens no hook.** O hook lê o último `usage` da conversa principal no fim do
  transcript. Soma entrada, cache e saída. Sem transcript, ele deixa o compact rodar.
- **O compact por inatividade não aceita outro tempo.** O código dispara esse compact
  em 90% da vida do cache de 1 hora, cerca de 54 minutos. O atalho
  `CLAUDE_CODE_SLEEP_COMPACT_AFTER_MS` só vale em sessão remota.
- **Nenhum hook dispara o `/compact`.** O hook só observa, bloqueia ou dá instruções.
- **Por que as instruções do resumo não ficam num hook.** O stdout do `PreCompact`
  vira instrução do resumo, mas o Claude Code mostra o texto inteiro ao usuário
  depois do compact, e o texto fica no contexto. A seção `Compact Instructions` no
  `CLAUDE.md` faz o mesmo sem texto na tela. Ela custa cerca de 450 tokens por sessão.
- **Precedência da janela.** A variável `CLAUDE_CODE_AUTO_COMPACT_WINDOW` vence o
  comando `/autocompact`, que vence a chave `autoCompactWindow`.

Documentação: [settings](https://code.claude.com/docs/en/settings-reference.md),
[variáveis de ambiente](https://code.claude.com/docs/en/env-vars.md),
[hooks](https://code.claude.com/docs/en/hooks.md),
[modelo e janela](https://code.claude.com/docs/en/model-config.md).

## Desfazer

1. Apague `autoCompactWindow` e o hook `PreCompact` do `segurar-compact` no
   `~/.claude/settings.json`.
2. Apague as seções "Instruções do compact" e "Segurar o compact" do fim do
   `~/.claude/CLAUDE.md`. Outra opção é restaurar os backups
   `<arquivo>.bak-compact-<data>`.
3. Apague `~/.local/bin/segurar-compact` e `segurar-compact.cmd`.
4. Abra uma sessão nova.
