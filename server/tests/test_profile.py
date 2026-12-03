from fastapi.testclient import TestClient

from meridian import api, auth, digest, profile
from meridian.sources import rabocsv

CSV = "\n".join([
    '"IBAN/BBAN","Munt","BIC","Volgnr","Datum","Rentedatum","Bedrag","Saldo na trn","Tegenrekening IBAN/BBAN","Naam tegenpartij","Omschrijving-1"',
    '"NL02RABO0100000002","EUR","RABONL2U","000000000000000101","2026-10-03","2026-10-03","+2000,00","+2100,00","NL11BANK0000111122","Werkgever BV","Salaris"',
    '"NL02RABO0100000002","EUR","RABONL2U","000000000000000102","2026-10-05","2026-10-05","-45,50","+2054,50","","Albert Heijn",""',
    '"NL02RABO0100000002","EUR","RABONL2U","000000000000000103","2026-10-07","2026-10-07","-500,00","+1554,50","","Trading 212 EU GmbH",""',
    '"NL02RABO0100000002","EUR","RABONL2U","000000000000000104","2026-11-02","2026-11-02","-12,00","+1542,50","","Bakker",""',
])


def test_profile_defaults_and_update(store):
    p = profile.get(store)
    assert p == {"name": "", "monthly": 500.0, "returnPct": 7.0, "buffer": 15000.0, "fire": 500000.0}
    store.set_setting("goal.step", 3)
    p = profile.update(store, {"name": "  Jarno   Fokker ", "monthly": 500, "fire": 600000})
    assert p["name"] == "Jarno Fokker" and p["fire"] == 600000 and digest.goal(store) == 600000
    assert store.get_setting("goal.step") is None  # nieuw doel: mijlpalen opnieuw
    for bad in ({"returnPct": 50}, {"fire": 5}, {"monthly": "veel"}):
        try:
            profile.update(store, bad)
        except profile.ProfileError:
            continue
        raise AssertionError(bad)


def test_api_profile_and_transactions(store, monkeypatch):
    monkeypatch.setitem(api.state, "store", store)
    rabocsv.save(store, rabocsv.parse(CSV))
    store.add_bank_tx(rabocsv.transactions(CSV))
    with TestClient(api.app) as c:
        token = c.post("/api/koppel", json={"code": auth.new_pair_code(store)}).json()["token"]
        h = {"Authorization": f"Bearer {token}"}
        assert c.put("/api/profiel", headers=h, json={"name": "Jarno"}).json()["name"] == "Jarno"
        assert c.put("/api/profiel", headers=h, json={"buffer": -1}).status_code == 400
        assert c.get("/api/profiel", headers=h).json()["name"] == "Jarno"
        r = c.get("/api/bank/transacties?maand=2026-10", headers=h).json()
        assert [(t["date"], t["cat"]) for t in r["transactions"]] == [
            ("2026-10-07", "t212"), ("2026-10-05", "uit"), ("2026-10-03", "in")]
        assert r["transactions"][0]["account"].endswith("·0002")
        assert c.get("/api/bank/transacties?maand=okt", headers=h).status_code == 400
