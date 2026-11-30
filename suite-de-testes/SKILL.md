---
name: suite-de-testes
description: "Metodologia para projetar uma suite de testes rápida e confiável do zero, ou para diagnosticar e refatorar a suite de um projeto existente que ficou lenta, flaky ou bagunçada. Cobre: medir antes de otimizar, separar testes puros de integração, isolar o estado por worker (banco por worker, transação com rollback), centralizar a infra de teste por escopo (uma config e uma fábrica, nenhum arquivo monta a sua), rodar só o que mudou no loop local com a suite inteira no CI, e calibrar o paralelismo. Serve para qualquer stack (vitest, jest, playwright, pytest, go). Use SEMPRE que a bateria de testes estiver lenta, flaky ou desorganizada, quando cada módulo testar de um jeito, ao montar testes num projeto novo ou ao refatorar a infra de teste, mesmo que o usuário não peça uma metodologia. Gatilhos: testes lentos, suite lenta, bateria de testes, acelerar testes, flaky, paralelizar testes, isolamento de banco em teste, estruturar testes, refatorar testes, testes do zero."
---

# suite-de-testes

Esta skill ensina a deixar uma suite de testes rápida, confiável e barata de manter. Ela serve para projeto novo e para suite que degradou. O foco não é escrever asserts. O foco é a ARQUITETURA da suite: isolamento, paralelismo, seleção e centralização.

Há dois modos, com a mesma teoria:

- **Brownfield** (projeto existente, lento, flaky ou bagunçado): comece em "Diagnóstico" e aplique o "Playbook de refactor".
- **Greenfield** (projeto novo): pule para "Princípios de design" e monte a suite já com eles.

Princípio que rege tudo: **meça antes de mexer, isole antes de paralelizar, centralize por escopo e rode só o que mudou no loop. O CI roda tudo.**

## Diagnóstico (antes de tocar em qualquer config)

Nunca otimize por palpite. Levante os números primeiro.

1. **Cronometre a suite inteira** e leia a decomposição do tempo. No vitest, a saída separa `transform / collect / tests / setup / prepare`. Descubra onde o tempo está:
   - `collect` alto: o custo é carregar o grafo de módulos, em geral porque os arquivos rodam **em série** (cada um num processo isolado). O gargalo é a serialização, não os testes.
   - `tests` alto: o custo está nos testes em si (banco, IO, espera). Ataque seed, seleção e paralelismo.
   - `setup`/`prepare` alto: setupFiles ou globalSetup caros por arquivo.

   No jest, use `--logHeapUsage`, `--detectOpenHandles` e o tempo por arquivo. No pytest, use `--durations=20`.
2. **Conte e classifique** os arquivos por escopo (backend, frontend, e2e) e por natureza: puro (sem IO) ou integração (banco, rede, disco). A proporção mostra onde mora o custo.
3. **Ache a serialização e o motivo.** Procure `fileParallelism: false`, `--runInBand`, pool `singleFork` e `maxWorkers: 1`. Quase sempre os testes disputam um recurso compartilhado, como um banco único. O isolamento destrava isso.
4. **Ache o custo por arquivo.** Procure seed pesado, bootstrap do app inteiro, KDF e cripto, e esperas de relógio de parede (SSE, sleep, HTTP real, `pg_dump`, subir servidor). Liste os outliers.
5. **Veja a seleção atual.** A suite roda tudo sempre, inclusive no loop local? Existe hook que roda só o afetado? O CI particiona?

Saída do diagnóstico: uma frase por gargalo, com o número que o comprova, em ordem de ganho.

## Princípios de design (o estado-alvo)

