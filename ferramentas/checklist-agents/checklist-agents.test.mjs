// Testes do CLI. Rode: node --test
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { q, pastaTemp, apagar, CLI } from "./testes/apoio.mjs";
import { resumo, lerChecklist } from "./lib/nucleo.mjs";

let raiz;
before(() => {
  raiz = pastaTemp();
});
after(() => apagar(raiz));

const S = "sessao-teste";

describe("criar", () => {
  test("cria o checklist, o .gitignore e é idempotente", () => {
    const r1 = q(raiz, S, "criar");
    assert.equal(r1.codigo, 0, r1.erro);
    assert.match(r1.saida, /checklist criado/);
    assert.equal(fs.readFileSync(path.join(raiz, ".claude", "checklist-agents", ".gitignore"), "utf8"), "*\n");
    for (const f of ["checklist.json", "checklist.md", "eventos.jsonl"]) assert.ok(fs.existsSync(path.join(raiz, ".claude", "checklist-agents", S, f)), f);
    const r2 = q(raiz, S, "criar");
    assert.equal(r2.codigo, 0);
    assert.match(r2.saida, /já existe/);
  });
});

describe("agente", () => {
  test("registra com rótulo automático e itens", () => {
    const r = q(raiz, S, "agente", "--tarefa", "Criar endpoint de login", "--item", "Ler a spec", "--item", "Escrever testes", "--item", "Implementar");
    assert.equal(r.codigo, 0, r.erro);
    assert.equal(r.saida.trim(), "A1 registrado · 3 itens · Criar endpoint de login");
    const r2 = q(raiz, S, "agente", "--tarefa", "Revisar docs");
    assert.match(r2.saida, /^A2 registrado · 0 itens/);
  });

  test("recusa tarefa e item acima do limite com erro claro", () => {
    const r = q(raiz, S, "agente", "--tarefa", "x".repeat(101));
    assert.equal(r.codigo, 2);
    assert.match(r.erro, /tarefa com 101 caracteres; o limite é 100/);
    const r2 = q(raiz, S, "agente", "--tarefa", "ok", "--item", "y".repeat(81));
    assert.equal(r2.codigo, 2);
    assert.match(r2.erro, /item 1 com 81 caracteres; o limite é 80/);
    // Exatamente no limite passa. Acentos contam como um caractere.
    const r3 = q(raiz, S, "agente", "A9", "--tarefa", "ç".repeat(100), "--item", "é".repeat(80));
    assert.equal(r3.codigo, 0, r3.erro);
  });

  test("subagente completa o registro reservado sem itens; agente com itens recusa", () => {
    const r = q(raiz, S, "--eu", "A2", "agente", "--item", "Ler README", "--item", "Corrigir links");
    assert.equal(r.codigo, 0, r.erro);
    assert.match(r.saida, /A2 registrado · 2 itens · Revisar docs/);
    const r2 = q(raiz, S, "--eu", "A1", "agente", "--item", "outro");
    assert.equal(r2.codigo, 3);
    assert.match(r2.erro, /A1 já tem itens/);
  });
});

describe("item", () => {
  test("inicio, feito com nota, bloqueado e aberto", () => {
    assert.equal(q(raiz, S, "--eu", "A1", "item", "inicio", "1").codigo, 0);
    const semNota = q(raiz, S, "--eu", "A1", "item", "feito", "1");
    assert.equal(semNota.codigo, 2);
    assert.match(semNota.erro, /falta --nota/);
    const r = q(raiz, S, "--eu", "A1", "item", "feito", "1", "--nota", "Spec lida");
    assert.equal(r.codigo, 0);
    assert.match(r.saida, /^ok · A1 · item 1 feito · 1\/3/);
    assert.equal(q(raiz, S, "--eu", "A1", "item", "bloqueado", "2", "--nota", "falta acesso").codigo, 0);
    assert.match(q(raiz, S, "ver").saida, /A1 · Criar endpoint de login · 1\/3 · BLOQUEADO: Escrever testes \(falta acesso\)/);
    assert.equal(q(raiz, S, "--eu", "A1", "item", "aberto", "2").codigo, 0);
    assert.equal(q(raiz, S, "--eu", "A1", "item", "inicio", "2").codigo, 0);
  });

  test("add e rm do subagente exigem motivo e registram quem mudou", () => {
    const sem = q(raiz, S, "--eu", "A1", "item", "add", "Revisar código");
    assert.equal(sem.codigo, 2);
    assert.match(sem.erro, /falta --motivo/);
    assert.equal(q(raiz, S, "--eu", "A1", "item", "rm", "3").codigo, 2);
    assert.equal(q(raiz, S, "--eu", "A1", "item", "add", "Revisar código", "--motivo", "pedido no review").codigo, 0);
    assert.equal(q(raiz, S, "--eu", "A1", "item", "rm", "3", "--motivo", "já existia").codigo, 0);
    // O orquestrador pode mudar sem motivo.
    assert.equal(q(raiz, S, "--agente", "A1", "item", "add", "Atualizar changelog").codigo, 0);
    const d = q(raiz, S, "ver", "--agente", "A1").saida;
    assert.match(d, /3 \[-\] Implementar — removido por A1: já existia/);
    assert.match(d, /4 \[ \] Revisar código \(incluído por A1: pedido no review\)/);
    assert.match(d, /5 \[ \] Atualizar changelog\n/);
    const qd = lerChecklist(raiz, S);
    assert.equal(qd.agentes.A1.itens[4].por, "orq");
    const ev = fs.readFileSync(path.join(raiz, ".claude", "checklist-agents", S, "eventos.jsonl"), "utf8");
    assert.match(ev, /"por":"A1","acao":"item-rm","agente":"A1","item":3,"motivo":"já existia"/);
  });

  test("item inexistente, removido ou ação inválida", () => {
    assert.equal(q(raiz, S, "--eu", "A1", "item", "feito", "99", "--nota", "x").codigo, 3);
    assert.equal(q(raiz, S, "--eu", "A1", "item", "inicio", "3").codigo, 3);
    assert.equal(q(raiz, S, "--eu", "A1", "item", "pular", "1").codigo, 2);
    assert.equal(q(raiz, S, "item", "inicio", "1").codigo, 2); // sem agente
    assert.equal(q(raiz, S, "--eu", "A1", "--agente", "A2", "item", "inicio", "1").codigo, 2);
  });
});

