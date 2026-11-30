// Testes do índice global, do rascunho (pasta só na 1ª escrita), do atalho, do protocolo curto e da poda.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pastaTemp, apagar, q } from "./testes/apoio.mjs";
import { rodar } from "./checklist-agents.mjs";
import { tratar } from "./hooks/checklist-agents-hook.mjs";
import {
  lerIndice,
  arquivoIndice,
  lerChecklist,
  registrarRaiz,
  textoProtocolo,
  caminhoCli,
  pastaAtalho,
  podar,
  arquivoLogPoda,
  pastaSessao,
} from "./lib/nucleo.mjs";

let raiz;
let fora;
const DIA = 24 * 60 * 60 * 1000;

before(() => {
  raiz = pastaTemp("checklist-agents-indice-proj-");
  fs.mkdirSync(path.join(raiz, ".git"));
  fora = pastaTemp("checklist-agents-indice-fora-");
});
after(() => {
  apagar(raiz);
  apagar(fora);
});

// Roda o CLI como o atalho roda: sem --raiz e sem --sessao, com a sessão no env.
function atalho(sessao, ...args) {
  let saida = "";
  let erro = "";
  const antes = process.env.CLAUDE_CODE_SESSION_ID;
  process.env.CLAUDE_CODE_SESSION_ID = sessao;
  try {
    const codigo = rodar(args, { escrever: (t) => (saida += t), erro: (t) => (erro += t) });
    return { codigo, saida, erro };
  } finally {
    if (antes === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
    else process.env.CLAUDE_CODE_SESSION_ID = antes;
  }
}

function preAgent(sessao, toolUseId, prompt, extra = {}) {
  return tratar({
    session_id: sessao,
    transcript_path: path.join(raiz, "_t", `${sessao}.jsonl`),
    cwd: raiz,
    hook_event_name: "PreToolUse",
    tool_name: "Agent",
    tool_input: { description: "Tarefa de teste", prompt, subagent_type: "general-purpose" },
    tool_use_id: toolUseId,
    ...extra,
  });
}

const evento = (sessao, nome, extra = {}) =>
  tratar({ session_id: sessao, transcript_path: path.join(raiz, "_t", `${sessao}.jsonl`), cwd: raiz, hook_event_name: nome, ...extra });

describe("índice global e atalho", () => {
  test("o CLI sem --raiz acha o projeto pela sessão no índice, de qualquer pasta", () => {
    const S = "sessao-atalho";
    registrarRaiz(S, raiz);
    const cwd = process.cwd();
    process.chdir(fora); // pasta atual em outro lugar
    try {
      const r = atalho(S, "agente", "--tarefa", "Contar", "--item", "x");
      assert.equal(r.codigo, 0, r.erro);
    } finally {
      process.chdir(cwd);
    }
    assert.ok(fs.existsSync(path.join(pastaSessao(raiz, S), "checklist.json")));
    assert.equal(fs.existsSync(path.join(fora, ".claude")), false);
  });

  test("UserPromptSubmit registra a raiz da sessão no índice (só se falta)", () => {
    const S = "sessao-registro";
    evento(S, "UserPromptSubmit", { prompt: "oi" });
    assert.equal(lerIndice(S).raiz, raiz);
    evento(S, "UserPromptSubmit", { prompt: "oi", cwd: fora });
    assert.equal(lerIndice(S).raiz, raiz, "a primeira raiz vale");
  });

  test("protocolo curto com o atalho (≤ 420 caracteres); caminho completo sem ele", () => {
    const longo = textoProtocolo({ sessao: "s1", raiz, rotulo: "A1", temItens: false });
    assert.match(longo, /node ".*checklist-agents.mjs" --sessao s1 --raiz ".*" --eu A1/);
    fs.writeFileSync(path.join(pastaAtalho(), "checklist-agents"), `#!/usr/bin/env bash\nexec node "${caminhoCli()}" "$@"\n`);
    try {
      const curto = textoProtocolo({ sessao: "s1", raiz, rotulo: "A1", temItens: false });
      const comItens = textoProtocolo({ sessao: "s1", raiz, rotulo: "A1", temItens: true });
      console.log(`\n--- protocolo com atalho (${curto.length} caracteres) ---\n${curto}`);
      assert.ok(curto.length <= 420, `${curto.length} caracteres`);
      assert.ok(comItens.length <= 420, `${comItens.length} caracteres`);
      assert.match(curto, /`checklist-agents --eu A1 <comando>`/);
      assert.match(curto, /`checklist-agents ajuda`/);
      assert.doesNotMatch(curto, /--sessao/);
      // O hook de Bash reconhece o atalho e confere o rótulo.
      const S = "sessao-curto";
      preAgent(S, "tc1", "Primeiro prompt curto");
      evento(S, "SubagentStart", { agent_id: "cc1", agent_type: "general-purpose" });
      const dir = path.join(raiz, "_t", S, "subagents");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "agent-cc1.jsonl"), JSON.stringify({ type: "user", message: { content: "Primeiro prompt curto" } }) + "\n");
      const bash = (cmd) => evento(S, "PreToolUse", { agent_id: "cc1", agent_type: "general-purpose", tool_name: "Bash", tool_input: { command: cmd } });
      assert.match(q(raiz, S, "ver", "--agente", "A1").saida, /· rótulo por ordem/);
      assert.equal(bash("checklist-agents --eu A9 ver").hookSpecificOutput.permissionDecision, "deny");
      // Texto que só cita o comando (heredoc, string de teste) não é chamada do checklist.
      assert.equal(bash('cat <<EOF\n  assert(bash("checklist-agents --eu A9 ver"))\nEOF'), null);
      assert.equal(bash('echo "rode checklist-agents --eu A9 ver"'), null);
      // Chamada real depois de cd, em função ou em sequência: conferida.
      assert.equal(bash("cd /tmp && checklist-agents --eu A9 fase x").hookSpecificOutput.permissionDecision, "deny");
      assert.equal(bash('Q() { node "C:/x/checklist-agents.mjs" --eu A9 "$@"; }; Q ver').hookSpecificOutput.permissionDecision, "deny");
      assert.equal(bash("checklist-agents --eu A1 ver"), null);
      assert.equal(lerChecklist(raiz, S).agentes.A1.verificado, true);
      assert.equal(lerChecklist(raiz, S).agentes.A1.ligado_via, "prompt");
      assert.doesNotMatch(q(raiz, S, "ver", "--agente", "A1").saida, /rótulo por ordem/);
    } finally {
      fs.rmSync(path.join(pastaAtalho(), "checklist-agents"), { force: true });
    }
  });
});

