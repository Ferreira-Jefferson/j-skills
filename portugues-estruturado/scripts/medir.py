#!/usr/bin/env python3
"""Mede um texto em português contra as regras medidas (grupo B) da skill
portugues-estruturado.

Uso:
    python -I medir.py <arquivo>... [--todas] [--json]
    python -I medir.py -            (lê da entrada padrão)

Aceita .md, .txt e .html. Ignora código, tabelas, títulos e texto entre aspas
(citação). Um trecho de código, um caminho ou uma URL conta como uma palavra.

Código de saída: 0 = todas as metas no piso ou acima; 1 = alguma meta abaixo do
piso; 2 = erro de uso.

O script só aponta candidatos. Quem escreve julga cada caso com a lista de
quebras permitidas da skill.
"""
from __future__ import annotations

import html
import json
import re
import sys
from pathlib import Path

# Metas da skill (SKILL.md, grupo B).
PISO = 0.80  # abaixo disto, reescreva o texto
ALVO = 0.90  # meta desejada
LIMITE_PASSO = 20  # ASD-STE100: frase de procedimento
LIMITE_DESCRICAO = 25  # ASD-STE100: frase descritiva
TETO = 30  # nenhuma frase acima disto, salvo citação
MAX_FRASES_PARAGRAFO = 6  # ASD-STE100: parágrafo descritivo

# Abreviações cujo ponto não fecha a frase.
ABREVIACOES = [
    "ex", "p.ex", "e.g", "i.e", "etc", "sr", "sra", "dr", "dra", "art", "arts",
    "nº", "n", "pág", "págs", "fl", "fls", "vs", "aprox", "obs", "min", "máx",
    "mín", "séc", "tel", "av",
]

PARTICIPIOS_IRREGULARES = (
    "feito|feitos|feita|feitas|dito|dita|ditos|ditas|escrito|escrita|escritos|"
    "escritas|aberto|aberta|abertos|abertas|posto|posta|postos|postas|visto|"
    "vista|vistos|vistas|coberto|coberta|pago|paga|pagos|pagas|aceito|aceita|"
    "entregue|entregues|impresso|impressa|suspenso|suspensa|eleito|eleita"
)

RE_PASSIVA = re.compile(
    r"\b(?:é|são|foi|foram|será|serão|era|eram|seja|sejam|fosse|fossem|sendo|"
    r"sido|ser)\s+(?:\w+\s+)?"
    r"(?:(?![\wí]*[áéóâêôãõ])\w+(?:ad|id)[oa]s?|" + PARTICIPIOS_IRREGULARES + r")\b",
    re.IGNORECASE,
)
# Passiva sintética ("cria-se", "verifica-se"). Imperativos reflexivos
# ("lembre-se") também casam; o relatório avisa que é candidato.
RE_SE = re.compile(r"\b\w+[aei]-se\b", re.IGNORECASE)
RE_GERUNDIO = re.compile(
    r"\b(?:vai|vão|irá|irão|vamos|estarei|estará|estaremos|estarão|fica|ficam)"
    r"\s+(?:estar\s+|ficar\s+|sendo\s+)?\w+ndo\b",
    re.IGNORECASE,
)
RE_EMPILHADO = re.compile(r"(?:\b(?:de|do|da|dos|das)\s+\w+\s+){3,}", re.IGNORECASE)
RE_DUAS_IDEIAS = re.compile(r",\s*mas\b|\bporque\b|\bpois\b|\bsendo que\b|;", re.IGNORECASE)

PALAVRAS_EVITAR = [
    r"realiz\w*", r"efetu\w*", r"proced\w*\s+(?:com|a|ao)\b", r"utiliz\w*",
    r"possu\w*", r"disponibiliz\w*", r"viabiliz\w*", r"providenci\w*",
    r"a fim de", r"com o objetivo de", r"visando", r"no sentido de",
    r"de forma a", r"em virtude de", r"tendo em vista", r"no que tange",
    r"no que diz respeito", r"a nível de", r"encontra-se", r"encontram-se",
    r"basicamente", r"simplesmente", r"na verdade", r"de certa forma",
]
RE_EVITAR = re.compile(r"\b(?:" + "|".join(PALAVRAS_EVITAR) + r")", re.IGNORECASE)

RE_PALAVRA = re.compile(r"[0-9A-Za-zÀ-ÿ_]+(?:[-'’][0-9A-Za-zÀ-ÿ_]+)*")
RE_LISTA = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+")


def ler(origem: str) -> tuple[str, str]:
    if origem == "-":
        return sys.stdin.read(), "md"
    caminho = Path(origem)
    texto = caminho.read_text(encoding="utf-8", errors="replace")
    tipo = "html" if caminho.suffix.lower() in {".html", ".htm"} else "md"
    return texto, tipo


