#!/usr/bin/env node
// Hook único do checklist. O Claude Code passa o evento no stdin (JSON).
// Eventos tratados: PreToolUse (ferramenta Agent; Bash/PowerShell com o CLI do checklist dentro
// do subagente), SubagentStart, SubagentStop, UserPromptSubmit e SessionStart.
// Regras: o hook nunca quebra a sessão (sai com 0 em qualquer erro e grava o erro em log),
// é rápido e não escreve nada quando não tem nada a dizer.
// O hook NUNCA muda o input de uma ferramenta (nada de updatedInput): no auto mode, o
// classificador revisa o input antes do hook, e um input mudado faz a chamada ser recusada.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  FINAIS,
  ATIVOS,
  MARCA_PROTOCOLO,
  TOKEN_SEM_BASH,
  acharRaiz,
  arquivoJson,
  existeChecklist,
  raizDaSessao,
  registrarRaiz,
  podar,
  pastaIndice,
  pastaSessao,
  escreverAtomico,
  lerChecklist,
  transacao,
  proximoRotulo,
  novoAgente,
  entregarRecados,
  recadosPendentes,
  resumo,
  textoProtocolo,
  comandoAgente,
  caminhoCli,
  cortar,
  logErro,
  LIMITES,
} from "../lib/nucleo.mjs";

