"""Mide cuánto acierta scraper/etapas.py. Correr: python tests/evaluacion/evaluar.py"""
import json
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scraper"))
from etapas import find_etapa  # noqa: E402


def wilson(k, n, z=1.96):
    p, d = k / n, 1 + z * z / n
    c, r = p + z * z / (2 * n), z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return f"{k}/{n} ({(c - r) / d:.0%} a {(c + r) / d:.0%})"


casos = json.loads((Path(__file__).parent / "etapas_150.json").read_text(encoding="utf-8"))
dicho = [(c["etapa"], find_etapa(c["titulo"])) for c in casos]
con_etapa = [(real, d) for real, d in dicho if d]
print("Cuando dice una etapa, acierta:", wilson(sum(r == d for r, d in con_etapa), len(con_etapa)))
print("Acierto total, contando cuando no dice nada:", wilson(sum(r == d for r, d in dicho), len(dicho)))
for e in ("anunciada", "aprobada", "contratando", "construccion", "terminada"):
    reales = [d for r, d in dicho if r == e]
    print(f"  {e}: encontró", wilson(sum(d == e for d in reales), len(reales)))
