// Apoio dos testes: pasta temporária e chamada do CLI dentro do mesmo processo.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rodar } from "../quadro.mjs";

export const PASTA_QUADRO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CLI = path.join(PASTA_QUADRO, "quadro.mjs");
export const HOOK = path.join(PASTA_QUADRO, "hooks", "quadro-hook.mjs");

// QUADRO_TESTE_TMP escolhe onde criar as pastas temporárias (padrão: tmp do sistema).
export function pastaTemp(prefixo = "quadro-teste-") {
  const base = process.env.QUADRO_TESTE_TMP || os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  return fs.mkdtempSync(path.join(base, prefixo));
}

// Os testes nunca tocam o índice global nem o atalho reais: cada processo de teste
// usa pastas próprias (os processos filhos herdam o env).
if (!process.env.QUADRO_TESTE_REAL) {
  process.env.QUADRO_INDICE = path.join(pastaTemp("quadro-indice-"), "sessoes");
  process.env.QUADRO_BIN = pastaTemp("quadro-bin-");
}

export function apagar(p) {
  try {
    fs.rmSync(p, { recursive: true, force: true });
  } catch {
    /* ignora */
  }
}

// Roda o CLI no mesmo processo. Devolve { codigo, saida, erro }.
export function q(raiz, sessao, ...args) {
  let saida = "";
  let erro = "";
  const base = ["--raiz", raiz];
  if (sessao) base.push("--sessao", sessao);
  const codigo = rodar([...base, ...args], { escrever: (t) => (saida += t), erro: (t) => (erro += t) });
  return { codigo, saida, erro };
}
