// Testes do instalador. Só mexem em cópias temporárias, nunca no settings.json real.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { aplicar, planoAtalhos } from "./instalar.mjs";
import { pastaTemp, apagar } from "./testes/apoio.mjs";

const INST = path.join(path.dirname(fileURLToPath(import.meta.url)), "instalar.mjs");

// Parecido com o settings.json real: hooks de voz e um PostToolUse de outra ferramenta.
const BASE = {
  model: "opus",
  hooks: {
    Stop: [{ hooks: [{ type: "command", command: "pwsh.exe -File falar.ps1", async: true }] }],
    UserPromptSubmit: [{ hooks: [{ type: "command", command: 'bash "controle.sh"', shell: "bash", timeout: 10 }] }],
    PostToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "node vigia/hook-lembrete.mjs" }] }],
  },
};

test("merge preserva os hooks existentes e é idempotente", () => {
  const d1 = aplicar(BASE);
  assert.deepEqual(d1.hooks.Stop, BASE.hooks.Stop);
  assert.deepEqual(d1.hooks.PostToolUse, BASE.hooks.PostToolUse);
  assert.equal(d1.hooks.UserPromptSubmit.length, 2);
  assert.deepEqual(d1.hooks.UserPromptSubmit[0], BASE.hooks.UserPromptSubmit[0]);
  assert.equal(d1.hooks.PreToolUse[0].matcher, "Agent|Task");
  assert.equal(d1.hooks.SessionStart[0].matcher, "startup|resume|compact");
  assert.ok(d1.hooks.SubagentStop[0].hooks[0].command.includes("checklist-agents-hook.mjs"));
  assert.deepEqual(aplicar(d1), d1);
  assert.equal(d1.model, "opus");
});

test("remover tira só o que é do checklist", () => {
  const sem = aplicar(aplicar(BASE), { remover: true });
  assert.deepEqual(sem, BASE);
  assert.deepEqual(aplicar({}, { remover: true }), {});
});

test("CLI: dry-run não grava; instalar faz backup; remover volta ao original", () => {
  const dir = pastaTemp("checklist-agents-inst-");
  try {
    const arq = path.join(dir, "settings.json");
    const original = JSON.stringify(BASE, null, 2) + "\n";
    fs.writeFileSync(arq, original);
    const bin = path.join(dir, "bin");
    const run = (...a) => spawnSync(process.execPath, [INST, "--settings", arq, "--bin", bin, ...a], { encoding: "utf8" });
    const dry = run("--dry-run");
    assert.equal(dry.status, 0);
    assert.match(dry.stdout, /\+ {5}"PreToolUse": \[/);
    assert.match(dry.stdout, /--dry-run: nada foi gravado/);
    assert.equal(fs.readFileSync(arq, "utf8"), original);
    const inst = run();
    assert.equal(inst.status, 0, inst.stderr);
    assert.match(inst.stdout, /backup: .*settings\.json\.bak-checklist-agents-/);
    assert.equal(fs.readdirSync(dir).filter((f) => f.includes(".bak-checklist-agents-")).length, 1);
    assert.match(run().stdout, /nada a mudar/);
    assert.equal(run("--remover").status, 0);
    assert.equal(fs.readFileSync(arq, "utf8"), original);
    fs.writeFileSync(arq, "{ quebrado");
    assert.equal(run().status, 2);
    assert.equal(fs.readFileSync(arq, "utf8"), "{ quebrado");
  } finally {
    apagar(dir);
  }
});

test("PreToolUse: Agent e SubagentHandback sem filtro; Bash e PowerShell só com o CLI do checklist (campo if)", () => {
  const d = aplicar(BASE);
  const pre = d.hooks.PreToolUse.map((g) => [g.matcher, g.hooks[0].if ?? null]);
  assert.deepEqual(pre, [
    ["Agent|Task", null],
    ["Bash", "Bash(*checklist-agents*)"],
    ["PowerShell", "PowerShell(*checklist-agents*)"],
    ["SubagentHandback", null],
  ]);
  // Versão antiga instalada (só o grupo Agent): reinstalar troca pelo conjunto novo, sem duplicar.
  const antigo = structuredClone(d);
  antigo.hooks.PreToolUse = [antigo.hooks.PreToolUse[0]];
  assert.deepEqual(aplicar(antigo), d);
});

test("atalho checklist: cria os dois arquivos, é idempotente, não pisa em arquivo alheio e sai no --remover", () => {
  const dir = pastaTemp("checklist-agents-atalho-");
  try {
    const arq = path.join(dir, "settings.json");
    const bin = path.join(dir, "bin");
    const run = (...a) => spawnSync(process.execPath, [INST, "--settings", arq, "--bin", bin, ...a], { encoding: "utf8" });
    assert.match(run("--dry-run").stdout, /atalho · criar .*checklist-agents.cmd[\s\S]*--dry-run: atalho não foi gravado/);
    assert.equal(fs.existsSync(path.join(bin, "checklist-agents")), false);
    assert.equal(run().status, 0);
    const sh = fs.readFileSync(path.join(bin, "checklist-agents"), "utf8");
    assert.ok(sh.startsWith("#!/usr/bin/env bash\n"));
    assert.match(sh, /exec node ".*\/checklist-agents.mjs" "\$@"/);
    assert.match(fs.readFileSync(path.join(bin, "checklist-agents.cmd"), "utf8"), /node ".*[\\]checklist-agents.mjs" %\*/);
    // O atalho funciona: roda o CLI de verdade.
    const aj = spawnSync("bash", [path.join(bin, "checklist-agents"), "ajuda"], { encoding: "utf8" });
    if (!aj.error) assert.match(aj.stdout, /Protocolo do subagente/);
    assert.equal(planoAtalhos(bin).length, 0, "idempotente");
    assert.match(run().stdout, /atalho · .*nada a mudar/);
    // Arquivo alheio com o mesmo nome: o instalador não mexe.
    const alheio = "@echo outro programa\r\n";
    fs.writeFileSync(path.join(bin, "checklist-agents.cmd"), alheio);
    assert.deepEqual(planoAtalhos(bin).map((p) => p.acao), ["conflito"]);
    assert.deepEqual(planoAtalhos(bin, { remover: true }).map((p) => p.acao), ["apagar"]);
    assert.equal(run("--remover").status, 0);
    assert.equal(fs.existsSync(path.join(bin, "checklist-agents")), false);
    assert.equal(fs.readFileSync(path.join(bin, "checklist-agents.cmd"), "utf8"), alheio);
  } finally {
    apagar(dir);
  }
});
