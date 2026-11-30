# Caso: sucesso

O vigia viu o processo terminar com código 0. O log não mostra erro.
Sua tarefa: validar o resultado e terminar a entrega, se ela faltar.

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

1. Leia o log do processo. A seção "Dados do caso" traz o caminho e o filtro das linhas deste processo. O log pode ser compartilhado com outro processo: separe as linhas.
2. Confira o estado do repo antes de agir. Rode `git status` e `git log -8 --stat`. Leia a pasta de saída.
3. Atenção: quem lançou o processo pode já ter feito a entrega. Se já existe um commit com os resultados deste processo, não refaça nada. Só valide.
4. Valide a saída:
   - os arquivos de saída existem e não estão vazios;
   - os números fazem sentido (contagens, sem valores vazios ou NaN em massa, totais coerentes com o log);
   - o resultado segue o que o `CLAUDE.md` ou o plano do projeto espera.
5. Se a entrega falta, termine a entrega só com passos curtos e seguros, descritos no projeto (ex.: gerar tabelas, escrever a seção de resultados, fazer o commit dos resultados). Não rode nada longo. Faça o commit com `git add <caminhos>`.
6. Por fim, grave o relatório no caminho que a seção "Dados do caso" indica (`.claude/vigia/resultado-<nome>.md`). Ponha nele:
   - o estado final do processo e o código de saída;
   - o que você validou e o que achou;
   - os números principais;
   - se você fez a entrega ou se ela já existia (com o hash do commit);
   - qualquer problema que sobrou.
   Não faça commit deste arquivo de resultado.