def html_para_linhas(texto: str) -> str:
    texto = re.sub(r"(?is)<(script|style|svg|head)\b.*?</\1>", " ", texto)
    texto = re.sub(r"(?is)<(pre|code)\b.*?</\1>", " TRECHO ", texto)
    texto = re.sub(r"(?is)<!--.*?-->", " ", texto)
    # Título não é frase: vira linha "# ..." e o leitor de markdown pula.
    texto = re.sub(r"(?is)<h[1-6]\b[^>]*>(.*?)</h[1-6]>", lambda m: "\n\n# " + re.sub(r"\s+", " ", m.group(1)) + "\n\n", texto)
    texto = re.sub(r"(?i)<\s*(br|/p|/div|/li|/h[1-6]|/tr|/td|/th|/section|/article)\s*/?>", "\n\n", texto)
    texto = re.sub(r"(?i)<\s*li\b[^>]*>", "\n- ", texto)
    texto = re.sub(r"<[^>]+>", " ", texto)
    return html.unescape(texto)


def limpar_inline(linha: str) -> str:
    linha = re.sub(r"`[^`]*`", " TRECHO ", linha)
    linha = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", linha)
    linha = re.sub(r"https?://\S+", " TRECHO ", linha)
    linha = re.sub(r"(?<!\w)[~/\\]?(?:[\w.-]+[/\\])+[\w.-]+", " TRECHO ", linha)
    linha = re.sub(r"[*_]{1,3}([^*_]+)[*_]{1,3}", r"\1", linha)
    return linha


def citacoes_para_token(texto: str) -> str:
    # Texto entre aspas é citação ou exemplo: não conta para as metas.
    texto = re.sub(r"“[^”]*”", " CITAÇÃO ", texto)
    return re.sub(r"\"[^\"]*\"", " CITAÇÃO ", texto)


def blocos(texto: str, tipo: str) -> list[dict]:
    """Agrupa o texto em parágrafos e itens de lista, com a linha de início."""
    if tipo == "html":
        texto = html_para_linhas(texto)
    else:
        texto = re.sub(r"\A---\n.*?\n---\n", lambda m: "\n" * m.group(0).count("\n"), texto, flags=re.S)
    linhas = texto.splitlines()
    saida: list[dict] = []
    atual: dict | None = None
    em_codigo = False

    def fechar() -> None:
        nonlocal atual
        if atual and atual["texto"].strip():
            saida.append(atual)
        atual = None

    for numero, bruta in enumerate(linhas, start=1):
        linha = bruta.rstrip()
        if re.match(r"^\s*(```|~~~)", linha):
            em_codigo = not em_codigo
            fechar()
            continue
        if em_codigo:
            continue
        if not linha.strip() or linha.lstrip().startswith(("#", "|", "<!--", ">")) or re.match(r"^\s*[-=*_]{3,}\s*$", linha):
            fechar()
            continue
        if RE_LISTA.match(linha):
            fechar()
            atual = {"linha": numero, "lista": True, "texto": RE_LISTA.sub("", linha)}
            continue
        if atual is None:
            atual = {"linha": numero, "lista": False, "texto": linha.strip()}
        else:
            atual["texto"] += " " + linha.strip()
    fechar()
    return saida


def frases(texto: str) -> list[str]:
    texto = citacoes_para_token(limpar_inline(texto))
    for abrev in ABREVIACOES:
        texto = re.sub(r"\b" + re.escape(abrev) + r"\.", abrev.replace(".", "§") + "§", texto, flags=re.IGNORECASE)
    partes = re.split(r"(?<=[.!?])\s+(?=[\"“(A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9])", texto)
    saida = []
    for parte in partes:
        palavras = RE_PALAVRA.findall(parte)
        # Frase feita só de código ou citação não conta.
        if palavras and any(p not in {"TRECHO", "CITAÇÃO"} for p in palavras):
            saida.append(parte.replace("§", ".").strip())
    return saida


def alertas(frase: str, palavras: int) -> list[str]:
    achados = []
    if RE_PASSIVA.search(frase):
        achados.append("passiva: " + RE_PASSIVA.search(frase).group(0))
    if RE_SE.search(frase):
        achados.append("passiva com -se (ou imperativo reflexivo): " + RE_SE.search(frase).group(0))
    if RE_GERUNDIO.search(frase):
        achados.append("gerúndio encadeado: " + RE_GERUNDIO.search(frase).group(0))
    if RE_EMPILHADO.search(frase):
        achados.append("substantivos empilhados: " + RE_EMPILHADO.search(frase).group(0).strip())
    if RE_EVITAR.search(frase):
        achados.append("palavra a trocar: " + RE_EVITAR.search(frase).group(0))
    if palavras > 15 and RE_DUAS_IDEIAS.search(frase):
        achados.append("duas ideias? " + RE_DUAS_IDEIAS.search(frase).group(0).strip())
    return achados


