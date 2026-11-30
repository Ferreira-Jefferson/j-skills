#!/usr/bin/env node
// Instala a regra "compact em 200 mil" no Claude Code desta máquina.
//
// Uso:
//   node instalar.mjs              instala com o limite padrão (200000 tokens)
//   node instalar.mjs --limite 150000
//   node instalar.mjs --simular    mostra o resultado sem gravar nada
//
// O que o script faz:
//   1. Copia instrucoes.md para ~/.claude-tools/compact/.
//      Se o arquivo já existe e é diferente, ele mantém o seu e avisa.
//   2. Põe no ~/.claude/CLAUDE.md o import das instruções, se ainda não tem.
//   3. Grava no ~/.claude/settings.json: autoCompactWindow, idleCompaction e
//      CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS. Tira o hook PreCompact antigo
//      desta regra, se existir. Os outros hooks e chaves ficam como estão.
//   Antes de mudar cada arquivo, ele faz backup.
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// O Claude Code guarda 33 mil tokens de margem antes do compact.
// Valor medido com /context no Claude Code 2.1.332.
const MARGEM = 33000;
const IMPORT = "@~/.claude-tools/compact/instrucoes.md";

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
const pastaClaude = join(homedir(), ".claude");
const settingsPath = join(pastaClaude, "settings.json");
const claudeMdPath = join(pastaClaude, "CLAUDE.md");
const carimbo = new Date().toISOString().replace(/[:.]/g, "-");

function backup(caminho) {
  if (simular || !existsSync(caminho)) return;
  copyFileSync(caminho, `${caminho}.bak-compact-${carimbo}`);
  console.log(`Backup: ${caminho}.bak-compact-${carimbo}`);
}

// 1. Copia as instruções.
const de = join(origem, "instrucoes.md");
const para = join(destino, "instrucoes.md");
if (!existsSync(para)) {
  if (!simular) {
    mkdirSync(destino, { recursive: true });
    copyFileSync(de, para);
  }
  console.log(`Copiado: ${para}`);
} else if (readFileSync(para, "utf8") === readFileSync(de, "utf8")) {
  console.log(`Igual: ${para}`);
} else {
  console.log(`Mantido: ${para} (já existe e é diferente do repositório).`);
}

// 2. Import no CLAUDE.md global. O compact lê a seção "Compact Instructions"
//    do contexto e não mostra nada ao usuário.
const md = existsSync(claudeMdPath) ? readFileSync(claudeMdPath, "utf8") : "";
if (md.includes(IMPORT)) {
  console.log(`Já tem o import: ${claudeMdPath}`);
} else {
  const bloco = `${md && !md.endsWith("\n") ? "\n" : ""}\n# Instruções do compact (vale para todos os projetos)\n\n${IMPORT}\n`;
  backup(claudeMdPath);
  if (!simular) {
    mkdirSync(pastaClaude, { recursive: true });
    writeFileSync(claudeMdPath, md + bloco);
  }
  console.log(`Import incluído: ${claudeMdPath}`);
}

// 3. Chaves do settings.json.
const s = existsSync(settingsPath) ? JSON.parse(readFileSync(settingsPath, "utf8")) : {};
s.autoCompactWindow = limite + MARGEM;
s.idleCompaction = true;
s.env = { ...(s.env ?? {}), CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS: String(limite) };

// A versão antiga desta regra usava um hook PreCompact. O Claude Code mostra a
// saída desse hook ao usuário depois do compact. Por isso, o hook sai.
if (s.hooks?.PreCompact) {
  const resto = s.hooks.PreCompact
    .map((g) => ({ ...g, hooks: (g.hooks ?? []).filter((h) => !String(h.command ?? "").includes("compact/instrucoes.mjs")) }))
    .filter((g) => g.hooks.length > 0);
  if (resto.length > 0) s.hooks.PreCompact = resto;
  else delete s.hooks.PreCompact;
}

const texto = JSON.stringify(s, null, 2) + "\n";
if (simular) {
  console.log("\n--simular: o settings.json ficaria assim:\n");
  console.log(texto);
} else {
  backup(settingsPath);
  mkdirSync(pastaClaude, { recursive: true });
  writeFileSync(settingsPath, texto);
  console.log(`Gravado: ${settingsPath}`);
  console.log(`Compact automático em ~${limite} tokens (autoCompactWindow = ${limite + MARGEM}).`);
  console.log("Abra uma sessão nova e rode /context para conferir.");
}
