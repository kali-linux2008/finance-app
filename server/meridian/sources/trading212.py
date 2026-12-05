"""Trading 212 (Invest/ISA): posities en cash via de openbare API (bèta).

Sleutels maak je in de app: Instellingen → API. Geef alleen leesrechten
(account, portefeuille, metadata). Demo en echt geld hebben elk eigen sleutels.
"""

import asyncio
import base64
import re
import time

import httpx

from .. import net

from ..models import Position, SourceResult

LIVE = "https://live.trading212.com/api/v0"
DEMO = "https://demo.trading212.com/api/v0"

# Instrumentgegevens (ETF of aandeel, korte naam) veranderen zelden en de limiet is 1× per 50 s.
_meta: dict[str, tuple[float, dict[str, dict]]] = {}
META_TTL = 24 * 3600


class T212Error(Exception):
    pass


class T212NotFound(T212Error):
    pass


def auth_header(key: str, secret: str | None) -> dict[str, str]:
    if secret:
        token = base64.b64encode(f"{key}:{secret}".encode()).decode()
        return {"Authorization": f"Basic {token}"}
    return {"Authorization": key}  # oude sleutels zonder geheim


def short_ticker(t212_ticker: str) -> str:
    """'AAPL_US_EQ' → 'AAPL', 'VWCEd_EQ' → 'VWCE'."""
    base = t212_ticker.split("_")[0]
    return re.sub(r"[a-z]+$", "", base) or base


RATE_RETRIES = 3
_sleep = asyncio.sleep  # te vervangen in tests


def _wait_for(r: httpx.Response) -> float:
    """Hoe lang wachten na een 429: Trading 212 zegt in x-ratelimit-reset wanneer het weer mag."""
    try:
        if reset := r.headers.get("x-ratelimit-reset"):
            return min(max(float(reset) - time.time(), 1.0), 8.0)
        if after := r.headers.get("retry-after"):
            return min(max(float(after), 1.0), 8.0)
    except ValueError:
        pass
    return 2.0


async def request(client: httpx.AsyncClient, base: str, method: str, path: str, headers: dict,
                  body: dict | None = None) -> object:
    # Bij 429 is het verzoek niet uitgevoerd (ook geen order), dus opnieuw proberen is veilig.
    for attempt in range(RATE_RETRIES + 1):
        r = await net.request(client, method, base + path, headers=headers, json=body)
        if r.status_code != 429 or attempt == RATE_RETRIES:
            break
        await _sleep(_wait_for(r))
    if r.status_code == 401:
        raise T212Error("Trading 212 weigert de sleutel (401). Klopt de sleutel en het geheim?")
    if r.status_code == 403:
        need = "leesrechten" if method == "GET" else "het recht Orders"
        raise T212Error(f"De sleutel mist {need} voor dit onderdeel (403).")
    if r.status_code == 404:
        raise T212NotFound(f"Onbekend onderdeel bij Trading 212: {path}")
    if r.status_code == 429:
        raise T212Error("Te veel verzoeken aan Trading 212 (429). Even geduld.")
    if r.status_code >= 400:
        raise T212Error(f"Trading 212 gaf fout {r.status_code}{_reason(r)}")
    return r.json() if r.content else None


def _reason(r: httpx.Response) -> str:
    """Trading 212 legt een geweigerde order uit in de body, bijv. {"code": "InsufficientFreeForStocksBuy"}."""
    try:
        body = r.json()
    except ValueError:
        return ""
    if isinstance(body, dict):
        kind = str(body.get("type") or body.get("code") or "")
        for key, nl in KNOWN_ERRORS.items():
            if kind.endswith(key):
                return f": {nl}"
        text = body.get("clarification") or body.get("detail") or body.get("title") or body.get("message") or kind
        return f": {text}" if text else ""
    return ""


# Veelvoorkomende weigeringen in gewone taal (Trading 212 geeft ze als "/api-errors/<naam>").
KNOWN_ERRORS = {
    "min-quantity-exceeded": "het aantal is kleiner dan het minimum dat Trading 212 voor dit aandeel toestaat. Kies een groter bedrag.",
    "max-quantity-exceeded": "het aantal is groter dan Trading 212 in één order toestaat.",
    "insufficient-funds": "niet genoeg vrij saldo.",
    "InsufficientFreeForStocksBuy": "niet genoeg vrij saldo.",
}


async def _get(client: httpx.AsyncClient, base: str, path: str, headers: dict) -> object:
    return await request(client, base, "GET", path, headers)


async def _instruments(client: httpx.AsyncClient, base: str, headers: dict) -> dict[str, dict]:
    hit = _meta.get(base)
    if hit and time.time() - hit[0] < META_TTL:
        return hit[1]
    try:
        rows = await _get(client, base, "/equity/metadata/instruments", headers)
    except T212Error:
        return hit[1] if hit else {}
    data = {row["ticker"]: row for row in rows if isinstance(row, dict) and "ticker" in row}
    _meta[base] = (time.time(), data)
    return data


async def fetch(client: httpx.AsyncClient, secret: dict) -> SourceResult:
    base = DEMO if secret.get("demo") else LIVE
    headers = auth_header(secret["key"], secret.get("secret"))
    res = SourceResult(id="t212", name="Trading 212" + (" (demo)" if secret.get("demo") else ""))
    meta = await _instruments(client, base, headers)

    try:
        rows = await _get(client, base, "/equity/positions", headers)
        positions = [_from_position(row, meta) for row in rows]
    except T212NotFound:
        rows = await _get(client, base, "/equity/portfolio", headers)  # oudere API
        positions = [_from_portfolio(row, meta) for row in rows]
    res.positions = [p for p in positions if p.value > 0]

    cash = await _cash(client, base, headers, res)
    if cash > 0:
        res.positions.append(Position(
            id="t212-cash", tk="T212", name="Vrij saldo Trading 212", cls="Cash", cat="cash",
            src=res.name, value=round(cash, 2), tile=4,
        ))
    return res


