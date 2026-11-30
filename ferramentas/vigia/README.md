# vigia

O vigia observa UM processo longo (treino, sync, varredura, build) sem gastar LLM.
Ele age uma única vez, quando o processo termina ou trava, e depois encerra.
O vigia nunca mata nem reinicia o processo.

Esta pasta é a cópia canônica. Chame o vigia pelo caminho absoluto, de qualquer projeto:

```bash
bash "C:/Users/Lenovo/Documents/Personal/j-skills/ferramentas/vigia/vigia.sh" --help
```

## Os dois modos

| Situação | Modo | Como lançar |
|---|---|---|
| A sessão do Claude Code fica aberta | `--so-avisar` | `vigia.sh` com `run_in_background`. A sessão acorda quando o vigia sai. |
| A sessão pode fechar | padrão (chama o `claude -p`) | `lancar.ps1 -Agendar` (Agendador de Tarefas). |

**`--so-avisar`.** O vigia imprime um resumo (caso, código, minutos sem progresso,
últimas 30 linhas filtradas do log) e sai com o código do caso:
sucesso `0`, falha `10`, travado `11`, sem-codigo `12`. A sessão lê o resumo e decide o que fazer.

```bash
bash "C:/Users/Lenovo/Documents/Personal/j-skills/ferramentas/vigia/vigia.sh" \
    --ciclo 5 --so-avisar treino 12345 logs/treino.log saida/
```

**Modo padrão.** O vigia chama o `claude -p` com o prompt do caso, numa lista
restrita de ferramentas. O agente valida, corrige o que é seguro e grava o relatório
em `.claude/vigia/resultado-<nome>.md` ou `relatorio-<caso>-<nome>.md`.

```powershell
pwsh -NoProfile -File C:/Users/Lenovo/Documents/Personal/j-skills/ferramentas/vigia/lancar.ps1 -Agendar `
    -Projeto C:\proj -Nome treino -Id 12345 -Log C:\proj\logs\treino.log -Pasta C:\proj\saida -Ciclo 10
```

O `-Agendar` registra a tarefa `\vigia\<projeto>-<nome>` sem limite de tempo e a inicia.
Apague a tarefa depois com `Unregister-ScheduledTask -TaskPath '\vigia\' -TaskName '<projeto>-<nome>'`.

## Os casos

| Caso | Quando | Saída com `--so-avisar` |
|---|---|---|
| `sucesso` | o processo saiu com código 0 e o log não mostra erro | `0` |
| `falha` | código diferente de 0, ou código 0 com erro no log, ou código desconhecido com erro no log | `10` |
| `travado` | o processo vive, mas não tem progresso há mais que o limite | `11` |
| `sem-codigo` | o vigia não leu o código de saída e o log não mostra erro | `12` |

Outros códigos: `2` erro de uso, `3` a trava `<nome>.chamado` já existe.

**Por que existe o `sem-codigo`.** O segurador só guarda o código de saída se abrir o
handle com o processo vivo. Um processo curto pode terminar antes disso. Um processo
que já tinha terminado antes do vigia também não tem código. Nesses casos o processo
pode ter dado certo. O vigia lê o log inteiro com a regex de erros (`ERROS`/`VIGIA_ERROS`):

- o log mostra erro: caso `falha`, com a nota "código desconhecido; o log mostra erro";
- o log não mostra erro: caso `sem-codigo`, com a causa no `vigia.log` (lida do `.exitcode.err` do segurador).

No modo padrão, o Claude recebe o prompt `sem-codigo.md`. Ele decide pela evidência
(saída esperada, fim do log) se foi sucesso ou falha. Na dúvida, só grava o relatório
`relatorio-sem-codigo-<nome>.md`.

O vigia lança o segurador logo depois de achar o processo vivo, antes de qualquer
tarefa lenta. Isso reduz a janela da corrida. A janela não some: processo de poucos
segundos ainda pode terminar antes do handle.

## Autenticação sem pessoa por perto

