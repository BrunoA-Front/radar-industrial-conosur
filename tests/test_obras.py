import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scraper"))

from etapas import find_etapa  # noqa: E402
from hechos import agrupar  # noqa: E402
from obras import armar_obras  # noqa: E402


def nota(i, title, date, source="Medio", companies=(), project=None, monto=None, admin1="Neuquén", contractors=()):
    return {"id": str(i), "title": title, "date": f"{date}T12:00:00Z", "source": source, "country": "AR", "admin1": admin1, "city": None,
            "companies": list(companies), "contractors": list(contractors), "project": project,
            "monto": {"moneda": "US$", "millones": monto} if monto else None, "etapa": find_etapa(title)}


def fichas(items):
    return armar_obras(agrupar(items), lambda c: "Argentina")


class Etapas(unittest.TestCase):
    def test_etapas(self):
        casos = {
            "El Gobierno aprobó el ingreso al RIGI de un parque eólico en Buenos Aires": "aprobada",
            "Vicuña adjudicó la construcción de tres campamentos": "contratando",
            "La ampliación del gasoducto alcanzó el 50% de avance": "construccion",
            "Galan Lithium inaugura su planta de litio en la Puna": "terminada",
        }
        for titulo, etapa in casos.items():
            self.assertEqual(find_etapa(titulo), etapa, titulo)

    def test_futuro_no_es_construccion(self):
        self.assertNotEqual(find_etapa("Confirman cuándo comenzaría la construcción del proyecto minero"), "construccion")


class Hechos(unittest.TestCase):
    def test_mismo_hecho_en_dos_medios(self):
        a = nota(1, "YPF presentó al RIGI un proyecto de Vaca Muerta por US$ 11.688 millones", "2026-12-01", "A", ["YPF"], monto=11688)
        b = nota(2, "YPF presentó un proyecto al RIGI por US$ 11.688 millones en Vaca Muerta", "2026-12-02", "B", ["YPF"], monto=11688)
        agrupar([a, b])
        self.assertEqual(a["hecho"], b["hecho"])

    def test_montos_distintos_no_se_juntan(self):
        a = nota(1, "YPF presentó al RIGI un proyecto de Vaca Muerta por US$ 11.688 millones", "2026-12-01", "A", ["YPF"], monto=11688)
        b = nota(2, "YPF presentó al RIGI un proyecto de Vaca Muerta por US$ 8.729 millones", "2026-12-02", "B", ["YPF"], monto=8729)
        agrupar([a, b])
        self.assertNotEqual(a["hecho"], b["hecho"])


class Obras(unittest.TestCase):
    def test_no_mezcla_obras_distintas_de_una_empresa(self):
        f = fichas([
            nota(1, "YPF inauguró la ampliación de su refinería en Mendoza", "2026-11-01", companies=["YPF"], admin1="Mendoza"),
            nota(2, "YPF anunció un parque solar en Mendoza", "2026-12-01", companies=["YPF"], admin1="Mendoza"),
        ])
        self.assertEqual(len(f), 2)

    def test_la_etapa_no_retrocede(self):
        f = fichas([
            nota(1, "Arrancó la construcción del oleoducto", "2026-11-01", project="Oleoducto X"),
            nota(2, "Anunciaron una inversión para el oleoducto", "2026-12-20", project="Oleoducto X"),
        ])
        self.assertEqual(f["p|Oleoducto X"]["etapa"], "construccion")
        self.assertEqual(f["p|Oleoducto X"]["prueba"], "1")

    def test_obra_social_no_cuenta_como_avance(self):
        f = fichas([nota(1, "La minera inauguró la ampliación de un jardín de infantes en San Juan", "2026-12-01", project="Mina X")])
        self.assertIsNone(f["p|Mina X"]["etapa"])


if __name__ == "__main__":
    unittest.main()
