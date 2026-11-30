// Testes dos hooks com as entradas reais capturadas do Claude Code 2.1.332 (hooks/fixtures).
// Regra central: nenhum hook devolve updatedInput (o auto mode recusa input mudado por hook).
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { pastaTemp, apagar, q, HOOK } from "./testes/apoio.mjs";
import { tratar, hashPrompt, promptDoTranscript } from "./hooks/checklist-agents-hook.mjs";
import { lerChecklist, lerIndice, arquivoIndice, MARCA_PROTOCOLO } from "./lib/nucleo.mjs";

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), "hooks", "fixtures");
let raiz;
let transcripts;
const SID = "47b39aca-62e8-434b-92d7-2b6f85562375";
const AGENT_ID = "a226d70fd9a2ffc7b";
const TOOL_USE_ID = "toolu_01TkeJQKq8JXY7PTCWvEsi4K";

// Carrega um fixture e troca os marcadores por pastas temporárias.
function fx(nome, extra = {}) {
  const txt = fs
    .readFileSync(path.join(FIX, `${nome}.json`), "utf8")
    .split("{RAIZ}")
    .join(JSON.stringify(raiz).slice(1, -1))
    .split("{TRANSCRIPTS}")
    .join(JSON.stringify(transcripts).slice(1, -1))
    .split("{SCRATCH}")
    .join(JSON.stringify(raiz).slice(1, -1));
  return { ...JSON.parse(txt), ...extra };
}

// Cria o meta.json que o Claude Code grava para cada subagente.
function gravarMeta(agentId, toolUseId) {
  const d = path.join(transcripts, SID, "subagents");
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `agent-${agentId}.meta.json`), JSON.stringify({ agentType: "general-purpose", toolUseId }));
}

function rodarHook(entrada) {
  const t0 = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [HOOK], { input: typeof entrada === "string" ? entrada : JSON.stringify(entrada), encoding: "utf8" });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { ...r, ms };
}

before(() => {
  raiz = pastaTemp("checklist-agents-hook-");
  transcripts = path.join(raiz, "_transcripts");
  fs.mkdirSync(path.join(raiz, ".git"), { recursive: true });
});
after(() => apagar(raiz));

describe("sem checklist", () => {
  test("UserPromptSubmit e SessionStart ficam em silêncio", () => {
    assert.equal(tratar(fx("user-prompt-submit")), null);
    assert.equal(tratar(fx("session-start-startup", { source: "resume" })), null);
    const r = rodarHook(fx("user-prompt-submit"));
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "");
    console.log(`\n--- UserPromptSubmit sem checklist: ${r.ms.toFixed(0)} ms (processo inteiro) ---`);
  });

  test("SubagentStart/Stop sem checklist não fazem nada", () => {
    assert.equal(tratar(fx("subagent-start")), null);
    assert.equal(tratar(fx("subagent-stop")), null);
  });

  test("PreToolUse de Bash (dentro do subagente) é ignorado", () => {
    assert.equal(tratar(fx("pre-tool-use-bash-no-subagente")), null);
  });
});

