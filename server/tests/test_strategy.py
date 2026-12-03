from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from meridian import api, auth, notify, strategy, trading

NOW = datetime(2026, 12, 15, 12, 0)


class FakeOkx:
    """Nep-OKX: vult tegen de koers van deze ronde, zonder kosten."""

    def __init__(self):
        self.price = 0.0
        self.orders = []
        self.fail = None

    async def __call__(self, store, client, ccy, side, *, eur=None, qty=None, request_id, action):
        if self.fail:
            raise trading.TradeError(self.fail)
        if any(o["rid"] == request_id for o in self.orders):
            raise AssertionError("dubbele order")
        if side == "kopen":
            res = {"qty": eur / self.price, "eur": eur}
        else:
            res = {"qty": qty, "eur": round(qty * self.price, 2)}
        self.orders.append({"rid": request_id, "side": side, "action": action, **res})
        return {**res, "price": self.price, "demo": True, "id": "x"}


@pytest.fixture
def okx(monkeypatch):
    fake = FakeOkx()
    monkeypatch.setattr(trading, "okx_market", fake)
    monkeypatch.setattr(trading, "is_demo", lambda store, broker: True)
    return fake


def mk(price, score=50.0, atr=2.0):
    return {"price": price, "score": score, "atrPct": atr}


async def run(store, s, okx, price, now=NOW, **kw):
    okx.price = price
    return await strategy.tick(store, None, s, mk(price, **kw), now)


def new(price=70000, **data):
    return strategy.validate({"btc": 0.021667, "monthly": 150, "day": 1, **data}, price)


def test_first_monthly_on_next_due_day():
    s = strategy.validate({"btc": 0.02, "day": 1}, 90000, datetime(2026, 12, 3))
    assert s["lastDca"] == "2026-12" and strategy.next_dca(s, datetime(2026, 12, 3)) == "2027-01-01"
    s = strategy.validate({"btc": 0.02, "day": 10}, 90000, datetime(2026, 12, 3))
    assert s["lastDca"] is None and strategy.next_dca(s, datetime(2026, 12, 3)) == "2026-12-10"


def test_validate_and_already_hit_steps():
    s = new(price=87000, executeNow=[85000])
    assert [(r["price"], r["status"]) for r in s["ladder"]] == [
        (80000, "overgeslagen"), (85000, "nu"), (90000, "wacht"), (95000, "wacht"), (100000, "wacht"), (120000, "wacht")]
    assert s["phase"] == "opbouw" and s["athTarget"] == 120000
    with pytest.raises(strategy.StrategyError, match="hoger"):
        new(anchorAth=150000, extendedAth=120000)
    with pytest.raises(strategy.StrategyError, match="oplopend"):
        new(tranches=[0.4, 0.2, 0.5])


async def test_full_cycle_like_the_document(store, okx):
    s = new()
    s["lastDca"] = "2026-12"  # deze maand al ingelegd
    for p in (80000, 85000, 90000, 95000, 100000):
        s = await run(store, s, okx, p)
    assert round(s["pot"], 2) == pytest.approx(1146.38, abs=0.05)  # tabel: cumulatieve pot na trede 5
    assert s["btc"] == pytest.approx(0.008986, abs=1e-6)
    s = await run(store, s, okx, 120000)
    assert s["phase"] == "pot" and s["ladder"][5]["status"] == "uitgevoerd"
    assert s["pot"] == pytest.approx(1362.04, abs=0.05) and s["btc"] == pytest.approx(0.007188, abs=1e-6)
    # Maandinleg na de ATH gaat in de pot, niet naar BTC.
    s = await run(store, s, okx, 118000, now=datetime(2027, 1, 2))
    assert s["pot"] == pytest.approx(1512.04, abs=0.05) and s["lastDca"] == "2027-01"
    assert [t["price"] for t in s["tranches"]] == [99600.0, 85200.0, 69600.0]  # −17/−29/−42% onder de top van 120k
    s = await run(store, s, okx, 99000)
    assert s["phase"] == "terugkoop" and s["tranches"][0]["status"] == "uitgevoerd"
    assert okx.orders[-1]["eur"] == pytest.approx(1512.04 / 3, abs=0.01)
    s = await run(store, s, okx, 85000)
    s = await run(store, s, okx, 69000)
    assert s["pot"] == pytest.approx(0, abs=0.02)
    # Nieuwe cyclus: ladder geschaald naar de top, treden onder de koers overgeslagen.
    assert s["phase"] == "opbouw" and s["cycle"] == 2 and s["anchorAth"] == 120000
    assert all(r["status"] == "wacht" for r in s["ladder"])
    # Elke order één keer, met vaste id's.
    assert len({o["rid"] for o in okx.orders}) == len(okx.orders) == 9


