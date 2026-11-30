---
name: levantar-solicitacoes
description: Transforma vídeos ou áudios de um cliente (gravação de tela, vídeo de celular, áudio de WhatsApp, gravação de reunião) num relatório de solicitações (bug, melhoria, feature, refatoração), com caminho na tela, perfil, criticidade, tempo no vídeo, prints, critério de aceite e causa provável no código. Use quando o usuário passar uma pasta ou arquivos de mídia com pedidos de correção ou mudança num sistema, mesmo sem dizer "relatório" ou "levantamento".
---

# Levantar solicitações a partir de vídeo e áudio

O resultado é um relatório publicado como Artifact. Um desenvolvedor deve achar
cada pedido na tela e implementar sem assistir aos vídeos.

## Entrada

- A pasta das mídias (obrigatória).
- O projeto do sistema (pasta do código). Se o usuário não disser, procure uma
  pasta com o nome do produto em `~/Documents` e confirme com ele.
- Quem pediu (nome do cliente). Use o nome que o usuário der.

## Ferramentas

Os scripts ficam em `scripts/` desta skill. Rode todos com `python -I`.

| Script | O que faz |
| --- | --- |
| `inventario.py <pasta_ou_arquivo>... <trabalho>` | Lista as mídias de uma ou mais entradas, marca as repetidas, dá IDs V1.. e A1.. na ordem de envio e lê a duração. Se o inventário já existe, mantém os IDs antigos. |
| `transcrever.py <trabalho> --prompt "termos" [--ids V7] [--partes 4] [--ate 3900]` | Transcreve com faster-whisper (modelo `medium`, CPU), com tempo por segmento e por palavra. Lista as palavras de baixa confiança. `--partes` corta mídia longa e transcreve os pedaços em paralelo. `--ate` para no segundo dado. |
| `frames.py folhas <trabalho> 1 [--ids V1]` | Uma folha de contato por vídeo: 1 quadro por segundo, com o segundo escrito no quadro. Vídeo com mais de 5 min sai em páginas 4x4 (`<ID>-folha-01.jpg`...). |
| `frames.py shot <trabalho> <ID> <segundo> [nome] [--recorte x,y,w,h]` | Um quadro em resolução cheia, em `frames/<nome>.jpg`. Serve para ler a tela e como print. O segundo aceita `hh:mm:ss`. |
| `montar_relatorio.py <trabalho>` | Junta `solicitacoes.json`, inventário, transcrições e prints num `relatorio.html` só. |

Dependências locais:

- ffmpeg: `~/.claude-tools/ffmpeg/ffmpeg.exe` (ou a variável `FFMPEG`).
- Python com faster-whisper: `~/.claude-tools/transcricao/.venv` (ou a
  variável `PYTHON_TRANSCRICAO`). O `transcrever.py` chama esse Python sozinho.
- Playwright global, para conferir o HTML (`~/.claude-tools/playwright/shot.mjs`).

Se o venv sumir, recrie assim:

```bash
python -m venv ~/.claude-tools/transcricao/.venv
~/.claude-tools/transcricao/.venv/Scripts/python.exe -m pip install faster-whisper "ctranslate2==4.4.0"
```

