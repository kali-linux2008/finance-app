from datetime import datetime

import httpx
import pytest
import respx
from fastapi.testclient import TestClient

from meridian import api, auth, benchmark, config, performance
from meridian.models import Position

YAHOO = benchmark.YAHOO_URL
OKX = "https://www.okx.com"


def ts(day: str) -> float:
    return datetime.fromisoformat(day).replace(hour=18, tzinfo=config.TZ).timestamp()


def pos(id: str, cat: str, value: float) -> Position:
    return Position(id=id, tk="X", name="X", cls="Cash" if cat == "cash" else "ETF", cat=cat, src="x", value=value, tile=1)


def test_investable_counts_brokers_but_not_bank_or_gold():
    ps = [pos("t212-vwce", "eq", 1000), pos("okx-BTC", "cr", 500), pos("t212-cash", "cash", 50),
          pos("okx-cash", "cash", 20), pos("rabocsv-1234", "cash", 9000), pos("manual-gold", "gold", 800)]
    assert performance.investable(ps) == 1570


def test_twr_ignores_deposits():
    # 1000 → stort 500 → 1600: koerswinst is 100 op 1000 = 10%, niet 60%.
    snaps = [(ts("2026-01-01"), 1000.0), (ts("2026-01-10"), 1600.0)]
    flows = [(ts("2026-01-05"), 500.0)]
    idx = performance.twr_index(snaps, flows)
    assert idx[-1][1] == pytest.approx(110)
    # Een daling na de storting: 1600 → 1440 is −10%, samen 110 × 0,9 = 99.
    idx = performance.twr_index(snaps + [(ts("2026-01-20"), 1440.0)], flows)
    assert idx[-1][1] == pytest.approx(99)


def test_broker_cash_is_not_counted_as_invested():
    ps = [pos("t212-vwce", "eq", 1000), pos("t212-cash", "cash", 50), pos("okx-cash", "cash", 20), pos("rabocsv-1", "cash", 9000)]
    assert performance.broker_cash(ps) == 70


def test_twr_measures_against_what_is_really_invested():
    # 1000 bij de broker, waarvan 500 cash. Posities stijgen 50: dat is 10% op wat belegd is, niet 5%.
    t0, t1 = ts("2026-01-01"), ts("2026-01-10")
    snaps = [(t0, 1000.0), (t1, 1050.0)]
    assert performance.twr_index(snaps, [])[-1][1] == pytest.approx(105)
    assert performance.twr_index(snaps, [], {t0: 500.0, t1: 500.0})[-1][1] == pytest.approx(110)
    # Cash omzetten in een aandeel is geen winst: 500 cash wordt 0 cash en 500 meer in posities.
    assert performance.twr_index(snaps[:1] + [(t1, 1000.0)], [], {t0: 500.0, t1: 0.0})[-1][1] == pytest.approx(100)
    # Bijna alles cash: geen percentage op een paar euro belegd.
    assert performance.twr_index([(t0, 1000.0), (t1, 1001.0)], [], {t0: 990.0, t1: 990.0})[-1][1] == pytest.approx(100)


def test_twr_summary_and_annualised_only_after_half_a_year():
    short = [(0.0, 100.0), (86400 * 30, 105.0)]
    assert performance.summary(short) == {"twr": 5.0, "annual": None, "years": pytest.approx(0.08, abs=0.01)}
    year = [(0.0, 100.0), (performance.YEAR_S, 112.0)]
    s = performance.summary(year)
    assert s["twr"] == 12.0 and s["annual"] == pytest.approx(12.0)
    assert performance.summary([])["twr"] is None


def test_flows_come_from_bank_transfers_to_brokers(store):
    store.add_bank_tx([
        {"iban": "NL01RABO", "seq": 1, "date": "2026-01-05", "amount": -500.0, "counter_name": "Trading 212", "descr": ""},
        {"iban": "NL01RABO", "seq": 2, "date": "2026-01-06", "amount": -40.0, "counter_name": "Albert Heijn", "descr": ""},
        {"iban": "NL01RABO", "seq": 3, "date": "2026-01-07", "amount": 100.0, "counter_name": "OKX", "descr": "opname"},
    ])
    f = performance.flows(store)
    assert [a for _, a in f] == [500.0, -100.0]


