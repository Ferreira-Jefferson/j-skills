#!/usr/bin/env node
// Hook SessionStart (startup). Avisa o Claude sobre pastas de entrega antigas em <projeto>/.claude/.
// Não apaga nada: só injeta um aviso para o Claude oferecer a limpeza ao usuário.
// Ignora as pastas de configuração e as de estado que se podam sozinhas.

import fs from "node:fs";
import path from "node:path";

const IGNORAR = new Set(["agents", "rules", "skills", "versionado", "commands", "hooks", "checklist-agents", "vigia", "worktrees", "projects", "plans"]);
const DIAS = Number(process.env.ENTREGAS_ANTIGAS_DIAS || 1);

function maisRecente(p) {
  let m = fs.statSync(p).mtimeMs;
  if (fs.statSync(p).isDirectory()) for (const f of fs.readdirSync(p)) m = Math.max(m, maisRecente(path.join(p, f)));
  return m;
}

function main() {
  let entrada = {};
  try {
    entrada = JSON.parse(fs.readFileSync(0, "utf8") || "{}");
  } catch {
    /* sem entrada */
  }
  const cwd = entrada.cwd || process.cwd();
  const pasta = path.join(cwd, ".claude");
  if (!fs.existsSync(pasta)) return;
  const limite = Date.now() - DIAS * 86400000;
  const velhas = [];
  for (const nome of fs.readdirSync(pasta)) {
    const p = path.join(pasta, nome);
    if (IGNORAR.has(nome) || !fs.statSync(p).isDirectory()) continue;
    try {
      if (maisRecente(p) < limite) velhas.push(nome);
    } catch {
      /* ignora */
    }
  }
  if (!velhas.length) return;
  const aviso =
    `Entregas antigas em .claude/ (sem mudança há mais de ${DIAS} dia): ${velhas.join(", ")}. ` +
    "Avise o usuário na primeira resposta e ofereça a limpeza. Antes de apagar, rode git grep -F \".claude/<nome>\" e mantenha só o que tem referência viva.";
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: aviso } }));
}

try {
  main();
} catch {
  /* um hook nunca pode travar a sessão */
}
