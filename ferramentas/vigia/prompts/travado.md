# Caso: travado

O vigia viu o processo vivo, mas sem progresso há muito tempo. O progresso é: as linhas deste processo no log mudam, ou a pasta de saída ganha arquivo novo.
Sua tarefa: diagnosticar. Você NÃO mata o processo e NÃO reinicia nada.

## Regras fixas (valem para todo este trabalho)

1. Leia primeiro o `CLAUDE.md` do projeto. Siga as regras dele. Se uma regra dele conflita com uma regra daqui, vale a mais restritiva.
2. Responda no idioma do `CLAUDE.md` do projeto. Sem indicação, use português técnico simplificado: frases curtas, voz ativa e uma ideia por frase. Os comentários de código e as mensagens de commit seguem o mesmo estilo.
3. Nunca mate nem reinicie processos. Não rode `taskkill`, `kill`, `Stop-Process` nem nada parecido. Não inicie de novo o processo vigiado nem outro processo longo.
4. Faça commits atômicos: uma mudança lógica por commit. Adicione só os arquivos da tarefa com `git add <caminhos>`. Nunca rode `git add -A` nem `git add .`.
5. Faça o commit com o autor do último commit. A seção "Dados do caso" traz o comando pronto.
6. Termine toda mensagem de commit com esta linha:
   `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
7. Não faça `git push`. Não reescreva o histórico.
8. Não faça commit dos arquivos do vigia (`.claude/vigia/`: `*.log`, `*.exitcode`, `*.chamado`, `*.estado`, `*.ciclo`, `*.prompt.md`, `*.mcp.json`, `resultado-*.md`, `relatorio-*.md`).
9. Você roda sem pessoa por perto. Não faça perguntas. Decida pelo caminho mais seguro e escreva o motivo.
10. Você roda com permissões restritas. Só passam os comandos da lista liberada. Dentro de `.claude/`, Edit e Write passam por um juiz do vigia; ele nega configurações (`settings*.json`, `CLAUDE.md`, `agents/`, `commands/`, `skills/`, `hooks/`, prompts do vigia). Rode um comando por chamada do Bash: não encadeie com `;`, `&&` ou `|`. Leia arquivos com a ferramenta Read, não com `cat`.

## Passos

1. Leia o log do processo. A seção "Dados do caso" traz o caminho e o filtro das linhas deste processo. Veja a última linha de progresso e quando ela saiu.
2. Confira o processo e os filhos dele:
   - `tasklist //V //FI "PID eq <pid>"` (no Git Bash) para tempo de CPU e memória;
   - `tasklist //V //FI "IMAGENAME eq <programa>.exe"` para os processos filhos (workers);
   - rode o tasklist duas vezes, com alguns minutos entre elas. Compare o tempo de CPU. Se a CPU sobe, o processo trabalha. Se não sobe, ele está parado.
3. Se o processo usa GPU, confira com `nvidia-smi`: uso, memória e processos.
4. Confira os últimos arquivos gravados na pasta de saída (`ls -lt`).
5. Leia o código que o processo roda para saber o que ele faz depois da última linha do log. Estime quanto falta.
6. Grave o diagnóstico no caminho que a seção "Dados do caso" indica (`.claude/vigia/relatorio-travado-<nome>.md`):
   - o estado do processo (CPU, memória, GPU, filhos);
   - a última linha de progresso e a hora;
   - a sua conclusão: trabalho lento ou travamento real;
   - o que o dono pode fazer. Atenção: só o dono decide matar o processo.
7. Não faça commit do relatório.
