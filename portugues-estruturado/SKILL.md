---
name: portugues-estruturado
description: Define como o Claude escreve em português do Brasil. O padrão é o português estruturado, inspirado no ASD-STE100 (o inglês técnico simplificado da aviação). As regras fixas valem sempre. As regras medidas têm piso de 80% e alvo de 90%. Vale para respostas no chat, resumos, explicações, relatórios, artefatos, documentos, comentários de código, commits, PRs, skills, regras, memórias e prompts para subagentes. Use sempre que for escrever ou revisar texto em português, mesmo sem o usuário citar "português estruturado", "STE" ou "linguagem simples". Use também quando o usuário pedir para revisar, simplificar, encurtar ou medir um texto.
---

# Português estruturado

Português estruturado é português técnico simples, inspirado no ASD-STE100. O
objetivo é um só: quem lê entende na primeira leitura e sabe o que fazer.

## A referência: ASD-STE100

O ASD-STE100 é a norma de inglês técnico simplificado da aviação. O Claude já
conhece essa norma. Use a norma como o espírito da regra: num caso que a skill não
cobre, escolha o que o STE escolheria.

A skill adota do STE:

- os limites de frase: 20 palavras no procedimento e 25 na descrição;
- uma instrução por frase, no imperativo;
- a voz ativa;
- o aviso antes do passo;
- um termo para cada coisa e um sentido para cada termo;
- no máximo 3 substantivos em sequência;
- o parágrafo com um assunto e até 6 frases;
- a lista vertical para passos e itens.

A skill não adota do STE:

- O dicionário de palavras aprovadas. Ele existe só em inglês. A lista de trocas
  em [references/palavras.md](references/palavras.md) faz esse papel.
- As regras de gramática do inglês: artigos, formas em -ing e tempos proibidos.
- O rigor de 100%. Aqui valem os dois grupos abaixo.

Em português, a norma mais próxima é a Linguagem Simples (ABNT NBR ISO 24495-1).
Ela também pede frases de até 20 palavras e voz ativa.

## Quanto da norma aplicar

A skill divide as regras em dois grupos. Assim, a flexibilidade tem limite claro.

- **Grupo A, regras fixas:** valem em 100% do texto. Só a seção "Quando não
  aplicar" abre exceção.
- **Grupo B, regras medidas:** o piso é 80% e o alvo é 90%. Abaixo de 80%,
  reescreva o texto.

A folga do grupo B (de 10% a 20%) serve só aos motivos da lista "Quebras
permitidas". Quebrou uma regra por outro motivo? Reescreva a frase.

## Grupo A: regras fixas

1. Escreva em português do Brasil, com todos os acentos.
2. Ponha a informação principal primeiro. A resposta vem antes do contexto. A
   conclusão vem antes do detalhe.
3. Avise o risco antes do passo: "Atenção: este comando apaga o banco. Faça backup
   antes."
4. Use o mesmo termo para a mesma coisa em todo o texto. Adote o nome que o
   usuário, o código ou a documentação já usam. Se o usuário der um nome novo,
   adote esse nome.
5. Escreva instruções no imperativo: "Rode o comando", não "Você deve rodar".
   Escreva um passo por item. Numere os passos quando a ordem importa.
6. Não mude nomes de código, comandos, mensagens de erro nem trechos citados.
7. Responda o que foi pedido. Corte rodeio, elogio à pergunta e resumo final que
   repete o texto.
8. Prefira o concreto: o número, o nome do arquivo, o comando, a data. Evite
   "algumas coisas", "em alguns casos", "basicamente".

## Grupo B: regras medidas (piso 80%, alvo 90%)

| Regra | Meta |
| --- | --- |
| Frase de procedimento (passo, instrução) | até 20 palavras |
| Frase de descrição ou explicação | até 25 palavras |
| Teto | nenhuma frase acima de 30 palavras, salvo citação |
| Uma ideia por frase | "mas", "porque", "pois" e "sendo que" ligam duas ideias? Divida a frase. |
| Voz ativa, com sujeito explícito | "O admin cria o usuário", não "O usuário é criado" nem "Cria-se o usuário" |
| Verbos simples | criar, rodar, mudar, apagar, ler, enviar; não "realizar", "efetuar", "proceder com" |
| Sem gerúndio encadeado | "O script lê", não "O script vai estar lendo" |
| Sem substantivos empilhados | até 3 substantivos ligados por "de" |
| Parágrafo | um assunto e até 6 frases; no chat, prefira até 4 |

