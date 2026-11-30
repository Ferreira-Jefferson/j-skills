// Núcleo do checklist: caminhos, trava, leitura e escrita atômica, regras e formatação.
// O CLI (checklist-agents.mjs) e os hooks (hooks/checklist-agents-hook.mjs) usam este arquivo.
// Sem dependências: só módulos do Node.

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

// ---------------------------------------------------------------- limites

export const LIMITES = {
  tarefa: 100,
  item: 80,
  nota: 80,
  motivo: 80,
  recado: 160,
  itensPorAgente: 30,
  recadosPendentes: 20,
};

export const VERSAO_DADOS = 1;

// Estados do agente.
export const FINAIS = new Set(["concluido", "falhou", "parcial", "sem-atualizar", "sem-bash"]);
export const ATIVOS = new Set(["pendente", "ativo"]);

// Códigos de saída do CLI.
export const SAIDA = { ok: 0, erro: 1, uso: 2, estado: 3, trava: 4 };

export class ErroChecklist extends Error {
  constructor(mensagem, codigo = SAIDA.estado) {
    super(mensagem);
    this.codigo = codigo;
  }
}

// ---------------------------------------------------------------- caminhos

// Acha a raiz do projeto a partir de uma pasta.
// Regra: sobe as pastas até achar ".git".
// Se ".git" é um arquivo (worktree), a raiz é o repositório principal.
// Sem ".git": a raiz é a própria pasta.
export function acharRaiz(pasta) {
  const inicio = path.resolve(pasta || process.cwd());
  let atual = inicio;
  for (;;) {
    const git = path.join(atual, ".git");
    let st = null;
    try {
      st = fs.statSync(git);
    } catch {
      st = null;
    }
    if (st && st.isDirectory()) return atual;
    if (st && st.isFile()) {
      const principal = raizDoWorktree(git);
      return principal || atual;
    }
    const pai = path.dirname(atual);
    if (pai === atual) return inicio;
    atual = pai;
  }
}

function raizDoWorktree(arquivoGit) {
  try {
    const txt = fs.readFileSync(arquivoGit, "utf8");
    const m = /gitdir:\s*(.+)\s*$/m.exec(txt);
    if (!m) return null;
    const gitdir = path.resolve(path.dirname(arquivoGit), m[1].trim());
    // Formato: <principal>/.git/worktrees/<nome>
    const partes = gitdir.split(/[\\/]/);
    const i = partes.lastIndexOf("worktrees");
    if (i > 0 && partes[i - 1] === ".git") return partes.slice(0, i - 1).join(path.sep) || null;
    return null;
  } catch {
    return null;
  }
}

export function pastaChecklists(raiz) {
  return path.join(raiz, ".claude", "checklist-agents");
}

export function pastaSessao(raiz, sessao) {
  return path.join(pastaChecklists(raiz), sessao);
}

export function arquivoJson(raiz, sessao) {
  return path.join(pastaSessao(raiz, sessao), "checklist.json");
}

// Valida o id da sessão. Ele vira nome de pasta.
export function validarSessao(sessao) {
  if (!sessao || !/^[A-Za-z0-9._-]{1,80}$/.test(sessao) || sessao === "." || sessao === "..") {
    throw new ErroChecklist(`sessão inválida: "${sessao ?? ""}"`, SAIDA.uso);
  }
  return sessao;
}

