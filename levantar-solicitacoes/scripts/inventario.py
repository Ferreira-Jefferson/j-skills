"""Lista as mídias de uma pasta, identifica as repetidas e dá um ID a cada uma.

Uso:  python inventario.py <pasta_ou_arquivo> [<pasta_ou_arquivo>...] <pasta_de_trabalho>
Saída: <pasta_de_trabalho>/inventario.json e um resumo na tela.

IDs: V1, V2... para vídeo e A1, A2... para áudio, na ordem natural dos nomes
(no WhatsApp, a ordem dos nomes é a ordem de envio).

Mídia nova num levantamento que já existe: rode de novo com as entradas antigas
e as novas. Os arquivos do inventario.json anterior mantêm o ID. Os novos
ganham os IDs seguintes. Assim o solicitacoes.json continua certo.

Nome parecido não prova nada. O script compara o conteúdo em três níveis:

  exata          md5 do arquivo igual. Mesmos bytes. Não ganha ID; o
                 relatório lista o arquivo como cópia do original.
  mesmo_conteudo md5 do vídeo e do áudio decodificados iguais, com bytes
                 diferentes (outro contêiner ou metadados). Também não ganha ID.
  provavel       Duração parecida, quadros parecidos e mesmo envelope de áudio
                 (ex.: o WhatsApp recomprimiu ao reencaminhar). GANHA ID e é
                 transcrito, porque pode ter um corte diferente. Confirme
                 comparando as transcrições e as folhas de contato.
"""
import hashlib
import json
import math
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # roda também com python -I
from comum import EXT_AUDIO, EXT_VIDEO, chave_natural, duracao, ffmpeg, mmss

LIMIAR_QUADROS = 0.93   # semelhança média dos quadros (0 a 1)
LIMIAR_AUDIO = 0.85     # correlação do envelope de áudio (-1 a 1)
TOLERANCIA_DURACAO = 1.0  # segundos
N_QUADROS = 8


def ff(args: list[str]) -> bytes:
    return subprocess.run([ffmpeg(), "-v", "error", *args], capture_output=True).stdout


def md5_arquivo(a: Path) -> str:
    h = hashlib.md5()
    with a.open("rb") as f:
        for bloco in iter(lambda: f.read(1 << 20), b""):
            h.update(bloco)
    return h.hexdigest()


def md5_decodificado(a: Path) -> str:
    """md5 do vídeo e do áudio decodificados: ignora contêiner e metadados."""
    v = ff(["-i", str(a), "-map", "0:v?", "-f", "md5", "-"]).decode().strip()
    s = ff(["-i", str(a), "-map", "0:a?", "-f", "md5", "-"]).decode().strip()
    return f"{v}|{s}"


def assinatura_quadros(a: Path, dur: float) -> list[bytes]:
    """N quadros em cinza, 32x18, em pontos fixos da duração."""
    quadros = []
    for k in range(N_QUADROS):
        t = dur * (k + 0.5) / N_QUADROS
        q = ff(["-ss", f"{t:.2f}", "-i", str(a), "-frames:v", "1", "-vf", "scale=32:18,format=gray", "-f", "rawvideo", "-"])
        if len(q) == 32 * 18:
            quadros.append(q)
    return quadros


def assinatura_audio(a: Path) -> list[float]:
    """Envelope de volume: RMS a cada 0,25 s, em mono 2 kHz."""
    pcm = ff(["-i", str(a), "-vn", "-ac", "1", "-ar", "2000", "-f", "s16le", "-"])
    amostras = [int.from_bytes(pcm[i:i + 2], "little", signed=True) for i in range(0, len(pcm) - 1, 2)]
    janela = 500
    return [math.sqrt(sum(x * x for x in amostras[i:i + janela]) / janela) for i in range(0, len(amostras) - janela + 1, janela)]


def sim_quadros(a: list[bytes], b: list[bytes]) -> float | None:
    if not a or not b or len(a) != len(b):
        return None
    dif = [sum(abs(x - y) for x, y in zip(qa, qb)) / len(qa) for qa, qb in zip(a, b)]
    return 1 - (sum(dif) / len(dif)) / 255


def correlacao(a: list[float], b: list[float]) -> float | None:
    n = min(len(a), len(b))
    if n < 4:
        return None
    a, b = a[:n], b[:n]
    ma, mb = sum(a) / n, sum(b) / n
    cov = sum((x - ma) * (y - mb) for x, y in zip(a, b))
    va = math.sqrt(sum((x - ma) ** 2 for x in a))
    vb = math.sqrt(sum((y - mb) ** 2 for y in b))
    return cov / (va * vb) if va and vb else None


if len(sys.argv) < 3:
    sys.exit(__doc__)