describe("recado", () => {
  test("é entregue uma vez, na saída de qualquer comando do subagente", () => {
    assert.match(q(raiz, S, "recado", "A1", "Use bcrypt, não md5").saida, /recado deixado para A1/);
    assert.match(q(raiz, S, "ver").saida, /1 recado não lido/);
    const r = q(raiz, S, "--eu", "A1", "fase", "Fase 1 pronta");
    assert.match(r.saida, /RECADO de orq \(há poucos s\): Use bcrypt, não md5/);
    const r2 = q(raiz, S, "--eu", "A1", "item", "inicio", "4");
    assert.doesNotMatch(r2.saida, /RECADO/);
    // "ver" do subagente também entrega.
    q(raiz, S, "recado", "A1", "Segundo recado");
    assert.match(q(raiz, S, "--eu", "A1", "ver", "--agente", "A1").saida, /RECADO de orq .*Segundo recado/);
    assert.doesNotMatch(q(raiz, S, "--eu", "A1", "ver", "--agente", "A1").saida, /RECADO/);
  });

  test("é entregue mesmo quando o comando do subagente falha", () => {
    q(raiz, S, "recado", "A1", "Terceiro recado");
    const r = q(raiz, S, "--eu", "A1", "item", "feito", "99", "--nota", "x");
    assert.equal(r.codigo, 3);
    assert.match(r.saida, /Terceiro recado/);
  });

  test("o orquestrador não consome recados; 'todos' vai para os ativos; limite de tamanho", () => {
    q(raiz, S, "recado", "todos", "Pausa às 18h");
    q(raiz, S, "ver", "--agente", "A1");
    assert.match(q(raiz, S, "ver").saida, /A1 .* 1 recado não lido/);
    assert.match(q(raiz, S, "ver").saida, /A2 .* 1 recado não lido/);
    const longo = q(raiz, S, "recado", "A1", "r".repeat(161));
    assert.equal(longo.codigo, 2);
    assert.match(longo.erro, /o limite é 160/);
    assert.equal(q(raiz, S, "recado", "A77", "oi").codigo, 3);
  });
});

