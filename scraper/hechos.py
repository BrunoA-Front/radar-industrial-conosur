"""Junta las notas de distintos medios que cuentan el mismo hecho.

Sin esto, una obra con mucha prensa parece más importante que otra con una sola nota.
Dos notas son el mismo hecho si son del mismo país, con pocos días de diferencia, y además:
  A. los títulos comparten casi todas sus palabras poco comunes, o
  B. nombran la misma empresa o proyecto, en la misma etapa, sin montos que se contradigan
     y con algo de parecido en el título, o
  C. citan el mismo monto en la misma etapa (los montos grandes casi no se repiten).
Cada nota se compara contra la primera del grupo, para no encadenar hechos distintos.
"""

import math
import re
from collections import Counter
from datetime import date

from gazetteer import strip_accents

_STOP = set("""de la el los las en un una y a al del por para con que su sus se es lo como mas o e do da dos das no na nos nas em um uma ao com
para pelo pela the of millones millon mil us usd uss dolares milhoes bilhoes proyecto proyectos projeto gobierno inversion""".split())


def _tokens(title):
    t = re.sub(r"[^\w ]", " ", strip_accents(title).lower())
    return {w[:7] for w in t.split() if len(w) > 2 and w not in _STOP}


def _same_amount(a, b, tol=0.02):
    return a["moneda"] == b["moneda"] and abs(a["millones"] - b["millones"]) <= tol * max(a["millones"], b["millones"])


def agrupar(items):
    """Pone en cada nota "hecho" (id de la primera nota que lo contó). Devuelve los items."""
    order = sorted(items, key=lambda x: (x["date"], x["id"]))
    toks = {x["id"]: _tokens(x["title"]) for x in order}
    df = Counter(w for t in toks.values() for w in t)
    idf = {w: math.log(1 + len(order) / c) for w, c in df.items()}
    weight = {k: sum(idf[w] for w in t) for k, t in toks.items()}
    leaders = []
    for it in order:
        day = date.fromisoformat(it["date"][:10])
        tk, best, best_sim = toks[it["id"]], None, 0
        names = set(it["companies"]) | set(it["contractors"]) | ({it["project"]} if it["project"] else set())
        for lead, lday, lnames in reversed(leaders):
            gap = (day - lday).days
            if gap > 10:
                break
            if lead["country"] != it["country"]:
                continue
            total = weight[it["id"]] + weight[lead["id"]]
            sim = 2 * sum(idf[w] for w in tk & toks[lead["id"]]) / total if total else 0
            m1, m2 = it.get("monto"), lead.get("monto")
            amounts = _same_amount(m1, m2) if m1 and m2 else None
            stage = it.get("etapa") and it["etapa"] == lead.get("etapa")
            other_place = it["admin1"] and lead["admin1"] and it["admin1"] != lead["admin1"]
            same = (
                (sim >= 0.55 and amounts is not False)
                or (stage and names & lnames and gap <= 5 and amounts is not False and not other_place and sim >= 0.22)
                or (stage and amounts and m1["millones"] >= 100 and m1["millones"] % 100 and not other_place)
            )
            if same and sim >= best_sim:
                best, best_sim = lead, sim
        if best:
            it["hecho"] = best["id"]
        else:
            it["hecho"] = it["id"]
            leaders.append((it, day, names))
    return items