async def _cash(client: httpx.AsyncClient, base: str, headers: dict, res: SourceResult) -> float:
    try:
        s = await _get(client, base, "/equity/account/summary", headers)
        if s.get("currency") and s["currency"] != "EUR":
            res.warnings.append(f"Je Trading 212-account is in {s['currency']}; bedragen zijn niet omgerekend.")
        cash = s.get("cash") or {}
        free = float(cash.get("availableToTrade") or 0) + float(cash.get("inPies") or 0)
        # Trading 212 telt soms geld mee dat nog niet vrij is (bijv. een storting die net binnen is).
        # De accountwaarde min je beleggingen is wat er echt aan geld staat, net als in de app.
        total, inv = s.get("totalValue"), (s.get("investments") or {}).get("currentValue")
        if total is not None and inv is not None:
            return max(float(total) - float(inv), free)
        return free
    except T212NotFound:
        c = await _get(client, base, "/equity/account/cash", headers)
        return float(c.get("free") or 0) + float(c.get("pieCash") or 0)


def _cls(meta: dict | None) -> str:
    return "ETF" if meta and str(meta.get("type", "")).upper() == "ETF" else "Aandeel"


def _from_position(row: dict, meta: dict[str, dict]) -> Position:
    inst = row.get("instrument") or {}
    ticker = inst.get("ticker", "")
    m = meta.get(ticker)
    wallet = row.get("walletImpact") or {}
    qty = float(row.get("quantity") or 0)
    return Position(
        id=f"t212-{ticker}", tk=(m or {}).get("shortName") or short_ticker(ticker),
        name=inst.get("name") or (m or {}).get("name") or ticker, cls=_cls(m), cat="eq",
        src="Trading 212", value=round(float(wallet.get("currentValue") or 0), 2), tile=1,
        qty=qty, unit="st", price=float(row.get("currentPrice") or 0),
        cur=inst.get("currency") or (m or {}).get("currencyCode"),
        cost=round(float(wallet["totalCost"]), 2) if wallet.get("totalCost") is not None else None,
    )


def _from_portfolio(row: dict, meta: dict[str, dict]) -> Position:
    """Oude /equity/portfolio: koersen in de valuta van het instrument, ppl in accountvaluta (EUR).

    Alleen voor instrumenten in euro is de waarde exact; anders schatten we hem met de koers
    en laten we de aankoopwaarde leeg, omdat de wisselkoers van toen onbekend is.
    """
    ticker = row.get("ticker", "")
    m = meta.get(ticker) or {}
    qty = float(row.get("quantity") or 0)
    avg, price, ppl = float(row.get("averagePrice") or 0), float(row.get("currentPrice") or 0), float(row.get("ppl") or 0)
    cur = m.get("currencyCode")
    in_eur = cur in (None, "EUR")
    cost = qty * avg if in_eur else None
    return Position(
        id=f"t212-{ticker}", tk=m.get("shortName") or short_ticker(ticker),
        name=m.get("name") or ticker, cls=_cls(m), cat="eq", src="Trading 212",
        value=round((cost + ppl) if cost is not None else qty * price, 2), tile=1, qty=qty, unit="st",
        price=price, cur=cur, cost=round(cost, 2) if cost is not None else None,
    )


# ---------------------------------------------------------------- stortingen en opnames

FLOW_TYPES = ("DEPOSIT", "WITHDRAW", "TRANSFER")  # geld erin of eruit; rente en kosten zijn rendement
FLOWS_KEY = "t212.flows"


async def sync_flows(client: httpx.AsyncClient, store, secret: dict) -> int:
    """Stortingen en opnames zoals Trading 212 ze zelf bijhoudt, ook betalen met de Trading 212-kaart.

    Nieuwste eerst; we stoppen bij een transactie die we al kennen. Geeft het aantal nieuwe terug."""
    base = DEMO if secret.get("demo") else LIVE
    headers = auth_header(secret["key"], secret.get("secret"))
    known = store.get_setting(FLOWS_KEY) or {"items": {}}
    items: dict = known["items"]
    new, path = 0, "/history/transactions?limit=50"
    root = base.rsplit("/api/", 1)[0]
    while path:
        page = await request(client, base if path.startswith("/history") else root, "GET", path, headers)
        rows = page.get("items") or [] if isinstance(page, dict) else []
        stop = False
        for r in rows:
            ref = r.get("reference")
            if not ref or ref in items:
                stop = True
                continue
            if r.get("type") in FLOW_TYPES and r.get("currency", "EUR") == "EUR":
                items[ref] = [r.get("dateTime", ""), round(float(r.get("amount") or 0), 2), r["type"]]
                new += 1
            else:
                items[ref] = None  # wel onthouden, zodat we weten tot waar we al waren
        path = None if stop or not isinstance(page, dict) else page.get("nextPagePath")
        if path:
            await _sleep(10)  # Trading 212 staat hier maar 6 verzoeken per minuut toe
    store.set_setting(FLOWS_KEY, {"items": items, "synced": time.time()})
    return new


def flows(store) -> list[tuple[str, float]] | None:
    """(datum-tijd, bedrag): + gestort, − opgenomen. None als we het (nog) niet van Trading 212 weten."""
    data = store.get_setting(FLOWS_KEY)
    if not data:
        return None
    return sorted((v[0], v[1]) for v in data["items"].values() if v)
