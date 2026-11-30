"""Caminhos e utilidades comuns aos scripts da skill (só biblioteca padrão)."""
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

# Saída sempre em UTF-8 (o console do Windows quebra acentos sem isso).
for fluxo in (sys.stdout, sys.stderr):
    try:
        fluxo.reconfigure(encoding="utf-8")
    except Exception:  # noqa: BLE001
        pass

HOME = Path.home()
SKILL = Path(__file__).resolve().parent.parent

FFMPEG_PADRAO = HOME / ".claude-tools" / "ffmpeg" / "ffmpeg.exe"
PYTHON_TRANSCRICAO_PADRAO = HOME / ".claude-tools" / "transcricao" / ".venv" / "Scripts" / "python.exe"

EXT_VIDEO = {".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v", ".3gp"}
EXT_AUDIO = {".mp3", ".m4a", ".ogg", ".opus", ".wav", ".aac", ".flac", ".amr", ".wma"}


def ffmpeg() -> str:
    """Acha o ffmpeg: variável FFMPEG, depois o padrão local, depois o PATH."""
    for c in (os.environ.get("FFMPEG"), str(FFMPEG_PADRAO), shutil.which("ffmpeg")):
        if c and Path(c).exists():
            return c
    sys.exit("ffmpeg não encontrado. Defina a variável FFMPEG com o caminho do ffmpeg.exe.")


def python_transcricao() -> str:
    """Acha o Python que tem faster-whisper: variável PYTHON_TRANSCRICAO ou o venv padrão."""
    for c in (os.environ.get("PYTHON_TRANSCRICAO"), str(PYTHON_TRANSCRICAO_PADRAO)):
        if c and Path(c).exists():
            return c
    sys.exit(
        "Python com faster-whisper não encontrado. Crie o venv:\n"
        f"  python -m venv \"{PYTHON_TRANSCRICAO_PADRAO.parent.parent}\"\n"
        f"  \"{PYTHON_TRANSCRICAO_PADRAO}\" -m pip install faster-whisper"
    )


def duracao(arquivo: Path) -> float:
    """Lê a duração em segundos pela saída do ffmpeg -i."""
    r = subprocess.run([ffmpeg(), "-hide_banner", "-i", str(arquivo)], capture_output=True, text=True, encoding="utf-8", errors="replace")
    m = re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", r.stderr)
    return int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3]) if m else 0.0


def mmss(t: float) -> str:
    return f"{int(t // 60):02d}:{int(t % 60):02d}"


def chave_natural(nome: str):
    """Ordena 'x.mp4' antes de 'x (1).mp4', e 'x (2)' antes de 'x (10)'."""
    base, copia = re.match(r"^(.*?)(?: \((\d+)\))?$", Path(nome).stem).groups()
    partes = [int(p) if p.isdigit() else p.lower() for p in re.split(r"(\d+)", base)]
    return (partes, int(copia or 0))