describe("PreToolUse na ferramenta Agent", () => {
  test("reserva A1 no rascunho do índice (sem pasta no projeto) e avisa o orquestrador sem mudar o input", () => {
    const e = fx("pre-tool-use-agent");
    const r = rodarHook(e);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    const hso = out.hookSpecificOutput;
    assert.equal(hso.hookEventName, "PreToolUse");
    assert.equal(hso.updatedInput, undefined, "o hook não pode mudar o input (auto mode recusa)");
    assert.equal(hso.permissionDecision, undefined, "o hook não deve aprovar a chamada sozinho");
    assert.match(hso.additionalContext, /este subagente é A1/);
    const qd = lerChecklist(raiz, SID);
    assert.equal(qd.agentes.A1.tool_use_id, TOOL_USE_ID);
    assert.equal(qd.agentes.A1.prompt_hash, hashPrompt(e.tool_input.prompt));
    assert.equal(qd.agentes.A1.tarefa, "Rodar echo no Bash");
    assert.equal(qd.agentes.A1.status, "pendente");
    // A pasta do projeto só nasce na 1ª escrita do CLI. Até lá, a reserva mora no índice global.
    assert.equal(fs.existsSync(path.join(raiz, ".claude", "checklist-agents")), false, "a reserva não cria pasta no projeto");
    const idx = lerIndice(SID);
    assert.equal(idx.raiz, raiz);
    assert.equal(idx.rascunho.agentes.A1.tool_use_id, TOOL_USE_ID);
    console.log(`\n--- PreToolUse(Agent) com escrita: ${r.ms.toFixed(0)} ms ---`);
  });

  test("usa o rótulo que o orquestrador registrou ([checklist-agents A2] no prompt)", () => {
    // A 1ª escrita do CLI cria o checklist do projeto a partir do rascunho (A1 vem junto).
    assert.equal(q(raiz, SID, "agente", "--tarefa", "Revisar docs", "--item", "Ler README").codigo, 0);
    assert.equal(fs.readFileSync(path.join(raiz, ".claude", "checklist-agents", ".gitignore"), "utf8"), "*\n");
    const proj = JSON.parse(fs.readFileSync(path.join(raiz, ".claude", "checklist-agents", SID, "checklist.json"), "utf8"));
    assert.deepEqual(Object.keys(proj.agentes), ["A1", "A2"]);
    assert.equal(proj.agentes.A1.tool_use_id, TOOL_USE_ID);
    assert.equal(lerIndice(SID).rascunho, null, "o rascunho sai do índice");
    const evs = fs.readFileSync(path.join(raiz, ".claude", "checklist-agents", SID, "eventos.jsonl"), "utf8");
    assert.match(evs, /"acao":"reservar","agente":"A1"[\s\S]*"acao":"materializar"/);
    const e = fx("pre-tool-use-agent", { tool_use_id: "toolu_X2" });
    e.tool_input = { ...e.tool_input, prompt: "[checklist-agents A2] Revise o README." };
    const out = tratar(e);
    assert.equal(out.hookSpecificOutput.updatedInput, undefined);
    assert.match(out.hookSpecificOutput.additionalContext, /este subagente é A2\./);
    assert.equal(lerChecklist(raiz, SID).agentes.A2.tool_use_id, "toolu_X2");
  });

  test("não reserva: protocolo já no prompt, [sem-checklist] e tipos ignorados", () => {
    const e = fx("pre-tool-use-agent");
    e.tool_input = { ...e.tool_input, prompt: `x\n${MARCA_PROTOCOLO}` };
    assert.equal(tratar(e), null);
    e.tool_input = { ...e.tool_input, prompt: "pesquisa rápida [sem-checklist]" };
    assert.equal(tratar(e), null);
    e.tool_input = { ...e.tool_input, prompt: "leia a página", subagent_type: "web-fetch" };
    assert.equal(tratar(e), null);
    assert.equal(Object.keys(lerChecklist(raiz, SID).agentes).length, 2);
  });

  test("nunca devolve updatedInput (marca em uso, chamada aninhada, sem marca)", () => {
    const S = "sessao-sem-updated";
    const variantes = [
      { prompt: "[checklist-agents A1] primeiro" },
      { prompt: "[checklist-agents A1] de novo: A1 já reservado e ligado" },
      { prompt: "sem marca" },
    ];
    for (const [i, v] of variantes.entries()) {
      const e = fx("pre-tool-use-agent", { session_id: S, tool_use_id: `tv${i}` });
      e.tool_input = { ...e.tool_input, ...v };
      if (i === 1) {
        const qd = lerChecklist(raiz, S);
        assert.ok(qd.agentes.A1);
        tratar({ ...fx("subagent-start"), session_id: S, agent_id: "ja-ligado" });
      }
      if (i === 2) e.agent_id = "ja-ligado"; // chamada Agent feita de dentro de um subagente
      const out = tratar(e);
      assert.ok(out, `variante ${i}`);
      assert.equal(out.hookSpecificOutput.updatedInput, undefined, `variante ${i}`);
      assert.deepEqual(Object.keys(out.hookSpecificOutput).sort(), ["additionalContext", "hookEventName"]);
    }
    const qd = lerChecklist(raiz, S);
    assert.match(JSON.stringify(Object.keys(qd.agentes)), /A1.*A2.*A3/);
    assert.equal(qd.agentes.A3.pai, "A1");
  });
});

