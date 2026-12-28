"""Junta las notas en obras y dice en qué etapa está cada una, con la nota que lo prueba.

Regla de etapa de la obra:
  - manda lo último que pasó entre "en construcción" y "terminada";
  - si después de terminar se anunció o aprobó algo nuevo, es una etapa nueva de esa obra;
  - si nunca se habló de construcción, vale lo más avanzado que se haya publicado.
Se guarda cuántos medios distintos lo sostienen, para no tratar igual a un dato solo que a uno confirmado.
"""

import re
from collections import Counter, defaultdict

from gazetteer import strip_accents

ORDEN = {"anunciada": 1, "aprobada": 2, "contratando": 3, "construccion": 4, "terminada": 5}

# Tipo de obra: separa, por ejemplo, la refinería de YPF de sus pozos en la misma provincia
_ACTIVOS = [
    ("Refinería", r"refiner?ias?|refinarias?|refino"),
    ("Planta de fertilizantes", r"urea|fertilizantes?"),
    ("Parque eólico", r"eolic\w+"),
    ("Baterías", r"baterias?|bess|almacenamiento de energia"),
    ("Parque solar", r"solar(es)?|fotovoltaic\w+"),
    ("Hidrógeno", r"hidrogen\w+|e-?metanol"),
    ("Biocombustibles", r"etanol|biodiesel|biometano|biocombusti\w+"),
    ("Central eléctrica", r"termoelectric\w+|termeletric\w+|central termica|hidroelectric\w+|hidreletric\w+|represa"),
    ("Línea eléctrica", r"alta tension|lineas? de transmision|linhas? de transmissao|subestac\w+"),
    ("Oleoducto", r"oleoductos?|oleodutos?|poliductos?"),
    ("Gasoducto", r"gasoductos?|gasodutos?"),
    ("Planta de GNL", r"gnl|lng"),
    ("Proyecto de litio", r"litio|salar"),
    ("Proyecto de cobre", r"cobre"),
    ("Proyecto de oro", r"oro|ouro"),
    ("Desarrollo petrolero", r"pozos?|petroler[oa]s?|petroleo|shale|bloques?|areas?|vaca muerta|pre-?sal|fpso"),
]
_ACTIVOS_RX = [(n, re.compile(r"(?<!\w)(?:" + rx + r")(?!\w)")) for n, rx in _ACTIVOS]


# Empresas de un solo tipo de obra: "gas de Vaca Muerta" en el título no las vuelve petroleras
_GIRO = {"Profertil": "Planta de fertilizantes"}


def find_activo(title):
    t = strip_accents(title).lower()
    return next((n for n, rx in _ACTIVOS_RX if rx.search(t)), None)


# Obras para la comunidad que hace la empresa: no dicen nada del avance del proyecto
_AJENO = re.compile(r"(?<!\w)(?:jardin de infantes|escuelas?|hospital\w*|viviendas|plaza|club|becas?)(?!\w)")


def _etapa(notas):
    """(etapa, nota que lo prueba, cuántos medios lo sostienen, si ya terminó una etapa antes)"""
    ev = sorted((x for x in notas if x.get("etapa") and not _AJENO.search(strip_accents(x["title"]).lower())), key=lambda x: x["date"])
    if not ev:
        return None, None, 0, False
    fuertes = [x for x in ev if x["etapa"] in ("construccion", "terminada")]
    previa = False
    if fuertes:
        prueba = fuertes[-1]
        if prueba["etapa"] == "terminada":
            nuevas = [x for x in ev if x["date"][:10] > prueba["date"][:10] and x["etapa"] != "terminada"]
            if nuevas:
                previa, prueba = len({x["source"] for x in ev if x["etapa"] == "terminada"}) > 1, max(nuevas, key=lambda x: (ORDEN[x["etapa"]], x["date"]))
    else:
        prueba = max(ev, key=lambda x: (ORDEN[x["etapa"]], x["date"]))
    medios = {x["source"] for x in ev if x["etapa"] == prueba["etapa"]}
    return prueba["etapa"], prueba["id"], len(medios), previa


def _completar(grupos):
    """Las notas que no dicen el tipo de obra (o el lugar) van con la única obra de esa empresa que encaje."""
    for campo in (4, 3):
        for k in [k for k in grupos if k[0] == "a" and not k[campo]]:
            otros = [o for o in grupos if o[0] == "a" and o[campo] and all(o[i] == k[i] for i in range(5) if i != campo)]
            if len(otros) == 1:
                grupos[otros[0]].extend(grupos.pop(k))


