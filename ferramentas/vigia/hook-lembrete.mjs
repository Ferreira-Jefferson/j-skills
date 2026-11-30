// Hook PostToolUse do Claude Code: lembra de ligar o vigia.
// Ele dispara quando um comando do Bash ou do PowerShell roda em segundo
// plano (run_in_background, nohup, Start-Process). Nesse caso, ele devolve
// um lembrete curto como contexto extra. Em qualquer outro caso, fica quieto.
// O hook nunca bloqueia: todo erro termina em silêncio, com código 0.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Comandos que rodam para sempre e não precisam do vigia.
const SERVIDOR = /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(dev|start|serve|watch|preview)\b|\bvite\b|--watch\b|\bnodemon\b/i;

function lembrete(vigia) {
  return [
    "Vigia: se este processo pode passar de ~5 min, inicie o vigia agora, com run_in_background:",
    `bash "${vigia}" --ciclo <MIN> --so-avisar <nome> <pid_windows> <log> <pasta_saida> [filtro]`,
    "Escolha --ciclo (inteiro >= 1) pela duração: 1 para poucos minutos, 5 para dezenas, 10+ para horas.",
    "O PID é o do processo de mais alto nível no Windows (cat /proc/$!/winpid ou tasklist).",
    "Não use o vigia para dev server ou watcher. Ajuda: vigia.sh --help.",
  ].join(" ");
}

try {
  const dados = JSON.parse(readFileSync(0, "utf8") || "{}");
  const ferramenta = dados.tool_name;
  const entrada = dados.tool_input || {};
  const comando = String(entrada.command || "");
  const segundoPlano =
    entrada.run_in_background === true || /\bnohup\b|\bStart-Process\b/i.test(comando);
  const ehShell = ferramenta === "Bash" || ferramenta === "PowerShell";
  // O próprio vigia e os servidores de desenvolvimento não pedem lembrete.
  const ignorar = /vigia\.sh|lancar\.ps1/i.test(comando) || SERVIDOR.test(comando);
  if (ehShell && segundoPlano && !ignorar) {
    const aqui = dirname(fileURLToPath(import.meta.url));
    const vigia = join(aqui, "vigia.sh").replace(/\\/g, "/");
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: lembrete(vigia) },
      }),
    );
  }
} catch {
  // Entrada inválida: não faz nada.
}
process.exit(0);
