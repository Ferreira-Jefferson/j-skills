// Testes de concorrência: vários processos escrevem no mesmo checklist ao mesmo tempo.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { pastaTemp, apagar, q } from "./testes/apoio.mjs";
import { transacao, travar, pastaSessao, SAIDA } from "./lib/nucleo.mjs";

const TRAB = path.join(path.dirname(fileURLToPath(import.meta.url)), "testes", "trabalhador.mjs");
const pastas = [];
after(() => pastas.forEach(apagar));

function rodarProcesso(args) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [TRAB, ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (codigo) => resolve({ codigo, err }));
  });
}

test("16 processos em paralelo: nenhuma escrita perdida e JSON sempre válido", async () => {
  const raiz = pastaTemp();
  pastas.push(raiz);
  const S = "carga";
  q(raiz, S, "criar");
  const arq = path.join(pastaSessao(raiz, S), "checklist.json");
  const N_PROC = 16;
  const N_ITENS = 10;

  // Leitor que relê o JSON sem trava durante toda a carga.
  let leituras = 0;
  let invalidas = 0;
  let parar = false;
  const leitor = (async () => {
    while (!parar) {
      try {
        JSON.parse(fs.readFileSync(arq, "utf8"));
        leituras++;
      } catch (e) {
        // No Windows, o rename pode negar a abertura por um instante (EPERM/EBUSY).
        // Isso não é JSON inválido. Conteúdo parcial seria SyntaxError.
        if (e instanceof SyntaxError) invalidas++;
      }
      await new Promise((r) => setTimeout(r, 2));
    }
  })();

  const t0 = Date.now();
  const res = await Promise.all(Array.from({ length: N_PROC }, (_, i) => rodarProcesso([raiz, S, `A${i + 1}`, String(N_ITENS)])));
  const ms = Date.now() - t0;
  parar = true;
  await leitor;

  for (const r of res) assert.equal(r.codigo, 0, r.err);
  const qd = JSON.parse(fs.readFileSync(arq, "utf8"));
  assert.equal(Object.keys(qd.agentes).length, N_PROC);
  for (let i = 1; i <= N_PROC; i++) {
    const a = qd.agentes[`A${i}`];
    assert.equal(a.itens.length, N_ITENS, `A${i}`);
    assert.ok(a.itens.every((it) => it.status === "feito"), `A${i} com item não feito`);
    assert.equal(a.recados.length, 1, `A${i} sem o recado do vizinho`);
  }
  const eventos = fs.readFileSync(path.join(pastaSessao(raiz, S), "eventos.jsonl"), "utf8").trim().split("\n");
  // 1 criar + por processo: 1 agente + 2 por item + 1 recado
  assert.equal(eventos.length, 1 + N_PROC * (1 + 2 * N_ITENS + 1));
  eventos.forEach((l) => JSON.parse(l));
  assert.equal(invalidas, 0);
  assert.ok(!fs.existsSync(path.join(pastaSessao(raiz, S), ".trava")), "trava ficou para trás");
  const sobras = fs.readdirSync(pastaSessao(raiz, S)).filter((f) => f.includes(".tmp-"));
  assert.deepEqual(sobras, []);
  console.log(`\n--- ${N_PROC} processos × ${2 * N_ITENS + 2} escritas = ${N_PROC * (2 * N_ITENS + 2)} escritas em ${ms} ms; ${leituras} leituras sem trava, ${invalidas} inválidas ---`);
});

test("trava velha é recuperada; trava nova ocupada dá código 4", () => {
  const raiz = pastaTemp();
  pastas.push(raiz);
  const S = "trava";
  q(raiz, S, "criar");
  const dir = pastaSessao(raiz, S);
  const trava = path.join(dir, ".trava");

  // Trava de um processo morto há 60 s.
  fs.mkdirSync(trava);
  fs.writeFileSync(path.join(trava, "dono.json"), JSON.stringify({ pid: 999999, token: "morto", em: Date.now() - 60000 }));
  const t0 = Date.now();
  const r = q(raiz, S, "agente", "--tarefa", "Depois da trava velha");
  assert.equal(r.codigo, 0, r.erro);
  assert.ok(Date.now() - t0 < 1000, "demorou para quebrar a trava velha");
  assert.ok(!fs.existsSync(trava));
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith(".trava")), []);

  // Trava nova (viva): a transação espera e desiste com código 4.
  const soltar = travar(dir);
  try {
    assert.throws(
      () => transacao(raiz, S, () => ({ __gravar: true }), { esperaMs: 150 }),
      (e) => e.codigo === SAIDA.trava && /trava ocupada/.test(e.message),
    );
  } finally {
    soltar();
  }
  assert.equal(q(raiz, S, "ver").codigo, 0);
});
