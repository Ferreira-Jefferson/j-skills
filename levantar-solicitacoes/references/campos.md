# Campos do `solicitacoes.json`

O `montar_relatorio.py` lê este arquivo. Texto aceita `código` entre crases e
**negrito** entre asteriscos duplos. O script não formata mais nada.

## Topo

| Campo | Obrigatório | Conteúdo |
| --- | --- | --- |
| `titulo` | sim | Nome do relatório. Ex.: "Ajustes pedidos pela Dani". |
| `projeto` | não | Nome do produto, como o projeto escreve. |
| `cliente` | não | Quem pediu. |
| `data_recebimento`, `data_analise` | não | `dd/mm/aaaa`. |
| `ambiente` | não | Perfil ativo, ambiente de demonstração, base de dados. Só o que muda a leitura das solicitações. Não diga o que a mídia não mostra. |
| `midias` | sim | `[{ "id": "V1", "assunto": "... (S01)", "omitir": [{ "de": "60:00", "ate": "60:14", "motivo": "dado pessoal" }] }]`. O script completa nome, duração, cópias e transcrição. A transcrição sai em parágrafos de 5 min. `omitir` apaga as falas do trecho, sem deixar marca. O `motivo` fica só no JSON. O script também troca telefones por "[telefone removido]". |
| `solicitacoes` | sim | Lista abaixo. |
| `situacao_em` | não | `dd/mm/aaaa`: a data da última atualização das situações. |
| `a_confirmar` | sim | `[{ "solicitacao": "S01", "pergunta": "..." }]`. Pode ser vazia. Sem `solicitacao`, a pergunta é geral. |
| `decisoes` | não | Reunião: `[{ "midia": "V1", "t": "12:30", "texto": "...", "solicitacao": "S03" }]`. O que a reunião decidiu, mesmo sem pedido de mudança. Ex.: uma regra de negócio respondida. Aparece antes de `a_confirmar`. |

## Cada solicitação

| Campo | Obrigatório | Conteúdo |
| --- | --- | --- |
| `id` | sim | `S01`, `S02`... na ordem dos vídeos. |
| `titulo` | sim | "Tela: o que está errado". Ex.: "Relatórios: o PDF sai sem as outras partes". |
| `tipo` | sim | Um valor da tabela de tipos. |
| `tags` | não | 1 a 3 rótulos curtos: assunto ou camada. |
| `criticidade` | sim | `critica`, `alta`, `media` ou `baixa`. |
| `area` | sim | Onde fica, com `›`. Ex.: "Painel › Relatórios". |
| `perfil` | sim | O papel que vê a tela. Ex.: "Dono da banda", "Vendedor", "Cliente final (link público)". |
| `caminho` | não | Passos de navegação, um por item. Tela que ainda não existe: deixe vazio. O relatório esconde a lista. |
| `rota` | não | O endereço visto na barra do navegador ou no código. |
| `momentos` | sim | `[{ "midia": "V1", "t": "00:22", "nota": "aponta para ..." }]`. |
| `fala` | não | `[{ "midia": "V1", "t": "00:13", "texto": "..." }]`. Sem aspas no texto. |
| `hoje` | sim | O que a tela faz hoje, com os valores vistos. |
| `esperado` | sim | O que a pessoa quer, em termos de tela. |
| `aceite` | sim | Lista de checagens que um testador faz na tela. |
| `decisao` | não | Escolha que o time ou o cliente precisa fazer antes de implementar. |
| `causa` | não | Causa provável no código. Sem reprodução, comece com "Hipótese". |
| `onde` | não | `[{ "arquivo": "src/...", "nota": "função X, perto da linha N" }]`. |
| `observacoes` | não | Histórico, PR anterior, telas parecidas que sofrem do mesmo problema. |
| `confianca` | sim | `alta`, `média` ou `baixa`: certeza da interpretação do pedido. |
| `confianca_nota` | não | Por quê. |
| `relacionadas` | não | IDs de solicitações ligadas. |
| `situacao` | não | Andamento da implementação: `{ "st": "andamento", "nota": "..." }`. `st` é `feito`, `parcial`, `andamento`, `decisao`, `fila` ou `naofeito`. Aparece no índice, no topo e no cartão. Quem implementa atualiza. |
| `prints` | não | `[{ "arquivo": "s01-lucro.jpg", "midia": "V1", "t": "00:24", "legenda": "..." }]`. O arquivo fica em `frames/`. |

## Tipos

| Valor | Use quando |
| --- | --- |
| `bug` | O sistema faz algo errado: número que não bate, botão que não funciona, navegação que prende a pessoa. |
| `melhoria` | O sistema funciona como foi feito, mas a pessoa quer outro comportamento ou outro desenho numa função que já existe. |
| `feature` | A pessoa pede uma função que não existe. |
| `refatoracao` | O pedido exige reorganizar código ou dados sem mudar o que a tela faz. Ex.: unificar duas regras de cálculo que divergem. |
| `texto` | Só muda texto, rótulo, dica ou conteúdo. |
| `duvida` | A pessoa não entende algo e não pede mudança clara. Vira pergunta em `a_confirmar`. |

Na dúvida entre `bug` e `melhoria`, veja o código e o histórico. Se o time fez o
comportamento de propósito, é `melhoria`.

## Criticidade

| Valor | Critério |
| --- | --- |
| `critica` | Perda de dado ou de dinheiro, falha de segurança, sistema fora do ar, ou um fluxo principal sem saída para todos. |
| `alta` | Número financeiro errado ou confuso, ou a pessoa fica presa num fluxo e não tem atalho simples. |
| `media` | A função tem um problema, mas existe um atalho. Ex.: imprimir abre sozinho, PDF incompleto. |
| `baixa` | Visual, texto ou conforto, sem impacto no trabalho. |

Suba um nível quando a pessoa repete o pedido em vários vídeos ou diz que
"a gente não consegue usar".