def test_snapshots_store_invested_part(store):
    store.add_snapshot(10000, ts=1000.0, invested=6000)
    store.add_snapshot(10100, ts=5000.0)  # oude manier: zonder belegd deel
    assert store.invested_snapshots(0) == [(1000.0, 6000)]
    store.add_snapshot(10200, ts=9000.0, invested=6100, broker_cash=300)
    assert store.broker_cash_snapshots(0) == {9000.0: 300}


def test_align_and_from_top():
    series = [(10.0, 100.0), (20.0, 120.0), (30.0, 90.0)]
    assert benchmark.align([5.0, 10.0, 25.0, 99.0], series) == [100.0, 100.0, 120.0, 90.0]
    top = benchmark.from_top(series)
    assert top["ath"] == 120.0 and top["drawdown"] == pytest.approx(-25.0)


def yahoo(times, closes):
    return httpx.Response(200, json={"chart": {"result": [{"timestamp": times, "indicators": {"quote": [{"close": closes}]}}]}})


@respx.mock
async def test_bench_closes_skip_gaps_and_use_cache_on_failure():
    route = respx.get(f"{YAHOO}/v8/finance/chart/{benchmark.BENCH_SYMBOL}")
    route.mock(return_value=yahoo([1, 2, 3], [10.0, None, 12.0]))
    async with httpx.AsyncClient() as c:
        assert await benchmark.closes(c, "1J") == [(1.0, 10.0), (3.0, 12.0)]
        route.mock(return_value=httpx.Response(500, text="oeps"))
        benchmark._cache[(benchmark.BENCH_SYMBOL, "1J")] = (0.0, [(1.0, 10.0)])  # verlopen, maar beter dan niets
        assert await benchmark.closes(c, "1J") == [(1.0, 10.0)]
        benchmark._cache.clear()
        with pytest.raises(benchmark.BenchError):
            await benchmark.closes(c, "1J")


def test_performance_endpoint_with_benchmark(store, monkeypatch):
    monkeypatch.setitem(api.state, "store", store)
    now = datetime.now(config.TZ).timestamp()
    store.add_snapshot(2000, ts=now - 20 * 86400, invested=1000)
    store.add_snapshot(2200, ts=now - 10 * 86400, invested=1100)

    async def closes(client, period, symbol=benchmark.BENCH_SYMBOL):
        return [(now - 30 * 86400, 50.0), (now - 15 * 86400, 52.0)]
    monkeypatch.setattr(benchmark, "closes", closes)
    with TestClient(api.app) as c:
        token = c.post("/api/koppel", json={"code": auth.new_pair_code(store), "device": "test"}).json()["token"]
        r = c.get("/api/prestatie?period=1M", headers={"Authorization": f"Bearer {token}"}).json()
    assert [p["v"] for p in r["points"]] == [100.0, 110.0]
    assert [p["v"] for p in r["bench"]] == [100.0, 104.0]
    assert r["twr"] == 10.0 and r["benchTwr"] == 4.0 and r["benchName"] == "S&P 500"


def test_cycle_endpoint_survives_failing_sources(store, monkeypatch):
    monkeypatch.setitem(api.state, "store", store)

    async def no_bench(client, period, symbol=benchmark.BENCH_SYMBOL):
        raise benchmark.BenchError("weg")

    async def btc(client, ccy, period):
        return [(0.0, 60000.0), (100.0, 90000.0), (200.0, 81000.0)]
    monkeypatch.setattr(benchmark, "closes", no_bench)
    monkeypatch.setattr(benchmark.prices, "candles", btc)
    with TestClient(api.app) as c:
        token = c.post("/api/koppel", json={"code": auth.new_pair_code(store), "device": "test"}).json()["token"]
        r = c.get("/api/cyclus", headers={"Authorization": f"Bearer {token}"}).json()
    assert [m["id"] for m in r["markets"]] == ["btc"]
    assert r["markets"][0]["drawdown"] == pytest.approx(-10.0)