def _unir_partidas(grupos):
    """Une grupos que son la misma obra: comparten empresa y país, y además un mismo hecho o un mismo monto poco común."""
    def duenos(k):
        return {k[1]} if k[0] == "a" else {c for x in grupos[k] for c in x["companies"]}

    def montos(k):
        """El monto principal: el que cita al menos la mitad de las notas con monto."""
        c = Counter((m["moneda"], m["millones"]) for x in grupos[k] if (m := x["monto"]))
        if not c:
            return set()
        m, n = c.most_common(1)[0]
        return {m} if n * 2 >= sum(c.values()) and m[1] >= 100 else set()

    def citados(k):
        """Para un proyecto con nombre propio sin monto dominante: todos los citados."""
        c = Counter((m["moneda"], m["millones"]) for x in grupos[k] if (m := x["monto"])) if k[0] == "p" else {}
        return set(c)

    def mismo_monto(k, o):
        # 6.300 y 6.393 son el mismo; dos montos redondos iguales pueden ser casualidad
        return any(a[0] == b[0] and abs(a[1] - b[1]) <= 0.02 * max(a[1], b[1]) and (a[1] % 100 or b[1] % 100)
                   for a in montos(k) for b in (montos(o) or citados(o)))

    cambio = True
    while cambio:
        cambio = False
        for k in sorted((k for k in grupos if k[0] == "a"), key=lambda k: (len(grupos[k]), k)):
            pais = grupos[k][0]["country"]
            hechos = {x["hecho"] for x in grupos[k]}
            mejor = None
            for o in grupos:
                if o == k or grupos[o][0]["country"] != pais or k[1] not in duenos(o):
                    continue
                if o[0] == "a" and len(grupos[o]) < len(grupos[k]):
                    continue
                if o[0] == "a" and k[3] and o[3] and k[3] != o[3] and k[4] != o[4]:
                    continue
                comunes = len(hechos & {x["hecho"] for x in grupos[o]})
                if comunes * 2 >= len(hechos) or mismo_monto(k, o) or (k[0] == o[0] and k[4] == o[4] == "Planta de fertilizantes"):
                    if mejor is None or (o[0] == "p", len(grupos[o])) > (mejor[0] == "p", len(grupos[mejor])):
                        mejor = o
            if mejor:
                grupos[mejor].extend(grupos.pop(k))
                cambio = True
                break


def armar_obras(items, nombre_pais):
    """Pone "obra" en cada nota y devuelve {id: ficha}. Sin proyecto ni empresa conocida: obra = None."""
    lider = {x["id"]: x for x in items}
    grupos = defaultdict(list)
    for it in items:
        dueno = (it["companies"] or it["contractors"] or [""])[0]
        activo = _GIRO.get(dueno) or find_activo(it["title"]) or find_activo(lider.get(it["hecho"], it)["title"])
        it["obra"] = None
        if it["project"]:
            grupos[("p", it["project"])].append(it)
        elif dueno:
            grupos[("a", dueno, it["country"], it["admin1"] or "", activo or "")].append(it)
    _completar(grupos)
    _unir_partidas(grupos)
    _completar(grupos)
    fichas = {}
    for k, notas in grupos.items():
        oid = "|".join(k)
        for x in notas:
            x["obra"] = oid
        if k[0] == "p":
            nombre = k[1]
        else:
            lugar = k[3] or nombre_pais(k[2])
            nombre = f"{k[4]} de {k[1]} en {lugar}" if k[4] else f"{k[1]} en {lugar}"
        etapa, prueba, medios, previa = _etapa(notas)
        montos = Counter(f'{x["monto"]["moneda"]}|{x["monto"]["millones"]:g}' for x in {n["hecho"]: n for n in notas if n["monto"]}.values())
        # Varios hechos con montos distintos y sin nombre propio: no es una obra, son varias de la misma empresa
        varias = k[0] == "a" and len([m for m in montos if not m.endswith("00")]) >= 3
        if varias:
            nombre, montos = f"{k[1]} en {k[3] or nombre_pais(k[2])}, varios proyectos", None
        fichas[oid] = {"nombre": nombre, "varias": varias, "etapa": etapa, "prueba": prueba, "medios": medios, "previa": previa,
                       "monto": montos.most_common(1)[0][0] if montos else None}
    return fichas