// Sessão mais recente do projeto (pasta com checklist.json de mtime maior).
export function sessaoMaisRecente(raiz) {
  const base = pastaChecklists(raiz);
  let melhor = null;
  let entradas = [];
  try {
    entradas = fs.readdirSync(base, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const e of entradas) {
    if (!e.isDirectory()) continue;
    try {
      const st = fs.statSync(path.join(base, e.name, "checklist.json"));
      if (!melhor || st.mtimeMs > melhor.t) melhor = { nome: e.name, t: st.mtimeMs };
    } catch {
      /* pasta sem checklist */
    }
  }
  return melhor ? melhor.nome : null;
}

// ---------------------------------------------------------------- espera

const _sab = new Int32Array(new SharedArrayBuffer(4));
export function dormir(ms) {
  Atomics.wait(_sab, 0, 0, ms);
}

// ---------------------------------------------------------------- trava

// Trava por mkdir atômico. A pasta ".trava" guarda dono.json (pid, token, hora).
// Trava velha (mais antiga que "velhaMs") é quebrada:
// 1. O processo renomeia a pasta para um nome único (rename é atômico).
// 2. O processo confere o token. Se o token mudou, outro processo pegou a trava
//    neste meio tempo: o processo devolve a pasta e espera.
// Espera padrão de 30 s: com muitos processos a fila é longa (uma transação leva ~15 ms no Windows).
// Os hooks passam uma espera curta própria e desistem sem travar o Claude.
export const ESPERA_PADRAO_MS = 30000;
export function travar(dir, { esperaMs = ESPERA_PADRAO_MS, velhaMs = 15000 } = {}) {
  const trava = path.join(dir, ".trava");
  const token = `${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
  const limite = Date.now() + esperaMs;
  let pausa = 3;
  for (;;) {
    try {
      fs.mkdirSync(trava);
      try {
        fs.writeFileSync(path.join(trava, "dono.json"), JSON.stringify({ pid: process.pid, token, em: Date.now() }));
      } catch {
        /* o dono.json é só diagnóstico; a pasta já é a trava */
      }
      return () => soltar(trava, token);
    } catch (e) {
      if (e.code === "ENOENT") {
        fs.mkdirSync(dir, { recursive: true });
        continue;
      }
      if (e.code !== "EEXIST" && e.code !== "EPERM" && e.code !== "EACCES") throw e;
    }
    quebrarSeVelha(trava, velhaMs);
    if (Date.now() > limite) {
      throw new ErroChecklist(`trava ocupada há mais de ${esperaMs} ms: ${trava}`, SAIDA.trava);
    }
    dormir(pausa + Math.floor(Math.random() * pausa));
    pausa = Math.min(pausa * 2, 12); // pausa curta: a trava não fica ociosa entre dois donos
  }
}

function lerDono(trava) {
  try {
    return JSON.parse(fs.readFileSync(path.join(trava, "dono.json"), "utf8"));
  } catch {
    return null;
  }
}

function quebrarSeVelha(trava, velhaMs) {
  let st;
  try {
    st = fs.statSync(trava);
  } catch {
    return;
  }
  const dono = lerDono(trava);
  const desde = dono?.em ?? st.mtimeMs;
  if (Date.now() - desde < velhaMs) return;
  const lixo = `${trava}-velha-${process.pid}-${crypto.randomBytes(3).toString("hex")}`;
  try {
    fs.renameSync(trava, lixo);
  } catch {
    return;
  }
  const visto = lerDono(lixo);
  if (dono && visto && visto.token !== dono.token) {
    // Pegamos a trava nova de outro processo. Devolvemos.
    try {
      fs.renameSync(lixo, trava);
      return;
    } catch {
      /* outro processo já criou outra trava; a nossa cópia é descartada */
    }
  }
  try {
    fs.rmSync(lixo, { recursive: true, force: true });
  } catch {
    /* sobra uma pasta "-velha-": não atrapalha */
  }
}

function soltar(trava, token) {
  const dono = lerDono(trava);
  if (dono && dono.token !== token) return; // a trava não é mais nossa
  try {
    fs.rmSync(trava, { recursive: true, force: true });
  } catch {
    /* a próxima trava vai expirar sozinha */
  }
}

// ---------------------------------------------------------------- arquivos

// Escrita atômica: grava num tmp e renomeia por cima.
// No Windows, o rename falha (EPERM/EBUSY) se outro processo tem o arquivo aberto.
// O processo tenta de novo algumas vezes.
export function escreverAtomico(arquivo, conteudo) {
  const tmp = `${arquivo}.tmp-${process.pid}-${crypto.randomBytes(3).toString("hex")}`;
  fs.writeFileSync(tmp, conteudo);
  let ultimo;
  for (let i = 0; i < 40; i++) {
    try {
      fs.renameSync(tmp, arquivo);
      return;
    } catch (e) {
      ultimo = e;
      if (!["EPERM", "EBUSY", "EACCES"].includes(e.code)) break;
      dormir(5 + i * 5);
    }
  }
  try {
    fs.rmSync(tmp, { force: true });
  } catch {
    /* ignora */
  }
  throw ultimo;
}

// Leitura sem trava. O arquivo sempre está completo (escrita atômica).
// No Windows, a leitura pode falhar no instante do rename: o processo tenta de novo.
export function lerJson(arquivo) {
  let ultimo;
  for (let i = 0; i < 20; i++) {
    try {
      return JSON.parse(fs.readFileSync(arquivo, "utf8"));
    } catch (e) {
      ultimo = e;
      if (e.code === "ENOENT") return null;
      // JSON inválido não vem de escrita parcial (a escrita é atômica): é arquivo corrompido.
      if (e instanceof SyntaxError && i >= 2) break;
      dormir(5 + i * 3);
    }
  }
  throw ultimo;
}

// ---------------------------------------------------------------- checklist

export function novoChecklist(sessao, raiz) {
  const agora = Date.now();
  return {
    versao: VERSAO_DADOS,
    sessao,
    raiz,
    criado_em: agora,
    atualizado_em: agora,
    seq: 0,
    agentes: {},
  };
}

function garantirGitignore(raiz) {
  const base = pastaChecklists(raiz);
  fs.mkdirSync(base, { recursive: true });
  const gi = path.join(base, ".gitignore");
  if (!fs.existsSync(gi)) {
    try {
      fs.writeFileSync(gi, "*\n", { flag: "wx" });
    } catch {
      /* outro processo criou ao mesmo tempo */
    }
  }
}

// ---------------------------------------------------------------- índice global (fora do projeto)
//
// Uma pasta por sessão em ~/.claude-tools/checklist-agents/sessoes/<sessao>/sessao.json (env CHECKLIST_AGENTS_INDICE).
// Guarda:
// - "raiz": a raiz do projeto da sessão. O atalho "checklist-agents" acha o checklist por ela, de qualquer pasta.
// - "rascunho": o checklist enquanto ninguém escreveu de verdade (só reservas dos hooks).
//   A pasta do projeto só nasce na 1ª escrita do CLI (orquestrador ou subagente).
// - "eventos": os eventos do rascunho. Eles vão para o eventos.jsonl do projeto quando ele nasce.

const MAX_EVENTOS_RASCUNHO = 200;

export function pastaIndice() {
  return process.env.CHECKLIST_AGENTS_INDICE || path.join(os.homedir(), ".claude-tools", "checklist-agents", "sessoes");
}

export function pastaIndiceSessao(sessao) {
  return path.join(pastaIndice(), validarSessao(sessao));
}

export function arquivoIndice(sessao) {
  return path.join(pastaIndiceSessao(sessao), "sessao.json");
}

export function lerIndice(sessao) {
  try {
    return lerJson(arquivoIndice(sessao));
  } catch {
    return null;
  }
}

export function raizDaSessao(sessao) {
  const r = lerIndice(sessao)?.raiz;
  return typeof r === "string" && r ? r : null;
}

function indiceVazio(sessao, raiz) {
  const agora = Date.now();
  return { sessao, raiz: raiz || null, criado_em: agora, atualizado_em: agora, rascunho: null, eventos: [] };
}

// Muda o índice da sessão sob a trava dele. "fn" recebe o índice e devolve o resultado.
export function mudarIndice(sessao, fn, { esperaMs, velhaMs } = {}) {
  const dir = pastaIndiceSessao(sessao);
  fs.mkdirSync(dir, { recursive: true });
  const soltarTrava = travar(dir, { esperaMs, velhaMs });
  try {
    const idx = lerIndice(sessao) || indiceVazio(sessao, null);
    const r = fn(idx);
    idx.atualizado_em = Date.now();
    escreverAtomico(arquivoIndice(sessao), JSON.stringify(idx, null, 1));
    return r;
  } finally {
    soltarTrava();
  }
}

// Grava a raiz da sessão no índice, se ela ainda não existe. A primeira raiz vale.
export function registrarRaiz(sessao, raiz, opc) {
  if (raizDaSessao(sessao)) return;
  mudarIndice(
    sessao,
    (idx) => {
      if (!idx.raiz) idx.raiz = raiz;
    },
    opc,
  );
}

// Checklist do projeto ou, se ele ainda não existe, o rascunho do índice.
export function lerChecklist(raiz, sessao) {
  const q = lerJson(arquivoJson(raiz, sessao));
  if (q) return q;
  return lerIndice(sessao)?.rascunho || null;
}

export function existeChecklist(raiz, sessao) {
  return fs.existsSync(arquivoJson(raiz, sessao)) || Boolean(lerIndice(sessao)?.rascunho);
}

// Transação no rascunho (só hooks). Se o projeto nasceu enquanto o processo esperava a trava,
// devolve { redirecionar: true } e a chamada segue para o projeto.
function transacaoRascunho(raiz, sessao, fn, opc) {
  const dir = pastaIndiceSessao(sessao);
  fs.mkdirSync(dir, { recursive: true });
  const soltarTrava = travar(dir, opc);
  try {
    if (fs.existsSync(arquivoJson(raiz, sessao))) return { redirecionar: true };
    const idx = lerIndice(sessao) || indiceVazio(sessao, raiz);
    if (!idx.raiz) idx.raiz = raiz;
    const q = idx.rascunho || novoChecklist(sessao, idx.raiz);
    const eventos = [];
    const resultado = fn(q, (ev) => eventos.push({ em: Date.now(), ...ev }));
    if (eventos.length || resultado?.__gravar) {
      q.atualizado_em = Date.now();
      idx.rascunho = q;
      idx.eventos = [...(idx.eventos || []), ...eventos].slice(-MAX_EVENTOS_RASCUNHO);
      idx.atualizado_em = Date.now();
      escreverAtomico(arquivoIndice(sessao), JSON.stringify(idx, null, 1));
    }
    return { valor: resultado };
  } finally {
    soltarTrava();
  }
}

// Abre uma transação: trava, lê, roda "fn", grava JSON + MD + eventos, solta.
// "fn" recebe (checklist, registrarEvento) e devolve o resultado.
// Onde o checklist mora:
// - O checklist do projeto existe: a transação usa o projeto.
// - "criar": cria o checklist do projeto. Se há rascunho, o projeto nasce dele ("materializar").
// - "materializar": como "criar", mas só se há rascunho. Sem projeto e sem rascunho: erro.
// - "rascunho" (hooks): sem projeto, a transação usa o rascunho do índice. Nunca cria a pasta do projeto.
// - Nenhuma opção: checklist do projeto ausente é erro.
export function transacao(raiz, sessao, fn, { criar = false, materializar = false, rascunho = false, esperaMs, velhaMs } = {}) {
  validarSessao(sessao);
  const dir = pastaSessao(raiz, sessao);
  const arq = path.join(dir, "checklist.json");
  let podeCriar = criar;
  if (!fs.existsSync(arq)) {
    const temRascunho = Boolean(lerIndice(sessao)?.rascunho);
    if (!criar && materializar && temRascunho) podeCriar = true;
    if (!podeCriar) {
      if (!rascunho) throw new ErroChecklist(`sessão sem checklist: ${sessao} (rode "criar" antes)`, SAIDA.estado);
      const r = transacaoRascunho(raiz, sessao, fn, { esperaMs, velhaMs });
      if (!r.redirecionar) return r.valor;
    }
  }
  if (podeCriar) {
    garantirGitignore(raiz);
    fs.mkdirSync(dir, { recursive: true });
  }
  const soltarTrava = travar(dir, { esperaMs, velhaMs });
  let soltarIndice = null;
  try {
    let q = lerJson(arq);
    const novo = !q;
    const eventos = [];
    const registrar = (ev) => eventos.push({ em: Date.now(), ...ev });
    if (novo) {
      if (!podeCriar) throw new ErroChecklist(`sessão sem checklist: ${sessao}`, SAIDA.estado);
      // O projeto nasce do rascunho, sob a trava do índice: nenhum hook muda o rascunho no meio.
      const dirIndice = pastaIndiceSessao(sessao);
      fs.mkdirSync(dirIndice, { recursive: true });
      soltarIndice = travar(dirIndice, { esperaMs, velhaMs });
      const idx = lerIndice(sessao);
      if (idx?.rascunho) {
        q = { ...idx.rascunho, raiz };
        eventos.push(...(idx.eventos || []));
        registrar({ por: "sistema", acao: "materializar", agentes: Object.keys(q.agentes).length });
      } else {
        q = novoChecklist(sessao, raiz);
        registrar({ por: "sistema", acao: "criar" });
      }
    }
    const resultado = fn(q, registrar);
    if (eventos.length || novo || resultado?.__gravar) {
      q.atualizado_em = Date.now();
      escreverAtomico(arq, JSON.stringify(q, null, 1));
      escreverAtomico(path.join(dir, "checklist.md"), renderMarkdown(q));
      if (eventos.length) {
        fs.appendFileSync(path.join(dir, "eventos.jsonl"), eventos.map((e) => JSON.stringify(e)).join("\n") + "\n");
      }
    }
    if (soltarIndice) {
      // O rascunho virou o projeto: o índice guarda só a raiz.
      const idx = lerIndice(sessao) || indiceVazio(sessao, raiz);
      if (!idx.raiz) idx.raiz = raiz;
      idx.rascunho = null;
      idx.eventos = [];
      idx.atualizado_em = Date.now();
      escreverAtomico(arquivoIndice(sessao), JSON.stringify(idx, null, 1));
    }
    return resultado;
  } finally {
    if (soltarIndice) soltarIndice();
    soltarTrava();
  }
}

// ---------------------------------------------------------------- poda

const DIA_MS = 24 * 60 * 60 * 1000;
// Reserva do hook sem início depois deste tempo é órfã (a chamada Agent foi recusada ou morreu).
export const RESERVA_ORFA_MS = 60 * 60 * 1000;

function temAtivo(q) {
  return Object.values(q?.agentes || {}).some((a) => ATIVOS.has(a.status) && !reservaOrfa(a));
}

function reservaOrfa(a, agora = Date.now()) {
  return a.criado_por === "hook" && a.status === "pendente" && !a.agent_id && agora - (a.reservado_em || a.criado_em) > RESERVA_ORFA_MS;
}

function tirarOrfas(q, agora) {
  const tirados = [];
  for (const [rot, a] of Object.entries(q?.agentes || {})) {
    if (reservaOrfa(a, agora)) {
      delete q.agentes[rot];
      tirados.push(rot);
    }
  }
  return tirados;
}

function mtime(p) {
  try {
    return fs.statSync(p).mtimeMs;
  } catch {
    return 0;
  }
}

function subpastas(base) {
  try {
    return fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
}

export function arquivoLogPoda() {
  return path.join(path.dirname(pastaIndice()), "poda.log");
}

// Apaga checklists velhos do projeto e do índice. Nunca apaga sessão com agente ativo.
// Projeto: sessão sem agente ativo e sem mudança há mais de "dias".
// Índice: sessão sem mudança há mais de "dias", sem agente ativo no rascunho e no projeto.
// Reservas órfãs (hook, sem início, mais de 1 h) saem do rascunho e do checklist do projeto.
// Devolve uma linha por item apagado. Com "dryRun", só lista.
export function podar({ raiz, dias = 14, dryRun = false, agora = Date.now() } = {}) {
  const limite = dias * DIA_MS;
  const linhas = [];
  const apagarPasta = (p, motivo) => {
    linhas.push(`apagar ${p} (${motivo})`);
    if (!dryRun) fs.rmSync(p, { recursive: true, force: true });
  };
  if (raiz) {
    const base = pastaChecklists(raiz);
    for (const nome of subpastas(base)) {
      const dir = path.join(base, nome);
      let q = null;
      try {
        q = lerJson(path.join(dir, "checklist.json"));
      } catch {
        continue; // checklist corrompido: não mexe
      }
      if (q && temAtivo(q)) {
        if (Object.values(q.agentes).some((a) => reservaOrfa(a, agora))) {
          const orfas = Object.values(q.agentes).filter((a) => reservaOrfa(a, agora)).map((a) => a.rotulo);
          linhas.push(`tirar reservas órfãs ${orfas.join(", ")} de ${dir}`);
          if (!dryRun) {
            try {
              transacao(raiz, nome, (q2, ev) => {
                for (const r of tirarOrfas(q2, agora)) ev({ por: "poda", acao: "tirar-reserva-orfa", agente: r });
              });
            } catch {
              /* trava ocupada: fica para a próxima poda */
            }
          }
        }
        continue;
      }
      const t = q?.atualizado_em || mtime(dir);
      if (agora - t > limite) apagarPasta(dir, `sem agente ativo há ${Math.floor((agora - t) / DIA_MS)} dias`);
    }
  }
  for (const nome of subpastas(pastaIndice())) {
    const dir = path.join(pastaIndice(), nome);
    const idx = lerIndice(nome);
    if (!idx) {
      if (agora - mtime(dir) > limite) apagarPasta(dir, "índice sem sessao.json");
      continue;
    }
    const orfas = Object.values(idx.rascunho?.agentes || {}).filter((a) => reservaOrfa(a, agora)).map((a) => a.rotulo);
    if (orfas.length) {
      linhas.push(`tirar reservas órfãs ${orfas.join(", ")} do índice ${nome}`);
      if (!dryRun) {
        try {
          mudarIndice(nome, (i2) => {
            tirarOrfas(i2.rascunho, agora);
            if (i2.rascunho && !Object.keys(i2.rascunho.agentes).length) {
              i2.rascunho = null;
              i2.eventos = [];
            }
          });
        } catch {
          /* trava ocupada: fica para a próxima poda */
        }
      }
    }
    if (agora - (idx.atualizado_em || mtime(dir)) <= limite) continue;
    if (temAtivo(idx.rascunho)) continue;
    let qProj = null;
    try {
      qProj = idx.raiz ? lerJson(arquivoJson(idx.raiz, nome)) : null;
    } catch {
      continue;
    }
    if (temAtivo(qProj)) continue;
    apagarPasta(dir, "sessão velha sem agente ativo");
  }
  if (linhas.length && !dryRun) {
    try {
      fs.mkdirSync(path.dirname(arquivoLogPoda()), { recursive: true });
      fs.appendFileSync(arquivoLogPoda(), linhas.map((l) => `${new Date(agora).toISOString()} ${l}`).join("\n") + "\n");
    } catch {
      /* o log não impede a poda */
    }
  }
  return linhas;
}

// ---------------------------------------------------------------- texto

// Normaliza um texto curto: junta espaços e quebras numa linha, corta as pontas.
// Recusa texto vazio ou maior que o limite.
export function textoCurto(valor, campo, limite) {
  if (valor === undefined || valor === null || valor === true) {
    throw new ErroChecklist(`falta ${campo}`, SAIDA.uso);
  }
  const t = String(valor).replace(/\s+/g, " ").trim();
  if (!t) throw new ErroChecklist(`${campo} vazio`, SAIDA.uso);
  const n = [...t].length;
  if (n > limite) {
    throw new ErroChecklist(
      `${campo} com ${n} caracteres; o limite é ${limite}. Escreva só o resumo, sem detalhes.`,
      SAIDA.uso,
    );
  }
  return t;
}

export function cortar(t, n) {
  const c = [...(t || "")];
  return c.length <= n ? c.join("") : c.slice(0, n - 1).join("") + "…";
}

export function ha(ms, agora = Date.now()) {
  const s = Math.max(0, Math.round((agora - ms) / 1000));
  if (s < 45) return "há poucos s";
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `há ${h} h${m % 60 ? ` ${m % 60} min` : ""}`;
  return `há ${Math.floor(h / 24)} d`;
}

// ---------------------------------------------------------------- agentes

export function proximoRotulo(q) {
  let n = q.seq || 0;
  do n++;
  while (q.agentes[`A${n}`]);
  q.seq = n;
  return `A${n}`;
}

export function validarRotulo(r) {
  if (!r || !/^A\d{1,4}$/.test(r)) throw new ErroChecklist(`rótulo inválido: "${r ?? ""}" (use A1, A2…)`, SAIDA.uso);
  return r;
}

export function novoAgente(rotulo, tarefa, por) {
  const agora = Date.now();
  return {
    rotulo,
    tarefa,
    status: "pendente",
    criado_por: por,
    criado_em: agora,
    atualizado_em: agora,
    inicio_em: null,
    fim_em: null,
    nota_fim: null,
    fase: null,
    agent_id: null,
    agent_type: null,
    tool_use_id: null,
    pai: null,
    bloqueio_stop: false,
    seq_item: 0,
    itens: [],
    recados: [],
    seq_recado: 0,
  };
}

export function pegarAgente(q, rotulo) {
  const a = q.agentes[rotulo];
  if (!a) throw new ErroChecklist(`agente ${rotulo} não existe neste checklist`, SAIDA.estado);
  return a;
}

export function pegarItem(a, id) {
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1) throw new ErroChecklist(`número de item inválido: "${id ?? ""}"`, SAIDA.uso);
  const it = a.itens.find((i) => i.id === n);
  if (!it) throw new ErroChecklist(`${a.rotulo} não tem o item ${n}`, SAIDA.estado);
  if (it.status === "removido") throw new ErroChecklist(`item ${n} de ${a.rotulo} foi removido`, SAIDA.estado);
  return it;
}

export function novoItem(a, texto, por, motivo = null) {
  const vivos = a.itens.filter((i) => i.status !== "removido").length;
  if (vivos >= LIMITES.itensPorAgente) {
    throw new ErroChecklist(`${a.rotulo} já tem ${vivos} itens; o limite é ${LIMITES.itensPorAgente}`, SAIDA.estado);
  }
  a.seq_item = (a.seq_item || 0) + 1;
  const it = { id: a.seq_item, texto, status: "aberto", nota: null, por, motivo, em: Date.now() };
  a.itens.push(it);
  return it;
}

export function contagem(a) {
  const vivos = a.itens.filter((i) => i.status !== "removido");
  return { feitos: vivos.filter((i) => i.status === "feito").length, total: vivos.length };
}

// Marca o agente como vivo depois de uma mudança feita por ele.
export function tocar(a) {
  a.atualizado_em = Date.now();
  if (a.status === "pendente") {
    a.status = "ativo";
    a.inicio_em = a.inicio_em || Date.now();
  }
}

export function recadosPendentes(a) {
  return (a.recados || []).filter((r) => !r.lido_em);
}

// Marca os recados como lidos e devolve as linhas para mostrar.
export function entregarRecados(a, agora = Date.now()) {
  const pend = recadosPendentes(a);
  for (const r of pend) r.lido_em = agora;
  return pend.map((r) => `RECADO de ${r.de} (${ha(r.em, agora)}): ${r.texto}`);
}

// ---------------------------------------------------------------- visões

const NOME_STATUS = {
  concluido: "concluído",
  falhou: "falhou",
  parcial: "parcial",
  "sem-atualizar": "encerrou sem atualizar",
  "sem-bash": "sem Bash",
};

function estadoCurto(a) {
  if (FINAIS.has(a.status)) {
    const nome = NOME_STATUS[a.status] || a.status;
    return a.nota_fim ? `${nome}: ${cortar(a.nota_fim, 50)}` : nome;
  }
  const vivos = a.itens.filter((i) => i.status !== "removido");
  const bloq = vivos.filter((i) => i.status === "bloqueado").pop();
  if (bloq) return `BLOQUEADO: ${cortar(bloq.texto, 35)} (${cortar(bloq.nota || "", 30)})`;
  const fazendo = vivos.filter((i) => i.status === "fazendo").pop();
  if (fazendo) return `agora: ${cortar(fazendo.texto, 40)}`;
  const prox = vivos.find((i) => i.status === "aberto");
  if (a.status === "pendente" && !a.agent_id) return vivos.length ? "aguardando início" : "aguardando início, sem itens";
  if (!vivos.length) return "sem itens";
  if (prox) return `próximo: ${cortar(prox.texto, 38)}`;
  return "itens feitos, falta fim";
}

export function linhaAgente(a, agora = Date.now()) {
  const { feitos, total } = contagem(a);
  const partes = [a.rotulo, cortar(a.tarefa, 50), `${feitos}/${total}`, estadoCurto(a), ha(a.atualizado_em, agora)];
  const pend = recadosPendentes(a).length;
  if (pend && !FINAIS.has(a.status)) partes.push(`${pend} recado${pend > 1 ? "s" : ""} não lido${pend > 1 ? "s" : ""}`);
  return partes.join(" · ");
}

export function agentesOrdenados(q) {
  return Object.values(q.agentes).sort((x, y) => Number(x.rotulo.slice(1)) - Number(y.rotulo.slice(1)));
}

// Resumo compacto: uma linha por agente. É o que o orquestrador lê.
// "soAtivos": agentes encerrados viram uma linha só no fim.
export function resumo(q, { soAtivos = false, agora = Date.now() } = {}) {
  const ags = agentesOrdenados(q);
  const ativos = ags.filter((a) => ATIVOS.has(a.status));
  const linhas = [`Checklist ${q.sessao.slice(0, 8)} · ${ativos.length} ativo${ativos.length === 1 ? "" : "s"} de ${ags.length}`];
  if (!soAtivos) {
    for (const a of ags) linhas.push(linhaAgente(a, agora));
    return linhas.join("\n");
  }
  for (const a of ativos) linhas.push(linhaAgente(a, agora));
  const fim = ags.filter((a) => !ATIVOS.has(a.status));
  if (fim.length) linhas.push(`Encerrados: ${fim.map((a) => `${a.rotulo} ${NOME_STATUS[a.status] || a.status}`).join(", ")}`);
  return linhas.join("\n");
}

const MARCA = { aberto: "[ ]", fazendo: "[>]", feito: "[x]", bloqueado: "[!]", removido: "[-]" };

export function detalheAgente(a, agora = Date.now()) {
  const { feitos, total } = contagem(a);
  const status = NOME_STATUS[a.status] || a.status;
  // "rótulo por ordem": o SubagentStart ligou o subagente pela fila e nenhum comando conferiu ainda.
  const ordem = a.ligado_via === "fila" && !a.verificado ? " · rótulo por ordem" : "";
  const l = [`${a.rotulo} · ${a.tarefa} · ${status} · ${feitos}/${total} · ${ha(a.atualizado_em, agora)}${ordem}`];
  for (const i of a.itens) {
    let t = `  ${String(i.id).padStart(2)} ${MARCA[i.status] || "[?]"} ${i.texto}`;
    if (i.status === "removido") t += ` — removido por ${i.removido_por || "?"}: ${i.motivo_rm || ""}`;
    else if (i.nota) t += ` — ${i.nota}`;
    if (i.motivo && i.status !== "removido") t += ` (incluído por ${i.por}: ${i.motivo})`;
    l.push(t);
  }
  if (a.fase) l.push(`  Fase: ${a.fase.nota} (${ha(a.fase.em, agora)})`);
  if (a.nota_fim) l.push(`  Fim: ${a.nota_fim}`);
  const pend = recadosPendentes(a).length;
  if (pend) l.push(`  Recados não lidos: ${pend}`);
  return l.join("\n");
}

export function renderMarkdown(q, agora = Date.now()) {
  const l = [
    `# Checklist da sessão ${q.sessao}`,
    "",
    `Atualizado em ${new Date(q.atualizado_em || agora).toLocaleString("pt-BR")}. Fonte da verdade: \`checklist.json\`.`,
    "",
    "## Resumo",
    "",
    "```",
    resumo(q, { agora }),
    "```",
    "",
  ];
  for (const a of agentesOrdenados(q)) {
    const { feitos, total } = contagem(a);
    l.push(`## ${a.rotulo} — ${a.tarefa}`, "");
    l.push(`Estado: ${NOME_STATUS[a.status] || a.status} · ${feitos}/${total} · ${ha(a.atualizado_em, agora)}${a.agent_type ? ` · tipo ${a.agent_type}` : ""}`, "");
    for (const i of a.itens) {
      const marca = i.status === "feito" ? "[x]" : "[ ]";
      let t = `- ${marca} ${i.id}. ${i.status === "removido" ? `~~${i.texto}~~` : i.texto}`;
      if (i.status === "fazendo") t += " **(fazendo)**";
      if (i.status === "bloqueado") t += ` **(bloqueado: ${i.nota})**`;
      else if (i.status === "removido") t += ` (removido por ${i.removido_por}: ${i.motivo_rm})`;
      else if (i.nota) t += ` — ${i.nota}`;
      l.push(t);
    }
    if (a.fase) l.push("", `Última fase: ${a.fase.nota}`);
    if (a.nota_fim) l.push("", `Fim: ${a.nota_fim}`);
    if (a.recados?.length) {
      l.push("", "Recados:");
      for (const r of a.recados) l.push(`- ${r.lido_em ? "(lido)" : "(pendente)"} ${r.de}: ${r.texto}`);
    }
    l.push("");
  }
  return l.join("\n");
}