const TIPOS_IGNORADOS_PADRAO = "web-fetch,claude-code-guide,statusline-setup";
const FERRAMENTAS_SUBAGENTE = new Set(["Agent", "Task"]);
const FERRAMENTAS_SHELL = new Set(["Bash", "PowerShell"]);
const FERRAMENTA_ENTREGA = "SubagentHandback";
// Marca que o orquestrador põe no começo do prompt: "[checklist-agents A1] ...".
const RE_MARCA = /\[checklist-agents (A\d{1,4})\]/;
// Chamada do CLI do checklist com "--eu": o atalho "checklist-agents" ou "node .../checklist-agents.mjs" no COMEÇO de um
// comando (início, ou depois de ; & | { ( ou quebra de linha). Texto que só cita o comando
// (heredoc, echo, string de teste) não conta. Grupo 1 = rótulo de --eu.
const RE_CHAMADA = /(?:^|[;&|{(\n])\s*(?:checklist-agents(?:.cmd)?|node\s+"?[^"\s;&|]*checklist-agents.mjs"?)(?=\s)[^\n;&|]*?\s--eu[\s=]+["']?(A\d{1,4})\b/;
const RE_SESSAO = /--sessao[\s=]+["']?([A-Za-z0-9._-]{1,80})/;
// O hook espera a trava por pouco tempo. Se não conseguir, desiste em silêncio.
const OPC_TRAVA = { esperaMs: 2000 };

function tiposIgnorados() {
  return new Set(
    (process.env.CHECKLIST_AGENTS_IGNORAR_TIPOS ?? TIPOS_IGNORADOS_PADRAO)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

// Impressão digital do prompt: liga a chamada Agent ao transcript do subagente.
// Normaliza fim de linha e espaços nas pontas, porque o transcript pode gravar "\n" no lugar de "\r\n".
export function hashPrompt(texto) {
  const t = String(texto ?? "").replace(/\r\n/g, "\n").trim();
  return crypto.createHash("sha1").update(t, "utf8").digest("hex").slice(0, 16);
}

// ---------------------------------------------------------------- mapeamento agent_id → rótulo

// O Claude Code grava "<transcript sem .jsonl>/subagents/agent-<id>.meta.json"
// com o "toolUseId" da chamada Agent. O PreToolUse guardou esse tool_use_id no agente.
function lerMeta(entrada) {
  const candidatos = [];
  if (entrada.agent_transcript_path) candidatos.push(entrada.agent_transcript_path.replace(/\.jsonl$/, ".meta.json"));
  if (entrada.transcript_path && entrada.agent_id) {
    candidatos.push(path.join(entrada.transcript_path.replace(/\.jsonl$/, ""), "subagents", `agent-${entrada.agent_id}.meta.json`));
  }
  for (const c of candidatos) {
    try {
      return JSON.parse(fs.readFileSync(c, "utf8"));
    } catch {
      /* tenta o próximo */
    }
  }
  return null;
}

function arquivoTranscript(entrada) {
  if (entrada.agent_transcript_path) return entrada.agent_transcript_path;
  if (entrada.transcript_path && entrada.agent_id) {
    return path.join(entrada.transcript_path.replace(/\.jsonl$/, ""), "subagents", `agent-${entrada.agent_id}.jsonl`);
  }
  return null;
}

// Lê o prompt do subagente: a primeira mensagem "user" do transcript dele.
// Observado no 2.1.332: o transcript nasce logo DEPOIS do SubagentStart. Ele já existe no
// primeiro comando do subagente e no SubagentStop. A 1ª linha é o prompt da chamada Agent.
export function promptDoTranscript(entrada) {
  const arq = arquivoTranscript(entrada);
  if (!arq) return null;
  let fd;
  try {
    fd = fs.openSync(arq, "r");
  } catch {
    return null;
  }
  try {
    const LIMITE = 4 * 1024 * 1024;
    const pedacos = [];
    let lidos = 0;
    let texto = "";
    while (lidos < LIMITE) {
      const buf = Buffer.alloc(256 * 1024);
      const n = fs.readSync(fd, buf, 0, buf.length, lidos);
      if (n <= 0) break;
      pedacos.push(buf.subarray(0, n));
      lidos += n;
      texto = Buffer.concat(pedacos).toString("utf8");
      // Para quando já há algumas linhas completas.
      if (texto.split("\n").length > 8) break;
    }
    for (const linha of texto.split("\n").slice(0, 8)) {
      let obj;
      try {
        obj = JSON.parse(linha);
      } catch {
        continue;
      }
      if (obj?.type !== "user" || !obj.message) continue;
      const c = obj.message.content;
      if (typeof c === "string") return c;
      if (Array.isArray(c)) return c.filter((b) => b?.type === "text").map((b) => b.text).join("\n");
      return null;
    }
    return null;
  } catch {
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

// Prova do rótulo deste subagente, sem adivinhar. Devolve { rotulo, via } ou null.
// 1. meta.json (toolUseId = tool_use_id guardado no PreToolUse). Prova exata, quando o arquivo existe.
// 2. prompt do transcript (hash igual ao guardado no PreToolUse). Prova exata.
// 3. marca "[checklist-agents A1]" no começo do prompt (o orquestrador escolheu o rótulo).
export function provaDoRotulo(q, entrada) {
  const ags = Object.values(q.agentes);
  const id = entrada.agent_id;
  const meta = lerMeta(entrada);
  if (meta?.toolUseId) {
    const a = ags.find((x) => x.tool_use_id === meta.toolUseId);
    if (a) return { rotulo: a.rotulo, via: "meta" };
  }
  const prompt = promptDoTranscript(entrada);
  if (prompt == null) return null;
  const h = hashPrompt(prompt);
  const iguais = ags.filter((x) => x.prompt_hash === h);
  // Dois prompts iguais: qualquer um serve; prefere o já ligado a este id, depois um livre, depois o primeiro.
  const a = iguais.find((x) => x.agent_id === id) || iguais.find((x) => !x.agent_id) || iguais[0] || null;
  if (a) return { rotulo: a.rotulo, via: "prompt" };
  const marca = RE_MARCA.exec(prompt.slice(0, 200))?.[1];
  if (marca && q.agentes[marca] && !FINAIS.has(q.agentes[marca].status)) return { rotulo: marca, via: "marca" };
  return null;
}

// Liga agent_id → rótulo. Se outro rótulo tinha este id (a fila errou), troca os dois.
// Devolve true se corrigiu uma troca.
function ligar(q, rotulo, id) {
  const alvo = q.agentes[rotulo];
  if (alvo.agent_id === id) return false;
  const outro = Object.values(q.agentes).find((a) => a.agent_id === id && a !== alvo);
  if (outro) outro.agent_id = alvo.agent_id || null;
  alvo.agent_id = id;
  return Boolean(outro);
}

// Uma reserva sem SubagentStart depois deste tempo é velha (ex.: a chamada Agent foi recusada).
const RESERVA_VELHA_MS = 60 * 1000;

// Acha o rótulo do subagente deste evento. Devolve { rotulo, via, ... } ou null.
// Ordem: prova (meta.json, hash do prompt, marca) → agent_id já ligado → fila.
// Fila: a reserva MAIS ANTIGA, do mesmo tipo, ainda sem agent_id (FIFO). Observado no 2.1.332:
// - modo padrão: PreToolUse e SubagentStart de cada chamada Agent vêm em sequência (1 candidato);
// - auto mode: os PreToolUse das chamadas paralelas vêm antes, e os SubagentStart vêm na mesma ordem.
// Reservas velhas (mais de RESERVA_VELHA_MS) só entram quando não há outra.
// A fila é palpite: o 1º comando do CLI do subagente confere e corrige (preToolUseShell).
// "via" vai para o log de eventos (diagnóstico).
export function acharRotulo(q, entrada, { fila = false } = {}) {
  const ags = Object.values(q.agentes);
  const id = entrada.agent_id;
  if (!id) return null;
  const prova = provaDoRotulo(q, entrada);
  if (prova) {
    const corrigido = ligar(q, prova.rotulo, id);
    return { ...prova, corrigido };
  }
  const ja = ags.find((a) => a.agent_id === id);
  if (ja) return { rotulo: ja.rotulo, via: "agent_id" };
  if (fila) {
    const quando = (a) => a.reservado_em || a.criado_em;
    let livres = ags
      .filter((a) => !a.agent_id && a.tool_use_id && !FINAIS.has(a.status))
      .filter((a) => !entrada.agent_type || !a.agent_type || a.agent_type === entrada.agent_type)
      .sort((x, y) => quando(x) - quando(y));
    const recentes = livres.filter((a) => Date.now() - quando(a) <= RESERVA_VELHA_MS);
    if (recentes.length) livres = recentes;
    if (livres.length) return { rotulo: livres[0].rotulo, via: "fila", unico: livres.length === 1 };
  }
  return null;
}

// Pedido para fechar o registro: itens abertos e o comando "fim" exato.
function pedidoDeFim(sessao, raiz, rot, a, ultimoPasso) {
  const cmd = comandoAgente(sessao, raiz, rot);
  const pend = a.itens.filter((i) => !["feito", "removido"].includes(i.status)).map((i) => i.id);
  return [
    `Checklist: você é ${rot} e ainda não fechou seu registro no checklist.`,
    pend.length
      ? `1. Para cada item concluído (abertos: ${pend.join(", ")}), rode: ${cmd} item feito N --nota "<o que fez>"`
      : `1. Confira seus itens: ${cmd} ver --agente ${rot}`,
    `2. Rode: ${cmd} fim concluido --nota "<resumo em 1 linha>" (ou parcial, ou falhou).`,
    `3. ${ultimoPasso}`,
  ].join("\n");
}

// Primeiro passo do protocolo para o rótulo certo (usado quando o hook corrige o rótulo).
function passoInicial(sessao, raiz, rot, a) {
  const cmd = comandoAgente(sessao, raiz, rot);
  return a.itens.some((i) => i.status !== "removido")
    ? `O orquestrador já registrou sua tarefa e seus itens: rode ${cmd} ver --agente ${rot}`
    : `Seu registro ainda não tem itens: rode ${cmd} agente --tarefa "<tarefa em 1 linha>" --item "<passo curto>" --item "<passo curto>"`;
}

// ---------------------------------------------------------------- eventos

// Chamada Agent no orquestrador: reserva o rótulo e avisa o orquestrador. Não muda o input.
function preToolUseAgent(entrada, raiz) {
  const ti = entrada.tool_input || {};
  const prompt = typeof ti.prompt === "string" ? ti.prompt : "";
  if (prompt.includes("[sem-checklist]") || prompt.includes(MARCA_PROTOCOLO)) return null;
  const tipo = ti.subagent_type || "general-purpose";
  if (tiposIgnorados().has(tipo)) return null;

  const sessao = entrada.session_id;
  const pedido = RE_MARCA.exec(prompt.slice(0, 200))?.[1] || null;
  const res = transacao(
    raiz,
    sessao,
    (q, ev) => {
      let a = pedido ? q.agentes[pedido] : null;
      if (a && (FINAIS.has(a.status) || a.agent_id)) a = null; // rótulo já usado: reserva outro
      if (!a) {
        const rot = pedido && !q.agentes[pedido] ? pedido : proximoRotulo(q);
        const n = Number(rot.slice(1));
        if (n > (q.seq || 0)) q.seq = n;
        const tarefa = cortar(String(ti.description || "sem descrição").replace(/\s+/g, " ").trim(), LIMITES.tarefa);
        a = novoAgente(rot, tarefa, "hook");
        q.agentes[rot] = a;
      }
      a.agent_type = tipo;
      a.tool_use_id = entrada.tool_use_id || null;
      a.prompt_hash = hashPrompt(prompt);
      a.reservado_em = Date.now();
      if (entrada.agent_id) {
        const pai = Object.values(q.agentes).find((x) => x.agent_id === entrada.agent_id);
        a.pai = pai ? pai.rotulo : entrada.agent_id;
      }
      ev({ por: "hook", acao: "reservar", agente: a.rotulo, tipo, tool_use_id: a.tool_use_id });
      return { rotulo: a.rotulo };
    },
    // Sem checklist no projeto, a reserva fica no rascunho do índice global (fora do projeto).
    { rascunho: true, ...OPC_TRAVA },
  );
  const aviso = pedido && pedido !== res.rotulo ? ` (${pedido} já estava em uso)` : "";
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      additionalContext: `Checklist: este subagente é ${res.rotulo}${aviso}. O hook entrega o protocolo a ele no início. Estado de todos: node "${caminhoCli()}" ver`,
    },
  };
}

// Comando do CLI do checklist dentro do subagente (Bash ou PowerShell, com agent_id).
// Confere o rótulo de "--eu" contra a prova (meta.json ou prompt do transcript).
// Rótulo errado: recusa a chamada (deny) e diz o rótulo certo. O input não muda.
// Rótulo certo: liga agent_id → rótulo, marca "verificado" e deixa passar.
function preToolUseShell(entrada, raiz) {
  if (!entrada.agent_id) return null;
  const cmd = String(entrada.tool_input?.command || "");
  if (!cmd.includes("checklist-agents")) return null;
  const usado = RE_CHAMADA.exec(cmd)?.[1];
  if (!usado) return null;
  const sessao = RE_SESSAO.exec(cmd)?.[1] || entrada.session_id;
  if (!existeChecklist(raiz, sessao)) return null;
  const q0 = lerChecklist(raiz, sessao);
  if (!q0) return null;
  // Caminho rápido: este agent_id já foi conferido com este rótulo.
  const ja = Object.values(q0.agentes).find((a) => a.agent_id === entrada.agent_id);
  if (ja?.verificado && ja.rotulo === usado) return null;
  const certo = transacao(
    raiz,
    sessao,
    (q, ev) => {
      const prova = provaDoRotulo(q, entrada);
      if (!prova) return null;
      const corrigido = ligar(q, prova.rotulo, entrada.agent_id);
      const a = q.agentes[prova.rotulo];
      a.verificado = true;
      a.ligado_via = prova.via;
      if (a.status === "pendente") a.status = "ativo";
      a.inicio_em = a.inicio_em || Date.now();
      ev({ por: "hook", acao: "verificar", agente: prova.rotulo, agent_id: entrada.agent_id, via: prova.via, usado, corrigido });
      return { rotulo: prova.rotulo, passo: passoInicial(sessao, raiz, prova.rotulo, a) };
    },
    { rascunho: true, ...OPC_TRAVA },
  );
  if (!certo || certo.rotulo === usado) return null;
  const rot = certo.rotulo;
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: [
        `Checklist: você é ${rot}, não ${usado}. Ignore o rótulo ${usado} do protocolo e use --eu ${rot} em todos os comandos do checklist.`,
        `${certo.passo}.`,
        "Depois siga o protocolo com o rótulo certo.",
      ].join("\n"),
    },
  };
}

// O subagente pode entregar a resposta final pela ferramenta SubagentHandback (visto no auto
// mode do 2.1.332). Essa chamada termina o subagente: o bloqueio do SubagentStop não o faz
// continuar. Por isso, a cobrança do "fim" acontece aqui, antes da entrega: recusa (deny) UMA vez.
// Na segunda tentativa, deixa passar; o SubagentStop marca "encerrou sem atualizar".
function preToolUseEntrega(entrada, raiz) {
  if (!entrada.agent_id) return null;
  if (!existeChecklist(raiz, entrada.session_id)) return null;
  const motivo = transacao(
    raiz,
    entrada.session_id,
    (q, ev) => {
      const achado = acharRotulo(q, entrada);
      if (!achado) return null;
      const rot = achado.rotulo;
      const a = q.agentes[rot];
      if (FINAIS.has(a.status) || a.bloqueio_stop) return null;
      if (JSON.stringify(entrada.tool_input || {}).includes(TOKEN_SEM_BASH)) return null;
      a.bloqueio_stop = true;
      ev({ por: "hook", acao: "bloquear-entrega", agente: rot });
      return pedidoDeFim(entrada.session_id, raiz, rot, a, "Depois chame SubagentHandback de novo com o mesmo relatório completo.");
    },
    { rascunho: true, ...OPC_TRAVA },
  );
  if (!motivo) return null;
  return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: motivo } };
}

function preToolUse(entrada, raiz) {
  if (FERRAMENTAS_SUBAGENTE.has(entrada.tool_name)) return preToolUseAgent(entrada, raiz);
  if (FERRAMENTAS_SHELL.has(entrada.tool_name)) return preToolUseShell(entrada, raiz);
  if (entrada.tool_name === FERRAMENTA_ENTREGA) return preToolUseEntrega(entrada, raiz);
  return null;
}

// Início do subagente: liga agent_id → rótulo e entrega o protocolo (com recados) como contexto.
function subagentStart(entrada, raiz) {
  if (!existeChecklist(raiz, entrada.session_id)) return null;
  const res = transacao(
    raiz,
    entrada.session_id,
    (q, ev) => {
      const achado = acharRotulo(q, entrada, { fila: true });
      if (!achado) return null;
      const rot = achado.rotulo;
      const a = q.agentes[rot];
      a.agent_id = entrada.agent_id;
      if (entrada.agent_type) a.agent_type = entrada.agent_type;
      if (a.status === "pendente") a.status = "ativo";
      a.inicio_em = a.inicio_em || Date.now();
      a.atualizado_em = Date.now();
      a.ligado_via = achado.via; // "fila" = rótulo por ordem, até o 1º comando conferir
      ev({ por: "hook", acao: "inicio", agente: rot, agent_id: entrada.agent_id, via: achado.via });
      const temItens = a.itens.some((i) => i.status !== "removido");
      // Com a fila ambígua (várias reservas do mesmo tipo), o rótulo pode estar errado.
      // Nesse caso os recados esperam o primeiro comando do CLI, já conferido pelo hook.
      const recados = achado.via === "fila" && !achado.unico ? [] : entregarRecados(a);
      return { rotulo: rot, temItens, recados, provisorio: achado.via === "fila" && !achado.unico };
    },
    { rascunho: true, ...OPC_TRAVA },
  );
  if (!res) return null;
  let texto = textoProtocolo({ sessao: entrada.session_id, raiz, rotulo: res.rotulo, temItens: res.temItens }).trim();
  if (res.provisorio) texto += "\nRótulo provisório: o checklist confere no seu 1º comando. Se ele recusar e indicar outro rótulo, use o indicado.";
  if (res.recados.length) texto += `\n\nChecklist: recados do orquestrador.\n${res.recados.join("\n")}`;
  return { hookSpecificOutput: { hookEventName: "SubagentStart", additionalContext: texto } };
}

function subagentStop(entrada, raiz) {
  if (!existeChecklist(raiz, entrada.session_id)) return null;
  const q0 = lerChecklist(raiz, entrada.session_id);
  if (!q0) return null;
  return transacao(
    raiz,
    entrada.session_id,
    (q, ev) => {
      const achado = acharRotulo(q, entrada);
      if (!achado) return null;
      const rot = achado.rotulo;
      const a = q.agentes[rot];
      if (!a.agent_id) a.agent_id = entrada.agent_id;
      if (achado.corrigido) ev({ por: "hook", acao: "corrigir-mapa", agente: rot, agent_id: entrada.agent_id, via: achado.via });
      if (FINAIS.has(a.status)) return null;
      const ultima = String(entrada.last_assistant_message || "");
      if (ultima.includes(TOKEN_SEM_BASH)) {
        a.status = "sem-bash";
        a.nota_fim = "sem a ferramenta Bash; não atualizou o checklist";
        a.fim_em = Date.now();
        ev({ por: "hook", acao: "fim-sem-bash", agente: rot });
        return null;
      }
      if (entrada.stop_hook_active || a.bloqueio_stop) {
        a.status = "sem-atualizar";
        a.nota_fim = "encerrou sem atualizar o checklist";
        a.fim_em = Date.now();
        ev({ por: "hook", acao: "fim-sem-atualizar", agente: rot });
        return null;
      }
      a.bloqueio_stop = true;
      ev({ por: "hook", acao: "bloquear-fim", agente: rot });
      return {
        decision: "block",
        reason: pedidoDeFim(entrada.session_id, raiz, rot, a, "Depois repita sua resposta final completa. O orquestrador lê só a última mensagem."),
      };
    },
    { rascunho: true, ...OPC_TRAVA },
  );
}

// Assinatura do estado do checklist, sem os tempos relativos ("há 4 min").
function assinatura(q) {
  return JSON.stringify(Object.values(q.agentes).map((a) => [a.rotulo, a.status, a.atualizado_em, recadosPendentes(a).length]));
}

// O UserPromptSubmit só repete o resumo quando o checklist mudou desde a última injeção,
// ou quando a última injeção tem mais de REPETIR_MS. Assim, turnos seguidos não gastam
// tokens com o mesmo texto. O SessionStart (resume/compact) sempre injeta.
const REPETIR_MS = 15 * 60 * 1000;

function contextoDeSessao(entrada, raiz, evento) {
  if (!fs.existsSync(arquivoJson(raiz, entrada.session_id))) return null;
  const q = lerChecklist(raiz, entrada.session_id);
  if (!q) return null;
  const ativos = Object.values(q.agentes).filter((a) => ATIVOS.has(a.status));
  if (!ativos.length) return null;
  const arqCtx = path.join(pastaSessao(raiz, entrada.session_id), "contexto.json");
  const ass = assinatura(q);
  if (evento === "UserPromptSubmit") {
    try {
      const ultimo = JSON.parse(fs.readFileSync(arqCtx, "utf8"));
      if (ultimo.assinatura === ass && Date.now() - ultimo.em < REPETIR_MS) return null;
    } catch {
      /* sem registro: injeta */
    }
  }
  try {
    escreverAtomico(arqCtx, JSON.stringify({ assinatura: ass, em: Date.now() }));
  } catch {
    /* sem registro, o próximo turno injeta de novo: aceitável */
  }
  const texto = `Checklist de subagentes desta sessão (para atualizar: node "${caminhoCli()}" ver):\n${resumo(q, { soAtivos: true })}`;
  return { hookSpecificOutput: { hookEventName: evento, additionalContext: texto } };
}

// Poda automática: no SessionStart de "startup", no máximo uma vez por dia por projeto.
const PODA_DIAS = 14;
const PODA_INTERVALO_MS = 24 * 60 * 60 * 1000;

function podaAutomatica(raiz) {
  const arq = path.join(path.dirname(pastaIndice()), "poda.json");
  let marca = {};
  try {
    marca = JSON.parse(fs.readFileSync(arq, "utf8"));
  } catch {
    /* primeira poda */
  }
  const chave = raiz.toLowerCase();
  if (Date.now() - (marca[chave] || 0) < PODA_INTERVALO_MS) return null;
  podar({ raiz, dias: PODA_DIAS });
  marca[chave] = Date.now();
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  escreverAtomico(arq, JSON.stringify(marca));
  return null;
}

// ---------------------------------------------------------------- principal

export function tratar(entrada) {
  if (process.env.CHECKLIST_AGENTS_DESLIGADO === "1") return null;
  const evento = entrada?.hook_event_name;
  if (!evento || !entrada.session_id) return null;
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(entrada.session_id)) return null;
  // A raiz registrada no índice vale para a sessão inteira (o cwd pode mudar no meio).
  const raizIndice = raizDaSessao(entrada.session_id);
  const raiz = raizIndice || acharRaiz(entrada.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd());
  try {
    // Sessão sem raiz no índice (ex.: começou antes da instalação): registra no 1º evento do
    // orquestrador. Assim, o atalho "checklist-agents" do subagente acha o projeto de qualquer pasta.
    const doOrquestrador = !entrada.agent_id && (evento === "UserPromptSubmit" || FERRAMENTAS_SUBAGENTE.has(entrada.tool_name));
    if (!raizIndice && (doOrquestrador || evento === "SubagentStart")) registrarRaiz(entrada.session_id, raiz, OPC_TRAVA);
    switch (evento) {
      case "PreToolUse":
        return preToolUse(entrada, raiz);
      case "SubagentStart":
        return subagentStart(entrada, raiz);
      case "SubagentStop":
        return subagentStop(entrada, raiz);
      case "UserPromptSubmit":
        return contextoDeSessao(entrada, raiz, "UserPromptSubmit");
      case "SessionStart":
        if (entrada.source === "startup") return podaAutomatica(raiz);
        if (entrada.source === "clear") return null;
        return contextoDeSessao(entrada, raiz, "SessionStart");
      default:
        return null;
    }
  } catch (e) {
    logErro(raiz, evento, e);
    return null;
  }
}

function lerStdin(limiteMs = 3000) {
  return new Promise((resolve) => {
    let buf = "";
    const t = setTimeout(() => resolve(buf), limiteMs);
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => (buf += d));
    process.stdin.on("end", () => {
      clearTimeout(t);
      resolve(buf);
    });
    process.stdin.on("error", () => {
      clearTimeout(t);
      resolve(buf);
    });
  });
}

async function principal() {
  let entrada = null;
  try {
    const txt = await lerStdin();
    if (!txt.trim()) return;
    entrada = JSON.parse(txt);
    const saida = tratar(entrada);
    if (saida) process.stdout.write(JSON.stringify(saida));
  } catch (e) {
    logErro(null, entrada?.hook_event_name || "entrada", e);
  }
}

const ehPrincipal = process.argv[1] && path.basename(process.argv[1]) === "checklist-agents-hook.mjs";
if (ehPrincipal) {
  principal().finally(() => process.exit(0));
}