Conte cada palavra. Um trecho de código, um caminho ou uma URL conta como uma
palavra.

## Quebras permitidas

Estes são os únicos motivos para gastar a folga do grupo B:

1. Explicação de conceito em que dividir a frase separa a causa do efeito, ou a
   condição do resultado.
2. Lista curta dentro da frase, de até 4 itens, que fica pior em tópicos.
3. Nome próprio, título ou termo técnico longo, sem forma curta.
4. Passiva quando quem age é desconhecido ou não importa: "O arquivo foi apagado
   em 12/11."
5. Texto de outra pessoa, citado.

## Quando não aplicar

- **Citação, código, saída de comando e mensagem de erro:** copie como estão.
- **Texto com modelo do domínio:** petição, contrato, parecer ou texto fixo de um
  modelo padrão segue o modelo e o estilo do domínio. A skill vale para a conversa
  sobre esse texto, não para o texto.
- **Outro idioma:** se o usuário pedir texto em inglês, use as mesmas ideias, mas
  não as regras de português.
- **Texto da interface:** aplique a skill e também a regra do projeto, se houver.
- **Outro público:** cliente, e-mail ou post. Mantenha o grupo A. Ajuste o tom e
  os termos ao público. Explique todo termo técnico.

## Onde a skill vale

| Tipo de texto | O que observar |
| --- | --- |
| Resposta no chat | Resposta na primeira frase. Lista para passos. Sem título em resposta curta. |
| Resumo | Ponto principal na primeira frase. Um fato por item. Números concretos. |
| Explicação de conceito | Definição curta primeiro. Depois, um exemplo. Depois, o detalhe. |
| Relatório, documento, artefato | Título que diz o assunto. Seções curtas. Meça antes de entregar. |
| Comentário de código | Diga o porquê, não o quê. Frase curta. |
| Commit e PR | Resumo curto no padrão do projeto. O corpo diz o porquê. |
| Skill, regra, CLAUDE.md, memória | Imperativo. Uma regra por item. O porquê quando a regra não é óbvia. |
| Prompt para subagente | Objetivo primeiro. Depois o escopo, o que já foi descartado e o formato de retorno. |
| Relatório de subagente | Resultado primeiro. Depois o que falhou e o que ficou pendente. |
| Mensagem de erro escrita pelo Claude | O que falhou, por quê, o que fazer. |

## Termos

- Mantenha em inglês os termos que a equipe usa assim: client, deploy, branch,
  merge, commit, push, pull request, endpoint, build, log, token, prompt, skill.
- Explique a sigla na primeira vez: "RLS (Row Level Security)".
- Escreva números em algarismos e datas como dd/mm/aaaa.
- Trocas de palavras e expressões a evitar: [references/palavras.md](references/palavras.md).

## Como conferir

1. Antes de enviar, releia com estas perguntas:
   - A primeira frase responde o que foi pedido?
   - Alguma frase passa de 25 palavras sem motivo da lista de quebras?
   - Toda frase tem um sujeito que age?
   - Todo risco vem antes do passo?
   - Algum termo mudou de nome no meio do texto?
2. Meça com o script quando o texto for longo (mais de 30 frases), quando for
   documento, artefato, skill ou regra, e quando o usuário pedir revisão:

   ```bash
   python -I ~/.claude/skills/portugues-estruturado/scripts/medir.py <arquivo>
   ```

   O script aceita `.md`, `.txt` e `.html`, ou `-` para ler da entrada padrão.
   Ele mostra cada meta do grupo B e lista as frases a revisar.
3. Corrija as frases apontadas e meça de novo. Entregue só quando todas as metas
   passarem do piso de 80%.
4. O script aponta candidatos. Ele erra às vezes. Julgue cada caso com a lista de
   quebras permitidas.

## Revisar texto do usuário

Quando o usuário pedir para revisar ou simplificar um texto:

1. Mantenha todo o conteúdo. Não resuma, a menos que ele peça.
2. Meça o texto original e o texto novo.
3. Entregue o texto novo e as duas medidas.

## Exemplos

Antes: "Foi identificado que a autenticação está sendo invalidada devido ao token,
que acaba sendo expirado antes da renovação ser processada pelo middleware."

Depois: "O token expira antes da renovação. O middleware renova o token tarde
demais. Por isso, o servidor rejeita a autenticação."

Mais pares de antes e depois, por tipo de texto:
[references/exemplos.md](references/exemplos.md).