// ---------------------------------------------------------------- protocolo

// Caminho do CLI com barras normais (funciona no Git Bash e no PowerShell).
export function caminhoCli() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "checklist-agents.mjs").replace(/\\/g, "/");
}

// Atalho "checklist-agents" no PATH (criado por instalar.mjs). Ele acha a sessão pelo env
// CLAUDE_CODE_SESSION_ID e a raiz pelo índice global. Pasta do atalho: env CHECKLIST_AGENTS_BIN.
export const MARCA_ATALHO = "Atalho do checklist (gerado por instalar.mjs)";

export function pastaAtalho() {
  return process.env.CHECKLIST_AGENTS_BIN || path.join(os.homedir(), ".local", "bin");
}

export function atalhoInstalado() {
  try {
    return fs.readFileSync(path.join(pastaAtalho(), "checklist-agents"), "utf8").includes(caminhoCli());
  } catch {
    return false;
  }
}

// Comando base do checklist: "checklist-agents" com o atalho; senão o caminho completo, com sessão e raiz.
export function comandoBase(sessao, raiz) {
  if (atalhoInstalado()) return "checklist-agents";
  return `node "${caminhoCli()}" --sessao ${sessao} --raiz "${raiz.replace(/\\/g, "/")}"`;
}

export function comandoAgente(sessao, raiz, rotulo) {
  return `${comandoBase(sessao, raiz)} --eu ${rotulo}`;
}

