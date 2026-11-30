# compact-200k

Esta configuração faz o Claude Code compactar a conversa perto de **200 mil tokens**.
Sem ela, o compact automático só dispara perto de 967 mil tokens nos modelos com
janela de 1 milhão. A configuração também define o que o resumo do compact guarda.

## O problema

- Com janela de 1 milhão, o Claude Code só compacta perto de 967 mil tokens.
- Uma conversa longa fica pesada muito antes disso. Cada mensagem relê todo o
  contexto, e a resposta perde foco quando o contexto cresce demais.
- O compact por inatividade (`idleCompaction`) ajuda pouco. Ele só dispara depois de
  cerca de **54 minutos** parado. Em 54 minutos de trabalho, a conversa passa de
  200 mil e chega a 900 mil.

## A solução

| Chave em `~/.claude/settings.json` | Valor | Efeito |
|---|---|---|
| `autoCompactWindow` | `233000` | O compact automático dispara em 233 mil − 33 mil de margem = **200 mil**. |
| hook `PreCompact` | `instrucoes.mjs` | Envia ao compact as instruções de [instrucoes.md](instrucoes.md). |
| `idleCompaction` | `true` | Mantém o compact por inatividade como reserva. É o padrão. |
| `env.CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS` | `"200000"` | Limite do compact por inatividade. É o padrão. Fica escrito para você ver e mudar. |

### Como fica no uso

1. A conversa chega a 200 mil tokens.
2. Antes da próxima chamada ao modelo, o Claude Code compacta. Isso pode acontecer no
   meio de uma tarefa ou quando você manda a próxima pergunta.
3. O resumo segue [instrucoes.md](instrucoes.md). Ele guarda o objetivo, as decisões,
   as suas correções, os arquivos, as pendências, os erros e os termos definidos.
4. A **última resposta do assistente continua inteira** depois do resumo. O Claude
   Code faz isso sozinho. Em 6 compacts conferidos no transcript, a última resposta
   sobreviveu literal em todos.

## Benefícios

- **Contexto sempre enxuto.** A conversa não passa muito de 200 mil tokens.
- **Menos consumo.** Cada mensagem relê um contexto menor. O limite de uso do plano
  dura mais.
- **Respostas com mais foco.** O modelo não se perde num histórico enorme.
- **Resumo útil.** O resumo guarda o que importa para continuar o trabalho: decisões,
  motivos, pendências e erros já resolvidos.
- **Nada some de imediato.** A última resposta fica literal, então você continua a
  leitura sem perder informação.

## Instalar num computador novo

Pré-requisito: Node.js e Claude Code instalados.

1. Clone este repositório.
2. Veja o resultado antes de gravar:
   ```
   node configuracoes/compact-200k/instalar.mjs --simular
   ```
3. Instale:
   ```
   node configuracoes/compact-200k/instalar.mjs
   ```
   Para outro limite, passe `--limite 150000`. O mínimo é 100000.
4. Abra uma sessão nova do Claude Code e rode `/context`. A linha de tokens deve
   mostrar `/ 233k`.

O instalador:

- copia `instrucoes.md` e `instrucoes.mjs` para `~/.claude-tools/compact/`;
- faz backup do `~/.claude/settings.json` (`settings.json.bak-compact-<data>`);
- grava só as chaves da tabela acima e não mexe nos outros hooks;
- não duplica o hook se você rodar de novo;
- mantém o seu `instrucoes.md` se ele já existe e é diferente.

Para mudar o que o resumo guarda, edite `~/.claude-tools/compact/instrucoes.md`.
O próximo compact já usa o texto novo.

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
- **O compact por inatividade não aceita outro tempo.** O código dispara esse compact
  em 90% da vida do cache de 1 hora, cerca de 54 minutos. Nenhuma configuração muda
  isso. O atalho `CLAUDE_CODE_SLEEP_COMPACT_AFTER_MS` só vale em sessão remota.
- **Nenhum hook dispara o `/compact`.** O hook só observa, bloqueia ou dá instruções.
  Por isso, a solução usa a janela do compact automático.
- **Hook `PreCompact`.** Com saída 0, o stdout vira instrução do resumo. O limite é
  10.000 caracteres. O hook vale para o compact manual, o automático e o por
  inatividade.
- **Precedência da janela.** A variável `CLAUDE_CODE_AUTO_COMPACT_WINDOW` vence o
  comando `/autocompact`, que vence a chave `autoCompactWindow`.

Documentação: [settings](https://code.claude.com/docs/en/settings-reference.md),
[variáveis de ambiente](https://code.claude.com/docs/en/env-vars.md),
[hooks](https://code.claude.com/docs/en/hooks.md),
[modelo e janela](https://code.claude.com/docs/en/model-config.md).

## Desfazer

1. Apague `autoCompactWindow` e o grupo `PreCompact` do `~/.claude/settings.json`.
   Outra opção é restaurar o backup `settings.json.bak-compact-<data>`.
2. Abra uma sessão nova.
