// Hook PreCompact: imprime as instruções do resumo.
// O Claude Code usa o stdout deste hook (exit 0) como instrução do compact.
// Vale para o compact manual, o automático e o compact por inatividade.
// Para mudar o que o resumo guarda, edite instrucoes.md nesta pasta.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const pasta = dirname(fileURLToPath(import.meta.url));

try {
  // O limite do Claude Code é 10.000 caracteres por hook.
  const texto = readFileSync(join(pasta, "instrucoes.md"), "utf8").slice(0, 9500);
  process.stdout.write(texto);
} catch {
  // Sem o arquivo, o compact segue com as instruções padrão. Nunca bloqueie o compact.
}
process.exit(0);