*entradas, trabalho = [Path(x) for x in sys.argv[1:]]
trabalho.mkdir(parents=True, exist_ok=True)
achados = []
for e in entradas:
    achados += [a for a in (sorted(e.iterdir()) if e.is_dir() else [e]) if a.suffix.lower() in EXT_VIDEO | EXT_AUDIO]
achados = list(dict.fromkeys(a.resolve() for a in achados))

# Quem já estava no inventário anterior vem primeiro, na mesma ordem: mantém o ID.
anterior = trabalho / "inventario.json"
ordem_antiga = {}
if anterior.exists():
    ordem_antiga = {Path(i["arquivo"]).resolve(): n for n, i in enumerate(json.loads(anterior.read_text(encoding="utf-8")))}
arquivos = sorted(achados, key=lambda a: (0, ordem_antiga[a]) if a in ordem_antiga else (1, chave_natural(a.name)))

originais: list[dict] = []   # itens com ID, com as assinaturas em memória
itens: list[dict] = []
nv = na = 0
for a in arquivos:
    md5 = md5_arquivo(a)
    dur = duracao(a)
    eh_video = a.suffix.lower() in EXT_VIDEO
    base = {"arquivo": str(a), "nome": a.name, "md5": md5}

    # 1. Mesmos bytes.
    orig = next((o for o in originais if o["md5"] == md5), None)
    if orig:
        itens.append({**base, "copia_de": orig["id"], "tipo_copia": "exata"})
        continue

    # 2. Mesmo conteúdo decodificado (só compara com quem tem a mesma duração).
    candidatos = [o for o in originais if abs(o["duracao"] - dur) <= TOLERANCIA_DURACAO]
    dec = md5_decodificado(a) if any(abs(o["duracao"] - dur) < 0.1 for o in candidatos) else None
    orig = next((o for o in candidatos if dec and o.setdefault("_dec", md5_decodificado(Path(o["arquivo"]))) == dec), None)
    if orig:
        itens.append({**base, "copia_de": orig["id"], "tipo_copia": "mesmo_conteudo"})
        continue

    # 3. Provável cópia recomprimida: quadros e áudio parecidos.
    #    As assinaturas só são lidas quando há candidato (vídeo longo demora).
    quadros = assinatura_quadros(a, dur) if eh_video and candidatos else []
    audio = assinatura_audio(a) if candidatos else []
    provavel = None
    for o in candidatos:
        if "_audio" not in o:
            o["_quadros"] = assinatura_quadros(Path(o["arquivo"]), o["duracao"]) if o["tipo"] == "video" else []
            o["_audio"] = assinatura_audio(Path(o["arquivo"]))
        sq = sim_quadros(quadros, o["_quadros"]) if eh_video and o["tipo"] == "video" else None
        sa = correlacao(audio, o["_audio"])
        visual_ok = sq is None or sq >= LIMIAR_QUADROS
        audio_ok = sa is None or sa >= LIMIAR_AUDIO
        tem_prova = sq is not None or sa is not None
        if tem_prova and visual_ok and audio_ok:
            provavel = {"provavel_copia_de": o["id"], "semelhanca_quadros": round(sq, 3) if sq is not None else None, "correlacao_audio": round(sa, 3) if sa is not None else None}
            break

    if eh_video:
        nv += 1
        ident = f"V{nv}"
    else:
        na += 1
        ident = f"A{na}"
    item = {**base, "id": ident, "tipo": "video" if eh_video else "audio", "duracao": round(dur, 2), **(provavel or {})}
    itens.append(item)
    originais.append({**item, **({"_quadros": quadros, "_audio": audio} if candidatos else {})})

(trabalho / "inventario.json").write_text(json.dumps(itens, ensure_ascii=False, indent=1), encoding="utf-8")

ROTULO = {"exata": "cópia exata (mesmos bytes)", "mesmo_conteudo": "mesmo conteúdo (vídeo e áudio decodificados iguais)"}
for i in itens:
    if "copia_de" in i:
        print(f"  = {i['copia_de']:<3} {i['nome']}  [{ROTULO[i['tipo_copia']]}]")
    else:
        extra = ""
        if "provavel_copia_de" in i:
            extra = f"  [PROVÁVEL cópia de {i['provavel_copia_de']}: quadros {i['semelhanca_quadros']}, áudio {i['correlacao_audio']}. Confirme.]"
        print(f"{i['id']:>5}  {mmss(i['duracao'])}  {i['nome']}{extra}")
unicos = [i for i in itens if "id" in i]
print(f"\n{len(unicos)} com ID, {len(itens) - len(unicos)} cópias sem ID, "
      f"{sum(1 for i in unicos if 'provavel_copia_de' in i)} prováveis cópias para confirmar, "
      f"{mmss(sum(i['duracao'] for i in unicos))} no total.")