describe("SubagentStart", () => {
  test("mapeia agent_id pelo meta.json e entrega o protocolo e os recados", () => {
    q(raiz, SID, "recado", "A1", "Use a porta 8080");
    gravarMeta(AGENT_ID, TOOL_USE_ID);
    const out = tratar(fx("subagent-start"));
    const ctx = out.hookSpecificOutput.additionalContext;
    assert.equal(out.hookSpecificOutput.hookEventName, "SubagentStart");
    assert.match(ctx, /^\[checklist-agents A1\] Protocolo do checklist\. Você é A1\./);
    assert.match(ctx, new RegExp(`--sessao ${SID} --raiz ".+" --eu A1`), "sem o atalho, o protocolo leva o caminho completo");
    assert.match(ctx, /1º: `agente --tarefa/);
    assert.match(ctx, /RECADO de orq .*Use a porta 8080/);
    const a = lerChecklist(raiz, SID).agentes.A1;
    assert.equal(a.agent_id, AGENT_ID);
    assert.equal(a.status, "ativo");
    // Recado entregue uma vez.
    assert.doesNotMatch(tratar(fx("subagent-start")).hookSpecificOutput.additionalContext, /RECADO/);
  });

  test("sem meta.json: usa a fila e entrega o protocolo do agente registrado", () => {
    const out = tratar(fx("subagent-start", { agent_id: "bbbb0000" }));
    const ctx = out.hookSpecificOutput.additionalContext;
    assert.match(ctx, /Você é A2\./);
    assert.match(ctx, /--eu A2/);
    assert.match(ctx, /seus itens já estão registrados/);
    assert.equal(lerChecklist(raiz, SID).agentes.A2.agent_id, "bbbb0000");
  });

  test("fila FIFO: no auto mode os 2 PreToolUse vêm antes dos 2 SubagentStart, na mesma ordem", () => {
    const S = "sessao-auto-mode";
    for (const tid of ["ta", "tb"]) {
      const e = fx("pre-tool-use-agent", { session_id: S, tool_use_id: tid });
      e.tool_input = { ...e.tool_input, prompt: `prompt ${tid}` };
      tratar(e);
    }
    const ca = tratar({ ...fx("subagent-start"), session_id: S, agent_id: "id-a" }).hookSpecificOutput.additionalContext;
    const cb = tratar({ ...fx("subagent-start"), session_id: S, agent_id: "id-b" }).hookSpecificOutput.additionalContext;
    assert.match(ca, /Você é A1\.[\s\S]*Rótulo provisório/);
    assert.match(cb, /Você é A2\./);
    assert.doesNotMatch(cb, /Rótulo provisório/);
    const qd = lerChecklist(raiz, S);
    assert.equal(qd.agentes.A1.agent_id, "id-a");
    assert.equal(qd.agentes.A2.agent_id, "id-b");
  });

  test("fila: reserva velha sem início (chamada recusada) não captura o subagente seguinte", () => {
    const S = "sessao-reserva-velha";
    for (const tid of ["t-recusada", "t-atual"]) {
      const e = fx("pre-tool-use-agent", { session_id: S, tool_use_id: tid });
      e.tool_input = { ...e.tool_input, prompt: `prompt ${tid}` };
      tratar(e);
    }
    // A reserva do A1 envelhece: a chamada foi recusada e o subagente nunca começou.
    const arq = arquivoIndice(S);
    const idx = JSON.parse(fs.readFileSync(arq, "utf8"));
    idx.rascunho.agentes.A1.reservado_em -= 5 * 60 * 1000;
    fs.writeFileSync(arq, JSON.stringify(idx));
    const out = tratar({ ...fx("subagent-start"), session_id: S, agent_id: "id-atual" });
    assert.match(out.hookSpecificOutput.additionalContext, /Você é A2\./);
    assert.equal(lerChecklist(raiz, S).agentes.A2.agent_id, "id-atual");
    assert.equal(lerChecklist(raiz, S).agentes.A1.agent_id, null);
  });
});


describe("SubagentStop", () => {
  test("bloqueia uma vez quem não fechou o checklist", () => {
    const out = tratar(fx("subagent-stop"));
    assert.equal(out.decision, "block");
    assert.match(out.reason, /você é A1 e ainda não fechou/);
    assert.match(out.reason, /--eu A1 fim concluido/);
    assert.match(out.reason, /repita sua resposta final/);
    assert.equal(lerChecklist(raiz, SID).agentes.A1.bloqueio_stop, true);
  });

  test("com stop_hook_active não bloqueia e marca 'encerrou sem atualizar'", () => {
    assert.equal(tratar(fx("subagent-stop-hook-ativo")), null);
    const a = lerChecklist(raiz, SID).agentes.A1;
    assert.equal(a.status, "sem-atualizar");
    assert.match(q(raiz, SID, "ver").saida, /A1 · Rodar echo no Bash · 0\/0 · encerrou sem atualizar/);
  });

  test("agente que fechou com 'fim' passa direto", () => {
    q(raiz, SID, "--eu", "A2", "fim", "concluido", "--nota", "README revisado");
    const out = tratar(fx("subagent-stop", { agent_id: "bbbb0000", agent_transcript_path: undefined }));
    assert.equal(out, null);
    assert.equal(lerChecklist(raiz, SID).agentes.A2.status, "concluido");
  });

  test("sem Bash: a resposta com CHECKLIST-AGENTS-SEM-BASH encerra sem bloquear", () => {
    const e = fx("pre-tool-use-agent", { tool_use_id: "toolu_X3" });
    e.tool_input = { ...e.tool_input, prompt: "revise", subagent_type: "egm:egm-style" };
    tratar(e);
    gravarMeta("cccc0000", "toolu_X3");
    tratar(fx("subagent-start", { agent_id: "cccc0000", agent_type: "egm:egm-style" }));
    const out = tratar(fx("subagent-stop", { agent_id: "cccc0000", agent_transcript_path: undefined, last_assistant_message: "Revisão feita. CHECKLIST-AGENTS-SEM-BASH" }));
    assert.equal(out, null);
    assert.equal(lerChecklist(raiz, SID).agentes.A3.status, "sem-bash");
  });

  test("agente sem rótulo no checklist (ex.: web-fetch) passa direto", () => {
    assert.equal(tratar(fx("subagent-stop", { agent_id: "dddd0000", agent_transcript_path: undefined })), null);
  });
});

describe("dois subagentes do mesmo tipo em paralelo: casamento do rótulo", () => {
  const S2 = "sessao-troca";
  const dir = () => path.join(transcripts, S2, "subagents");
  const inicio = (id) => tratar({ ...fx("subagent-start"), session_id: S2, transcript_path: path.join(transcripts, `${S2}.jsonl`), agent_id: id });
  // O Claude Code grava o prompt da chamada Agent na 1ª linha do transcript do subagente.
  const gravarTranscript = (id, prompt) => {
    fs.mkdirSync(dir(), { recursive: true });
    const tr = path.join(dir(), `agent-${id}.jsonl`);
    fs.writeFileSync(tr, JSON.stringify({ parentUuid: null, isSidechain: true, agentId: id, type: "user", message: { role: "user", content: prompt } }) + "\n");
    return tr;
  };
  const bash = (id, comando) =>
    tratar({
      ...fx("pre-tool-use-bash-no-subagente"),
      session_id: S2,
      transcript_path: path.join(transcripts, `${S2}.jsonl`),
      agent_id: id,
      tool_input: { command: comando },
    });
  const cli = (rot, resto) => `node "C:/x/checklist-agents.mjs" --sessao ${S2} --raiz "${raiz.replace(/\\/g, "/")}" --eu ${rot} ${resto}`;
  const P1 = "[checklist-agents A1] Primeiro: conte as linhas.";
  const P2 = "Segundo: rode echo.";

  test("a fila erra no início; o primeiro comando do CLI corrige pelo prompt do transcript", () => {
    // Com FIFO, a fila só erra se os SubagentStart vierem fora da ordem das chamadas.
    q(raiz, S2, "agente", "--tarefa", "Contar linhas", "--item", "Contar");
    q(raiz, S2, "recado", "A1", "Só para o primeiro");
    for (const [tid, prompt, desc] of [["t1", P1, "Primeiro"], ["t2", P2, "Segundo"]]) {
      const e = fx("pre-tool-use-agent", { session_id: S2, tool_use_id: tid });
      e.tool_input = { ...e.tool_input, prompt, description: desc };
      assert.equal(tratar(e).hookSpecificOutput.updatedInput, undefined);
    }
    // Caso ruim: o id-2 (prompt do A2) começa primeiro, com as duas reservas abertas. A fila dá A1.
    const s2 = inicio("id-2").hookSpecificOutput.additionalContext;
    assert.match(s2, /Você é A1\./);
    assert.doesNotMatch(s2, /RECADO/, "fila ambígua não pode entregar recado");
    assert.match(s2, /Rótulo provisório/);
    gravarTranscript("id-2", P2);
    // O id-2 roda o 1º comando com o rótulo que recebeu: o hook recusa e diz o certo.
    const neg = bash("id-2", cli("A1", "ver --agente A1"));
    assert.equal(neg.hookSpecificOutput.permissionDecision, "deny");
    assert.equal(neg.hookSpecificOutput.updatedInput, undefined);
    assert.match(neg.hookSpecificOutput.permissionDecisionReason, /você é A2, não A1.*--eu A2/);
    assert.match(neg.hookSpecificOutput.permissionDecisionReason, /ainda não tem itens: rode .*--eu A2 agente --tarefa/);
    let qd = lerChecklist(raiz, S2);
    assert.equal(qd.agentes.A2.agent_id, "id-2");
    assert.equal(qd.agentes.A1.agent_id, null, "a troca devolve o A1 à fila");
    assert.equal(qd.agentes.A1.recados[0].lido_em, null, "o recado do A1 continua guardado");
    // Com o rótulo certo, passa.
    assert.equal(bash("id-2", cli("A2", 'agente --tarefa "Rodar echo" --item "echo"')), null);
    // O id-1 começa depois: só o A1 está livre. A fila não é ambígua e entrega o recado.
    const s1 = inicio("id-1").hookSpecificOutput.additionalContext;
    assert.match(s1, /Você é A1\./);
    assert.match(s1, /seus itens já estão registrados/);
    assert.match(s1, /RECADO de orq .*Só para o primeiro/);
    assert.doesNotMatch(s1, /Rótulo provisório/);
    gravarTranscript("id-1", P1);
    assert.equal(bash("id-1", cli("A1", "ver --agente A1")), null);
    qd = lerChecklist(raiz, S2);
    assert.equal(qd.agentes.A1.agent_id, "id-1");
    assert.equal(qd.agentes.A2.agent_id, "id-2");
    assert.ok(qd.agentes.A1.verificado && qd.agentes.A2.verificado);
    const evs = fs.readFileSync(path.join(raiz, ".claude", "checklist-agents", S2, "eventos.jsonl"), "utf8");
    assert.match(evs, /"acao":"verificar","agente":"A2","agent_id":"id-2","via":"prompt","usado":"A1","corrigido":true/);
  });

  test("comandos que não são do checklist, do orquestrador ou já conferidos passam direto", () => {
    assert.equal(bash("id-1", "ls -la"), null);
    assert.equal(bash("id-1", cli("A1", "item inicio 1")), null);
    const sem = fx("pre-tool-use-bash-no-subagente", { session_id: S2, tool_input: { command: cli("A2", "ver") } });
    delete sem.agent_id;
    assert.equal(tratar(sem), null);
  });

  test("SubagentStop confirma o rótulo pelo prompt do transcript e corrige a troca", () => {
    // Estraga o mapa de propósito: troca os dois ids.
    const arq = path.join(raiz, ".claude", "checklist-agents", S2, "checklist.json");
    const qd = JSON.parse(fs.readFileSync(arq, "utf8"));
    qd.agentes.A1.agent_id = "id-2";
    qd.agentes.A2.agent_id = "id-1";
    fs.writeFileSync(arq, JSON.stringify(qd));
    const tr = path.join(dir(), "agent-id-2.jsonl");
    const out = tratar({ ...fx("subagent-stop"), session_id: S2, agent_id: "id-2", agent_transcript_path: tr });
    assert.match(out.reason, /você é A2/);
    const depois = lerChecklist(raiz, S2);
    assert.equal(depois.agentes.A2.agent_id, "id-2");
    assert.equal(depois.agentes.A1.agent_id, "id-1");
    assert.match(fs.readFileSync(path.join(raiz, ".claude", "checklist-agents", S2, "eventos.jsonl"), "utf8"), /"acao":"corrigir-mapa","agente":"A2","agent_id":"id-2","via":"prompt"/);
  });

  test("SubagentHandback sem 'fim': recusa uma vez; na 2ª passa e o Stop marca 'encerrou sem atualizar'", () => {
    const entrega = (id, msg = "Relatório: 3 linhas.") =>
      tratar({ ...fx("pre-tool-use-bash-no-subagente"), session_id: S2, agent_id: id, tool_name: "SubagentHandback", tool_input: { message: msg } });
    const neg = entrega("id-1");
    assert.equal(neg.hookSpecificOutput.permissionDecision, "deny");
    assert.equal(neg.hookSpecificOutput.updatedInput, undefined);
    assert.match(neg.hookSpecificOutput.permissionDecisionReason, /você é A1 e ainda não fechou/);
    assert.match(neg.hookSpecificOutput.permissionDecisionReason, /--eu A1 fim concluido/);
    assert.match(neg.hookSpecificOutput.permissionDecisionReason, /chame SubagentHandback de novo/);
    assert.equal(entrega("id-1"), null, "a segunda entrega passa");
    assert.equal(tratar({ ...fx("subagent-stop"), session_id: S2, agent_id: "id-1", agent_transcript_path: path.join(dir(), "agent-id-1.jsonl") }), null);
    assert.equal(lerChecklist(raiz, S2).agentes.A1.status, "sem-atualizar");
    // Quem fechou com "fim" ou respondeu CHECKLIST-AGENTS-SEM-BASH entrega direto.
    assert.equal(entrega("id-1"), null);
    q(raiz, S2, "agente", "--tarefa", "Outro", "--item", "x");
    const e = fx("pre-tool-use-agent", { session_id: S2, tool_use_id: "t3" });
    e.tool_input = { ...e.tool_input, prompt: "[checklist-agents A3] terceiro" };
    tratar(e);
    inicio("id-3");
    assert.equal(entrega("id-3", "Sem Bash aqui. CHECKLIST-AGENTS-SEM-BASH"), null);
  });

  test("prompt do transcript em blocos de texto também serve", () => {
    const tr = path.join(dir(), "agent-blocos.jsonl");
    fs.writeFileSync(
      tr,
      [
        JSON.stringify({ attachment: { type: "deferred_tools_delta" } }),
        JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: P2.replace(/\n/g, "\r\n") + "\n" }] } }),
      ].join("\n") + "\n",
    );
    assert.equal(hashPrompt(promptDoTranscript({ agent_transcript_path: tr })), hashPrompt(P2));
  });
});

describe("contexto da sessão", () => {
  test("UserPromptSubmit injeta o resumo só com agentes ativos", () => {
    assert.equal(tratar(fx("user-prompt-submit")), null); // todos encerrados
    q(raiz, SID, "agente", "--tarefa", "Escrever testes", "--item", "Casos felizes");
    const out = tratar(fx("user-prompt-submit"));
    const ctx = out.hookSpecificOutput.additionalContext;
    assert.equal(out.hookSpecificOutput.hookEventName, "UserPromptSubmit");
    assert.match(ctx, /^Checklist de subagentes desta sessão/);
    assert.match(ctx, /A4 · Escrever testes · 0\/1 · aguardando início/);
    assert.match(ctx, /Encerrados: A1 encerrou sem atualizar, A2 concluído, A3 sem Bash/);
    console.log(`\n--- contexto injetado (${ctx.length} caracteres) ---\n${ctx}`);
  });

  test("UserPromptSubmit não repete o resumo se o checklist não mudou", () => {
    assert.equal(tratar(fx("user-prompt-submit")), null);
    q(raiz, SID, "--eu", "A4", "item", "inicio", "1");
    assert.match(tratar(fx("user-prompt-submit")).hookSpecificOutput.additionalContext, /A4 · Escrever testes · 0\/1 · agora: Casos felizes/);
    assert.equal(tratar(fx("user-prompt-submit")), null);
  });

  test("SessionStart injeta em resume e compact; não em startup", () => {
    assert.equal(tratar(fx("session-start-startup")), null);
    assert.equal(tratar(fx("session-start-startup", { source: "resume" })).hookSpecificOutput.hookEventName, "SessionStart");
    assert.ok(tratar(fx("session-start-startup", { source: "compact" })));
  });
});

describe("robustez", () => {
  test("entrada quebrada, vazia ou estranha: sai com 0 e sem saída", () => {
    for (const entrada of ["{nao é json", "", JSON.stringify({ hook_event_name: "PreToolUse" }), JSON.stringify({ hook_event_name: "Outro", session_id: "x" })]) {
      const r = rodarHook(entrada);
      assert.equal(r.status, 0);
      assert.equal(r.stdout, "");
    }
    // session_id com caminho é recusado.
    assert.equal(tratar(fx("user-prompt-submit", { session_id: "../../x" })), null);
  });

  test("checklist.json corrompido: o hook não quebra e grava o erro no log", () => {
    const arq = path.join(raiz, ".claude", "checklist-agents", SID, "checklist.json");
    const bom = fs.readFileSync(arq, "utf8");
    fs.writeFileSync(arq, "{corrompido");
    try {
      const r = rodarHook(fx("user-prompt-submit"));
      assert.equal(r.status, 0);
      assert.equal(r.stdout, "");
      assert.match(fs.readFileSync(path.join(raiz, ".claude", "checklist-agents", "hook-erros.log"), "utf8"), /UserPromptSubmit/);
    } finally {
      fs.writeFileSync(arq, bom);
    }
  });

  test("CHECKLIST_AGENTS_DESLIGADO=1 desliga todos os hooks", () => {
    process.env.CHECKLIST_AGENTS_DESLIGADO = "1";
    try {
      assert.equal(tratar(fx("user-prompt-submit")), null);
    } finally {
      delete process.env.CHECKLIST_AGENTS_DESLIGADO;
    }
  });

  test("tempo do hook: custo acima do node vazio fica abaixo de 250 ms", () => {
    // O node vazio leva de 50 ms a mais de 600 ms conforme a carga da máquina (antivírus, outras sessões).
    // Um limite absoluto mede a máquina, não o hook. Por isso o teste mede o custo ACIMA do node vazio:
    // mediana de 7 pares intercalados (hook, node vazio), depois de 2 aquecimentos.
    const vazio = () => {
      const t0 = process.hrtime.bigint();
      spawnSync(process.execPath, ["-e", "0"]);
      return Number(process.hrtime.bigint() - t0) / 1e6;
    };
    const mediana = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
    for (let i = 0; i < 2; i++) {
      rodarHook(fx("user-prompt-submit"));
      vazio();
    }
    const hooks = [];
    const vazios = [];
    for (let i = 0; i < 7; i++) {
      hooks.push(rodarHook(fx("user-prompt-submit")).ms);
      vazios.push(vazio());
    }
    const custo = mediana(hooks) - mediana(vazios);
    console.log(`
--- UserPromptSubmit com checklist ativo: hook ${mediana(hooks).toFixed(0)} ms, node vazio ${mediana(vazios).toFixed(0)} ms, custo ${custo.toFixed(0)} ms ---`);
    assert.ok(custo < 250, `custo do hook ${custo.toFixed(0)} ms acima do node vazio`);
  });
});
