"""En qué etapa está la obra que cuenta una noticia, según lo que dice el título.

Devuelve "anunciada", "aprobada", "contratando", "construccion", "terminada" o None.
None = el título no alcanza para saberlo. No se adivina: esas notas no cuentan como oportunidad.

El orden importa: una nota que dice "aprobaron la inversión y ya comenzó la obra" es construcción.
Los aciertos se miden con tests/evaluacion (muestra aparte, no usada para escribir estas reglas).
"""

import re

from gazetteer import strip_accents

ETAPAS = ("anunciada", "aprobada", "contratando", "construccion", "terminada")


def _rx(words):
    return re.compile(r"(?<![\w])(?:" + "|".join(words) + r")(?![\w])")


# Tiene que hablar de algo físico (o de un proyecto dentro del RIGI)
_ACTIVO = _rx([
    r"plantas?", r"megaplantas?", r"proyectos?", r"megaproyectos?", r"projetos?", r"obras?", r"usinas?", r"parques?", r"central(es)?",
    r"mina", r"minas(?! gerais)", r"\w*ductos?", r"\w*dutos?", r"refiner?ias?", r"refinarias?", r"fabricas?", r"terminal(es)?",
    r"plataformas?", r"fpso", r"flng", r"gnl", r"lng", r"rigi", r"pozos?", r"areas?", r"bloques?", r"represas?", r"subestac\w+",
    r"lineas?", r"linhas?", r"trenes", r"concentradora", r"metalurgica", r"unidades?", r"ampliaci?[oa]n?\w*", r"yacimiento",
    r"construccion", r"construcao", r"red de gas", r"litio", r"cobre",
])

_CONSTRUCCION = _rx([
    r"(comenz\w+|comienzan?|arranc\w+|inici(o|aron|an?|ou|am)|empez\w+|empiezan?|comec\w+)( \w+){0,2} (construccion|construcao|obras?|montaje)(?! en 20)",
    r"en (plena )?construccion", r"em construcao", r"en obra", r"construyen?", r"constroi", r"esta(n)? construyendo",
    r"avanzan?( \w+){0,3} (construccion|obras?|montaje|ampliacion|instalacion|gasoducto|oleoducto)",
    r"avanca(m)?( \w+){0,3} (construcao|obras?)", r"acelera(n)? (la construccion|las obras)",
    r"\d+(,\d+)? ?% (de avance|de la obra|das obras)", r"avance del? \d+ ?%",
])
# "Cuándo comenzaría la construcción": todavía no empezó
_NO_CONSTRUCCION = _rx([r"(comenzar|empezar|iniciar|arrancar)(a|an|ia|ian)( \w+){0,2} (construccion|obras?|montaje)"])
_CONTRATANDO = _rx([
    r"licitan?", r"licitar\w*", r"licitacion(es)?", r"licitac(ao|oes)", r"adjudic\w+", r"contratos? epc", r"ofertas para (construir|la obra)",
    r"precalific\w+", r"(firm|assin)\w+( \w+){0,3} contrato( \w+){0,2} para (construir|la construccion|la obra)",
])
_NO_CONTRATANDO = _rx([r"(suspend\w+|tras|cancel\w+|despues de)( \w+){0,2} licitacion( anterior)?", r"(areas|bloques|beneficios?|fondos|subsidios?|becas)( \w+){0,2} adjudic\w+", r"corfo"])
_TERMINADA = _rx([
    r"inaugur(o|a|an|aron|ou|aram|ad[oa]s?)", r"inauguracion", r"(puso|pone|pusieron|puesta|puestas) en marcha",
    r"(complet|finaliz|culmin)(o|aron|ou)", r"conclu(yo|yeron|iu|i|yen?)", r"entr(o|a|ou) (en|em) (operacion|operacao|funcionamiento|produccion)",
    r"(inici|comenz|empez)\w+( la)? (produccion|producao|operacion|operaciones)", r"alcanza (su )?capacidad nominal",
    r"ativa(ram)?", r"ativou", r"abre( \w+){0,2} usina",
])
_NO_TERMINADA = _rx([
    r"(complet|finaliz|culmin|conclu)\w+( \w+){0,2} (paro|parada|estudios?|venta|compra|adquisicion|ingenieria|perforacion|financ\w+|negociacion\w*|trimestre|ano)",
    r"(preve|planea|espera|proyecta|busca|antes de|para) (inaugurar|la inauguracion|la puesta en marcha)",
])
_APROBADA = _rx([
    r"aprob(o|aron|ado|ada|ou|aram)", r"aprueban?", r"aprovou", r"aprovad[oa]", r"aprobacion", r"aval(an?|o|aron)", r"autoriz(o|aron|an?|ado|ada|ou)", r"autorizacao",
    r"oficializ\w+", r"formaliz\w+", r"admiten?", r"luz verde", r"(ingres|entr)(o|a|an) (al|en el|no) rigi", r"ingreso al rigi",
    r"(obtuvo|obtiene|consiguio|consigue|logro)( \w+){0,3} rigi", r"incorporan?( \w+){0,2} rigi", r"rigi (define|suma)", r"suma al rigi",
    r"decision final de inversion", r"(aseguro|consiguio|obtuvo|cerro)( \w+){0,2} (fondos|financiamiento|financiacion)", r"recebe (licenca|autorizacao)",
    r"rigi (para|de)( \w+){0,3} por", r"adhesion al rigi", r"economia anuncio un rigi",
])
_NO_APROBADA = _rx([
    r"(pidio|pidieron|pide|pedira|solicito|solicitaron|solicitud|busca|buscara|espera|esperan|aguarda|quiere|quieren|van? por|sin)( \w+){0,6} (rigi|aprobacion|decision final de inversion)",
])
_ANUNCIADA = _rx([
    r"pidio", r"pidieron", r"piden?", r"pedira", r"solicit\w+", r"present(o|a|aron|an)", r"preparan?", r"planean?", r"planeja", r"proyectan?", r"projeta", r"preven?",
    r"(invert|invest)ira[nom]?", r"vai (investir|construir)", r"construira[nom]?", r"tendra", r"tera", r"lanz(o|a|an|aron)", r"anunci(o|a|an|aron|ou)",
    r"apuran?", r"van? por", r"buscan?", r"buscara", r"podria", r"propon(e|en)", r"quieren?", r"evaluan?", r"desarrollara", r"ampliara", r"iniciara", r"albergara",
    r"inviert(e|en)", r"investe", r"mira", r"destinan?", r"avanzan?", r"nuev[oa]s? (plantas?|parques?|fabricas?|\w*ductos?|centrales|central|refineria)",
])


def find_etapa(title):
    t = strip_accents(title).lower().replace("“", " ").replace("”", " ")
    if not _ACTIVO.search(t):
        return None
    if _CONSTRUCCION.search(t) and not _NO_CONSTRUCCION.search(t):
        return "construccion"
    if _CONTRATANDO.search(t) and not _NO_CONTRATANDO.search(t):
        return "contratando"
    if _TERMINADA.search(t) and not _NO_TERMINADA.search(t):
        return "terminada"
    if _APROBADA.search(t) and not _NO_APROBADA.search(t):
        return "aprobada"
    if _ANUNCIADA.search(t):
        return "anunciada"
    return None
