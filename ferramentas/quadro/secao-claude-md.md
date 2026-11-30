# Quadro de subagentes (vale para todos os projetos)

O quadro é um to-do compartilhado por sessão. Ele mostra em que ponto cada subagente está.
Ele existe para economizar contexto: o resumo tem poucas linhas.
Comando: `quadro` (atalho no PATH, em `~/.local/bin`). Ele acha a sessão e o projeto sozinho, de qualquer pasta.
Sem o atalho: `node "C:/Users/Lenovo/Documents/Personal/study/JSkills/quadro/quadro.mjs"`.
Os dados ficam em `<projeto>/.claude/quadro/<sessão>/`. Detalhes: `quadro ajuda` e `JSkills/quadro/README.md`.

## Regras para o orquestrador (o agente principal)

1. Antes de disparar subagentes, registre cada um no quadro:
   `quadro agente --tarefa "<a feature, em 1 linha>" --item "<passo curto>" --item "<passo curto>"`
   - A tarefa diz O QUE o subagente entrega, sem detalhe de implementação (até 100 caracteres).
   - Cada item é um passo curto, de poucas palavras (até 80 caracteres).
   - O CLI devolve o rótulo (A1, A2…).
2. Comece o prompt do subagente com `[quadro A1]`. O hook entrega o protocolo ao subagente no início.
   Não copie o protocolo para o prompt. O hook não muda o prompt (o auto mode recusa input mudado).
3. Para saber o estado, rode `quadro ver` (uma linha por agente) ou `quadro ver --agente A1` (itens).
   - Não abra o transcript do subagente só para saber o estado.
   - Não mande mensagem ao subagente só para saber o estado.
4. Para dar uma informação nova que não precisa de resposta imediata, deixe um recado:
   `quadro recado A1 "<texto curto>"`. O subagente recebe o recado no próximo comando do quadro.
5. Use SendMessage só quando você precisa de resposta do subagente.
6. Quando o usuário pergunta "em que pé está?", responda a partir de `quadro ver`.
7. Subagente para consulta rápida, sem tarefa a acompanhar: ponha `[sem-quadro]` no prompt.
8. Quadros velhos: `quadro limpar --dry-run` mostra o que sai; `quadro limpar` apaga. O hook poda sozinho uma vez por dia.

## Regras para o subagente

O hook entrega um protocolo curto no seu contexto inicial. Siga o protocolo:

1. Use `quadro --eu A1 <comando>` no Bash (o seu rótulo no lugar de A1).
2. Se o orquestrador registrou você, rode `ver --agente A1`. Se não, registre-se com `agente --tarefa ... --item ...`.
3. A cada item: `item inicio N`. Ao concluir: `item feito N --nota "<o que fez, 1 linha>"`.
4. Para mudar a lista, diga o motivo: `item add "<texto>" --motivo "..."` ou `item rm N --motivo "..."`.
5. Leia os recados que a saída do quadro mostra. Siga os recados.
6. Antes da resposta final: `fim concluido|parcial|falhou --nota "<resumo>"`.
7. Se o quadro recusar um comando e indicar outro rótulo, use o rótulo indicado.
8. Escreva só resumo no quadro. O detalhe vai na resposta final, não no quadro. Mais: `quadro ajuda`.
