#!/usr/bin/env node
// Instalador do checklist: junta (merge) os hooks do checklist no settings.json do usuário
// e cria o atalho "checklist-agents" no PATH (~/.local/bin/checklist-agents e checklist-agents.cmd).
// Não apaga nada que já existe. É idempotente: rodar de novo não muda nada.
//
// Uso:
//   node instalar.mjs --dry-run            mostra o diff e não grava
//   node instalar.mjs                      grava (com backup antes)
//   node instalar.mjs --remover [--dry-run]  tira só os hooks e o atalho do checklist
//   --settings <arquivo>                   outro settings.json (padrão: ~/.claude/settings.json)
//   --bin <pasta>                          pasta do atalho (padrão: ~/.local/bin, que está no PATH)

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(AQUI, "hooks", "checklist-agents-hook.mjs").replace(/\\/g, "/");
const ASSINATURA = "checklist-agents-hook.mjs";
// Legado: a ferramenta se chamava "quadro". O instalador troca os hooks e os atalhos antigos pelos novos.
const ASSINATURAS = [ASSINATURA, "quadro-hook.mjs"];
const MARCA_ATALHO_LEGADO = "Atalho do quadro (gerado por instalar.mjs)";
const ATALHOS_LEGADO = ["quadro", "quadro.cmd"];
const COMANDO = `node "${HOOK}"`;
const CLI = path.join(AQUI, "checklist-agents.mjs").replace(/\\/g, "/");
const MARCA_ATALHO = "Atalho do checklist (gerado por instalar.mjs)";

// Grupos de hooks do checklist: evento, matcher (null = sem matcher) e filtro "if" (null = sem filtro).
// O "if" usa a sintaxe das regras de permissão. Com ele, o Claude Code nem abre o processo do
// hook nos comandos Bash/PowerShell que não chamam o CLI do checklist (campo visto no 2.1.332).
// "*checklist-agents*" pega o atalho ("checklist-agents --eu A1 ...") e o caminho completo ("node .../checklist-agents.mjs ...").
// SessionStart: "startup" faz a poda automática; "resume" e "compact" injetam o resumo.
const GRUPOS = [
  ["PreToolUse", "Agent|Task", null],
  ["PreToolUse", "Bash", "Bash(*checklist-agents*)"],
  ["PreToolUse", "PowerShell", "PowerShell(*checklist-agents*)"],
  ["PreToolUse", "SubagentHandback", null],
  ["SubagentStart", null, null],
  ["SubagentStop", null, null],
  ["UserPromptSubmit", null, null],
  ["SessionStart", "startup|resume|compact", null],
];

// Atalhos: "checklist-agents" para o Git Bash (shebang) e "checklist-agents.cmd" para o PowerShell e o cmd.
export function atalhos(pasta) {
  return [
    {
      arquivo: path.join(pasta, "checklist-agents"),
      conteudo: `#!/usr/bin/env bash\n# ${MARCA_ATALHO}. Não edite: rode o instalador de novo.\nexec node "${CLI}" "$@"\n`,
    },
    {
      arquivo: path.join(pasta, "checklist-agents.cmd"),
      conteudo: `@echo off\r\nrem ${MARCA_ATALHO}. Nao edite: rode o instalador de novo.\r\nnode "${CLI.replace(/\//g, "\\")}" %*\r\n`,
    },
  ];
}

// Mudanças nos atalhos. Nunca mexe num arquivo "checklist-agents" que não foi o instalador que criou.
export function planoAtalhos(pasta, { remover = false } = {}) {
  const plano = [];
  for (const { arquivo, conteudo } of atalhos(pasta)) {
    let atual = null;
    try {
      atual = fs.readFileSync(arquivo, "utf8");
    } catch {
      /* não existe */
    }
    const nosso = atual !== null && atual.includes(MARCA_ATALHO);
    if (remover) {
      if (nosso) plano.push({ acao: "apagar", arquivo });
    } else if (atual === null) plano.push({ acao: "criar", arquivo, conteudo });
    else if (!nosso) plano.push({ acao: "conflito", arquivo });
    else if (atual !== conteudo) plano.push({ acao: "atualizar", arquivo, conteudo });
  }
  // Atalhos do nome antigo: apaga só os que o instalador criou.
  for (const nome of ATALHOS_LEGADO) {
    const arquivo = path.join(pasta, nome);
    try {
      if (fs.readFileSync(arquivo, "utf8").includes(MARCA_ATALHO_LEGADO)) plano.push({ acao: "apagar", arquivo });
    } catch {
      /* não existe */
    }
  }
  return plano;
}

function aplicarAtalhos(plano) {
  for (const p of plano) {
    if (p.acao === "apagar") fs.rmSync(p.arquivo, { force: true });
    else if (p.acao === "criar" || p.acao === "atualizar") {
      fs.mkdirSync(path.dirname(p.arquivo), { recursive: true });
      fs.writeFileSync(p.arquivo, p.conteudo, { mode: 0o755 });
    }
  }
}

function lerArgs(argv) {
  const op = { dryRun: false, remover: false, settings: path.join(os.homedir(), ".claude", "settings.json"), bin: path.join(os.homedir(), ".local", "bin") };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") op.dryRun = true;
    else if (a === "--remover") op.remover = true;
    else if (a === "--settings") op.settings = path.resolve(argv[++i]);
    else if (a === "--bin") op.bin = path.resolve(argv[++i]);
    else if (a === "--ajuda" || a === "--help") op.ajuda = true;
    else throw new Error(`opção desconhecida: ${a}`);
  }
  return op;
}

