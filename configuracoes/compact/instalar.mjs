#!/usr/bin/env node
// Instala a regra de compact no Claude Code desta máquina.
//
// Uso:
//   node instalar.mjs              instala com o limite padrão (300000 tokens)
//   node instalar.mjs --limite 200000
//   node instalar.mjs --simular    mostra o resultado sem gravar nada
//
// O que o script faz:
//   1. Copia instrucoes.md e segurar.md para ~/.claude-tools/compact/.
//      Se um arquivo já existe e é diferente, ele mantém o seu e avisa.
//   2. Põe no ~/.claude/CLAUDE.md os imports dos dois arquivos, se ainda não tem.
//   3. Cria o atalho "segurar-compact" em ~/.local/bin (Git Bash e cmd/PowerShell).
//   4. Grava no ~/.claude/settings.json: autoCompactWindow, idleCompaction,
//      CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS e o hook PreCompact do segurar-compact.
//      Tira o hook PreCompact antigo (instrucoes.mjs). Os outros hooks ficam.
//   Antes de mudar cada arquivo, ele faz backup.
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// O Claude Code guarda 33 mil tokens de margem antes do compact.
// Valor medido com /context no Claude Code 2.1.332.
const MARGEM = 33000;
const IMPORT_INSTRUCOES = "@~/.claude-tools/compact/instrucoes.md";
const IMPORT_SEGURAR = "@~/.claude-tools/compact/segurar.md";
const COMANDO_HOOK = "segurar-compact hook";
const MARCA_ATALHO = "Atalho do segurar-compact (gerado por instalar.mjs)";

const args = process.argv.slice(2);
const simular = args.includes("--simular");
const iLimite = args.indexOf("--limite");
const limite = iLimite >= 0 ? Number(args[iLimite + 1]) : 300000;
if (!Number.isInteger(limite) || limite < 100000) {
  console.error("Erro: --limite precisa ser um número inteiro de 100000 ou mais.");
  process.exit(1);
}

const origem = dirname(fileURLToPath(import.meta.url));
const destino = join(homedir(), ".claude-tools", "compact");
const pastaClaude = join(homedir(), ".claude");
const pastaBin = join(homedir(), ".local", "bin");
const settingsPath = join(pastaClaude, "settings.json");
const claudeMdPath = join(pastaClaude, "CLAUDE.md");
const carimbo = new Date().toISOString().replace(/[:.]/g, "-");

function backup(caminho) {
  if (simular || !existsSync(caminho)) return;
  copyFileSync(caminho, `${caminho}.bak-compact-${carimbo}`);
  console.log(`Backup: ${caminho}.bak-compact-${carimbo}`);
}

// 1. Copia as regras.
for (const nome of ["instrucoes.md", "segurar.md"]) {
  const de = join(origem, nome);
  const para = join(destino, nome);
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
}

// 2. Imports no CLAUDE.md global. O compact lê a seção "Compact Instructions"
//    do contexto e não mostra nada ao usuário. O segurar.md diz ao Claude quando
//    segurar o compact.
let md = existsSync(claudeMdPath) ? readFileSync(claudeMdPath, "utf8") : "";
const blocos = [];
if (!md.includes(IMPORT_INSTRUCOES)) blocos.push(`# Instruções do compact (vale para todos os projetos)\n\n${IMPORT_INSTRUCOES}\n`);
if (!md.includes(IMPORT_SEGURAR)) blocos.push(`# Segurar o compact (vale para todos os projetos)\n\n${IMPORT_SEGURAR}\n`);
if (blocos.length === 0) {
  console.log(`Já tem os imports: ${claudeMdPath}`);
} else {
  backup(claudeMdPath);
  md += `${md && !md.endsWith("\n") ? "\n" : ""}\n${blocos.join("\n")}`;
  if (!simular) {
    mkdirSync(pastaClaude, { recursive: true });
    writeFileSync(claudeMdPath, md);
  }
  console.log(`Imports incluídos: ${claudeMdPath}`);
}

// 3. Atalho "segurar-compact" no PATH. O Claude roda o atalho para marcar a sessão.
//    O hook usa o atalho para a linha na tela ficar curta.
const script = join(origem, "segurar.mjs").replace(/\\/g, "/");
const atalhos = [
  [join(pastaBin, "segurar-compact"), `#!/usr/bin/env bash\n# ${MARCA_ATALHO}. Não edite: rode o instalador de novo.\nexec node "${script}" "$@"\n`],
  [join(pastaBin, "segurar-compact.cmd"), `@echo off\r\nrem ${MARCA_ATALHO}. Nao edite: rode o instalador de novo.\r\nnode "${script.replace(/\//g, "\\")}" %*\r\n`],
];
for (const [arquivo, conteudo] of atalhos) {
  const atual = existsSync(arquivo) ? readFileSync(arquivo, "utf8") : null;
  if (atual !== null && !atual.includes(MARCA_ATALHO)) {
    console.log(`Conflito: ${arquivo} já existe e não é deste instalador. Não mexi.`);
  } else if (atual === conteudo) {
    console.log(`Igual: ${arquivo}`);
  } else {
    if (!simular) {
      mkdirSync(pastaBin, { recursive: true });
      writeFileSync(arquivo, conteudo);
    }
    console.log(`Atalho gravado: ${arquivo}`);
  }
}
const normalizar = (p) => p.toLowerCase().replace(/\\/g, "/");
const noPath = (process.env.PATH ?? "")
  .split(process.platform === "win32" ? ";" : ":")
  .map(normalizar)
  .some((p) => p === normalizar(pastaBin) || p.endsWith("/.local/bin"));
if (!noPath) {
  console.log(`Atenção: ${pastaBin} não está no PATH. Sem isso, o hook falha e o compact roda sem segurar.`);
}

// 4. Chaves e hook do settings.json.
const s = existsSync(settingsPath) ? JSON.parse(readFileSync(settingsPath, "utf8")) : {};
s.autoCompactWindow = limite + MARGEM;
s.idleCompaction = true;
s.env = { ...(s.env ?? {}), CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS: String(limite) };
s.hooks = s.hooks ?? {};

// A versão antiga desta regra usava um hook PreCompact com instrucoes.mjs. O Claude
// Code mostrava o texto inteiro desse hook ao usuário depois do compact.
const grupos = (s.hooks.PreCompact ?? [])
  .map((g) => ({ ...g, hooks: (g.hooks ?? []).filter((h) => !String(h.command ?? "").includes("compact/instrucoes.mjs")) }))
  .filter((g) => g.hooks.length > 0);
// Matcher "auto": o /compact manual não chama o hook.
if (!grupos.some((g) => g.hooks.some((h) => h.command === COMANDO_HOOK))) {
  grupos.push({ matcher: "auto", hooks: [{ type: "command", command: COMANDO_HOOK }] });
}
s.hooks.PreCompact = grupos;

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
