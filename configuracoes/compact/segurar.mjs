#!/usr/bin/env node
// Segura o compact automático numa sessão que precisa de mais contexto literal.
//
// Uso (o atalho "segurar-compact" chama este script):
//   segurar-compact marcar [teto] [--motivo "<texto>"]   segura o compact desta sessão
//   segurar-compact soltar                               solta o compact desta sessão
//   segurar-compact ver                                  mostra as sessões seguradas
//   segurar-compact hook                                 modo hook PreCompact (lê o stdin)
//
// "marcar" e "soltar" leem a sessão em CLAUDE_CODE_SESSION_ID. O Claude Code põe
// essa variável no ambiente do Bash e do PowerShell.
//
// O hook PreCompact bloqueia o compact automático da sessão marcada até o teto.
// No teto, ele apaga a marca e deixa o compact rodar. O /compact manual nunca é
// bloqueado. Perto do limite real do modelo, o Claude Code compacta mesmo com o
// bloqueio, então a sessão não trava.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TETO_PADRAO = 500000;
// Marca sem uso há mais de 30 dias sai na limpeza. A sessão já acabou.
const VIDA_MARCA_MS = 30 * 24 * 60 * 60 * 1000;
// O hook lê só o fim do transcript. O último uso do modelo fica perto do fim.
const BYTES_FIM = 4 * 1024 * 1024;

const pasta = path.join(os.homedir(), ".claude-tools", "compact", "segurar");
const arquivoMarca = (sessao) => path.join(pasta, `${sessao}.json`);

function lerMarca(sessao) {
  try {
    return JSON.parse(fs.readFileSync(arquivoMarca(sessao), "utf8"));
  } catch {
    return null;
  }
}

function limparVelhas() {
  let nomes = [];
  try {
    nomes = fs.readdirSync(pasta);
  } catch {
    return;
  }
  const agora = Date.now();
  for (const nome of nomes) {
    const p = path.join(pasta, nome);
    try {
      if (agora - fs.statSync(p).mtimeMs > VIDA_MARCA_MS) fs.unlinkSync(p);
    } catch {
      /* outra sessão apagou */
    }
  }
}

// Tokens do contexto na última chamada ao modelo da conversa principal.
function tokensAtuais(transcript) {
  let fd;
  try {
    fd = fs.openSync(transcript, "r");
    const tamanho = fs.fstatSync(fd).size;
    const inicio = Math.max(0, tamanho - BYTES_FIM);
    const buf = Buffer.alloc(tamanho - inicio);
    fs.readSync(fd, buf, 0, buf.length, inicio);
    const linhas = buf.toString("utf8").split("\n");
    for (let i = linhas.length - 1; i >= 0; i--) {
      if (!linhas[i].includes('"usage"')) continue;
      let j;
      try {
        j = JSON.parse(linhas[i]);
      } catch {
        continue;
      }
      const u = j?.message?.usage;
      if (j.type !== "assistant" || j.isSidechain || !u) continue;
      return (
        (u.input_tokens ?? 0) +
        (u.cache_creation_input_tokens ?? 0) +
        (u.cache_read_input_tokens ?? 0) +
        (u.output_tokens ?? 0)
      );
    }
  } catch {
    /* sem transcript: o hook deixa o compact rodar */
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  return null;
}

function sessaoDoAmbiente() {
  const s = process.env.CLAUDE_CODE_SESSION_ID;
  if (!s) {
    console.error("Erro: CLAUDE_CODE_SESSION_ID não existe. Rode o comando dentro de uma sessão do Claude Code.");
    process.exit(1);
  }
  return s;
}

const mil = (n) => `${Math.round(n / 1000)}k`;

function marcar(args) {
  const sessao = sessaoDoAmbiente();
  const iMotivo = args.indexOf("--motivo");
  const motivo = iMotivo >= 0 ? String(args[iMotivo + 1] ?? "") : "";
  const numero = args.find((a, i) => /^\d+$/.test(a) && (iMotivo < 0 || i !== iMotivo + 1));
  const teto = numero ? Number(numero) : TETO_PADRAO;
  if (teto < 100000) {
    console.error("Erro: o teto precisa ser 100000 ou mais.");
    process.exit(1);
  }
  fs.mkdirSync(pasta, { recursive: true });
  fs.writeFileSync(arquivoMarca(sessao), JSON.stringify({ teto, motivo, criado: new Date().toISOString() }, null, 2));
  limparVelhas();
  console.log(`Compact segurado até ${mil(teto)} nesta sessão. Para soltar: segurar-compact soltar`);
}

function soltar() {
  const sessao = sessaoDoAmbiente();
  try {
    fs.unlinkSync(arquivoMarca(sessao));
    console.log("Compact solto nesta sessão. Ele volta a rodar no limite normal.");
  } catch {
    console.log("Esta sessão não estava segurada.");
  }
}

function ver() {
  limparVelhas();
  let nomes = [];
  try {
    nomes = fs.readdirSync(pasta).filter((n) => n.endsWith(".json"));
  } catch {
    /* pasta não existe */
  }
  const atual = process.env.CLAUDE_CODE_SESSION_ID;
  if (nomes.length === 0) return console.log("Nenhuma sessão segurada.");
  for (const nome of nomes) {
    const sessao = nome.slice(0, -5);
    const m = lerMarca(sessao) ?? {};
    const eu = sessao === atual ? " (esta sessão)" : "";
    console.log(`${sessao}${eu}: teto ${mil(m.teto ?? TETO_PADRAO)}, desde ${m.criado ?? "?"}. ${m.motivo ?? ""}`.trim());
  }
}

function hook() {
  let texto = "";
  process.stdin.on("data", (d) => (texto += d));
  process.stdin.on("end", () => {
    let entrada;
    try {
      entrada = JSON.parse(texto);
    } catch {
      process.exit(0);
    }
    // Sem saída: o Claude Code mostra só "completed successfully".
    if (entrada.trigger !== "auto" || !entrada.session_id) process.exit(0);
    const marca = lerMarca(entrada.session_id);
    if (!marca) process.exit(0);
    const teto = marca.teto ?? TETO_PADRAO;
    const tokens = tokensAtuais(entrada.transcript_path);
    if (tokens === null || tokens >= teto) {
      try {
        fs.unlinkSync(arquivoMarca(entrada.session_id));
      } catch {
        /* já saiu */
      }
      process.exit(0);
    }
    // Código 2 bloqueia o compact. O stderr vai só para o log do Claude Code.
    process.stderr.write(`segurado até ${mil(teto)} (agora ${mil(tokens)})`);
    process.exit(2);
  });
}

const [comando, ...resto] = process.argv.slice(2);
if (comando === "marcar") marcar(resto);
else if (comando === "soltar") soltar();
else if (comando === "ver") ver();
else if (comando === "hook") hook();
else {
  console.log("Uso: segurar-compact marcar [teto] [--motivo \"<texto>\"] | soltar | ver");
  process.exit(comando ? 1 : 0);
}