function ehNosso(h) {
  return typeof h?.command === "string" && ASSINATURAS.some((a) => h.command.includes(a));
}

// Tira os hooks do checklist de um evento. Grupos que ficam vazios saem.
function semChecklist(grupos) {
  const out = [];
  for (const g of grupos || []) {
    const hooks = (g.hooks || []).filter((h) => !ehNosso(h));
    if (hooks.length) out.push({ ...g, hooks });
    else if (!(g.hooks || []).some(ehNosso)) out.push(g);
  }
  return out;
}

export function aplicar(settings, { remover = false } = {}) {
  const s = structuredClone(settings);
  s.hooks = s.hooks || {};
  const eventos = [...new Set(GRUPOS.map(([e]) => e))];
  for (const evento of eventos) {
    const grupos = semChecklist(s.hooks[evento]);
    if (!remover) {
      for (const [e, matcher, filtro] of GRUPOS) {
        if (e !== evento) continue;
        const hook = { type: "command", command: COMANDO, timeout: 10 };
        if (filtro) hook.if = filtro;
        grupos.push(matcher ? { matcher, hooks: [hook] } : { hooks: [hook] });
      }
    }
    if (grupos.length) s.hooks[evento] = grupos;
    else delete s.hooks[evento];
  }
  if (!Object.keys(s.hooks).length) delete s.hooks;
  return s;
}

// Diff de linhas (LCS). Os arquivos são pequenos.
export function diffLinhas(a, b) {
  const x = a.split("\n");
  const y = b.split("\n");
  const n = x.length;
  const m = y.length;
  const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      out.push({ t: " ", l: x[i] });
      i++;
      j++;
    } else if (L[i + 1][j] >= L[i][j + 1]) out.push({ t: "-", l: x[i++] });
    else out.push({ t: "+", l: y[j++] });
  }
  while (i < n) out.push({ t: "-", l: x[i++] });
  while (j < m) out.push({ t: "+", l: y[j++] });
  // Mostra só as mudanças com 2 linhas de contexto.
  const mostrar = new Set();
  out.forEach((o, k) => {
    if (o.t !== " ") for (let d = -2; d <= 2; d++) mostrar.add(k + d);
  });
  const linhas = [];
  let ultimo = -1;
  out.forEach((o, k) => {
    if (!mostrar.has(k)) return;
    if (ultimo >= 0 && k !== ultimo + 1) linhas.push("  …");
    linhas.push(`${o.t} ${o.l}`);
    ultimo = k;
  });
  return linhas.join("\n");
}

function main() {
  const op = lerArgs(process.argv.slice(2));
  if (op.ajuda) {
    console.log("Uso: node instalar.mjs [--dry-run] [--remover] [--settings <arquivo>] [--bin <pasta>]");
    return 0;
  }
  const codigo = instalarSettings(op);
  if (codigo !== 0) return codigo;
  // Atalho "checklist-agents" no PATH.
  const plano = planoAtalhos(op.bin, { remover: op.remover });
  if (!plano.length) console.log(`atalho · ${op.bin}: nada a mudar`);
  for (const p of plano) {
    if (p.acao === "conflito") console.log(`atalho · ${p.arquivo}: já existe e não é do checklist; não mexi`);
    else console.log(`atalho · ${p.acao} ${p.arquivo}`);
  }
  if (op.dryRun) {
    if (plano.length) console.log("--dry-run: atalho não foi gravado");
    return 0;
  }
  aplicarAtalhos(plano);
  return 0;
}

function instalarSettings(op) {
  let textoAntes = "{}\n";
  if (fs.existsSync(op.settings)) textoAntes = fs.readFileSync(op.settings, "utf8");
  let antes;
  try {
    antes = JSON.parse(textoAntes.replace(/^﻿/, ""));
  } catch (e) {
    console.error(`erro: ${op.settings} não é JSON válido (${e.message}). Nada foi gravado.`);
    return 2;
  }
  const depois = aplicar(antes, { remover: op.remover });
  const textoDepois = JSON.stringify(depois, null, 2) + "\n";
  const normalAntes = JSON.stringify(antes, null, 2) + "\n";
  const acao = op.remover ? "remover" : "instalar";
  console.log(`${acao} · ${op.settings}`);
  if (normalAntes === textoDepois) {
    console.log("nada a mudar (já está como deveria)");
    return 0;
  }
  console.log(diffLinhas(normalAntes, textoDepois));
  if (op.dryRun) {
    console.log("--dry-run: nada foi gravado");
    return 0;
  }
  if (fs.existsSync(op.settings)) {
    const bak = `${op.settings}.bak-checklist-agents-${new Date().toISOString().replace(/[:.]/g, "-")}`;
    fs.copyFileSync(op.settings, bak);
    console.log(`backup: ${bak}`);
  } else fs.mkdirSync(path.dirname(op.settings), { recursive: true });
  const tmp = `${op.settings}.tmp-checklist-agents-${process.pid}`;
  fs.writeFileSync(tmp, textoDepois);
  fs.renameSync(tmp, op.settings);
  console.log("gravado");
  return 0;
}

const ehPrincipal = process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (ehPrincipal) {
  try {
    process.exitCode = main();
  } catch (e) {
    console.error(`erro: ${e.message}`);
    process.exitCode = 1;
  }
}
