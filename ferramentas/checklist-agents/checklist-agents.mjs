#!/usr/bin/env node
// checklist: to-do compartilhado por sessão do Claude Code.
// O orquestrador registra os subagentes e os itens. Cada subagente atualiza o próprio progresso.
// O orquestrador lê só o resumo ("ver"), sem abrir o contexto do subagente.
// Uso: node checklist-agents.mjs ajuda

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  LIMITES,
  SAIDA,
  FINAIS,
  ErroChecklist,
  acharRaiz,
  validarSessao,
  sessaoMaisRecente,
  pastaSessao,
  arquivoJson,
  lerChecklist,
  transacao,
  textoCurto,
  proximoRotulo,
  validarRotulo,
  novoAgente,
  pegarAgente,
  pegarItem,
  novoItem,
  contagem,
  tocar,
  entregarRecados,
  recadosPendentes,
  resumo,
  detalheAgente,
  agentesOrdenados,
  ha,
  podar,
  raizDaSessao,
} from "./lib/nucleo.mjs";

const AJUDA = `checklist — to-do compartilhado por sessão do Claude Code

Uso: checklist [opções globais] <comando> [argumentos]
     (sem o atalho: node checklist-agents.mjs ...)

Opções globais:
  --sessao ID    sessão do checklist. Sem ela: env CHECKLIST_AGENTS_SESSAO, depois env
                 CLAUDE_CODE_SESSION_ID, depois a sessão mais recente do projeto.
  --raiz DIR     raiz do projeto. Sem ela: raiz da sessão no índice global
                 (~/.claude-tools/checklist-agents), depois a raiz git da pasta atual
                 (worktree aponta para o repositório principal), ou a pasta atual.
  --eu A1        quem roda o comando é o subagente A1. Mostra e marca os recados.
  --agente A1    agente alvo, quando quem roda é o orquestrador.

Comandos do orquestrador:
  criar                                   cria o checklist da sessão
  agente [A?] --tarefa T --item I ...     registra um agente (rótulo automático)
  recado <A1|todos> "texto"               deixa um recado para o subagente
  ver                                     resumo: uma linha por agente
  ver --agente A1                         itens de um agente
  ver --ativos | --json                   só ativos | checklist inteiro em JSON
  sessoes                                 lista os checklists do projeto
  limpar [--dias N] [--dry-run]           apaga checklists sem agente ativo há mais
                                          de N dias (padrão 14) e reservas órfãs

Comandos do subagente (com --eu A1):
  agente --tarefa T --item I ...          registra-se (se o orquestrador não registrou)
  item inicio N                           começa o item N
  item feito N --nota "..."               conclui o item N
  item bloqueado N --nota "..."           marca bloqueio
  item aberto N                           volta o item para aberto
  item add "texto" --motivo "..."         inclui um item
  item rm N --motivo "..."                remove um item
  fase "nota"                             nota de fim de fase
  fim <concluido|parcial|falhou> --nota "..."

Protocolo do subagente (o hook manda a versão curta no início):
  1. Se o orquestrador registrou você, rode "ver --agente A1". Se não, registre-se
     com "agente --tarefa ... --item ... --item ...".
  2. Em cada item: "item inicio N"; ao concluir, "item feito N --nota ...".
  3. Mudou a lista? "item add" ou "item rm" com --motivo. Travou? "item bloqueado".
  4. No fim de uma fase: "fase ...". A saída mostra recados do orquestrador: siga-os.
  5. Antes da resposta final: "fim concluido|parcial|falhou --nota ...".
  6. Escreva só resumo (1 linha). O detalhe vai na resposta final.
  7. Se o checklist recusar um comando e indicar outro rótulo, use o indicado.
  8. Sem a ferramenta Bash: escreva CHECKLIST-AGENTS-SEM-BASH na resposta final.

Limites: tarefa ${LIMITES.tarefa}, item ${LIMITES.item}, nota ${LIMITES.nota}, motivo ${LIMITES.motivo}, recado ${LIMITES.recado} caracteres.
Saída: 0 ok · 1 erro inesperado · 2 uso inválido · 3 estado inválido · 4 trava ocupada.`;

// ---------------------------------------------------------------- argumentos

const REPETE = new Set(["item"]);
const BOOLEANOS = new Set(["json", "ativos", "ajuda", "help", "dry-run"]);

