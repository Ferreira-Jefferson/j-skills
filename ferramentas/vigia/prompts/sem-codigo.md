# Caso: sem-codigo

O vigia viu o processo terminar, mas não leu o código de saída. O log não mostra erro.
Isso acontece, por exemplo, quando o processo termina antes de o segurador do vigia abrir o handle dele.
Sua tarefa: decidir pela evidência se o processo teve sucesso ou falha. Depois, agir.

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
   - O vigia.log (na pasta de estado) tem a nota do caso. Ela diz a causa provável de o código ser desconhecido.
2. Confira o estado do repo antes de agir. Rode `git status` e `git log -8 --stat`. Leia a pasta de saída.
3. Junte a evidência. Responda a estas perguntas:
   - A saída esperada existe? Os arquivos não estão vazios e os números fazem sentido?
   - O log termina como este processo costuma terminar (linha final, resumo, "fim")? Ou ele corta no meio?
   - Há arquivo temporário, parcial ou desatualizado na pasta de saída?
   - O processo ainda aparece no `tasklist`? Se ele vive, não aja: escreva o relatório e pare.
4. Decida:
   - **Sucesso provável**: a saída está completa e o log termina como deveria. Aja como no caso de sucesso: valide a saída e termine a entrega, se ela faltar (veja `sucesso.md`, ao lado deste arquivo).
   - **Falha provável**: a saída está incompleta ou o log corta no meio. Aja como no caso de falha: ache a causa e, se a correção for segura, deixe-a pronta (veja `falha.md`, ao lado deste arquivo).
   - **Dúvida**: a evidência não decide. Não faça entrega nem correção.
5. Na dúvida, grave só o relatório. Diga o que falta para decidir (ex.: o código de saída, um arquivo que não existe, um número para conferir).
6. Grave o relatório no caminho que a seção "Dados do caso" indica (`.claude/vigia/relatorio-sem-codigo-<nome>.md`). Ponha nele:
   - a evidência que você achou, a favor e contra;
   - a decisão (sucesso provável, falha provável ou dúvida) e o motivo;
   - o que você fez (entrega, correção, nada), com o hash do commit, se houver;
   - o que falta para decidir, se ficou dúvida.
   Não faça commit deste relatório.
