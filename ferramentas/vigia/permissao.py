"""Juiz de permissão do vigia: um servidor MCP mínimo (stdio, JSON-RPC).

O `claude -p` do vigia chama a ferramenta `aprovar` quando um pedido não está
na lista liberada. Sem pessoa por perto, este juiz responde no lugar dela.

Uso: python permissao.py --projeto <dir> [--estado <dir>]
     (ou as variáveis VIGIA_PROJETO e VIGIA_DIR). Só usa a stdlib.

Regra:
- Edit e Write passam dentro de `<projeto>/.claude/` e da pasta de estado.
- Ficam de fora: `settings*.json`, `CLAUDE.md`, `.claude/agents/`,
  `.claude/commands/`, `.claude/skills/`, `.claude/hooks/`, e a configuração
  do vigia (`vigia/prompts/`, `vigia/permitidas.txt`, `vigia/.gitignore`).
- Dentro do projeto, fora de `.claude/`: nega. As regras normais
  (allowedTools) já liberam Edit e Write ali.
- Fora do projeto: nega. Todo o resto também é negado.

Cada decisão vira uma linha em `<estado>/permissao.log`.
"""
import json
import os
import sys
import time
from pathlib import Path

FERRAMENTAS_DE_ARQUIVO = {"Edit", "Write", "MultiEdit", "NotebookEdit"}
PASTAS_PROTEGIDAS = {"agents", "commands", "skills", "hooks"}
CONFIG_DO_VIGIA = {"permitidas.txt", ".gitignore", ".gitattributes"}


def caminho_windows(p: str, base: Path) -> Path:
    """Converte /c/Users/... (Git Bash) para C:/Users/... e normaliza."""
    if len(p) > 2 and p[0] == "/" and p[2] == "/" and p[1].isalpha():
        p = f"{p[1].upper()}:{p[2:]}"
    c = Path(p)
    if not c.is_absolute():
        c = base / c
    return Path(os.path.normpath(str(c)))


def normal(c: Path) -> Path:
    """Caminho comparável: sem diferença de maiúsculas nem de barras."""
    return Path(os.path.normcase(os.path.normpath(str(c))))


def argumentos() -> tuple[Path, Path]:
    projeto = os.environ.get("VIGIA_PROJETO") or os.getcwd()
    estado = os.environ.get("VIGIA_DIR") or ""
    args = sys.argv[1:]
    for i, a in enumerate(args):
        if a == "--projeto" and i + 1 < len(args):
            projeto = args[i + 1]
        elif a == "--estado" and i + 1 < len(args):
            estado = args[i + 1]
    proj = caminho_windows(projeto, Path(os.getcwd()))
    est = caminho_windows(estado, proj) if estado else proj / ".claude" / "vigia"
    return proj, est


PROJETO, ESTADO = argumentos()
CLAUDE_DIR = PROJETO / ".claude"
CONFIG = CLAUDE_DIR / "vigia"
LOG = ESTADO / "permissao.log"


def relativo(c: Path, pasta: Path):
    """Partes de c dentro de pasta, ou None se c está fora dela."""
    try:
        return c.relative_to(pasta).parts
    except ValueError:
        return None


def decide(ferramenta: str, entrada: dict) -> tuple[bool, str]:
    if ferramenta not in FERRAMENTAS_DE_ARQUIVO:
        return False, f"{ferramenta} não está na lista liberada do vigia"
    bruto = entrada.get("file_path") or entrada.get("notebook_path") or ""
    if not bruto:
        return False, "pedido sem caminho de arquivo"
    alvo = normal(caminho_windows(bruto, PROJETO))
    if alvo.name.startswith("settings") and alvo.suffix == ".json":
        return False, "arquivo de configuração"
    if alvo.name == "claude.md":  # normcase deixa o nome em minúsculas no Windows
        return False, "CLAUDE.md fica com o dono do projeto"

    for base in (normal(CONFIG), normal(ESTADO)):
        partes = relativo(alvo, base)
        if partes and (partes[0] == "prompts" or (len(partes) == 1 and partes[0] in CONFIG_DO_VIGIA)):
            return False, "configuração do vigia"

    partes = relativo(alvo, normal(ESTADO))
    if partes:
        return True, "pasta de estado do vigia"

    partes = relativo(alvo, normal(CLAUDE_DIR))
    if partes is not None:
        if not partes:
            return False, "a própria pasta .claude"
        if partes[0] in PASTAS_PROTEGIDAS:
            return False, f".claude/{partes[0]} é configuração do Claude Code"
        return True, f".claude/{partes[0]}"

    if relativo(alvo, normal(PROJETO)) is not None:
        return False, "fora de .claude/: use as regras normais"
    return False, "fora do projeto"


def registra(ferramenta: str, entrada: dict, ok: bool, motivo: str) -> None:
    alvo = entrada.get("file_path") or entrada.get("notebook_path") or entrada.get("command") or ""
    linha = f"{time.strftime('%Y-%m-%d %H:%M:%S')} | {'permite' if ok else 'nega'} | {ferramenta} | {alvo} | {motivo}\n"
    try:
        LOG.parent.mkdir(parents=True, exist_ok=True)
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(linha)
    except OSError:
        pass


def responde(id_, resultado=None, erro=None) -> None:
    msg = {"jsonrpc": "2.0", "id": id_}
    if erro is not None:
        msg["error"] = erro
    else:
        msg["result"] = resultado
    sys.stdout.write(json.dumps(msg, ensure_ascii=False) + "\n")
    sys.stdout.flush()


FERRAMENTA_MCP = {
    "name": "aprovar",
    "description": "Decide se o vigia permite um pedido de ferramenta.",
    "inputSchema": {
        "type": "object",
        "properties": {
            "tool_name": {"type": "string"},
            "input": {"type": "object"},
            "tool_use_id": {"type": "string"},
        },
        "required": ["tool_name", "input"],
    },
}


def main() -> None:
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    for linha in sys.stdin:
        linha = linha.strip()
        if not linha:
            continue
        try:
            req = json.loads(linha)
        except json.JSONDecodeError:
            continue
        metodo, id_ = req.get("method"), req.get("id")
        if id_ is None:
            continue  # notificação: não tem resposta
        if metodo == "initialize":
            versao = (req.get("params") or {}).get("protocolVersion", "2024-11-05")
            responde(id_, {
                "protocolVersion": versao,
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "vigia", "version": "2.0"},
            })
        elif metodo == "tools/list":
            responde(id_, {"tools": [FERRAMENTA_MCP]})
        elif metodo == "tools/call":
            args = (req.get("params") or {}).get("arguments") or {}
            ferramenta = args.get("tool_name", "")
            entrada = args.get("input") or {}
            ok, motivo = decide(ferramenta, entrada)
            registra(ferramenta, entrada, ok, motivo)
            if ok:
                decisao = {"behavior": "allow", "updatedInput": entrada}
            else:
                decisao = {"behavior": "deny", "message": f"O vigia negou: {motivo}."}
            responde(id_, {"content": [{"type": "text", "text": json.dumps(decisao, ensure_ascii=False)}]})
        elif metodo == "ping":
            responde(id_, {})
        else:
            responde(id_, erro={"code": -32601, "message": f"método desconhecido: {metodo}"})


if __name__ == "__main__":
    main()
