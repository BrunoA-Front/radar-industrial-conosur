"""Lee el monto de inversión que figura en el título de una noticia.

Devuelve {"moneda": "US$" | "R$", "millones": número} o None. Solo cuenta si el título
dice la unidad (millones, mil millones, bilhões...): "US$ 100" suelto suele ser un precio.
"""

import re

from gazetteer import strip_accents

_RX = re.compile(
    r"(?P<mon>u\$s|us\$|u\$d|usd|r\$)\s*(?P<num>\d[\d.,]*)\s*"
    r"(?P<uni>mil\s+mill\w+|mil\s+milh\w+|bilh\w+|bi\b|mill\w+|milh\w+|mi\b|mm?\b)", re.I)


def _numero(texto):
    texto = texto.strip(".,")
    if re.fullmatch(r"\d{1,3}([.,]\d{3})+", texto):   # 23.068 o 76,000: separador de miles
        return float(re.sub(r"[.,]", "", texto))
    if "." in texto and "," in texto:                 # 1.234,5
        texto = texto.replace(".", "")
    try:
        return float(texto.replace(",", "."))
    except ValueError:
        return None


def find_monto(title):
    m = _RX.search(strip_accents(title))
    if not m:
        return None
    n = _numero(m["num"])
    if not n:
        return None
    unidad = m["uni"].lower()
    if unidad.startswith(("mil ", "bi")):
        n *= 1000
    return {"moneda": "R$" if m["mon"].lower() == "r$" else "US$", "millones": round(n, 1)}