export function lerArgs(argv) {
  const pos = [];
  const op = { item: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      pos.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      let nome = a.slice(2);
      let valor;
      const eq = nome.indexOf("=");
      if (eq >= 0) {
        valor = nome.slice(eq + 1);
        nome = nome.slice(0, eq);
      } else if (BOOLEANOS.has(nome)) {
        valor = true;
      } else {
        if (i + 1 >= argv.length) throw new ErroChecklist(`falta valor para --${nome}`, SAIDA.uso);
        valor = argv[++i];
      }
      if (REPETE.has(nome)) op[nome].push(valor);
      else op[nome] = valor;
    } else pos.push(a);
  }
  return { pos, op };
}

function resolverSessao(op, raiz, { paraCriar = false } = {}) {
  const s = op.sessao || process.env.CHECKLIST_AGENTS_SESSAO || process.env.CLAUDE_CODE_SESSION_ID;
  if (s) return validarSessao(s);
  if (paraCriar) throw new ErroChecklist("sem sessão: passe --sessao ou rode dentro do Claude Code", SAIDA.uso);
  const r = sessaoMaisRecente(raiz);
  if (!r) throw new ErroChecklist("nenhum checklist neste projeto e nenhuma sessão informada", SAIDA.estado);
  return r;
}

// ---------------------------------------------------------------- comandos

function quem(op) {
  if (op.eu) validarRotulo(op.eu);
  if (op.agente) validarRotulo(op.agente);
  if (op.eu && op.agente && op.eu !== op.agente) {
    throw new ErroChecklist(`--eu ${op.eu} e --agente ${op.agente} não combinam`, SAIDA.uso);
  }
  const alvo = op.eu || op.agente || null;
  const por = op.eu || (op.por ? textoCurto(op.por, "--por", 20) : "orq");
  return { alvo, por, souAgente: Boolean(op.eu) };
}

function exigirAlvo(alvo) {
  if (!alvo) throw new ErroChecklist("falta o agente: use --eu A1 (subagente) ou --agente A1 (orquestrador)", SAIDA.uso);
  return alvo;
}

function placar(a) {
  const { feitos, total } = contagem(a);
  return `${feitos}/${total}`;
}

// Escrita do CLI: se só existe o rascunho dos hooks, o checklist do projeto nasce dele.
const ESCRITA = { materializar: true };

function cmdCriar(ctx) {
  const ja = fs.existsSync(arquivoJson(ctx.raiz, ctx.sessao));
  transacao(ctx.raiz, ctx.sessao, () => ({ __gravar: !ja }), { criar: true });
  return [`${ja ? "checklist já existe" : "checklist criado"} · ${pastaSessao(ctx.raiz, ctx.sessao)}`];
}

function cmdAgente(ctx) {
  const { pos, op } = ctx;
  const { alvo, por, souAgente } = quem(op);
  const pedido = pos[0] ? validarRotulo(pos[0]) : null;
  if (pedido && alvo && pedido !== alvo) throw new ErroChecklist(`rótulo ${pedido} não combina com ${alvo}`, SAIDA.uso);
  const tarefa = op.tarefa !== undefined ? textoCurto(op.tarefa, "tarefa", LIMITES.tarefa) : null;
  const itens = op.item.map((t, i) => textoCurto(t, `item ${i + 1}`, LIMITES.item));
  if (itens.length > LIMITES.itensPorAgente) {
    throw new ErroChecklist(`${itens.length} itens; o limite é ${LIMITES.itensPorAgente}`, SAIDA.uso);
  }
  return transacao(
    ctx.raiz,
    ctx.sessao,
    (q, ev) => {
      const rot = pedido || alvo || proximoRotulo(q);
      let a = q.agentes[rot];
      if (a && a.itens.some((i) => i.status !== "removido")) {
        throw new ErroChecklist(`${rot} já tem itens. Use "ver --agente ${rot}" e "item add/rm".`, SAIDA.estado);
      }
      if (a && FINAIS.has(a.status)) throw new ErroChecklist(`${rot} já encerrou`, SAIDA.estado);
      if (!a) {
        if (!tarefa) throw new ErroChecklist("falta --tarefa", SAIDA.uso);
        a = novoAgente(rot, tarefa, por);
        q.agentes[rot] = a;
        const n = Number(rot.slice(1));
        if (n > (q.seq || 0)) q.seq = n;
      } else if (tarefa) {
        a.tarefa = tarefa;
      }
      for (const t of itens) novoItem(a, t, por);
      if (souAgente) tocar(a);
      else a.atualizado_em = Date.now();
      ev({ por, acao: "agente", agente: rot, texto: a.tarefa, itens: itens.length });
      return { linhas: [`${rot} registrado · ${itens.length} ite${itens.length === 1 ? "m" : "ns"} · ${a.tarefa}`], agente: rot };
    },
    { criar: true },
  ).linhas;
}

