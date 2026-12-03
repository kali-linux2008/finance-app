"""Inkomen uit beleggingen: ontvangen dividend (Trading 212) per maand en per aandeel, plus een
verwachting voor de komende maanden op basis van wat je vorig jaar in die maanden kreeg.

Trading 212 geeft geen dividendkalender voor de toekomst; "verwacht" is dus een schatting:
wat een aandeel vorig jaar in die maand uitkeerde. Een uur bewaard, zodat de app snel is.
"""

import time
from collections import defaultdict
from datetime import date

import httpx

from .sources import trading212
from .store import Store

KEY = "income.cache"
TTL = 3600
MAX_PAGES = 6


async def _fetch(store: Store, client: httpx.AsyncClient) -> list[dict]:
    secret = store.get_secret("t212")
    if not secret:
        return []
    base = trading212.DEMO if secret.get("demo") else trading212.LIVE
    headers = trading212.auth_header(secret["key"], secret.get("secret"))
    items: list[dict] = []
    path = "/history/dividends?limit=50"
    for _ in range(MAX_PAGES):
        data = await trading212.request(client, base, "GET", path, headers)
        if not isinstance(data, dict):
            break
        items += data.get("items") or []
        nxt = data.get("nextPagePath")
        if not nxt:
            break
        path = nxt[len("/api/v0"):] if nxt.startswith("/api/v0") else nxt
    out = []
    for i in items:
        amount = i.get("amountInEuro") if i.get("amountInEuro") is not None else i.get("amount")
        paid = str(i.get("paidOn") or "")[:10]
        if amount is None or len(paid) != 10:
            continue
        out.append({"tk": trading212.short_ticker(str(i.get("ticker") or "")), "ticker": i.get("ticker"),
                    "date": paid, "amount": round(float(amount), 2)})
    return sorted(out, key=lambda x: x["date"], reverse=True)


async def dividends(store: Store, client: httpx.AsyncClient, force: bool = False) -> tuple[list[dict], str | None]:
    """(betalingen nieuwste eerst, foutmelding). Bij een fout de laatst bekende lijst."""
    cache = store.get_setting(KEY) or {}
    if not force and cache and time.time() - cache.get("at", 0) < TTL:
        return cache["items"], None
    try:
        items = await _fetch(store, client)
    except (trading212.T212Error, httpx.HTTPError) as e:
        return cache.get("items", []), str(e)
    store.set_setting(KEY, {"at": time.time(), "items": items})
    return items, None


def _month(d: date, back: int) -> str:
    y, m = d.year, d.month - back
    while m <= 0:
        y, m = y - 1, m + 12
    return f"{y}-{m:02d}"


def summary(items: list[dict], today: date | None = None) -> dict:
    """Per maand (12 maanden), per aandeel (12 maanden) en een verwachting voor de komende 3 maanden."""
    today = today or date.today()
    months = [_month(today, i) for i in range(11, -1, -1)]
    per_month = defaultdict(float)
    per_tk: dict[str, dict] = {}
    for it in items:
        m = it["date"][:7]
        if m in months:
            per_month[m] += it["amount"]
            row = per_tk.setdefault(it["tk"], {"tk": it["tk"], "total": 0.0, "count": 0, "last": it["date"]})
            row["total"] += it["amount"]
            row["count"] += 1
            row["last"] = max(row["last"], it["date"])
    expected = []
    for ahead in (0, 1, 2):
        target = _month(today, -ahead)
        last_year = f"{int(target[:4]) - 1}{target[4:]}"
        paid_now = {it["tk"] for it in items if it["date"].startswith(target)}
        per = defaultdict(float)
        for it in items:
            if it["date"].startswith(last_year) and it["tk"] not in paid_now:
                per[it["tk"]] += it["amount"]
        expected += [{"month": target, "tk": tk, "amount": round(v, 2)} for tk, v in sorted(per.items())]
    total = sum(per_month.values())
    return {
        "months": [{"month": m, "amount": round(per_month.get(m, 0.0), 2)} for m in months],
        "byTicker": sorted(({**r, "total": round(r["total"], 2)} for r in per_tk.values()), key=lambda r: -r["total"]),
        "expected": expected,
        "total12m": round(total, 2),
        "recent": items[:15],
    }