Atenção: fixe `ctranslate2==4.4.0`. O Controle de Aplicativo do Windows
bloqueia a DLL das versões novas ("Uma política de Controle de Aplicativo
bloqueou este arquivo"). Não tente contornar a política.

## Passos

Use a pasta de trabalho `<pasta_das_midias>/levantamento/`.

Mídia nova para um relatório que já existe (ex.: a gravação de uma reunião
depois dos vídeos): use a mesma pasta de trabalho. Rode o `inventario.py` com
as entradas antigas e a nova. Os IDs antigos ficam iguais. Siga os passos só
para o ID novo e acrescente as solicitações novas ao mesmo JSON. Publique no
mesmo link.

Arquivos que chegam junto com as mídias:

- **Zip.** Liste o conteúdo antes (`unzip -l`). Descompacte cada zip numa pasta
  nova e vazia, ao lado da pasta das mídias. Passe essa pasta ao `inventario.py`.
- **Imagens e documentos** (print, protótipo, PDF) não ganham ID. Leia cada um.
  Use como referência da mídia que veio junto (o áudio que explica a imagem):
  copie para `frames/ref-<assunto>.jpg` e cite em `prints` com o ID dessa
  mídia. Diga o nome do arquivo original na legenda.
- **Protótipo antigo.** Compare com o código antes de criar uma solicitação.
  O que já existe vira referência numa solicitação. Só o que falta vira pedido.

1. **Inventário e repetidos.** Rode `inventario.py`. Ele identifica as mídias
   repetidas pelo conteúdo, nunca pelo nome:

   | Nível | Como compara | O que fazer |
   | --- | --- | --- |
   | `exata` | md5 do arquivo | Sem ID. O relatório lista como cópia do original. |
   | `mesmo_conteudo` | md5 do vídeo e do áudio decodificados | Sem ID. Mesmo tratamento. |
   | `provavel` | duração ±1 s, 8 quadros em cinza (≥ 0,93) e envelope de áudio (≥ 0,85) | Ganha ID e é transcrito. Confirme no passo 3. |

   - Diga ao usuário quais arquivos são cópias e de qual tipo, antes de seguir.
   - O nível `provavel` pega o vídeo que o WhatsApp recomprimiu ao reencaminhar.
     Compare a transcrição e a folha de contato com as do original. Se forem
     iguais, cite no `assunto` da mídia: "Mesmo conteúdo de V2, recomprimido".
     Se uma for um corte da outra, analise as duas.
   - Se o usuário disser que um arquivo não é cópia, mostre a prova: `cmp`
     entre os arquivos e o md5 decodificado
     (`ffmpeg -v error -i <arquivo> -map 0:v -f md5 -`, e o mesmo com `0:a`).
     Se a prova confirmar a cópia, diga que talvez falte um vídeo e que ele
     deve pedir de novo para quem gravou.
   - Teste de referência: cópias recomprimidas deram 0,976 nos quadros e
     1,0 no áudio. Vídeos diferentes do mesmo app deram perto de 0,82 e até
     0,31. Não baixe os limiares sem testar.
2. **Contexto do produto.** Leia o `CLAUDE.md` e o `README` do projeto. Anote os
   nomes das telas, menus e perfis. Eles viram o `--prompt` da transcrição e o
   vocabulário do relatório.
3. **Transcrição.** Rode `transcrever.py` com o `--prompt`. Rode em segundo
   plano quando a mídia passa de 5 min. Leia cada texto
   inteiro. Para palavra duvidosa, rode de novo só aquele ID (`--ids V4`). Se
   continuar duvidosa, registre em `a_confirmar`. Não invente a fala.
4. **Folhas de contato.** Rode `frames.py folhas` e leia cada folha com a
   ferramenta de leitura de imagem. Para cada vídeo, anote:
   - a tela em cada trecho;
   - o segundo em que o dedo ou o cursor aponta para algo;
   - o segundo em que a tela muda (clique, rolagem, janela nova).
   Para reunião ou gravação longa, veja a seção **Reunião gravada** abaixo.
5. **Quadros cheios.** Nos segundos-chave, rode `frames.py shot` e leia o
   quadro. Copie da tela, sem mudar uma letra: título da página, menu lateral,
   rótulos dos botões, valores, endereço na barra do navegador, perfil ativo.
   Procure o perfil num seletor ("Ver como", avatar, nome no topo) e procure
   faixas de "ambiente de demonstração".
6. **Separe as solicitações.** Uma solicitação é um problema com uma correção.
   - Junte falas repetidas sobre o mesmo problema.
   - Separe dois problemas na mesma tela quando a correção é diferente.
   - Um vídeo só de contexto (a pessoa navega até a tela) entra nos
     `momentos` da solicitação seguinte.
7. **Código.** Se o projeto existe, procure no código os rótulos exatos da tela
   (Grep). Para cada solicitação, ache o componente, a consulta ou a função que
   gera o número ou o comportamento. Escreva a causa provável com arquivo e
   linha. Rode `git log` nos arquivos: um pedido pode desfazer uma decisão
   anterior. Nesse caso, registre em `decisao`.
8. **JSON.** Escreva `<trabalho>/solicitacoes.json` conforme
   [references/campos.md](references/campos.md). Tire 1 ou 2 prints por
   solicitação com `frames.py shot <trabalho> <ID> <seg> sNN-assunto`.
9. **Montar e conferir.** Rode `montar_relatorio.py`. Para ver a página, sirva
   a pasta e tire um screenshot (o painel do navegador não abre `file://`):

   ```bash
   python -I -m http.server 8765 --bind 127.0.0.1 --directory <trabalho>
   ```

   ```bash
   MSYS_NO_PATHCONV=1 node ~/.claude-tools/playwright/shot.mjs --base http://127.0.0.1:8765 --full --out <scratchpad> "rel=/relatorio.html"
   ```

   Corrija o que estiver quebrado, uma vez. Depois pare o servidor.
10. **Publicar.** Publique `relatorio.html` com a ferramenta Artifact (ícone
    `clipboard`). Em pedidos novos do mesmo cliente, gere um relatório novo.
11. **Responder.** Diga ao usuário, em poucas linhas: quantas solicitações, por
    tipo e criticidade, as decisões pendentes e o link. Liste as perguntas de
    `a_confirmar`.

## Reunião gravada

Uma gravação de reunião (Meet, Zoom, Teams) tem várias pessoas, tela
compartilhada e trechos sem tela. Mude assim:

- **Tempo.** O medium na CPU leva perto de 2 s por segundo de áudio. Para 1 h
  de reunião, use `--partes 4`. Leia as folhas antes e use `--ate` para cortar
  o fim que não é da reunião.
- **Folhas.** Use `frames.py folhas <trabalho> 30 --ids V7`. Anote os blocos
  da pauta: a tela e o intervalo de cada assunto.
- **Quem fala.** O Whisper não separa as vozes. Use o contexto: a cliente pede
  e reclama; o time explica e promete. Atribua a fala ao cliente só quando o
  texto deixa isso claro. Na dúvida, escreva "na reunião".
- **O que vira solicitação.** Pedido do cliente, defeito mostrado na tela e
  compromisso do time ("vou mudar isso"). Explicação do time sem pedido não
  vira solicitação. Uma ideia que ninguém aceitou vai para `a_confirmar`.
- **Já pedido antes.** Se o assunto já tem solicitação de outro vídeo, junte
  em `momentos` e `fala` dessa solicitação. Não crie outra.
- **Prints.** Use `--recorte` para mostrar só a tela compartilhada, sem os
  rostos. A tela compartilhada sai borrada: leia valores grandes e títulos e
  use "perto de" nos números pequenos.
- **Privacidade.** Não use print nem fala de trechos fora da reunião ou de
  outro assunto: outra aba, outro cliente, conversa pessoal, WhatsApp. Marque o
  trecho em `omitir` da mídia, com o motivo.

## Regras de escrita

- Escreva em pt-BR técnico simples: frases curtas, voz ativa, imperativo nos
  passos.
- O **caminho na tela** começa no perfil e segue o clique de uma pessoa: menu,
  botão, campo, valor. Ponha em **negrito** o rótulo exato da tela. Um passo
  por item. Se o vídeo não mostra um passo, diga isso no próprio passo.
- O relatório mostra o **nome do arquivo** ao lado de cada tempo, fala e
  print. O `montar_relatorio.py` faz isso a partir do ID. Use sempre o ID do
  inventário no campo `midia`.
- O **tempo** é `mm:ss` do início da fala ou do gesto, por vídeo (`V1 00:22`).
  Use o tempo por palavra do JSON da transcrição para acertar o segundo.
- A **fala** copia a transcrição. Corte só vícios ("né", "tipo"). Não corrija
  o que a pessoa disse.
- Nomes próprios que o Whisper inventou (ex.: um nome virou "Google") ficam
  fora do relatório.
- Número lido num quadro borrado leva "perto de". Número que a fala confirma
  pode ser citado.
- Quando a pessoa diz "esse aqui" sem nome, use o quadro e o cursor para
  inferir, e ponha `confianca: "média"`.
- Toda hipótese de causa que você não reproduziu começa com "Hipótese".

## Depois do relatório

O botão **Copiar como tarefa** de cada solicitação gera um texto em Markdown
pronto para colar num chat de desenvolvimento. O `solicitacoes.json` é a fonte
dos dados. Para mudar o relatório, edite o JSON e rode `montar_relatorio.py`
de novo. Publique o mesmo arquivo para manter o link.
