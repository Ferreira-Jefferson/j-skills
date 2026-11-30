"""Gera a mídia fictícia dos casos de teste (Windows: voz pt-BR do SAPI + ffmpeg).

Uso: python -I gerar_midia.py
Grava evals/<caso>/files/*.mp4. Rode de novo só se mudar as cenas abaixo.
Cada cena é uma tela desenhada (título + linhas) e uma fala sintetizada.
"""
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
from comum import ffmpeg  # noqa: E402

AQUI = Path(__file__).resolve().parent

CASOS = {
    "bug-total-do-pedido/files/pedido.mp4": [
        ("Maria", "Loja Exemplo  |  Painel > Pedidos",
         ["Pedido 1042", "Itens: 3 x R$ 500,00", "Total: R$ 1.200,00"],
         "Oi. Aqui no painel, em Pedidos, abri o pedido mil e quarenta e dois. São três itens de "
         "quinhentos reais, mas o total mostra mil e duzentos. Deveria ser mil e quinhentos. Corrige, por favor."),
    ],
    "reuniao-trecho-fora-do-assunto/files/reuniao.mp4": [
        ("Daniel", "Clínica Exemplo  |  Agenda > Consultas",
         ["Filtro: Data", "08:00  Paciente A", "09:00  Paciente B"],
         "Na tela de consultas, eu preciso de um filtro por médico. Hoje só tem o filtro por data."),
        ("Daniel", "Planilha pessoal  |  Viagem de férias",
         ["Hotel: R$ 900,00", "Passagem: R$ 1.300,00"],
         "Peraí, deixa eu achar o arquivo. Não, isso aqui é outra coisa minha, ignora."),
        ("Daniel", "Clínica Exemplo  |  Agenda > Consultas",
         ["Filtro: Data", "[ Exportar ]"],
         "Pronto, voltei. E o botão Exportar também não funciona. Eu clico e nada acontece."),
    ],
}


def falar(voz: str, texto: str, wav: Path) -> None:
    ps = ("$ErrorActionPreference = 'Stop'; Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
          f"$s.SelectVoice('Microsoft {voz}'); $s.SetOutputToWaveFile('{wav}'); "
          f"$s.Speak([IO.File]::ReadAllText('{wav.with_suffix('.txt')}', [Text.Encoding]::UTF8)); $s.Dispose()")
    wav.with_suffix(".txt").write_text(texto, encoding="utf-8")
    subprocess.run(["pwsh", "-NoProfile", "-Command", ps], check=True)


def cena(tmp: Path, k: int, voz: str, titulo: str, linhas: list, fala: str) -> Path:
    wav = tmp / f"c{k}.wav"
    falar(voz, fala, wav)
    filtros = []
    for j, txt in enumerate([titulo, *linhas]):
        (tmp / f"c{k}-{j}.txt").write_text(txt, encoding="utf-8")
        tam, y = (34, 40) if j == 0 else (30, 120 + 60 * j)
        filtros.append(f"drawtext=fontfile=arial.ttf:textfile=c{k}-{j}.txt:x=40:y={y}:fontsize={tam}:fontcolor=black")
    saida = tmp / f"c{k}.mp4"
    (tmp / "arial.ttf").write_bytes(Path("C:/Windows/Fonts/arial.ttf").read_bytes())
    subprocess.run([ffmpeg(), "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=white:s=960x540:r=10",
                    "-i", wav.name, "-vf", ",".join(filtros), "-af", "apad=pad_dur=1", "-shortest",
                    "-c:v", "libx264", "-preset", "veryslow", "-crf", "30", "-c:a", "aac", "-b:a", "48k",
                    "-ac", "1", saida.name], check=True, cwd=tmp)
    return saida


for destino, cenas in CASOS.items():
    with tempfile.TemporaryDirectory() as t:
        tmp = Path(t)
        partes = [cena(tmp, k, *c) for k, c in enumerate(cenas)]
        (tmp / "lista.txt").write_text("".join(f"file '{p.name}'\n" for p in partes), encoding="utf-8")
        alvo = AQUI / destino
        alvo.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run([ffmpeg(), "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", "lista.txt",
                        "-c", "copy", str(alvo)], check=True, cwd=tmp)
        print("ok", alvo, alvo.stat().st_size // 1024, "KB")
