import shutil
from pathlib import Path

import pytest

from meridian.sources import rabocsv, rabopdf

PDF = Path(__file__).parent / "fixtures" / "rabo-afschrift-nep.pdf"  # verzonnen gegevens, zelfde opbouw als Rabo
needs_pdftotext = pytest.mark.skipif(not shutil.which("pdftotext"), reason="pdftotext (poppler-utils) niet geïnstalleerd")


@needs_pdftotext
def test_reads_balances_and_transactions():
    found, txs = rabopdf.parse(rabopdf.to_text(PDF.read_bytes()))
    assert found == {
        "NL12RABO0123456789": {"balance": 1234.5, "date": "2026-12-02", "cur": "EUR", "kind": "Betaalrekening"},
        "NL98RABO9876543210": {"balance": 1320.0, "date": "2026-12-02", "cur": "EUR", "kind": "Spaarrekening"},
    }
    free = [t for t in txs if t["iban"] == "NL12RABO0123456789"]
    assert [(t["date"], t["amount"]) for t in free] == [
        ("2026-01-05", 2000.0), ("2026-01-06", -45.5), ("2026-01-07", -500.0), ("2026-01-08", -320.0)]
    assert free[0]["counter_iban"] == "NL11BANK0000111122" and free[0]["counter_name"] == "Werkgever BV"
    assert free[0]["descr"] == "Salaris januari"
    # Over de paginawissel heen: geen paginakop in de omschrijving.
    assert free[2]["counter_name"] == "Trading 212 EU GmbH" and "Blad" not in (free[2]["descr"] or "")
    assert free[3]["counter_iban"] == "NL98RABO9876543210"
    # Zelfde bestand twee keer: zelfde volgnummers, dus niets dubbel.
    assert [t["seq"] for t in txs] == [t["seq"] for t in rabopdf.parse(rabopdf.to_text(PDF.read_bytes()))[1]]
    assert len({(t["iban"], t["seq"]) for t in txs}) == len(txs) == 5


@needs_pdftotext
def test_refuses_when_totals_do_not_match():
    text = rabopdf.to_text(PDF.read_bytes()).replace("2.000,00", "2.100,00", 1)
    with pytest.raises(rabopdf.PdfError, match="klopt niet"):
        rabopdf.parse(text)


def test_not_a_rabo_pdf():
    with pytest.raises(rabopdf.PdfError, match="geen PDF"):
        rabopdf.to_text(b"IBAN;bedrag")
    with pytest.raises(rabopdf.PdfError, match="geen rekeningafschrift"):
        rabopdf.parse("Factuur\nTotaal 12,00")


@needs_pdftotext
def test_kind_from_statement_wins(store):
    found, txs = rabopdf.parse(rabopdf.to_text(PDF.read_bytes()))
    rabocsv.save(store, found)
    store.add_bank_tx(txs)
    pos = rabocsv.source(store, set()).positions
    assert [(p.name, p.tile) for p in pos] == [("Betaalrekening ·6789", 4), ("Spaarrekening ·3210", 3)]


@needs_pdftotext
def test_api_pdf(store, monkeypatch):
    from fastapi.testclient import TestClient

    from meridian import api, auth

    monkeypatch.setitem(api.state, "store", store)
    with TestClient(api.app) as c:
        assert c.post("/api/bank/pdf", content=PDF.read_bytes()).status_code == 401
        token = c.post("/api/koppel", json={"code": auth.new_pair_code(store)}).json()["token"]
        h = {"Authorization": f"Bearer {token}", "Content-Type": "application/pdf"}
        r = c.post("/api/bank/pdf", headers=h, content=b"geen pdf")
        assert r.status_code == 400 and "geen PDF" in r.json()["detail"]
        r = c.post("/api/bank/pdf", headers=h, content=PDF.read_bytes()).json()
        assert r["found"] == 2 and r["newTransactions"] == 5
        assert r["accounts"][0] == {"iban": "…6789", "balance": 1234.5, "date": "2026-12-02", "kind": "Betaalrekening"}
        assert c.post("/api/bank/pdf", headers=h, content=PDF.read_bytes()).json()["newTransactions"] == 0
        big = {**h, "Content-Length": str(api.MAX_BODY_PDF + 1)}
        assert c.post("/api/bank/pdf", headers=big, content=b"%PDF").status_code == 413


CARD = """                                     Transactieoverzicht
Rabo GoldCard Visa
                                                       Details Creditcard
                                                       Kaartnummer          **** **** **** 6459      bijgeschreven
Datum overzicht          05-12-2026
                                                       Periode              05-11-2026 t/m 04-12-2026
  Transactiedatum           Omschrijving/naam                                                       Bedrag €
  02-12-2026                Trading 212 EU GmbH Ratingen DEU Google Pay                               -503,50
  03-12-2026                Albert Heijn 1234 Rijssen NLD                                              -20,00
  04-12-2026                Terugbetaling Bol.com                                                        5,00
"""


def test_creditcard_statement(store):
    from meridian import banktx, performance
    from meridian.sources import manual
    assert rabopdf.is_card(CARD)
    card, txs = rabopdf.parse_card(CARD)
    assert card == {"last4": "6459", "owed": 518.5, "date": "2026-12-04"}
    assert [t["amount"] for t in txs] == [-503.5, -20.0, 5.0]
    store.add_bank_tx(txs)
    # Storten bij Trading 212 met de kaart telt als inleg, net als een overboeking.
    assert banktx.summary(store, 12)["invested"]["t212"] == 503.5
    assert [a for _, a in performance.flows(store)] == [503.5]
    store.set_setting("manual", {"debts": [{"name": "Rabo creditcard", "value": 503.5}]})
    manual.set_card(store, card)
    manual.set_card(store, card)  # nog eens: niet dubbel
    assert store.get_setting("manual")["debts"] == [{"name": "Rabo creditcard ·6459", "value": 518.5}]
    with pytest.raises(rabopdf.PdfError):
        rabopdf.parse_card("Rekeningafschrift")
