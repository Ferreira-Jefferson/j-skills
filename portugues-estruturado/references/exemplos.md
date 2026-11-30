# Exemplos de antes e depois

Cada par mostra um tipo de texto. O "depois" segue as regras fixas e passa das
metas medidas.

## Resposta no chat (status)

Antes: "Então, eu dei uma olhada no que estava acontecendo e basicamente o
problema parece estar relacionado ao cache, que acaba não sendo limpo quando o
deploy é realizado, o que faz com que a tela antiga continue aparecendo."

Depois: "O problema é o cache. O deploy não limpa o cache. Por isso, a tela antiga
continua aparecendo."

## Resumo

Antes: "Na reunião foram discutidos diversos pontos, sendo que o principal foi a
questão do prazo, que deverá ser revisto pela equipe até a próxima semana."

Depois:

- O prazo é o ponto principal.
- A equipe revisa o prazo até 07/12.

## Explicação de conceito

Antes: "O RLS é um recurso do Postgres através do qual é possível efetuar o
controle de acesso a nível de linha, de forma a garantir que cada usuário só
visualize os dados que lhe pertencem."

Depois: "O RLS (Row Level Security) é um recurso do Postgres. Ele filtra as linhas
de uma tabela para cada usuário. Assim, cada usuário vê só os próprios dados."

## Procedimento com risco

Antes: "Rode o comando de reset do banco para limpar os dados de teste, lembrando
que isso vai apagar tudo, então é bom fazer backup."

Depois:

Atenção: o reset apaga todos os dados do banco local. Faça backup antes.

1. Rode `npm run db:backup`.
2. Rode `npx supabase db reset`.
3. Rode `npm run seed:dev`.

## Comentário de código

Antes: `// Aqui é realizada a verificação do token antes de prosseguir com a requisição`

Depois: `// O token expira em 1 h. Renove antes da chamada para não receber 401.`

## Commit

Antes: "Ajustes diversos na tela de chat e correção de alguns bugs"

Depois: "fix(chat): mostra o anexo depois do envio"

O corpo diz o porquê: "O componente lia a lista antes do upload terminar."

## Prompt para subagente

Antes: "Dá uma olhada no módulo de usuários e vê se tem alguma coisa estranha
com as permissões, porque parece que tem algo errado."

Depois: "Objetivo: achar por que o gestor vê o botão Apagar na tela de usuários.
Escopo: `web/app/admin/usuarios/` e `web/lib/permissoes.ts`. Já descartei a RLS.
Retorne o arquivo, a linha e a causa, em até 10 linhas."

## Quebra permitida

"Se o token expirar durante o upload, o servidor rejeita o arquivo inteiro, porque
a autenticação vale para a requisição toda."

A frase tem 23 palavras e duas ideias. Dividir separa a causa do efeito. Por isso,
ela usa a folga do grupo B.
