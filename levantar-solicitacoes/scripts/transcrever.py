"""Transcreve as mídias únicas do inventário com faster-whisper (timestamps por palavra).

Uso:  python transcrever.py <pasta_de_trabalho> [--modelo medium] [--ids V1,V3]
                            [--prompt "termos do produto"] [--partes 4] [--ate 3900]
Roda com qualquer Python: ele chama sozinho o Python que tem faster-whisper.
Saída: <pasta_de_trabalho>/transcricoes/<ID>.json e <ID>.txt, e o texto na tela.

O modelo roda na CPU (int8). CUDA sem cuDNN derruba o processo sem erro legível.

Mídia longa (reunião): o modelo medium na CPU leva perto de 2 s por segundo de
áudio. Use --partes 4: o script corta o áudio em 4 pedaços e transcreve os
pedaços em paralelo (cerca de 3x mais rápido numa CPU de 4 núcleos). Use --ate
<segundos> para parar antes do fim, quando o fim não é da reunião.
"""
import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # roda também com python -I
from comum import ffmpeg, mmss, python_transcricao

ap = argparse.ArgumentParser()
ap.add_argument("trabalho")
ap.add_argument("--modelo", default="medium")
ap.add_argument("--ids", default="")
ap.add_argument("--prompt", default="")
ap.add_argument("--partes", type=int, default=1)
ap.add_argument("--ate", type=float, default=0)
# Uso interno: transcreve um pedaço e grava os segmentos já com o deslocamento.
ap.add_argument("--_pedaco", default="", help=argparse.SUPPRESS)
ap.add_argument("--_deslocamento", type=float, default=0, help=argparse.SUPPRESS)
ap.add_argument("--_threads", type=int, default=0, help=argparse.SUPPRESS)
ap.add_argument("--_interno", action="store_true", help=argparse.SUPPRESS)
args = ap.parse_args()

trabalho = Path(args.trabalho)
saida = trabalho / "transcricoes"
saida.mkdir(exist_ok=True)


def ambiente() -> dict:
    env = dict(os.environ, PYTHONIOENCODING="utf-8")
    env["PATH"] = str(Path(ffmpeg()).parent) + os.pathsep + env.get("PATH", "")
    return env


def escrever(item: dict, dados: list[dict]) -> None:
    linhas = [f"[{mmss(d['inicio'])}-{mmss(d['fim'])}] {d['texto']}" for d in dados]
    (saida / f"{item['id']}.json").write_text(json.dumps(dados, ensure_ascii=False, indent=1), encoding="utf-8")
    (saida / f"{item['id']}.txt").write_text("\n".join(linhas), encoding="utf-8")
    duvidosas = [f"{w['p']}@{mmss(w['i'])}" for d in dados for w in d["palavras"] if w["prob"] < 0.5]
    print(f"\n### {item['id']} pronto: {len(dados)} segmentos, {len(duvidosas)} palavras de baixa confiança.")
    if duvidosas and len(duvidosas) <= 80:
        print("  palavras de baixa confiança:", ", ".join(duvidosas))


if not args._interno:
    itens = [i for i in json.loads((trabalho / "inventario.json").read_text(encoding="utf-8")) if "id" in i]
    if args.ids:
        alvo = set(args.ids.split(","))
        itens = [i for i in itens if i["id"] in alvo]
    base = [python_transcricao(), "-I", __file__, str(trabalho), "--modelo", args.modelo, "--prompt", args.prompt, "--_interno"]
    for item in itens:
        fim = min(item["duracao"], args.ate) if args.ate else item["duracao"]
        n = args.partes if fim > 600 else 1
        if n == 1 and not args.ate:
            r = subprocess.run([*base, "--ids", item["id"]], env=ambiente())
            if r.returncode:
                sys.exit(r.returncode)
            continue
        # Corta em n pedaços (wav 16 kHz mono) e transcreve em paralelo.
        pasta = saida / "_pedacos"
        pasta.mkdir(exist_ok=True)
        tam = fim / n
        threads = max(1, (os.cpu_count() or 4) // n)
        procs = []
        for k in range(n):
            wav = pasta / f"{item['id']}-{k}.wav"
            subprocess.run([ffmpeg(), "-v", "error", "-y", "-ss", f"{k * tam:.2f}", "-t", f"{tam:.2f}", "-i", item["arquivo"],
                            "-vn", "-ac", "1", "-ar", "16000", str(wav)], check=True)
            log = (pasta / f"{item['id']}-{k}.log").open("w", encoding="utf-8")
            procs.append((subprocess.Popen([*base, "--ids", item["id"], "--_pedaco", str(wav), "--_deslocamento", f"{k * tam:.2f}",
                                            "--_threads", str(threads)], env=ambiente(), stdout=log, stderr=subprocess.STDOUT), log))
            print(f"pedaço {k + 1}/{n}: {mmss(k * tam)} a {mmss((k + 1) * tam)}", flush=True)
        for p, log in procs:
            p.wait()
            log.close()
            if p.returncode:
                sys.exit(f"Um pedaço falhou. Veja os logs em {pasta}")
        dados = []
        for k in range(n):
            dados += json.loads((pasta / f"{item['id']}-{k}.json").read_text(encoding="utf-8"))
        escrever(item, dados)
        for f in pasta.glob(f"{item['id']}-*"):
            f.unlink()
    sys.exit(0)

import warnings  # noqa: E402

warnings.filterwarnings("ignore")
sys.stdout.reconfigure(encoding="utf-8")
from faster_whisper import WhisperModel  # noqa: E402

itens = [i for i in json.loads((trabalho / "inventario.json").read_text(encoding="utf-8")) if "id" in i]
if args.ids:
    alvo = set(args.ids.split(","))
    itens = [i for i in itens if i["id"] in alvo]

modelo = WhisperModel(args.modelo, device="cpu", compute_type="int8", cpu_threads=args._threads)
for item in itens:
    fonte = args._pedaco or item["arquivo"]
    d0 = args._deslocamento
    segs, _ = modelo.transcribe(
        fonte, language="pt", word_timestamps=True, vad_filter=True, beam_size=5,
        initial_prompt=args.prompt or None,
    )
    print(f"\n### {item['id']}  {item['nome']}  ({mmss(item['duracao'])})", flush=True)
    dados = []
    for s in segs:
        dados.append({
            "inicio": round(s.start + d0, 2), "fim": round(s.end + d0, 2), "texto": s.text.strip(),
            "palavras": [{"p": w.word.strip(), "i": round(w.start + d0, 2), "prob": round(w.probability, 2)} for w in (s.words or [])],
        })
        print(f"[{mmss(s.start + d0)}-{mmss(s.end + d0)}] {s.text.strip()}", flush=True)  # andamento
    if args._pedaco:
        Path(args._pedaco).with_suffix(".json").write_text(json.dumps(dados, ensure_ascii=False), encoding="utf-8")
    else:
        escrever(item, dados)
