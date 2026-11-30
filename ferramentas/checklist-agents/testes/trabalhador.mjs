// Processo de carga do teste de concorrência.
// Uso: node trabalhador.mjs <raiz> <sessao> <rotulo> <n>
// Registra o agente, inclui n itens, conclui cada um e deixa um recado para o vizinho.
import { rodar } from "../checklist-agents.mjs";

const [raiz, sessao, rotulo, nTxt] = process.argv.slice(2);
const n = Number(nTxt);
const base = ["--raiz", raiz, "--sessao", sessao, "--eu", rotulo];
let falhas = 0;
const calar = { escrever: () => {}, erro: (t) => process.stderr.write(`${rotulo}: ${t}`) };
const run = (...a) => {
  const c = rodar([...base, ...a], calar);
  if (c !== 0) falhas++;
};

run("agente", "--tarefa", `Carga ${rotulo}`);
for (let i = 1; i <= n; i++) {
  run("item", "add", `Item ${i} de ${rotulo}`, "--motivo", "carga");
  run("item", "feito", String(i), "--nota", `feito ${i}`);
}
const viz = `A${(Number(rotulo.slice(1)) % 16) + 1}`;
// O vizinho pode ainda não existir: tenta de novo por até 10 s.
const fim = Date.now() + 10000;
let ultimoErro = "";
const quieto = { escrever: () => {}, erro: (t) => (ultimoErro = t) };
while (rodar(["--raiz", raiz, "--sessao", sessao, "recado", viz, `oi de ${rotulo}`], quieto) !== 0) {
  if (Date.now() > fim) {
    falhas++;
    process.stderr.write(`${rotulo}: recado para ${viz} falhou por 10 s: ${ultimoErro}
`);
    break;
  }
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
}
process.exitCode = falhas ? 1 : 0;
