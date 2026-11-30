"""Tira frames dos vídeos para ver a tela.

Uso:
  python frames.py folhas <pasta_de_trabalho> [intervalo_s] [--ids V1,V7]
      Uma folha de contato por vídeo do inventário (1 frame a cada N s, com o
      segundo carimbado). Saída: <trabalho>/frames/<ID>-folha.jpg
      Vídeo com mais de 5 min (reunião, gravação longa) sai em páginas de
      4x4 quadros com o tempo em hh:mm:ss: <ID>-folha-01.jpg, -02...
      Para reunião, use intervalo de 20 a 30 s.
  python frames.py shot <pasta_de_trabalho> <ID> <segundo> [nome] [--recorte x,y,w,h]
      Um frame em resolução cheia. Saída: <trabalho>/frames/<ID>-<segundo>.jpg
      (ou <nome>.jpg). Use para ler textos da tela e como print do relatório.
      O segundo aceita hh:mm:ss. Em reunião, use --recorte para tirar os rostos
      e manter só a tela compartilhada.
"""
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # roda também com python -I
from comum import ffmpeg

FONTE = "C\\:/Windows/Fonts/arialbd.ttf"

modo, trabalho = sys.argv[1], Path(sys.argv[2])
saida = trabalho / "frames"
saida.mkdir(exist_ok=True)
itens = {i["id"]: i for i in json.loads((trabalho / "inventario.json").read_text(encoding="utf-8")) if "id" in i}


def rodar(cmd: list[str]) -> None:
    subprocess.run([ffmpeg(), "-hide_banner", "-loglevel", "error", "-y", *cmd], check=True)


if modo == "folhas":
    resto = sys.argv[3:]
    ids = set()
    if "--ids" in resto:
        k = resto.index("--ids")
        ids = set(resto[k + 1].split(","))
        resto = resto[:k] + resto[k + 2:]
    passo = float(resto[0]) if resto else 1.0
    for ident, item in itens.items():
        if item["tipo"] != "video" or (ids and ident not in ids):
            continue
        if item["duracao"] > 300:
            # Vídeo longo: páginas 4x4, tempo em hh:mm:ss.
            for velha in saida.glob(f"{ident}-folha-*.jpg"):
                velha.unlink()
            vf = (
                f"fps=1/{passo},scale=-2:360,"
                f"drawtext=fontfile='{FONTE}':text='%{{pts\\:hms}}':x=6:y=6:fontsize=26:"
                "fontcolor=yellow:box=1:boxcolor=black@0.75,"
                "tile=4x4:padding=4:color=white"
            )
            rodar(["-i", item["arquivo"], "-vf", vf, "-q:v", "3", str(saida / f"{ident}-folha-%02d.jpg")])
            print("ok", ident, len(list(saida.glob(f"{ident}-folha-*.jpg"))), "páginas")
            continue
        quadros = int(item["duracao"] / passo) + 1
        linhas = max(1, -(-quadros // 6))
        # Com fps=1/passo, o "t" de cada quadro já é o segundo do vídeo.
        vf = (
            f"fps=1/{passo},scale=-2:520,"
            f"drawtext=fontfile='{FONTE}':text='%{{eif\\:t\\:d}}s':x=6:y=6:fontsize=30:"
            "fontcolor=yellow:box=1:boxcolor=black@0.75,"
            f"tile=6x{linhas}:padding=4:color=white"
        )
        destino = saida / f"{ident}-folha.jpg"
        rodar(["-i", item["arquivo"], "-vf", vf, "-frames:v", "1", "-q:v", "3", str(destino)])
        print("ok", destino)
elif modo == "shot":
    resto = sys.argv[3:]
    recorte = ""
    if "--recorte" in resto:
        k = resto.index("--recorte")
        recorte = resto[k + 1]
        resto = resto[:k] + resto[k + 2:]
    ident, seg = resto[0], resto[1]
    nome = resto[2] if len(resto) > 2 else f"{ident}-{seg.replace('.', '_').replace(':', '_')}"
    destino = saida / f"{nome}.jpg"
    # --recorte x,y,largura,altura em pixels do vídeo: corta só a tela compartilhada
    # (sem os rostos da chamada).
    filtro = ["-vf", "crop=" + ":".join(recorte.split(",")[i] for i in (2, 3, 0, 1))] if recorte else []
    rodar(["-ss", seg, "-i", itens[ident]["arquivo"], "-frames:v", "1", *filtro, "-q:v", "3", str(destino)])
    print("ok", destino)
else:
    sys.exit(__doc__)