1. **Separe puro de integração.** Teste puro não toca IO. Ele roda em paralelo massivo, em milissegundos, e nunca fica flaky. Isso exige código testável: lógica de domínio pura e IO nas bordas. Se quase tudo é integração, o problema é o desenho do código, não do teste.
2. **Paralelismo exige isolamento: dois workers nunca compartilham.** Para rodar arquivos em paralelo sem colisão, cada worker precisa do seu próprio estado do recurso compartilhado (veja "Isolamento de estado"). Sem isolamento, a única saída honesta é a série.
3. **Centralize a infra por escopo.** Cada escopo (backend, frontend, e2e) tem UMA config base e UMA fábrica de fixtures e conexões. A config base é um factory que cada projeto ou workspace só chama. Nenhum módulo, tela ou arquivo monta a sua. O que é específico de um teste (um role, um limite, uma checagem de disponibilidade) vira PARÂMETRO da fábrica ou fica dentro do teste. Nunca vira cópia da infra. Ponha a infra de backend numa pasta do backend e a de frontend numa pasta do frontend. A integração entre escopos fica na raiz.
4. **Rode só o que mudou no loop e tudo no CI.** No dia a dia, rode apenas os testes ligados à mudança atual, pelo grafo de imports do git. A suite inteira é responsabilidade do CI. A seleção dá feedback rápido, mas NÃO é gate de correção: nunca confie nela para garantir o todo.
5. **Calibre o número de workers, não chute.** Mais workers paralelizam mais, mas cada um custa setup (conexões, clone de banco, memória). Acima de certo ponto, o ganho cai ou vira perda, o que é frequente em máquina de poucos cores. Use o padrão por CPU, com teto e override por env var, e meça. O ótimo do laptop não é o do runner de CI de 2 cores.
6. **Falhe alto: nunca dê verde falso.** Suite que se pula quando falta infra é útil, desde que o pulo seja visível. O risco mortal é a suite passar com metade dos testes pulados em silêncio. Ao refatorar, **verifique a CONTAGEM de testes**, não só o exit code.

## Isolamento de estado (o coração de paralelizar com banco)

A lista vai do mais rápido de implementar ao mais robusto. Combine conforme o caso.

- **Cenário por id aleatório + limpeza em cascata.** Cada teste cria suas entidades com `uuid` e limpa o que criou. A cascata parte da raiz. Nunca use `TRUNCATE` global. Isso é seguro em paralelo entre arquivos se não houver estado global compartilhado. É o mais barato: comece por aqui.
- **Banco por worker (clone de template).** No `globalSetup`, clone o banco base num banco por worker. No Postgres, use `CREATE DATABASE <base>_<escopo>_w<id> TEMPLATE <base>`. Também serve um schema por worker ou um container por worker. O worker escolhe o seu pela env do runner (veja a tabela abaixo). Clonar de template é cópia de arquivos, barato perto de recriar schema e seed. Use **namespace por escopo** no nome do banco. Sem ele, quando duas suites rodam em sequência (api e depois atendente), uma apaga o banco da outra. Esse modo deixa o paralelismo seguro até para locks globais e testes de corrida.
- **Transação + ROLLBACK por teste.** Abra a transação no `beforeEach` e faça rollback no `afterEach`. Não sobra resíduo e é muito rápido. Quebra quando o código sob teste gerencia a própria transação ou commit, ou quando o teste exercita concorrência real. É ótimo para repositórios e ruim para testes de corrida.

Variáveis de worker por runner (para escolher o banco ou schema do worker):

| Runner | Variável |
|---|---|
| vitest (pool forks/threads) | `VITEST_POOL_ID` (1..maxForks) |
| jest | `JEST_WORKER_ID` |
| playwright | `testInfo.workerIndex` / `TEST_PARALLEL_INDEX` |
| pytest-xdist | `PYTEST_XDIST_WORKER` |

Regras de ouro do isolamento:

- **Locks globais não escopam por banco.** O advisory lock do Postgres vale para o cluster inteiro. Ele só é seguro entre workers se a chave for por entidade (hash de um id aleatório), nunca uma constante.
- **Teste de corrida fica num arquivo só.** A concorrência acontece dentro do teste. Dentro de um worker, os arquivos rodam em série, então não colidem com os vizinhos.
- **Operações exclusivas ou globais ficam em série**, num grupo ou projeto próprio. Exemplos: `pg_dump`, `SET ROLE` no mesmo banco, dump de schema. Não paralelize.
- **Seed ou catálogo mutável compartilhado entre arquivos gera flaky.** O clone por worker resolve. Outra saída é semear por cenário.