describe("ver e fim", () => {
  test("ver compacto: uma linha por agente no formato combinado", () => {
    const linhas = q(raiz, S, "ver").saida.trim().split("\n");
    assert.match(linhas[0], /^Checklist sessao-t · 3 ativos de 3$/);
    assert.match(linhas[1], /^A1 · Criar endpoint de login · 1\/4 · agora: Revisar código · há poucos s · 1 recado não lido$/);
    assert.match(linhas[2], /^A2 · Revisar docs · 0\/2 · próximo: Ler README · há poucos s · 1 recado não lido$/);
  });

  test("--json devolve JSON válido", () => {
    const j = JSON.parse(q(raiz, S, "ver", "--json").saida);
    assert.equal(j.sessao, S);
    assert.ok(j.agentes.A1);
  });

  test("fim exige status e nota; depois do fim o agente não muda mais", () => {
    assert.equal(q(raiz, S, "--eu", "A2", "fim", "pronto", "--nota", "x").codigo, 2);
    assert.equal(q(raiz, S, "--eu", "A2", "fim", "parcial").codigo, 2);
    const r = q(raiz, S, "--eu", "A2", "fim", "parcial", "--nota", "Links corrigidos; README pendente");
    assert.equal(r.codigo, 0);
    assert.match(r.saida, /ok · A2 · parcial · 0\/2 · 2 itens não concluídos/);
    assert.equal(q(raiz, S, "--eu", "A2", "item", "inicio", "1").codigo, 3);
    const v = q(raiz, S, "ver", "--ativos").saida;
    assert.match(v, /Encerrados: A2 parcial/);
    assert.doesNotMatch(v, /A2 · /);
  });

  test("checklist.md acompanha o JSON", () => {
    const md = fs.readFileSync(path.join(raiz, ".claude", "checklist-agents", S, "checklist.md"), "utf8");
    assert.match(md, /## A1 — Criar endpoint de login/);
    assert.match(md, /~~Implementar~~ \(removido por A1: já existia\)/);
  });
});

describe("sessão", () => {
  test("sessão inexistente dá código 3; sessão inválida dá código 2", () => {
    const r = q(raiz, "nao-existe", "ver");
    assert.equal(r.codigo, 3);
    assert.match(r.erro, /sessão sem checklist: nao-existe/);
    assert.equal(q(raiz, "nao-existe", "--eu", "A1", "item", "inicio", "1").codigo, 3);
    assert.equal(q(raiz, "../fora", "ver").codigo, 2);
  });

  test("sem --sessao e sem env: usa a sessão mais recente do projeto", () => {
    const salvo = { a: process.env.CLAUDE_CODE_SESSION_ID, b: process.env.CHECKLIST_AGENTS_SESSAO };
    delete process.env.CLAUDE_CODE_SESSION_ID;
    delete process.env.CHECKLIST_AGENTS_SESSAO;
    try {
      q(raiz, "outra", "criar");
      const r = q(raiz, null, "ver");
      assert.equal(r.codigo, 0, r.erro);
      assert.match(r.saida, /^Checklist outra/);
      // "criar" sem sessão não adivinha.
      assert.equal(q(raiz, null, "criar").codigo, 2);
      process.env.CLAUDE_CODE_SESSION_ID = S;
      assert.match(q(raiz, null, "ver").saida, /^Checklist sessao-t/);
    } finally {
      if (salvo.a === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
      else process.env.CLAUDE_CODE_SESSION_ID = salvo.a;
      if (salvo.b !== undefined) process.env.CHECKLIST_AGENTS_SESSAO = salvo.b;
    }
  });

  test("sessoes lista os checklists do projeto", () => {
    const r = q(raiz, null, "sessoes");
    assert.match(r.saida, /sessao-teste · 3 agentes · 2 ativos/);
    assert.match(r.saida, /outra · 0 agentes/);
  });
});

describe("processo real", () => {
  test("códigos de saída e saída curta pelo node", () => {
    const run = (...a) => spawnSync(process.execPath, [CLI, "--raiz", raiz, "--sessao", S, ...a], { encoding: "utf8" });
    const ok = run("ver");
    assert.equal(ok.status, 0);
    assert.match(ok.stdout, /^Checklist sessao-t/);
    assert.equal(run("comando-x").status, 2);
    assert.equal(run("--eu", "A1", "item", "feito", "1", "--nota", "z".repeat(81)).status, 2);
    assert.equal(spawnSync(process.execPath, [CLI], { encoding: "utf8" }).status, 2);
    assert.equal(spawnSync(process.execPath, [CLI, "ajuda"], { encoding: "utf8" }).status, 0);
  });
});

describe("tamanho do resumo", () => {
  test("3 agentes × 10 itens cabem em poucas centenas de caracteres", () => {
    const r2 = pastaTemp();
    try {
      for (let a = 1; a <= 3; a++) {
        const itens = [];
        for (let i = 1; i <= 10; i++) itens.push("--item", `Passo ${i} da tarefa ${a}: ${"texto médio ".repeat(4)}`.slice(0, 80));
        q(r2, "m", "agente", "--tarefa", `Tarefa ${a}: ${"descrição longa da feature ".repeat(4)}`.slice(0, 100), ...itens);
        for (let i = 1; i <= 3 * a; i++) {
          q(r2, "m", "--eu", `A${a}`, "item", "inicio", String(i));
          if (i < 3 * a) q(r2, "m", "--eu", `A${a}`, "item", "feito", String(i), "--nota", "feito sem problema");
        }
      }
      const txt = q(r2, "m", "ver").saida;
      console.log(`\n--- ver com 3 agentes × 10 itens (${[...txt].length} caracteres) ---\n${txt}`);
      assert.ok([...txt].length < 500, `resumo com ${[...txt].length} caracteres`);
      const curto = resumo(lerChecklist(r2, "m"), { soAtivos: true });
      assert.ok(curto.split("\n").length === 4);
    } finally {
      apagar(r2);
    }
  });
});
