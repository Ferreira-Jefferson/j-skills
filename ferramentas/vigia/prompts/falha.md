# Caso: falha

O vigia viu o processo terminar com erro: código de saída diferente de 0, código desconhecido ou erro no log.
Sua tarefa: achar a causa e, se for seguro, deixar a correção pronta.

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

1. Leia o log do processo. A seção "Dados do caso" traz o caminho e o filtro das linhas deste processo.
2. Atenção: o log pode ser compartilhado com outro processo. Confirme se o erro é mesmo deste processo.
   - Se o erro é do outro processo e este terminou com código 0, trate o caso como sucesso: valide a saída e grave o relatório de sucesso (`.claude/vigia/resultado-<nome>.md`).
3. "Código desconhecido" quer dizer: o vigia não leu o código de saída. Uma causa provável: a sessão que lançou o processo fechou e levou o processo junto. Confira se a pasta de saída tem os arquivos finais e se o log chegou ao fim. Se a saída está completa, trate como sucesso (veja o item 2).
4. Ache a causa. Leia o erro, o código que o processo roda e os últimos arquivos gravados. Rode `git log -5` e `git status`.
5. Decida se a correção é segura. Ela é segura só se for:
   - pequena e local (poucas linhas, num script do projeto);
   - sem apagar dados nem resultados;
   - sem mudar configuração, segredos, dados de produção nem critérios já combinados;
   - permitida pelo `CLAUDE.md` do projeto.
6. Se a correção é segura:
   - corrija o código;
   - se puder, teste a correção num caso curto (ex.: um modo rápido ou seco, se o script tiver). Não rode o processo longo;
   - faça o commit da correção, com `git add <caminhos>`;
   - grave o relatório no caminho que a seção "Dados do caso" indica (`.claude/vigia/relatorio-falha-<nome>.md`), com a causa, a correção e o comando exato para rodar de novo. Não rode esse comando.
7. Se a correção não é segura, não mude o código. Grave o relatório com a causa, as evidências e as opções de correção. Depois pare.
8. Não faça commit do relatório de falha.
