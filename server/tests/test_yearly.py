from datetime import date, datetime

from fastapi.testclient import TestClient

from meridian import api, auth, config, income, yearly

POS = [{"id": "a", "cat": "eq", "value": 30000}, {"id": "b", "cat": "cr", "value": 10000}, {"id": "c", "cat": "cash", "value": 20000}]
DIVS = [{"tk": "VUSA", "date": "2026-11-20", "amount": 4.1}, {"tk": "ASML", "date": "2026-11-06", "amount": 2.0},
        {"tk": "VUSA", "date": "2026-09-25", "amount": 3.9}, {"tk": "VUSA", "date": "2025-12-24", "amount": 3.5},
        {"tk": "ASML", "date": "2025-12-10", "amount": 1.8}, {"tk": "VUSA", "date": "2025-01-02", "amount": 3.0}]


def ts(y, m, d, h=12):
    return datetime(y, m, d, h, tzinfo=config.TZ).timestamp()


def test_income_summary_and_expected():
    s = income.summary(DIVS, date(2026, 12, 3))
    assert s["months"][-1] == {"month": "2026-12", "amount": 0.0} and s["months"][-2]["amount"] == 6.1
    assert s["total12m"] == 10.0  # alleen januari t/m december 2026
    assert s["byTicker"][0]["tk"] == "VUSA" and s["byTicker"][0]["count"] == 2
    # December: vorig jaar keerden VUSA en ASML uit en dit jaar nog niet.
    assert {(e["month"], e["tk"]) for e in s["expected"]} == {("2026-12", "VUSA"), ("2026-12", "ASML")}


def test_capture_once_per_year_and_box3_estimate(store):
    assert yearly.capture(store, POS, datetime(2027, 1, 1, 0, 10, tzinfo=config.TZ))["exact"] is True
    assert yearly.capture(store, POS[:1], datetime(2027, 1, 1, 0, 20, tzinfo=config.TZ)) is None  # al vastgelegd
    b = yearly.box3(store, 2027)
    assert b["peil"]["bank"] == 20000 and b["peil"]["other"] == 40000 and b["estimate"] is None
    yearly.set_params(store, 2027, free=50000, bank_pct=1.0, other_pct=6.0, rate_pct=36)
    e = yearly.box3(store, 2027)["estimate"]
    # rendement 200 + 2400 = 2600 op 60000 = 4,333%; belastbaar 10000 → voordeel 433,33 → 36% = 156
    assert e["rendement"] == 2600 and e["belastbaar"] == 10000 and e["belasting"] == 156.0


def test_box3_from_snapshot_without_split(store):
    store.add_snapshot(50000, ts(2025, 12, 31, 23))
    b = yearly.box3(store, 2026, current={"bank": 10000, "other": 30000, "total": 40000})
    assert b["peil"]["total"] == 50000 and b["peil"]["splitGuessed"] and b["peil"]["bank"] == 12500
    assert yearly.box3(store, 2024)["peil"] is None


def test_report(store):
    store.add_snapshot(10000, ts(2026, 10, 1, 1))
    store.add_snapshot(10600, ts(2026, 10, 31, 22))
    store.add_bank_tx([{"iban": "NL01RABO0000000001", "seq": 1, "date": "2026-10-08", "amount": -500.0,
                        "counter_iban": None, "counter_name": "Trading 212 EU GmbH", "descr": None}])
    r = yearly.report(store, 2026, DIVS, date(2026, 12, 3))
    oct_ = next(m for m in r["months"] if m["month"] == "2026-10")
    assert oct_["start"] == 10000 and oct_["end"] == 10600 and oct_["inleg"] == 500 and oct_["result"] == 100
    nov = next(m for m in r["months"] if m["month"] == "2026-11")
    assert nov["dividend"] == 6.1 and len(r["months"]) == 12 and r["inleg"] == 500


def test_api(store, monkeypatch):
    async def build(s, c, force=False):
        return {"positions": POS}

    async def divs(s, c, force=False):
        return DIVS, None

    monkeypatch.setattr(api.portfolio, "build", build)
    monkeypatch.setattr(income, "dividends", divs)
    monkeypatch.setitem(api.state, "store", store)
    with TestClient(api.app) as c:
        h = {"Authorization": f"Bearer {c.post('/api/koppel', json={'code': auth.new_pair_code(store)}).json()['token']}"}
        assert c.get("/api/inkomen", headers=h).json()["byTicker"][0]["tk"] == "VUSA"
        assert c.get("/api/box3?jaar=2026", headers=h).json()["current"]["total"] == 60000
        assert c.get("/api/box3?jaar=1999", headers=h).status_code == 400
        assert c.get("/api/rapport?jaar=2026", headers=h).json()["year"] == 2026
