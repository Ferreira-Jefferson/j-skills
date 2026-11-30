#!/usr/bin/env node
// Instala a regra "compact em 200 mil" no Claude Code desta máquina.
//
// Uso:
//   node instalar.mjs              instala com o limite padrão (200000 tokens)
//   node instalar.mjs --limite 150000
//   node instalar.mjs --simular    mostra o resultado sem gravar nada
//
// O que o script faz:
//   1. Copia instrucoes.md e instrucoes.mjs para ~/.claude-tools/compact/.
//      Se instrucoes.md já existe e é diferente, ele mantém o seu e avisa.
//   2. Faz backup do ~/.claude/settings.json.
//   3. Grava no settings.json: autoCompactWindow, idleCompaction,
//      CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS e o hook PreCompact.
//      Os outros hooks e chaves ficam como estão.
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// O Claude Code guarda 33 mil tokens de margem antes do compact.
// Valor medido com /context no Claude Code 2.1.332.
const MARGEM = 33000;

const args = process.argv.slice(2);
const simular = args.includes("--simular");
const iLimite = args.indexOf("--limite");
const limite = iLimite >= 0 ? Number(args[iLimite + 1]) : 200000;
if (!Number.isInteger(limite) || limite < 100000) {
  console.error("Erro: --limite precisa ser um número inteiro de 100000 ou mais.");
  process.exit(1);
}

const origem = dirname(fileURLToPath(import.meta.url));
const destino = join(homedir(), ".claude-tools", "compact");
const settingsPath = join(homedir(), ".claude", "settings.json");
const comandoHook = `node "${join(destino, "instrucoes.mjs").replaceAll("\\", "/")}"`;

// 1. Copia os arquivos do hook.
if (!simular) mkdirSync(destino, { recursive: true });
for (const nome of ["instrucoes.mjs", "instrucoes.md"]) {
  const de = join(origem, nome);
  const para = join(destino, nome);
  const igual = existsSync(para) && readFileSync(para, "utf8") === readFileSync(de, "utf8");
  if (nome === "instrucoes.md" && existsSync(para) && !igual) {
    console.log(`Mantido: ${para} (já existe e é diferente do repositório).`);
    continue;
  }
  if (!simular) copyFileSync(de, para);
  console.log(`${igual ? "Igual" : "Copiado"}: ${para}`);
}

// 2. Lê o settings.json atual, ou começa vazio.
let s = {};
if (existsSync(settingsPath)) {
  s = JSON.parse(readFileSync(settingsPath, "utf8"));
  if (!simular) {
    const carimbo = new Date().toISOString().replace(/[:.]/g, "-");
    copyFileSync(settingsPath, `${settingsPath}.bak-compact-${carimbo}`);
    console.log(`Backup: ${settingsPath}.bak-compact-${carimbo}`);
  }
}

// 3. Grava as chaves da regra.
s.autoCompactWindow = limite + MARGEM;
s.idleCompaction = true;
s.env = { ...(s.env ?? {}), CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS: String(limite) };
s.hooks = s.hooks ?? {};
const grupos = s.hooks.PreCompact ?? [];
const jaTem = grupos.some((g) => (g.hooks ?? []).some((h) => String(h.command ?? "").includes("compact/instrucoes.mjs")));
if (!jaTem) grupos.push({ hooks: [{ type: "command", command: comandoHook, timeout: 10 }] });
s.hooks.PreCompact = grupos;

const texto = JSON.stringify(s, null, 2) + "\n";
if (simular) {
  console.log("\n--simular: o settings.json ficaria assim:\n");
  console.log(texto);
} else {
  mkdirSync(dirname(settingsPath), { recursive: true });
  writeFileSync(settingsPath, texto);
  console.log(`Gravado: ${settingsPath}`);
  console.log(`Compact automático em ~${limite} tokens (autoCompactWindow = ${limite + MARGEM}).`);
  console.log("Abra uma sessão nova e rode /context para conferir.");
}