O modo padrão roda o `claude -p` sem ninguém para refazer o login.
O login interativo expira. Por isso, o vigia usa um token OAuth de 1 ano.

1. Rode `claude setup-token` num terminal. O comando abre o navegador e mostra o token.
2. Grave só o token, numa linha, em `%USERPROFILE%\.claude-tools\vigia\oauth-token`
   (no Git Bash: `$HOME/.claude-tools/vigia/oauth-token`).
   Outro caminho: defina `VIGIA_TOKEN_ARQUIVO`.
3. Deixe o arquivo legível só para o seu usuário:
   `icacls "%USERPROFILE%\.claude-tools\vigia\oauth-token" /inheritance:r /grant:r "%USERNAME%:F"`.

A ordem que o vigia segue:

1. `CLAUDE_CODE_OAUTH_TOKEN` no ambiente do vigia: o `claude -p` usa esse token.
2. O arquivo do token existe e não está vazio: o vigia lê o token e o exporta
   só no subshell da chamada. Ele tira `\r`, `\n` e espaços.
3. Nenhum dos dois: o `claude -p` usa o login interativo.

O `vigia.log` registra só a fonte ("token do ambiente", "token do arquivo <caminho>"
ou "login interativo"). O token não vai para log, prompt, `mcp.json` nem stdout.

**Não use variável global.** Não defina `CLAUDE_CODE_OAUTH_TOKEN` nas variáveis de
ambiente do Windows nem no perfil do shell. As sessões interativas do Claude Code
também leem essa variável e trocam de autenticação.

**Quando o token vencer (1 ano):** rode `claude setup-token` de novo e troque o
conteúdo do arquivo. A próxima chamada do vigia já usa o token novo.

**Para revogar:** apague o arquivo. Depois revogue o token na conta do Claude
nas configurações da conta em claude.ai.
Sem o arquivo, o vigia volta para o login interativo.

## Uso

```
vigia.sh [--ciclo MIN] [--limite MIN] [--projeto DIR] [--so-avisar] <nome> <pid_windows> <log> <pasta_saida> [filtro]
```

- **PID:** use o PID do Windows do processo de mais alto nível, o que termina com o
  código real. No Git Bash: `cat /proc/$!/winpid`. No PowerShell:
  `(Start-Process ... -PassThru).Id`. Processo já rodando: `tasklist`.
- **Filtro:** regex das linhas deste processo, quando dois processos escrevem no mesmo log.
- **Projeto:** `--projeto`, ou a raiz git da pasta atual, ou a pasta atual.
- **Progresso:** as linhas filtradas do log mudam, ou a pasta de saída ganha arquivo novo.

## Como escolher o ciclo

O ciclo é o tempo entre duas checagens, em minutos inteiros (mínimo 1, padrão 10).

| Duração esperada do job | `--ciclo` |
|---|---|
| poucos minutos | 1 |
| dezenas de minutos | 5 |
| horas | 10 ou mais |

O `--limite` (minutos sem progresso até "travado") tem padrão 60 e nunca fica abaixo de 2 × ciclo.

**Limpeza automática:** ao sair, o vigia apaga `.ciclo`, `.estado`, `.segurador.pid` e `.exitcode.err` do job. Ao iniciar, apaga todos os arquivos de jobs sem mudança há `VIGIA_RETENCAO_DIAS` dias (padrão 3). A trava `.chamado`, o `vigia.log` e os relatórios ficam até essa poda.

**Ajuste ao vivo:** o vigia grava o ciclo atual em `<estado>/<nome>.ciclo`.
Troque o número no arquivo. O vigia lê o arquivo a cada volta e registra a troca no `vigia.log`.

```bash
echo 2 > .claude/vigia/treino.ciclo
```

## Arquivos

Nesta pasta (ferramenta):

