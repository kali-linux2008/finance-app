"""OKX: saldi van je handels- en fundingaccount.

Maak bij OKX een API-sleutel met alleen het recht "Lezen" (handelen pas in stap 5,
opnemen nooit). Bij demo-sleutels zet de server de demo-modus aan.
"""

import base64
import hashlib
import hmac
import json
from datetime import datetime, timezone
from urllib.parse import urlencode

import httpx

from .. import config, net, prices
from ..models import Position, SourceResult

# OKX heeft per regio een eigen omgeving; een sleutel werkt alleen in de omgeving waar hij gemaakt is.
# Nederland/EU = OKX Europe (eea.okx.com). Zie https://www.okx.com/en-eu/help/api-faq-eea
DOMAINS = ["https://eea.okx.com", "https://www.okx.com", "https://my.okx.com"]
WRONG_REGION = "50119"
WRONG_ENV = "50101"  # demo-sleutel in de echte omgeving of andersom (of een andere regio)

NAMES = {"BTC": "Bitcoin", "ETH": "Ethereum", "SOL": "Solana", "USDT": "Tether", "USDC": "USD Coin", "EUR": "Euro"}
MIN_VALUE = 1.0  # stof onder € 1 laten we weg


class OkxError(Exception):
    def __init__(self, message: str, code: str | None = None):
        super().__init__(message)
        self.code = code


def sign(secret: str, ts: str, method: str, path: str, body: str = "") -> str:
    mac = hmac.new(secret.encode(), (ts + method.upper() + path + body).encode(), hashlib.sha256)
    return base64.b64encode(mac.digest()).decode()


def _timestamp() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


async def request(client: httpx.AsyncClient, secret: dict, method: str, path: str,
                  params: dict | None = None, body: dict | None = None) -> list:
    """Ondertekend verzoek aan OKX. Bij demo-sleutels gaat de header voor demo-handel mee."""
    if params:
        path += "?" + urlencode(params)
    payload = json.dumps(body) if body is not None else ""
    ts = _timestamp()
    headers = {
        "OK-ACCESS-KEY": secret["key"],
        "OK-ACCESS-SIGN": sign(secret["secret"], ts, method, path, payload),
        "OK-ACCESS-TIMESTAMP": ts,
        "OK-ACCESS-PASSPHRASE": secret["passphrase"],
        "Content-Type": "application/json",
    }
    if secret.get("demo"):
        headers["x-simulated-trading"] = "1"
    r = await net.request(client, method, secret.get("domain", config.OKX_URL) + path, headers=headers, content=payload or None)
    data = r.json()
    if data.get("code") != "0":
        code = str(data.get("code"))
        # Bij orders staat de echte reden per regel in data[].sMsg.
        rows = data.get("data") or []
        detail = next((d.get("sMsg") for d in rows if isinstance(d, dict) and d.get("sMsg")), None)
        hint = " Je sleutel hoort bij een andere OKX-regio; voeg de bron opnieuw toe." if code == WRONG_REGION else ""
        raise OkxError(f"OKX: {detail or data.get('msg') or 'onbekende fout'} (code {code}).{hint}", code)
    return data.get("data") or []


async def _get(client: httpx.AsyncClient, secret: dict, path: str, params: dict | None = None) -> list:
    return await request(client, secret, "GET", path, params)


async def find_domain(client: httpx.AsyncClient, secret: dict) -> str:
    """Probeert de OKX-regio's tot de sleutel herkend wordt; geeft het werkende adres terug."""
    last: OkxError | None = None
    for domain in DOMAINS:
        try:
            await _get(client, {**secret, "domain": domain}, "/api/v5/account/balance")
            return domain
        except OkxError as e:
            if e.code not in (WRONG_REGION, WRONG_ENV):
                raise  # sleutel bestaat hier wel, maar er is iets anders mis (bijv. passphrase)
            last = e
    if last and last.code == WRONG_ENV:
        hint = ("Dit is waarschijnlijk een sleutel van je echte account. Maak de sleutel in Demo trading "
                "(Trade → Demo trading, daarna Profiel → Demo trading API)." if secret.get("demo") else
                "Dit is waarschijnlijk een demo-sleutel. Voeg hem toe met --demo, of maak een sleutel in je echte account.")
        raise OkxError(f"OKX: de sleutel past niet bij deze omgeving (code 50101). {hint}", WRONG_ENV) from last
    raise OkxError("OKX kent deze API-sleutel in geen enkele regio (code 50119). Klopt de sleutel? "
                   "Maakte je hem in de demo-omgeving, voeg dan --demo toe.", WRONG_REGION) from last


# Stablecoins volgen de dollar of euro: dat is cash bij je broker, geen crypto-belegging.
CASH = ("EUR", "USDC", "USDT", "EURC", "DAI", "FDUSD", "PYUSD")


async def balances(client: httpx.AsyncClient, secret: dict, avg: dict[str, float] | None = None) -> dict[str, float]:
    """Hoeveelheid per munt, handelsaccount en fundingaccount bij elkaar opgeteld.

    Met `avg` erbij vullen we de gemiddelde aankoopprijs per munt in dollars (zoals OKX die zelf bijhoudt)."""
    total: dict[str, float] = {}
    trading = await _get(client, secret, "/api/v5/account/balance")
    for acc in trading:
        for d in acc.get("details") or []:
            total[d["ccy"]] = total.get(d["ccy"], 0) + float(d.get("eq") or d.get("cashBal") or 0)
            if avg is not None and (px := _float(d.get("openAvgPx"))) > 0:
                avg[d["ccy"]] = px
    for d in await _get(client, secret, "/api/v5/asset/balances"):
        total[d["ccy"]] = total.get(d["ccy"], 0) + float(d.get("bal") or 0)
    return {k: v for k, v in total.items() if v > 0}


def _float(v) -> float:
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


async def fetch(client: httpx.AsyncClient, secret: dict) -> SourceResult:
    name = "OKX" + (" (demo)" if secret.get("demo") else "")
    res = SourceResult(id="okx", name=name)
    value_before = 0.0
    avg: dict[str, float] = {}
    held = await balances(client, secret, avg)
    try:  # aankoopprijzen staan in dollars; omrekenen met de koers van nu (zoals de OKX-app)
        usd_eur = (await prices.eur_price(client, "USDC"))[0] if avg else 0.0
    except prices.PriceError:
        usd_eur = 0.0
    for ccy, qty in held.items():
        try:
            price, day = await prices.eur_price(client, ccy)
        except prices.PriceError as e:
            res.warnings.append(str(e))
            continue
        value = qty * price
        if value < MIN_VALUE:
            continue
        value_before += value / (1 + day / 100)
        cash = ccy in CASH  # euro en stablecoins: geld dat wacht, geen belegging
        res.positions.append(Position(
            id=f"okx-{ccy}", tk=ccy, name=NAMES.get(ccy, ccy), cls="Cash" if cash else "Crypto",
            cat="cash" if cash else "cr", src=name, value=round(value, 2), tile=4 if cash else 2,
            qty=qty, unit=ccy, price=price, cur="EUR", dayChange=None if cash else round(day, 2),
            cost=round(qty * avg[ccy] * usd_eur, 2) if not cash and avg.get(ccy) and usd_eur else None,
        ))
    if value_before:
        res.change = round((res.value / value_before - 1) * 100, 2)
    return res