function cmdItem(ctx) {
  const { pos, op } = ctx;
  const { alvo, por, souAgente } = quem(op);
  exigirAlvo(alvo);
  const acao = pos[0];
  const ACOES = ["add", "rm", "inicio", "feito", "bloqueado", "aberto"];
  if (!ACOES.includes(acao)) throw new ErroChecklist(`ação de item inválida: "${acao ?? ""}" (use ${ACOES.join(", ")})`, SAIDA.uso);
  // Valida os textos antes de travar.
  let texto = null;
  let nota = null;
  let motivo = null;
  if ((acao === "add" || acao === "rm") && souAgente && op.motivo === undefined) {
    throw new ErroChecklist("falta --motivo: diga em poucas palavras por que a lista muda", SAIDA.uso);
  }
  if (acao === "add") {
    texto = textoCurto(pos[1], "texto do item", LIMITES.item);
    if (souAgente || op.motivo !== undefined) motivo = textoCurto(op.motivo, "--motivo", LIMITES.motivo);
  }
  if (acao === "rm" && (souAgente || op.motivo !== undefined)) motivo = textoCurto(op.motivo, "--motivo", LIMITES.motivo);
  if (acao === "feito" || acao === "bloqueado") nota = textoCurto(op.nota, "--nota", LIMITES.nota);
  if (acao !== "add" && pos[1] === undefined) throw new ErroChecklist("falta o número do item", SAIDA.uso);

  return transacao(ctx.raiz, ctx.sessao, (q, ev) => {
    const a = pegarAgente(q, alvo);
    if (FINAIS.has(a.status)) throw new ErroChecklist(`${alvo} já encerrou (${a.status})`, SAIDA.estado);
    let msg;
    if (acao === "add") {
      const it = novoItem(a, texto, por, motivo);
      msg = `item ${it.id} incluído`;
      ev({ por, acao: "item-add", agente: alvo, item: it.id, texto, motivo });
    } else {
      const it = pegarItem(a, pos[1]);
      if (acao === "rm") {
        it.status = "removido";
        it.removido_por = por;
        it.motivo_rm = motivo || "sem motivo";
        msg = `item ${it.id} removido`;
        ev({ por, acao: "item-rm", agente: alvo, item: it.id, motivo });
      } else {
        const novo = { inicio: "fazendo", feito: "feito", bloqueado: "bloqueado", aberto: "aberto" }[acao];
        it.status = novo;
        if (nota) it.nota = nota;
        it.em = Date.now();
        msg = `item ${it.id} ${novo}`;
        ev({ por, acao: `item-${acao}`, agente: alvo, item: it.id, nota });
      }
    }
    if (souAgente) tocar(a);
    else a.atualizado_em = Date.now();
    const linhas = [`ok · ${alvo} · ${msg} · ${placar(a)}`];
    if (souAgente) linhas.push(...entregarRecados(a));
    return linhas;
  }, ESCRITA);
}

function cmdFase(ctx) {
  const { pos, op } = ctx;
  const { alvo, por, souAgente } = quem(op);
  exigirAlvo(alvo);
  const nota = textoCurto(pos[0] ?? op.nota, "nota da fase", LIMITES.nota);
  return transacao(ctx.raiz, ctx.sessao, (q, ev) => {
    const a = pegarAgente(q, alvo);
    if (FINAIS.has(a.status)) throw new ErroChecklist(`${alvo} já encerrou`, SAIDA.estado);
    a.fase = { nota, em: Date.now(), por };
    if (souAgente) tocar(a);
    ev({ por, acao: "fase", agente: alvo, nota });
    const linhas = [`ok · ${alvo} · fase registrada · ${placar(a)}`];
    if (souAgente) linhas.push(...entregarRecados(a));
    return linhas;
  }, ESCRITA);
}