## Seleção: rodar só o que mudou

Use o recurso nativo do runner. Não invente.

| Runner | Comando |
|---|---|
| vitest | `vitest run --changed` (ou `--changed origin/main`), `vitest related <arquivos>` |
| jest | `jest -o` (only changed), `jest --changed`, `--findRelatedTests` |
| nx / turbo | `nx affected -t test` |
| pytest | `pytest-testmon` |
| go | `go test ./...` (cache por pacote) |

Em monorepo, dirija pelo grafo de dependências: se um pacote mudou, rode ele e quem depende dele. Classifique a mudança assim:

- config, lockfile ou tsconfig: rode tudo;
- só docs ou `.md`: não rode nada;
- na dúvida, rode demais, nunca de menos.

Exponha a seleção como `test:changed` e deixe o CI rodar a suite cheia.

## Playbook de refactor (brownfield, do menor risco ao maior)

Em cada passo, rode o gate e confira que a CONTAGEM de testes não caiu (sem pulo silencioso). Faça um **commit atômico** por passo. Nunca junte vários passos num commit.

1. **Baseline.** Cronometre e salve o número. Sem ele, "ficou mais rápido" é achismo.
2. **Seleção (`test:changed`).** Risco zero, puramente aditivo e o maior ganho no dia a dia. Faça primeiro.
3. **Config base por escopo.** Extraia a config duplicada para um factory que cada projeto chama.
4. **Isolamento e paralelismo.** Introduza banco por worker (ou rollback), ligue o paralelismo e meça.
5. **Namespace por escopo.** Isole bancos e recursos entre as suites, para o gate sequencial não colidir.
6. **Migre os stragglers.** Os arquivos que montam a própria conexão passam a usar a fábrica. O que é específico vira parâmetro. Agora nenhum arquivo monta a sua.
7. **CI.** Particione (shard ou matriz) se a suite cheia ainda pesar. Separe unit (rápido) de integração.

## Greenfield (projeto novo)

Monte a suite com o estado-alvo desde o commit 1:

- código com lógica pura testável;
- uma pasta de `test-support` por escopo, com o factory de config e a fábrica de fixtures e conexões;
- isolamento por worker ligado desde o início;
- `test:changed` no loop e CI rodando tudo.

Escreva o primeiro teste de integração já pela fábrica. Assim o padrão nasce certo e ninguém copia infra depois.

## Armadilhas (verifique sempre)

- **Verde falso por pulo em massa.** Compare a contagem de testes antes e depois. Exit 0 não basta.
- **Colisão de recurso entre suites** em sequência (mesmo nome de banco, porta ou diretório). Use namespace por escopo.
- **Exaustão de conexões** sob N workers (cada worker x pools x arquivos). Verifique `max_connections`.
- **`isolate: false`** acelera a coleta, porque reusa módulos no worker. Em troca, vaza estado global entre arquivos. Use só com testes limpos.
- **Credencial ou env divergente** (um `.env.test` que sombra a senha real) faz tudo pular. Centralize a origem.
- **Seleção como gate.** Ela às vezes erra para menos. O CI garante o todo.
- **Espera de relógio de parede** (sleep, SSE, HTTP real). Isole esses poucos testes caros e não deixe crescer.

## Critério de pronto

A suite está pronta quando as cinco condições valem:

- a suite cheia roda em paralelo e verde;
- a contagem de testes é a MESMA de antes, ou maior;
- o tempo medido é expressivamente menor que o baseline;
- o loop local roda só o afetado e o CI roda tudo;
- a infra de cada escopo tem um dono único.

Mostre os números. Não só afirme.
