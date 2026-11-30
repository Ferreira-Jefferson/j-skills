# Segurar o compact

O compact automático roda perto de 300 mil tokens. Numa tarefa que precisa de mais
contexto literal, segure o compact até 500 mil tokens.

- Segure quando a tarefa precisa ver muito texto exato ao mesmo tempo. Exemplos:
  comparar arquivos grandes, analisar um log longo, refatorar muitos arquivos de uma
  vez, revisar um documento extenso. Segure também quando o usuário pedir.
- Não segure só porque a conversa ficou longa. Nesse caso, o resumo do compact basta.
- Para segurar, rode `segurar-compact marcar --motivo "<tarefa, em 1 linha>"`.
  Avise o usuário em 1 linha.
- Para outro teto, passe o número: `segurar-compact marcar 600000`.
- No fim da tarefa, rode `segurar-compact soltar`.
- No teto, o hook solta sozinho e o compact roda.