function cmdFim(ctx) {
  const { pos, op } = ctx;
  const { alvo, por, souAgente } = quem(op);
  exigirAlvo(alvo);
  const status = pos[0];
  if (!["concluido", "falhou", "parcial"].includes(status)) {
    throw new ErroChecklist(`status de fim inválido: "${status ?? ""}" (use concluido, parcial ou falhou)`, SAIDA.uso);
  }
  const nota = textoCurto(op.nota ?? pos[1], "--nota", LIMITES.nota);
  return transacao(ctx.raiz, ctx.sessao, (q, ev) => {
    const a = pegarAgente(q, alvo);
    tocar(a);
    a.status = status;
    a.nota_fim = nota;
    a.fim_em = Date.now();
    ev({ por, acao: "fim", agente: alvo, status, nota });
    const abertos = a.itens.filter((i) => !["feito", "removido"].includes(i.status)).length;
    const linhas = [`ok · ${alvo} · ${status} · ${placar(a)}${abertos ? ` · ${abertos} ite${abertos === 1 ? "m" : "ns"} não concluído${abertos === 1 ? "" : "s"}` : ""}`];
    if (souAgente) linhas.push(...entregarRecados(a));
    return linhas;
  }, ESCRITA);
}

function cmdRecado(ctx) {
  const { pos, op } = ctx;
  const destino = pos[0];
  if (!destino) throw new ErroChecklist("falta o destino do recado (A1 ou todos)", SAIDA.uso);
  if (destino !== "todos") validarRotulo(destino);
  const texto = textoCurto(pos[1] ?? op.texto, "recado", LIMITES.recado);
  const de = op.eu || (op.por ? textoCurto(op.por, "--por", 20) : "orq");
  return transacao(ctx.raiz, ctx.sessao, (q, ev) => {
    const alvos = destino === "todos" ? agentesOrdenados(q).filter((a) => !FINAIS.has(a.status)) : [pegarAgente(q, destino)];
    if (!alvos.length) throw new ErroChecklist("nenhum agente ativo para receber o recado", SAIDA.estado);
    const linhas = [];
    for (const a of alvos) {
      if (recadosPendentes(a).length >= LIMITES.recadosPendentes) {
        throw new ErroChecklist(`${a.rotulo} já tem ${LIMITES.recadosPendentes} recados não lidos`, SAIDA.estado);
      }
      a.seq_recado = (a.seq_recado || 0) + 1;
      a.recados.push({ id: a.seq_recado, de, texto, em: Date.now(), lido_em: null });
      ev({ por: de, acao: "recado", agente: a.rotulo, texto });
      const aviso = FINAIS.has(a.status) ? " (atenção: o agente já encerrou e não vai ler)" : "";
      linhas.push(`recado deixado para ${a.rotulo}${aviso}`);
    }
    return linhas;
  }, ESCRITA);
}

function cmdVer(ctx) {
  const { op } = ctx;
  const { alvo, souAgente } = quem(op);
  const q = lerChecklist(ctx.raiz, ctx.sessao);
  if (!q) throw new ErroChecklist(`sessão sem checklist: ${ctx.sessao}`, SAIDA.estado);
  if (op.json) return [JSON.stringify(q, null, 1)];
  let linhas;
  if (alvo) linhas = detalheAgente(pegarAgente(q, alvo)).split("\n");
  else linhas = resumo(q, { soAtivos: Boolean(op.ativos) }).split("\n");
  if (souAgente && recadosPendentes(q.agentes[alvo]).length) {
    linhas.push(...transacao(ctx.raiz, ctx.sessao, (q2, ev) => {
      const a = pegarAgente(q2, alvo);
      const r = entregarRecados(a);
      if (r.length) ev({ por: alvo, acao: "recados-lidos", agente: alvo, n: r.length });
      return r;
    }, ESCRITA));
  }
  return linhas;
}

function cmdLimpar(ctx) {
  const dias = ctx.op.dias === undefined ? 14 : Number(ctx.op.dias);
  if (!Number.isFinite(dias) || dias < 0) throw new ErroChecklist("--dias precisa de um número ≥ 0", SAIDA.uso);
  const linhas = podar({ raiz: ctx.raiz, dias, dryRun: Boolean(ctx.op["dry-run"]) });
  if (!linhas.length) return [`nada a apagar (checklists com mais de ${dias} dias, sem agente ativo)`];
  if (ctx.op["dry-run"]) linhas.push("--dry-run: nada foi apagado");
  return linhas;
}

