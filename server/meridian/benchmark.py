"""De S&P 500 in euro als maatstaf, en hoe ver markten onder hun top staan (voor de cyclus-thermometer).

Koersen komen van de openbare grafiekdata van Yahoo Finance (geen sleutel nodig). Standaard is dat de
iShares Core S&P 500 in euro (SXR8 op Xetra), zodat de dollarkoers al is meegenomen. Lukt het ophalen
niet, dan toont de app gewoon geen vergelijking: niets hiervan is nodig voor je eigen cijfers.
"""

import os
import time

import httpx

from . import net, prices

BENCH_SYMBOL = os.environ.get("MERIDIAN_BENCH_SYMBOL", "SXR8.DE")
BENCH_NAME = "S&P 500"
YAHOO_URL = os.environ.get("MERIDIAN_YAHOO_URL", "https://query1.finance.yahoo.com")
# Periode in de app → (range, interval) bij Yahoo
RANGES = {"1D": ("1d", "5m"), "1W": ("5d", "60m"), "1M": ("1mo", "1d"), "1J": ("1y", "1d"), "Alles": ("10y", "1wk")}
TTL = 6 * 3600

_cache: dict[tuple[str, str], tuple[float, list[tuple[float, float]]]] = {}


class BenchError(Exception):
    pass


async def closes(client: httpx.AsyncClient, period: str, symbol: str = BENCH_SYMBOL) -> list[tuple[float, float]]:
    """Slotkoersen, oud → nieuw: [(tijd in s, koers)]."""
    key = (symbol, period)
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < TTL:
        return hit[1]
    rng, interval = RANGES[period]
    try:
        r = await net.request(client, "GET", f"{YAHOO_URL}/v8/finance/chart/{symbol}",
                              params={"range": rng, "interval": interval}, headers={"User-Agent": "Mozilla/5.0"})
        res = r.json()["chart"]["result"][0]
        pts = [(float(t), float(c)) for t, c in zip(res["timestamp"], res["indicators"]["quote"][0]["close"]) if c is not None]
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as e:
        if hit:
            return hit[1]
        raise BenchError("Koersen van de S&P 500 zijn nu niet op te halen") from e
    _cache[key] = (time.time(), pts)
    return pts


def align(times: list[float], series: list[tuple[float, float]]) -> list[float]:
    """Koers op elk tijdstip in `times`: de laatste slotkoers op of vóór dat moment (de eerste als er geen is)."""
    if not series:
        return []
    out, j = [], 0
    for t in times:
        while j + 1 < len(series) and series[j + 1][0] <= t:
            j += 1
        out.append(series[j][1])
    return out


def from_top(series: list[tuple[float, float]]) -> dict | None:
    """Huidige koers, top, wanneer die was, % onder de top en % verandering over ongeveer een jaar."""
    if len(series) < 2:
        return None
    price = series[-1][1]
    top_t, top = max(series, key=lambda p: p[1])
    year_ago = align([series[-1][0] - 365 * 86400], series)[0]
    return {
        "price": round(price, 2), "ath": round(top, 2), "athT": top_t,
        "drawdown": round((price / top - 1) * 100, 2),
        "change1y": round((price / year_ago - 1) * 100, 2) if year_ago else None,
    }


async def cycle(client: httpx.AsyncClient) -> list[dict]:
    """De S&P 500 (10 jaar, per week) en Bitcoin (OKX, ruim 5 jaar per week)."""
    out = []
    try:
        s = from_top(await closes(client, "Alles"))
        if s:
            out.append({"id": "spx", "name": BENCH_NAME, **s})
    except BenchError:
        pass
    try:
        b = from_top(await prices.candles(client, "BTC", "Alles"))
        if b:
            out.append({"id": "btc", "name": "Bitcoin", **b})
    except prices.PriceError:
        pass
    return out
