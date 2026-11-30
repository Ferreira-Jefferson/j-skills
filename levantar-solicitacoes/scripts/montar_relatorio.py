"""Monta o relatório HTML (um arquivo só) a partir do solicitacoes.json.

Uso:  python montar_relatorio.py <pasta_de_trabalho>
Lê:   <trabalho>/solicitacoes.json, <trabalho>/inventario.json,
      <trabalho>/transcricoes/<ID>.txt e <trabalho>/frames/<print>.jpg
Grava: <trabalho>/relatorio.html (prints embutidos como data URI)

Cada print do JSON aponta só o nome do arquivo em frames/ (campo "arquivo").
"""
import base64
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # roda também com python -I
from comum import SKILL, mmss

trabalho = Path(sys.argv[1])
dados = json.loads((trabalho / "solicitacoes.json").read_text(encoding="utf-8"))
inventario = json.loads((trabalho / "inventario.json").read_text(encoding="utf-8"))

# Prints: embute cada imagem para o HTML funcionar sozinho.
faltando = []
for s in dados.get("solicitacoes", []):
    for p in s.get("prints", []):
        img = trabalho / "frames" / p["arquivo"]
        if not img.exists():
            faltando.append(str(img))
            continue
        tipo = "image/png" if img.suffix.lower() == ".png" else "image/jpeg"
        p["src"] = f"data:{tipo};base64," + base64.b64encode(img.read_bytes()).decode()
if faltando:
    sys.exit("Prints não encontrados:\n  " + "\n  ".join(faltando))

TELEFONE = re.compile(r"\(?\+?\d[\d\s().-]{8,}\d")


def eh_telefone(t: str) -> bool:
    """10 a 13 dígitos em até 5 grupos. Não é data ISO nem milhar (1.000.000)."""
    grupos = re.findall(r"\d+", t)
    seps = set(re.findall(r"[^\d]+", t.strip("(+")))
    return (10 <= sum(map(len, grupos)) <= 13 and len(grupos) <= 5
            and not re.search(r"\d{4}-\d{2}-\d{2}", t) and seps != {"."})


def segundos(t: str) -> int:
    p = [int(x) for x in t.split(":")]
    return p[0] * 60 + p[1] if len(p) == 2 else p[0] * 3600 + p[1] * 60 + p[2]


def privado(texto: str, trechos: list[dict]) -> str:
    """Tira da transcrição embutida os telefones e os trechos marcados em "omitir"."""
    texto = TELEFONE.sub(lambda m: "[telefone removido]" if eh_telefone(m[0]) else m[0], texto)
    if not trechos:
        return texto
    saida, avisados = [], set()
    for linha in texto.splitlines():
        ini = re.match(r"\[(\d+:\d+)", linha)
        t = segundos(ini[1]) if ini else -1
        dentro = next((k for k, o in enumerate(trechos) if segundos(o["de"]) <= t <= segundos(o["ate"])), None)
        if dentro is None:
            saida.append(linha)
        elif dentro not in avisados:
            avisados.add(dentro)
            o = trechos[dentro]
            saida.append(f"[{o['de']}-{o['ate']}] (trecho omitido: {o.get('motivo', 'fora do assunto')})")
    return "\n".join(saida)


# Mídias: junta inventário, assunto (do JSON) e transcrição.
assuntos = {m["id"]: m.get("assunto", "") for m in dados.get("midias", []) if "id" in m}
omitir = {m["id"]: m.get("omitir", []) for m in dados.get("midias", []) if "id" in m}
midias = []
for i in inventario:
    m = {"nome": i["nome"], "md5": i.get("md5", "")}
    if "copia_de" in i:
        m["copia_de"] = i["copia_de"]
        m["tipo_copia"] = i.get("tipo_copia", "exata")
    else:
        m.update(id=i["id"], duracao_txt=mmss(i["duracao"]), assunto=assuntos.get(i["id"], ""))
        for campo in ("provavel_copia_de", "semelhanca_quadros", "correlacao_audio"):
            if i.get(campo) is not None:
                m[campo] = i[campo]
        txt = trabalho / "transcricoes" / f"{i['id']}.txt"
        if txt.exists():
            m["transcricao"] = privado(txt.read_text(encoding="utf-8"), omitir.get(i["id"], []))
    midias.append(m)
dados["midias"] = midias

# Nome do arquivo de cada ID (e das cópias), para o relatório citar onde cada coisa está.
arquivos = {i["id"]: {"nome": i["nome"], "copias": []} for i in inventario if "id" in i}
for i in inventario:
    if "copia_de" in i:
        arquivos[i["copia_de"]]["copias"].append(i["nome"])
dados["arquivos"] = arquivos

modelo = (SKILL / "assets" / "template.html").read_text(encoding="utf-8")
blob = json.dumps(dados, ensure_ascii=False).replace("</", "<\\/")
titulo = dados.get("titulo", "Solicitações").replace("<", "").replace(">", "")
html = modelo.replace("__TITULO__", titulo, 1).replace("__DADOS__", blob, 1)
destino = trabalho / "relatorio.html"
destino.write_text(html, encoding="utf-8")
print(f"ok {destino} ({destino.stat().st_size // 1024} KB, {len(dados.get('solicitacoes', []))} solicitações)")