function cmdSessoes(ctx) {
  const base = path.join(ctx.raiz, ".claude", "checklist-agents");
  let nomes = [];
  try {
    nomes = fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    /* sem checklists */
  }
  const linhas = [];
  for (const n of nomes) {
    const q = lerChecklist(ctx.raiz, n);
    if (!q) continue;
    const ags = Object.values(q.agentes);
    const ativos = ags.filter((a) => !FINAIS.has(a.status)).length;
    linhas.push(`${n} · ${ags.length} agentes · ${ativos} ativos · ${ha(q.atualizado_em)}`);
  }
  return linhas.length ? linhas : ["nenhum checklist neste projeto"];
}

// Entrega recados quando o comando do subagente falhou. Nunca lança erro.
function recadosAposErro(ctx) {
  try {
    const { op } = ctx;
    if (!op?.eu || !ctx.sessao) return [];
    const q = lerChecklist(ctx.raiz, ctx.sessao);
    const a = q?.agentes?.[op.eu];
    if (!a || !recadosPendentes(a).length) return [];
    return transacao(ctx.raiz, ctx.sessao, (q2, ev) => {
      const r = entregarRecados(pegarAgente(q2, op.eu));
      if (r.length) ev({ por: op.eu, acao: "recados-lidos", agente: op.eu, n: r.length });
      return r;
    }, ESCRITA);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- principal

const COMANDOS = {
  criar: cmdCriar,
  agente: cmdAgente,
  item: cmdItem,
  fase: cmdFase,
  fim: cmdFim,
  recado: cmdRecado,
  ver: cmdVer,
  sessoes: cmdSessoes,
  limpar: cmdLimpar,
};

// Comandos que valem para o projeto inteiro, sem sessão.
const SEM_SESSAO = new Set(["sessoes", "limpar"]);

export function rodar(argv, { escrever = (t) => process.stdout.write(t), erro = (t) => process.stderr.write(t) } = {}) {
  const ctx = {};
  try {
    const { pos, op } = lerArgs(argv);
    const cmd = pos.shift();
    if (!cmd || cmd === "ajuda" || op.ajuda || op.help) {
      escrever(AJUDA + "\n");
      return cmd || op.ajuda || op.help ? SAIDA.ok : SAIDA.uso;
    }
    const fn = COMANDOS[cmd];
    if (!fn) throw new ErroChecklist(`comando desconhecido: "${cmd}" (veja "ajuda")`, SAIDA.uso);
    Object.assign(ctx, { pos, op });
    // Raiz: --raiz → raiz da sessão no índice global → raiz git da pasta atual.
    // Assim, o atalho "checklist-agents" acha o checklist certo de qualquer pasta.
    const sessaoEnv = op.sessao || process.env.CHECKLIST_AGENTS_SESSAO || process.env.CLAUDE_CODE_SESSION_ID;
    let raizIndice = null;
    if (!op.raiz && sessaoEnv && SEM_SESSAO.has(cmd) === false) {
      try {
        raizIndice = raizDaSessao(validarSessao(sessaoEnv));
      } catch {
        /* sessão inválida: o erro aparece abaixo */
      }
    }
    ctx.raiz = op.raiz ? path.resolve(op.raiz) : raizIndice || acharRaiz(process.cwd());
    ctx.sessao = SEM_SESSAO.has(cmd) ? null : resolverSessao(op, ctx.raiz, { paraCriar: cmd === "criar" || cmd === "agente" });
    const linhas = fn(ctx);
    escrever(linhas.join("\n") + "\n");
    return SAIDA.ok;
  } catch (e) {
    if (e instanceof ErroChecklist) {
      erro(`erro: ${e.message}\n`);
      const r = recadosAposErro(ctx);
      if (r.length) escrever(r.join("\n") + "\n");
      return e.codigo;
    }
    erro(`erro inesperado: ${e?.stack || e}\n`);
    return SAIDA.erro;
  }
}

const principal = process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (principal) process.exitCode = rodar(process.argv.slice(2));