| Arquivo | Papel |
|---|---|
| `vigia.sh` | o laço de checagem, a trava e a chamada do Claude |
| `segurador.ps1` | segura um handle do processo e grava o código de saída real |
| `permissao.py` | juiz MCP de permissão do `claude -p` (só stdlib) |
| `lancar.ps1` | lança o vigia pelo Agendador de Tarefas |
| `prompts/` | prompts genéricos: `sucesso.md`, `falha.md`, `travado.md`, `sem-codigo.md` |
| `hook-lembrete.mjs` | hook PostToolUse: lembra de ligar o vigia num comando em segundo plano |

No projeto vigiado (`<projeto>/.claude/vigia/`):

| Arquivo | Papel |
|---|---|
| `vigia.log` | uma linha por evento: data, nome, PID, estado, minutos sem progresso, ciclo |
| `<nome>.chamado` | trava: o caso já foi tratado. Apague para vigiar de novo com o mesmo nome. |
| `<nome>.exitcode` | código de saída gravado pelo segurador |
| `<nome>.ciclo` | ciclo atual, editável ao vivo |
| `resultado-<nome>.md`, `relatorio-<caso>-<nome>.md` | relatório do agente (modo padrão); `<caso>` é `falha`, `travado` ou `sem-codigo` |
| `permissao.log` | decisões do juiz de permissão |
| `prompts/<caso>.md` | prompt do projeto. Vence o genérico. Vai para o git. |
| `permitidas.txt` | regras extras do `claude -p`, uma por linha (`#` e linhas vazias são ignoradas). Vai para o git. |
| `.gitignore` | criado na primeira execução; ignora os arquivos de execução |

## Proteções

- A trava `<nome>.chamado` é criada com `noclobber`: dois vigias no mesmo nome agem uma vez só.
- O segurador guarda o código de saída real, mesmo de um processo que não é filho do vigia.
- O `claude -p` roda com `--setting-sources project`, `--allowedTools` restrita e
  `--disallowedTools` (push, kill, taskkill, rm, reset, checkout, rebase, PowerShell).
- O juiz `permissao.py` libera Edit/Write só dentro de `<projeto>/.claude/`, menos
  `settings*.json`, `CLAUDE.md`, `agents/`, `commands/`, `skills/`, `hooks/` e a configuração do vigia.
- O autor dos commits é o autor do último commit do projeto.
- O log é lido sem bytes NUL. O vigia guarda uma cópia do log a cada volta.
- Se o agente não grava o relatório, o vigia grava a resposta final dele no lugar.

## Variáveis de ambiente

`VIGIA_DIR` (pasta de estado), `VIGIA_PROMPTS` (prompts que vencem os outros),
`VIGIA_PYTHON`, `VIGIA_CLAUDE`, `VIGIA_TOKEN_ARQUIVO` (arquivo do token OAuth),
`VIGIA_ERROS` (regex de erro no log).
Para teste: `VIGIA_CICLO_SEG`, `VIGIA_LIMITE_SEG` (segundos) e `VIGIA_SEM_CLAUDE=1`
(gera o prompt e não chama o Claude).

## Testes

Use um projeto falso (`git init` numa pasta temporária) e processos falsos em Python:

```bash
python ok.py > ok.log 2>&1 &            # escreve no log e sai 0
WP=$(cat /proc/$!/winpid)
VIGIA_CICLO_SEG=2 bash vigia.sh --so-avisar ok "$WP" ok.log saida; echo $?    # 0
VIGIA_CICLO_SEG=2 bash vigia.sh --so-avisar ok "$WP" ok.log saida; echo $?    # 3 (trava)
VIGIA_CICLO_SEG=2 VIGIA_LIMITE_SEG=5 bash vigia.sh --so-avisar parado "$WP2" parado.log saida   # 11
# processo de 3 s que sai 0 com log limpo: o segurador perde a corrida -> sem-codigo, saída 12
bash vigia.sh --ciclo 0 t 1 l p; echo $?                                     # 2
echo '{"tool_name":"Bash","tool_input":{"command":"python x.py","run_in_background":true}}' | node hook-lembrete.mjs
```

O juiz se testa pelo stdin: mande `initialize` e depois `tools/call` com
`{"tool_name":"Write","input":{"file_path":"..."}}`, um JSON por linha.
