"""Tira frames dos vídeos para ver a tela.

Uso:
  python frames.py folhas <pasta_de_trabalho> [intervalo_s] [--ids V1,V7] [--pular V1:62:00-64:30]
      Uma folha de contato por vídeo do inventário (1 frame a cada N s, com o
      segundo carimbado). Saída: <trabalho>/frames/<ID>-folha.jpg
      Vídeo com mais de 5 min (reunião, gravação longa) sai em páginas de
      4x4 quadros com o tempo em hh:mm:ss: <ID>-folha-01.jpg, -02...
      O script mostra o intervalo de cada página. Para reunião, use intervalo de 20 a 30 s.
  python frames.py shot <pasta_de_trabalho> <ID> <segundo> [nome] [--recorte x,y,w,h]
      Um frame em resolução cheia. Saída: <trabalho>/frames/<ID>-<segundo>.jpg
      (ou <nome>.jpg). Use para ler textos da tela e como print do relatório.
      O segundo aceita hh:mm:ss. Em reunião, use --recorte para tirar os rostos
      e manter só a tela compartilhada.

--pular <ID>:<de>-<ate> (pode repetir, ou separar por vírgula) marca um trecho de
tela que não pode virar imagem: assunto fora da reunião ou dado sensível na tela.
O script grava o trecho em <trabalho>/pular.json. Depois disso, as folhas saem sem
esses quadros e o shot recusa um segundo dentro do trecho. A fala não muda.
"""
import json
import re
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
ARQ_PULAR = trabalho / "pular.json"


def rodar(cmd: list[str]) -> None:
    subprocess.run([ffmpeg(), "-hide_banner", "-loglevel", "error", "-y", *cmd], check=True)


def segundos(t: str) -> float:
    s = 0.0
    for p in t.split(":"):
        s = s * 60 + float(p)
    return s


def hms(t: float) -> str:
    t = int(t)
    return f"{t // 3600}:{t // 60 % 60:02d}:{t % 60:02d}" if t >= 3600 else f"{t // 60:02d}:{t % 60:02d}"


def opcao(resto: list[str], nome: str) -> tuple[list[str], list[str]]:
    """Tira todas as ocorrências de --nome valor. Devolve (valores, resto)."""
    valores, fica, k = [], [], 0
    while k < len(resto):
        if resto[k] == nome and k + 1 < len(resto):
            valores.append(resto[k + 1])
            k += 2
        else:
            fica.append(resto[k])
            k += 1
    return valores, fica


def carregar_pular(novos: list[str]) -> dict[str, list[list[float]]]:
    """Lê pular.json e acrescenta os trechos novos (formato V1:62:00-64:30)."""
    pular = json.loads(ARQ_PULAR.read_text(encoding="utf-8")) if ARQ_PULAR.exists() else {}
    for valor in ",".join(novos).split(","):
        if not valor:
            continue
        m = re.fullmatch(r"(\w+):([\d:.]+)-([\d:.]+)", valor.strip())
        if not m or m[1] not in itens:
            sys.exit(f"--pular inválido: {valor}. Use <ID>:<de>-<ate>, ex.: V1:62:00-64:30")
        trecho = [segundos(m[2]), segundos(m[3])]
        if trecho not in pular.setdefault(m[1], []):
            pular[m[1]].append(trecho)
    if novos:
        ARQ_PULAR.write_text(json.dumps(pular, indent=1), encoding="utf-8")
    return pular


if modo == "folhas":
    resto = sys.argv[3:]
    ids_txt, resto = opcao(resto, "--ids")
    novos, resto = opcao(resto, "--pular")
    ids = set(",".join(ids_txt).split(",")) - {""}
    pular = carregar_pular(novos)
    passo = float(resto[0]) if resto else 1.0
    for ident, item in itens.items():
        if item["tipo"] != "video" or (ids and ident not in ids):
            continue
        trechos = pular.get(ident, [])
        # O select roda duas vezes. Antes do fps, tira os quadros do trecho: o fps
        # mostra o último quadro de cada janela, que poderia cair dentro do trecho.
        # Depois do fps, tira as cópias que o fps cria para cobrir o buraco.
        tempos = [k * passo for k in range(max(1, int(item["duracao"] / passo)))
                  if not any(a <= k * passo <= b for a, b in trechos)]
        sel = ("select='not(" + "+".join(f"between(t,{a},{b})" for a, b in trechos) + ")',") if trechos else ""
        if item["duracao"] > 300:
            # Vídeo longo: páginas 4x4, tempo em hh:mm:ss.
            for velha in saida.glob(f"{ident}-folha-*.jpg"):
                velha.unlink()
            vf = (
                f"{sel}fps=1/{passo},{sel}scale=-2:360,"
                f"drawtext=fontfile='{FONTE}':text='%{{pts\\:hms}}':x=6:y=6:fontsize=26:"
                "fontcolor=yellow:box=1:boxcolor=black@0.75,"
                "tile=4x4:padding=4:color=white"
            )
            rodar(["-i", item["arquivo"], "-vf", vf, "-q:v", "3", str(saida / f"{ident}-folha-%02d.jpg")])
            paginas = sorted(saida.glob(f"{ident}-folha-*.jpg"))
            print("ok", ident, len(paginas), "páginas")
            for n, pagina in enumerate(paginas):
                faixa = tempos[n * 16:(n + 1) * 16]
                if faixa:
                    buracos = "".join(f" (sem {hms(a)}–{hms(b)})" for a, b in trechos if faixa[0] < a < faixa[-1])
                    print(f"  {pagina.stem}: {hms(faixa[0])}–{hms(faixa[-1])}{buracos}")
            continue
        linhas = max(1, -(-len(tempos) // 6))
        # Com fps=1/passo, o "t" de cada quadro já é o segundo do vídeo.
        vf = (
            f"{sel}fps=1/{passo},{sel}scale=-2:520,"
            f"drawtext=fontfile='{FONTE}':text='%{{eif\\:t\\:d}}s':x=6:y=6:fontsize=30:"
            "fontcolor=yellow:box=1:boxcolor=black@0.75,"
            f"tile=6x{linhas}:padding=4:color=white"
        )
        destino = saida / f"{ident}-folha.jpg"
        rodar(["-i", item["arquivo"], "-vf", vf, "-frames:v", "1", "-q:v", "3", str(destino)])
        print("ok", destino)
elif modo == "shot":
    recortes, resto = opcao(sys.argv[3:], "--recorte")
    recorte = recortes[0] if recortes else ""
    ident, seg = resto[0], resto[1]
    for a, b in carregar_pular([]).get(ident, []):
        if a <= segundos(seg) <= b:
            sys.exit(f"Recusado: {ident} {seg} está num trecho de pular.json ({hms(a)}–{hms(b)}).")
    nome = resto[2] if len(resto) > 2 else f"{ident}-{seg.replace('.', '_').replace(':', '_')}"
    destino = saida / f"{nome}.jpg"
    # --recorte x,y,largura,altura em pixels do vídeo: corta só a tela compartilhada
    # (sem os rostos da chamada).
    filtro = ["-vf", "crop=" + ":".join(recorte.split(",")[i] for i in (2, 3, 0, 1))] if recorte else []
    rodar(["-ss", seg, "-i", itens[ident]["arquivo"], "-frames:v", "1", *filtro, "-q:v", "3", str(destino)])
    print("ok", destino)
else:
    sys.exit(__doc__)
