"""Transcreve as mídias únicas do inventário com faster-whisper (tempo por palavra).

Uso:  python transcrever.py <pasta_de_trabalho> [--modelo medium] [--ids V1,V3]
                            [--prompt "termos do produto"] [--dispositivo auto|cuda|cpu]
                            [--partes N] [--ate 3900]
Roda com qualquer Python: ele chama sozinho o Python que tem faster-whisper.
Saída: <pasta_de_trabalho>/transcricoes/<ID>.json e <ID>.txt, e o texto na tela.

Velocidade medida (modelo medium, beam 5, reunião em pt-BR, notebook de 4 núcleos):
- GPU NVIDIA de 2 GB (MX450): perto de 3x o tempo real. 77 min de áudio em ~26 min.
- CPU, 1 processo: perto de 0,7x. 77 min em ~1h50.
- CPU, 4 pedaços em paralelo: perto de 1x. 77 min em ~73 min.

--dispositivo auto (padrão) usa a GPU quando o venv tem cuBLAS e cuDNN e o
ctranslate2 vê uma placa. Na GPU, o script roda 1 processo e não corta o áudio.
Se a GPU falhar, o script refaz a mídia na CPU.

Na CPU, mídia com mais de 10 min vira 4 pedaços em paralelo (--partes muda o número).
Cada corte cai num silêncio perto do ponto ideal, para não partir uma palavra.
Cada pedaço pronto fica salvo. Se o processo cair, rode de novo: ele pula os prontos.
--ate <segundos> para antes do fim, quando o fim não é da reunião.

Eco do prompt: às vezes o Whisper copia o --prompt em vez de transcrever. O script
detecta os segmentos feitos de palavras do prompt e refaz o trecho sem prompt.

Não use lote (BatchedInferencePipeline), beam 1 nem pedaços curtos (30 s). No teste,
os três perderam de 10% a 40% das palavras.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # roda também com python -I
from comum import ffmpeg, mmss, python_transcricao

ap = argparse.ArgumentParser()
ap.add_argument("trabalho")
ap.add_argument("--modelo", default="medium")
ap.add_argument("--ids", default="")
ap.add_argument("--prompt", default="")
ap.add_argument("--dispositivo", choices=("auto", "cuda", "cpu"), default="auto")
ap.add_argument("--partes", type=int, default=0, help="só na CPU; 0 = 4 pedaços acima de 10 min")
ap.add_argument("--ate", type=float, default=0)
# Uso interno: o processo filho roda no Python do venv.
ap.add_argument("--_interno", action="store_true", help=argparse.SUPPRESS)
ap.add_argument("--_sonda", action="store_true", help=argparse.SUPPRESS)
ap.add_argument("--_dispositivo", default="cpu", help=argparse.SUPPRESS)
ap.add_argument("--_pedaco", default="", help=argparse.SUPPRESS)
ap.add_argument("--_deslocamento", type=float, default=0, help=argparse.SUPPRESS)
ap.add_argument("--_threads", type=int, default=0, help=argparse.SUPPRESS)
args = ap.parse_args()

trabalho = Path(args.trabalho)
saida = trabalho / "transcricoes"
saida.mkdir(exist_ok=True)
PEDACOS = saida / "_pedacos"


def ambiente() -> dict:
    env = dict(os.environ, PYTHONIOENCODING="utf-8")
    env["PATH"] = str(Path(ffmpeg()).parent) + os.pathsep + env.get("PATH", "")
    return env


def itens_alvo() -> list:
    itens = [i for i in json.loads((trabalho / "inventario.json").read_text(encoding="utf-8")) if "id" in i]
    if args.ids:
        alvo = set(args.ids.split(","))
        itens = [i for i in itens if i["id"] in alvo]
    return itens


def escrever(item: dict, dados: list) -> None:
    linhas = [f"[{mmss(d['inicio'])}-{mmss(d['fim'])}] {d['texto']}" for d in dados]
    (saida / f"{item['id']}.json").write_text(json.dumps(dados, ensure_ascii=False, indent=1), encoding="utf-8")
    (saida / f"{item['id']}.txt").write_text("\n".join(linhas), encoding="utf-8")
    duvidosas = [f"{w['p']}@{mmss(w['i'])}" for d in dados for w in d["palavras"] if w["prob"] < 0.5]
    print(f"\n### {item['id']} pronto: {len(dados)} segmentos, {len(duvidosas)} palavras de baixa confiança.")
    if duvidosas and len(duvidosas) <= 80:
        print("  palavras de baixa confiança:", ", ".join(duvidosas))


# ---------------------------------------------------------------- processo pai
def silencios(arquivo: str, fim: float) -> list:
    """Meio de cada silêncio de 0,4 s ou mais, em segundos."""
    r = subprocess.run([ffmpeg(), "-hide_banner", "-nostats", "-t", f"{fim:.2f}", "-i", arquivo, "-vn",
                        "-af", "silencedetect=noise=-35dB:d=0.4", "-f", "null", "-"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    ini = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", r.stderr)]
    fim_ = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", r.stderr)]
    return [(a + b) / 2 for a, b in zip(ini, fim_)]


def cortes(arquivo: str, fim: float, n: int) -> list:
    """n + 1 pontos de corte. Cada corte interno vai para o silêncio mais perto (até 30 s)."""
    meios = silencios(arquivo, fim) if n > 1 else []
    pontos = [0.0]
    for k in range(1, n):
        ideal = k * fim / n
        perto = min(meios, key=lambda m: abs(m - ideal), default=None)
        pontos.append(round(perto if perto is not None and abs(perto - ideal) <= 30 else ideal, 2))
    return pontos + [round(fim, 2)]


def rodar_item(item: dict, base: list, disp: str) -> int:
    fim = min(item["duracao"], args.ate) if args.ate else item["duracao"]
    n = 1 if disp == "cuda" else (args.partes or (4 if fim > 600 else 1))
    # Sempre passa pelo WAV, mesmo com n == 1: o ffmpeg.exe local (9.1) lê a mídia do cliente.
    # A wheel do PyAV embute um FFmpeg mais velho, com CVEs; assim ela só lê o WAV limpo.
    # Corta em n pedaços (wav 16 kHz mono) e transcreve em paralelo.
    PEDACOS.mkdir(exist_ok=True)
    pontos = cortes(item["arquivo"], fim, n)
    threads = max(1, (os.cpu_count() or 4) // n)
    nomes = [PEDACOS / f"{item['id']}-{disp}-{pontos[k]:.2f}-{pontos[k + 1]:.2f}.wav" for k in range(n)]
    procs = []
    for k, wav in enumerate(nomes):
        ini, fim_k = pontos[k], pontos[k + 1]
        if wav.with_suffix(".json").exists():
            print(f"pedaço {k + 1}/{n}: {mmss(ini)} a {mmss(fim_k)} já pronto", flush=True)
            continue
        subprocess.run([ffmpeg(), "-v", "error", "-y", "-ss", f"{ini:.2f}", "-t", f"{fim_k - ini:.2f}", "-i",
                        item["arquivo"], "-vn", "-ac", "1", "-ar", "16000", str(wav)], check=True)
        log = wav.with_suffix(".log").open("w", encoding="utf-8")
        procs.append((subprocess.Popen([*base, "--ids", item["id"], "--_dispositivo", disp, "--_pedaco", str(wav),
                                        "--_deslocamento", f"{ini:.2f}", "--_threads", str(threads)],
                                       env=ambiente(), stdout=log, stderr=subprocess.STDOUT), log))
        print(f"pedaço {k + 1}/{n}: {mmss(ini)} a {mmss(fim_k)}", flush=True)
    falhou = False
    for p, log in procs:
        p.wait()
        log.close()
        falhou |= bool(p.returncode)
    if falhou:
        print(f"Um pedaço falhou. Veja os logs em {PEDACOS}. Rode de novo: os pedaços prontos ficam.", file=sys.stderr)
        return 1
    dados = []
    for wav in nomes:
        dados += json.loads(wav.with_suffix(".json").read_text(encoding="utf-8"))
    escrever(item, dados)
    for f in PEDACOS.glob(f"{item['id']}-*"):
        f.unlink()
    return 0


if not args._interno:
    base = [python_transcricao(), "-I", __file__, str(trabalho), "--modelo", args.modelo,
            "--prompt", args.prompt, "--_interno"]
    disp = args.dispositivo
    if disp == "auto":
        r = subprocess.run([*base, "--_sonda"], env=ambiente(), capture_output=True, text=True)
        disp = "cuda" if r.stdout.strip().endswith("cuda") else "cpu"
    print(f"dispositivo: {disp}", flush=True)
    for item in itens_alvo():
        rc = rodar_item(item, base, disp)
        if rc and disp == "cuda":
            print(f"A GPU falhou em {item['id']}. Refazendo na CPU.", flush=True)
            rc = rodar_item(item, base, "cpu")
        if rc:
            sys.exit(rc)
    sys.exit(0)

# ---------------------------------------------------------------- processo filho (venv)
import sysconfig  # noqa: E402
import warnings  # noqa: E402

warnings.filterwarnings("ignore")
sys.stdout.reconfigure(encoding="utf-8")


def preparar_gpu() -> bool:
    """Põe as DLLs do cuBLAS e do cuDNN (pacotes nvidia-* do venv) no caminho. Sem elas, devolve False."""
    nv = Path(sysconfig.get_paths()["purelib"]) / "nvidia"
    pastas = [nv / p / "bin" for p in ("cublas", "cudnn")]
    if not all(p.is_dir() for p in pastas):
        return False
    for p in pastas:
        os.add_dll_directory(str(p))
        os.environ["PATH"] = str(p) + os.pathsep + os.environ["PATH"]
    return True


if args._sonda:
    gpu = preparar_gpu()
    import ctranslate2
    print("cuda" if gpu and ctranslate2.get_cuda_device_count() > 0 else "cpu")
    sys.exit(0)

if args._dispositivo == "cuda" and not preparar_gpu():
    sys.exit("cuBLAS ou cuDNN não estão no venv. Veja a instalação no SKILL.md.")
from faster_whisper import WhisperModel  # noqa: E402


def palavras(texto: str) -> list:
    return re.findall(r"[a-zà-ú0-9]+", unicodedata.normalize("NFC", texto.lower()))


PROMPT = set(palavras(args.prompt))


def eco(texto: str) -> bool:
    """Segmento de 4 palavras ou mais, com 90% delas no prompt."""
    p = palavras(texto)
    return bool(PROMPT) and len(p) >= 4 and sum(w in PROMPT for w in p) >= 0.9 * len(p)


def transcrever(modelo, fonte: str, d0: float, prompt):
    """Devolve os segmentos, ou None quando o modelo copia o prompt em 2 segmentos."""
    segs, _ = modelo.transcribe(fonte, language="pt", word_timestamps=True, vad_filter=True, beam_size=5,
                                initial_prompt=prompt)
    dados, ecos = [], 0
    for s in segs:
        if prompt and eco(s.text):
            ecos += 1
            if ecos >= 2:
                return None
        dados.append({
            "inicio": round(s.start + d0, 2), "fim": round(s.end + d0, 2), "texto": s.text.strip(),
            "palavras": [{"p": w.word.strip(), "i": round(w.start + d0, 2), "prob": round(w.probability, 2)}
                         for w in (s.words or [])],
        })
        print(f"[{mmss(s.start + d0)}-{mmss(s.end + d0)}] {s.text.strip()}", flush=True)  # andamento
    return dados


if args._dispositivo == "cuda":
    modelo = WhisperModel(args.modelo, device="cuda", compute_type="int8_float16")
else:
    modelo = WhisperModel(args.modelo, device="cpu", compute_type="int8", cpu_threads=args._threads)
for item in itens_alvo():
    fonte = args._pedaco or item["arquivo"]
    print(f"\n### {item['id']}  {item['nome']}  ({mmss(item['duracao'])})", flush=True)
    dados = transcrever(modelo, fonte, args._deslocamento, args.prompt or None)
    if dados is None:
        print("Eco do prompt: o modelo copiou o --prompt. Refazendo este trecho sem prompt.", flush=True)
        dados = transcrever(modelo, fonte, args._deslocamento, None)
    if args._pedaco:
        Path(args._pedaco).with_suffix(".json").write_text(json.dumps(dados, ensure_ascii=False), encoding="utf-8")
    else:
        escrever(item, dados)
