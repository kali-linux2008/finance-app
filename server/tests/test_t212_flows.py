import httpx
import respx

from meridian import performance, returns
from meridian.sources import trading212

BASE = trading212.LIVE
ROOT = BASE.rsplit("/api/", 1)[0]
SECRET = {"key": "K", "secret": "S"}


def tx(ref, typ, amount, when="2026-11-25T10:00:00Z"):
    return {"type": typ, "amount": amount, "currency": "EUR", "reference": ref, "dateTime": when}


@respx.mock
async def test_flows_come_from_trading212_including_card_payments(store, monkeypatch):
    async def no_wait(_):
        return None
    monkeypatch.setattr(trading212, "_sleep", no_wait)
    respx.get(f"{BASE}/history/transactions?limit=50").respond(json={"items": [
        tx("a", "INTEREST_ON_FREE_CASH", 0.01), tx("b", "WITHDRAW", -29.28), tx("c", "FEE", -3.5),
        tx("d", "DEPOSIT", 503.5, "2026-12-02T09:00:00Z")], "nextPagePath": "/api/v0/history/transactions?limit=50&cursor=x"})
    respx.get(f"{ROOT}/api/v0/history/transactions?limit=50&cursor=x").respond(json={"items": [
        tx("e", "DEPOSIT", 500.0, "2026-09-13T09:00:00Z"), tx("f", "TRANSFER", -1.0)], "nextPagePath": None})
    async with httpx.AsyncClient() as c:
        assert await trading212.sync_flows(c, store, SECRET) == 4
        # Tweede keer: alleen het nieuwste opvragen, stoppen bij wat we al kennen.
        respx.get(f"{BASE}/history/transactions?limit=50").respond(json={"items": [
            tx("g", "DEPOSIT", 10.0, "2026-12-05T09:00:00Z"), tx("a", "INTEREST_ON_FREE_CASH", 0.01)], "nextPagePath": "/nooit"})
        assert await trading212.sync_flows(c, store, SECRET) == 1
    assert sum(a for _, a in trading212.flows(store)) == 500 + 503.5 - 29.28 - 1.0 + 10  # rente en kosten zijn geen inleg
    # De bank zegt ook "naar Trading 212": die tellen we dan niet nog eens.
    store.add_bank_tx([{"iban": "NL01RABO0000000001", "seq": 1, "date": "2026-09-13", "amount": -500.0,
                        "counter_iban": None, "counter_name": "Trading 212 EU GmbH", "descr": None}])
    assert round(sum(a for _, a in performance.flows(store)), 2) == 983.22
    r = returns.compute(store, [{"id": "t212-VWCEd_EQ", "value": 1000.0}])
    assert r["brokers"][0]["invested"] == 983.22 and r["brokers"][0]["gain"] == 16.78