describe("pasta do projeto só na 1ª escrita", () => {
  test("subagente que nunca usa o checklist não deixa rastro no projeto", () => {
    const S = "sessao-sem-rastro";
    preAgent(S, "t1", "Faça algo sem checklist");
    evento(S, "SubagentStart", { agent_id: "x1", agent_type: "general-purpose" });
    const bloqueio = evento(S, "SubagentStop", { agent_id: "x1", agent_type: "general-purpose", stop_hook_active: false, last_assistant_message: "ok" });
    assert.equal(bloqueio.decision, "block");
    assert.equal(evento(S, "SubagentStop", { agent_id: "x1", agent_type: "general-purpose", stop_hook_active: true, last_assistant_message: "ok" }), null);
    assert.equal(fs.existsSync(pastaSessao(raiz, S)), false, "nenhuma pasta no projeto");
    const rasc = lerIndice(S).rascunho;
    assert.equal(rasc.agentes.A1.status, "sem-atualizar");
    // O orquestrador ainda vê o estado pelo "ver" (lê o rascunho).
    assert.match(q(raiz, S, "ver").saida, /A1 · Tarefa de teste · 0\/0 · encerrou sem atualizar/);
  });

  test("a 1ª escrita do subagente (fase, item, fim) cria o projeto com o rascunho", () => {
    const S = "sessao-materializa";
    preAgent(S, "t1", "Primeiro");
    evento(S, "SubagentStart", { agent_id: "m1", agent_type: "general-purpose" });
    assert.equal(fs.existsSync(pastaSessao(raiz, S)), false);
    assert.equal(q(raiz, S, "--eu", "A1", "fase", "comecei").codigo, 0);
    const proj = JSON.parse(fs.readFileSync(path.join(pastaSessao(raiz, S), "checklist.json"), "utf8"));
    assert.equal(proj.agentes.A1.agent_id, "m1");
    assert.equal(proj.agentes.A1.fase.nota, "comecei");
    assert.equal(lerIndice(S).rascunho, null);
    const evs = fs.readFileSync(path.join(pastaSessao(raiz, S), "eventos.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l).acao);
    assert.deepEqual(evs, ["reservar", "inicio", "materializar", "fase"]);
    // Depois de criado, os hooks escrevem no projeto.
    evento(S, "SubagentStop", { agent_id: "m1", agent_type: "general-purpose", stop_hook_active: true });
    assert.equal(JSON.parse(fs.readFileSync(path.join(pastaSessao(raiz, S), "checklist.json"), "utf8")).agentes.A1.status, "sem-atualizar");
  });

  test("comando de escrita sem projeto e sem rascunho continua dando erro 3", () => {
    assert.equal(q(raiz, "sessao-vazia", "--eu", "A1", "fase", "x").codigo, 3);
    assert.equal(fs.existsSync(pastaSessao(raiz, "sessao-vazia")), false);
  });
});

describe("limpar e poda automática", () => {
  // Envelhece um checklist do projeto (atualizado_em) sem passar pelo CLI.
  function envelhecer(S, dias) {
    const arq = path.join(pastaSessao(raiz, S), "checklist.json");
    const qd = JSON.parse(fs.readFileSync(arq, "utf8"));
    qd.atualizado_em -= dias * DIA;
    fs.writeFileSync(arq, JSON.stringify(qd));
  }

  test("limpar: --dry-run só lista; depois apaga velho sem ativo, nunca o com ativo; tira reservas órfãs", () => {
    q(raiz, "velho-fechado", "agente", "--tarefa", "t", "--item", "i");
    q(raiz, "velho-fechado", "--eu", "A1", "fim", "concluido", "--nota", "ok");
    envelhecer("velho-fechado", 20);
    q(raiz, "velho-ativo", "agente", "--tarefa", "t", "--item", "i");
    envelhecer("velho-ativo", 20);
    q(raiz, "recente", "agente", "--tarefa", "t", "--item", "i");
    q(raiz, "recente", "--eu", "A1", "fim", "concluido", "--nota", "ok");
    // Índice: sessão velha só com rascunho encerrado, e uma reserva órfã (chamada recusada há 2 h).
    preAgent("indice-velho", "tv", "nunca começou");
    const arqV = arquivoIndice("indice-velho");
    const iv = JSON.parse(fs.readFileSync(arqV, "utf8"));
    iv.rascunho.agentes.A1.status = "sem-atualizar";
    iv.atualizado_em -= 20 * DIA;
    fs.writeFileSync(arqV, JSON.stringify(iv));
    preAgent("indice-orfa", "to", "recusada");
    preAgent("indice-orfa", "to2", "em andamento");
    const arqO = arquivoIndice("indice-orfa");
    const io = JSON.parse(fs.readFileSync(arqO, "utf8"));
    io.rascunho.agentes.A1.reservado_em -= 2 * 60 * 60 * 1000;
    fs.writeFileSync(arqO, JSON.stringify(io));

    const seco = q(raiz, null, "limpar", "--dry-run");
    assert.equal(seco.codigo, 0, seco.erro);
    assert.match(seco.saida, /apagar .*velho-fechado/);
    assert.match(seco.saida, /apagar .*indice-velho/);
    assert.match(seco.saida, /tirar reservas órfãs A1 do índice indice-orfa/);
    assert.doesNotMatch(seco.saida, /velho-ativo|recente/);
    assert.match(seco.saida, /--dry-run: nada foi apagado/);
    assert.ok(fs.existsSync(pastaSessao(raiz, "velho-fechado")));

    const real = q(raiz, null, "limpar");
    assert.equal(real.codigo, 0, real.erro);
    assert.equal(fs.existsSync(pastaSessao(raiz, "velho-fechado")), false);
    assert.ok(fs.existsSync(pastaSessao(raiz, "velho-ativo")), "sessão com agente ativo nunca sai");
    assert.ok(fs.existsSync(pastaSessao(raiz, "recente")));
    assert.equal(lerIndice("indice-velho"), null);
    assert.deepEqual(Object.keys(lerIndice("indice-orfa").rascunho.agentes), ["A2"]);
    assert.match(fs.readFileSync(arquivoLogPoda(), "utf8"), /apagar .*velho-fechado/);
    assert.match(q(raiz, null, "limpar").saida, /nada a apagar/);
  });

  test("SessionStart de startup poda uma vez por dia; nunca escreve na sessão", () => {
    q(raiz, "velho-2", "agente", "--tarefa", "t", "--item", "i");
    q(raiz, "velho-2", "--eu", "A1", "fim", "concluido", "--nota", "ok");
    envelhecer("velho-2", 30);
    assert.equal(evento("nova", "SessionStart", { source: "startup" }), null);
    assert.equal(fs.existsSync(pastaSessao(raiz, "velho-2")), false);
    q(raiz, "velho-3", "agente", "--tarefa", "t", "--item", "i");
    q(raiz, "velho-3", "--eu", "A1", "fim", "concluido", "--nota", "ok");
    envelhecer("velho-3", 30);
    evento("nova", "SessionStart", { source: "startup" });
    assert.ok(fs.existsSync(pastaSessao(raiz, "velho-3")), "a 2ª poda do dia não roda");
    assert.equal(podar({ raiz, dias: 14, dryRun: true }).length, 1);
  });
});