def medir(texto: str, tipo: str) -> dict:
    itens = []
    paragrafos = []
    for bloco in blocos(texto, tipo):
        lista = frases(bloco["texto"])
        if not bloco["lista"]:
            paragrafos.append({"linha": bloco["linha"], "frases": len(lista)})
        limite = LIMITE_PASSO if bloco["lista"] else LIMITE_DESCRICAO
        for frase in lista:
            n = len(RE_PALAVRA.findall(frase))
            itens.append({
                "linha": bloco["linha"],
                "frase": frase,
                "palavras": n,
                "limite": limite,
                "alertas": alertas(frase, n),
            })

    total = len(itens) or 1
    dentro = sum(1 for i in itens if i["palavras"] <= i["limite"])
    acima_teto = [i for i in itens if i["palavras"] > TETO]
    sem_alerta = sum(1 for i in itens if not i["alertas"])
    total_par = len(paragrafos) or 1
    par_ok = sum(1 for p in paragrafos if p["frases"] <= MAX_FRASES_PARAGRAFO)

    metas = [
        {"meta": f"Frases no limite ({LIMITE_PASSO} em lista, {LIMITE_DESCRICAO} em texto corrido)", "valor": dentro / total},
        {"meta": "Frases sem alerta de estilo (passiva, troca, gerúndio, empilhado, duas ideias)", "valor": sem_alerta / total},
        {"meta": f"Parágrafos com até {MAX_FRASES_PARAGRAFO} frases", "valor": par_ok / total_par},
    ]
    passou = all(m["valor"] >= PISO for m in metas) and not acima_teto
    return {
        "frases": len(itens),
        "paragrafos": len(paragrafos),
        "metas": metas,
        "acima_do_teto": acima_teto,
        "longas": [i for i in itens if i["limite"] < i["palavras"] <= TETO],
        "com_alerta": [i for i in itens if i["alertas"]],
        "paragrafos_longos": [p for p in paragrafos if p["frases"] > MAX_FRASES_PARAGRAFO],
        "passou": passou,
        "no_alvo": passou and all(m["valor"] >= ALVO for m in metas),
    }


def situacao(valor: float) -> str:
    if valor >= ALVO:
        return "alvo"
    if valor >= PISO:
        return "piso"
    return "ABAIXO"


def resumo_frase(frase: str, limite: int = 110) -> str:
    return frase if len(frase) <= limite else frase[: limite - 1] + "…"


def imprimir(nome: str, r: dict, todas: bool) -> None:
    print(f"\n== {nome}: {r['frases']} frases, {r['paragrafos']} parágrafos")
    for m in r["metas"]:
        print(f"  {situacao(m['valor']):6} {m['valor']:6.0%}  {m['meta']}")
    teto = "ok" if not r["acima_do_teto"] else f"{len(r['acima_do_teto'])} frase(s) acima"
    print(f"  {'ok' if not r['acima_do_teto'] else 'ABAIXO':6} {'':6}  Teto de {TETO} palavras: {teto}")
    veredito = "no alvo (90%)" if r["no_alvo"] else "no piso (80%)" if r["passou"] else "abaixo do piso: reescreva"
    print(f"  Resultado: {veredito}")

    limite_lista = None if todas else 15
    secoes = [
        ("Acima do teto", r["acima_do_teto"], lambda i: f"{i['palavras']} palavras"),
        ("Acima do limite", r["longas"], lambda i: f"{i['palavras']}/{i['limite']} palavras"),
        ("Alertas de estilo", r["com_alerta"], lambda i: "; ".join(i["alertas"])),
    ]
    for titulo, lista, motivo in secoes:
        if not lista:
            continue
        print(f"\n  {titulo} ({len(lista)}):")
        for i in lista[:limite_lista]:
            print(f"    L{i['linha']}: {motivo(i)}\n      {resumo_frase(i['frase'])}")
        if limite_lista and len(lista) > limite_lista:
            print(f"    … mais {len(lista) - limite_lista}. Use --todas para ver tudo.")
    if r["paragrafos_longos"]:
        linhas = ", ".join(f"L{p['linha']} ({p['frases']})" for p in r["paragrafos_longos"])
        print(f"\n  Parágrafos longos: {linhas}")


def main(argv: list[str]) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8")
    todas = "--todas" in argv
    como_json = "--json" in argv
    origens = [a for a in argv if a not in {"--todas", "--json"}]
    if not origens or "-h" in origens or "--help" in origens:
        print(__doc__)
        return 2

    resultados = {}
    for origem in origens:
        try:
            texto, tipo = ler(origem)
        except OSError as erro:
            print(f"Não consegui ler {origem}: {erro}", file=sys.stderr)
            return 2
        resultados[origem] = medir(texto, tipo)

    if como_json:
        print(json.dumps(resultados, ensure_ascii=False, indent=2))
    else:
        for nome, r in resultados.items():
            imprimir(nome, r, todas)
    return 0 if all(r["passou"] for r in resultados.values()) else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