async def test_monthly_dca_buys_btc_during_build(store, okx):
    s = new(monthly=125, day=1)
    s = await run(store, s, okx, 62500, now=datetime(2026, 12, 3))
    assert okx.orders[-1]["action"] == "ladder-inleg" and okx.orders[-1]["eur"] == 125
    assert s["btc"] == pytest.approx(0.021667 + 0.002, abs=1e-9) and s["lastDca"] == "2026-12"
    n = len(okx.orders)
    s = await run(store, s, okx, 62500, now=datetime(2026, 12, 20))
    assert len(okx.orders) == n  # niet twee keer in dezelfde maand


async def test_balanced_profile_extends_target(store, okx):
    s = new(profile="gebalanceerd")
    s["lastDca"] = "2026-12"
    s = await run(store, s, okx, 116000, score=80)
    assert s["athTarget"] == 150000 and s["extended"] and s["ladder"][-1]["price"] == 150000
    s = await run(store, s, okx, 121000, score=60)  # momentum zakt: verlengd blijft verlengd
    assert s["phase"] == "opbouw" and s["athTarget"] == 150000
    s = await run(store, s, okx, 150000)
    assert s["phase"] == "pot" and s["ladder"][-1]["status"] == "uitgevoerd"


async def test_wide_tranches_on_high_volatility(store, okx):
    s = new()
    s["lastDca"] = "2026-12"
    s = await run(store, s, okx, 120000)
    s = await run(store, s, okx, 110000, atr=5.5)
    assert s["wide"] and [t["price"] for t in s["tranches"]] == [96000.0, 78000.0, 60000.0]


async def test_failed_order_waits_and_warns(store, okx):
    s = new()
    s["lastDca"] = "2026-12"
    okx.fail = "Te weinig BTC op OKX om te verkopen."
    s = await run(store, s, okx, 81000)
    assert s["ladder"][0]["status"] == "wacht" and "Te weinig" in s["ladder"][0]["error"]
    assert any("mislukt" in e["title"] for e in notify.events(store))
    okx.fail = None
    s = await run(store, s, okx, 81000)
    assert s["ladder"][0]["status"] == "wacht" and not okx.orders  # nog binnen het halfuur
    s["ladder"][0]["tried"] -= strategy.RETRY_AFTER
    s = await run(store, s, okx, 81000)
    assert s["ladder"][0]["status"] == "uitgevoerd"


def test_indicators():
    up = [{"c": 100 + i, "h": 101 + i, "l": 99 + i} for i in range(220)]
    ind = strategy.indicators(up, [{"c": 100 + i * 5} for i in range(30)])
    assert ind["rsiWeekly"] == 100 and ind["sma200Dist"] > 0 and ind["momentum30"] > 0 and ind["score"] > 75
    assert 0 < ind["atrPct"] < 3
    assert strategy.indicators([], [])["score"] is None


def test_api(store, monkeypatch, okx):
    async def market(client):
        return {"price": 87000.0, "score": 50.0, "atrPct": 2.0}

    monkeypatch.setattr(strategy, "market", market)
    monkeypatch.setitem(api.state, "store", store)
    with TestClient(api.app) as c:
        token = c.post("/api/koppel", json={"code": auth.new_pair_code(store)}).json()["token"]
        h = {"Authorization": f"Bearer {token}"}
        r = c.get("/api/strategie", headers=h).json()
        assert r["strategies"] == [] and r["market"]["price"] == 87000 and r["okx"]["btc"] is None
        assert c.post("/api/strategie", headers=h, json={"profile": "wild"}).status_code == 400
        new_ = c.post("/api/strategie", headers=h, json={"btc": 0.02, "executeNow": [80000]}).json()
        assert new_["ladder"][0]["status"] == "nu" and new_["next"].startswith("Trede 1")
        sid = new_["id"]
        assert c.put(f"/api/strategie/{sid}", headers=h, json={"active": False}).json()["active"] is False
        assert c.put(f"/api/strategie/{sid}", headers=h, json={"monthly": -5}).status_code == 400
        assert len(c.get("/api/strategie", headers=h).json()["strategies"]) == 1
        assert c.post(f"/api/strategie/{sid}/verwijder", headers=h).json() == {"ok": True}
        assert c.get("/api/strategie", headers=h).json()["strategies"] == []