export const MARCA_PROTOCOLO = "Protocolo do checklist";
export const TOKEN_SEM_BASH = "CHECKLIST-AGENTS-SEM-BASH";

// Protocolo que o hook SubagentStart entrega ao subagente como contexto (additionalContext).
// O hook não muda o prompt: a chamada Agent passa intacta pelo auto mode.
// Curto de propósito (~350 caracteres com o atalho). O detalhe fica no "checklist-agents ajuda".
export function textoProtocolo({ sessao, raiz, rotulo, temItens }) {
  const base = comandoBase(sessao, raiz);
  return [
    `[checklist-agents ${rotulo}] ${MARCA_PROTOCOLO}. Você é ${rotulo}. No Bash: \`${base} --eu ${rotulo} <comando>\`.`,
    temItens
      ? `1º: \`ver --agente ${rotulo}\` (seus itens já estão registrados).`
      : '1º: `agente --tarefa "<1 linha>" --item "<passo>" --item "<passo>"`.',
    'Por item: `item inicio N` e depois `item feito N --nota "<1 linha>"`. Siga os recados da saída.',
    `No fim: \`fim concluido|parcial|falhou --nota "<resumo>"\`. Mais: \`${base} ajuda\`. Sem Bash: escreva ${TOKEN_SEM_BASH}.`,
  ].join("\n");
}

// ---------------------------------------------------------------- log de erro dos hooks

export function logErro(raiz, onde, erro) {
  try {
    const dir = raiz ? pastaChecklists(raiz) : os.tmpdir();
    fs.mkdirSync(dir, { recursive: true });
    const arq = path.join(dir, raiz ? "hook-erros.log" : "checklist-agents-hook-erros.log");
    fs.appendFileSync(arq, `${new Date().toISOString()} ${onde}: ${erro?.stack || erro}\n`);
  } catch {
    /* o log nunca quebra o hook */
  }
}
