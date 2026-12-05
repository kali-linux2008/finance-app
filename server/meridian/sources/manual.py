"""Handmatige bezittingen: bankrekeningen (bijv. Rabobank), goud, pensioen en woning.

Een echte bankkoppeling via PSD2 komt later; tot die tijd vul je saldi zelf in met
`python -m meridian handmatig`.
"""

import httpx

from .. import prices
from ..models import Position, SourceResult

EMPTY = {"banks": [], "gold_grams": 0, "gold_price": None, "pension": None, "home": None, "assets": [], "debts": []}
MAX_ITEMS = 20
MAX_VALUE = 1_000_000_000


class ManualError(ValueError):
    pass


def _name(v, default: str) -> str:
    return " ".join(str(v or "").split())[:40] or default


def _amount(v, what: str) -> float:
    try:
        x = float(v)
    except (TypeError, ValueError) as e:
        raise ManualError(f"{what}: vul een bedrag in.") from e
    if not 0 <= x <= MAX_VALUE:
        raise ManualError(f"{what}: kies een bedrag tussen € 0 en € 1 miljard.")
    return round(x, 2)


def _items(raw, what: str, default: str) -> list[dict]:
    if not isinstance(raw, list) or len(raw) > MAX_ITEMS:
        raise ManualError(f"Maximaal {MAX_ITEMS} {what}.")
    out = []
    for i in raw:
        if isinstance(i, dict):
            name = _name(i.get("name"), default)
            out.append({"name": name, "value": _amount(i.get("value"), name)})
    return out


def update(cur: dict | None, body: dict) -> dict:
    """Wijzigingen uit de app controleren en samenvoegen. Alleen de genoemde onderdelen veranderen."""
    data = normalize(cur)
    if "banks" in body:
        if not isinstance(body["banks"], list) or len(body["banks"]) > MAX_ITEMS:
            raise ManualError(f"Maximaal {MAX_ITEMS} rekeningen.")
        banks = []
        for b in body["banks"]:
            name = _name(b.get("name"), "Rekening")
            kind = "spaar" if b.get("kind") == "spaar" else "betaal"
            row = {"name": name, "bank": _name(b.get("bank"), name.split()[0]), "kind": kind, "value": _amount(b.get("value"), name)}
            if kind == "spaar" and b.get("rate"):
                row["rate"] = _name(b["rate"], "")[:20]
            banks.append(row)
        data["banks"] = banks
    if "gold_grams" in body:
        g = _amount(body["gold_grams"] or 0, "Goud")
        if g > 100_000:
            raise ManualError("Goud: hooguit 100 kg.")
        data["gold_grams"] = g
    if "pension" in body:
        p = body["pension"]
        data["pension"] = {"name": _name(p.get("name"), "Pensioen"), "value": _amount(p.get("value"), "Pensioen")} if p and float(p.get("value") or 0) > 0 else None
    if "home" in body:
        h = body["home"]
        if h and float(h.get("woz") or 0) > 0:
            data["home"] = {"woz": _amount(h["woz"], "WOZ-waarde"), "mortgage": _amount(h.get("mortgage") or 0, "Hypotheek"),
                            "note": _name(h.get("note"), "")}
        else:
            data["home"] = None
    if "assets" in body:
        data["assets"] = _items(body["assets"], "bezittingen", "Bezitting")
    if "debts" in body:
        data["debts"] = _items(body["debts"], "schulden", "Schuld")
    return data


def public(data: dict) -> dict:
    """Wat de app te zien krijgt (geen reserveprijs-details die alleen de server nodig heeft)."""
    d = normalize(data)
    return {k: d[k] for k in ("banks", "gold_grams", "pension", "home", "assets", "debts")}


def normalize(data: dict | None) -> dict:
    return {**EMPTY, **(data or {})}


def bank_source(data: dict) -> SourceResult | None:
    banks = data["banks"]
    if not banks:
        return None
    bank_names = sorted({b.get("bank") or "Bank" for b in banks})
    res = SourceResult(id="bank", name=" · ".join(bank_names), sub="handmatig")
    for i, b in enumerate(banks):
        savings = b.get("kind") == "spaar"
        res.positions.append(Position(
            id=f"bank-{i}", tk=(b.get("bank") or "BANK")[:4].upper(), name=b["name"], cls="Cash", cat="cash",
            src=b.get("bank") or "Bank", value=round(float(b["value"]), 2), tile=3 if savings else 4,
            rate=b.get("rate"), note="Handmatig ingevoerd. Een echte bankkoppeling komt later.", manual=True,
        ))
    rates = [b["rate"] for b in banks if b.get("rate")]
    if rates:
        res.sub = rates[0]
    return res


async def gold_source(client: httpx.AsyncClient, data: dict) -> SourceResult | None:
    grams = float(data.get("gold_grams") or 0)
    if grams <= 0:
        return None
    res = SourceResult(id="manual", name="Handmatig", sub=f"goud · {grams:g} g".replace(".", ","))
    try:
        per_gram = await prices.gold_per_gram_eur(client)
    except prices.PriceError:
        per_gram = data.get("gold_price")
        if not per_gram:
            res.warnings.append("Geen goudprijs gevonden; vul er een in met `handmatig`.")
            return res
        res.warnings.append("Goudkoers niet bereikbaar; je eigen reserveprijs per gram is gebruikt.")
    res.positions.append(Position(
        id="manual-gold", tk="XAU", name=f"Goud · {grams:g} g".replace(".", ","), cls="Goud", cat="gold",
        src="Handmatig", value=round(grams * float(per_gram), 2), tile=5, qty=grams, unit="g",
        price=round(float(per_gram), 2), cur="EUR", manual=True,
        note="Fysiek goud, handmatig ingevoerd. Waarde volgt de goudprijs (via XAUT).",
    ))
    return res


def outside(data: dict) -> dict | None:
    """Pensioen, woning, overige bezittingen en schulden tellen niet mee in je belegd vermogen."""
    pension, home = data.get("pension"), data.get("home")
    assets, debts = data.get("assets") or [], data.get("debts") or []
    if not pension and not home and not assets and not debts:
        return None
    out: dict = {}
    if assets:
        out["assets"] = assets
    if debts:
        out["debts"] = debts
    if pension:
        out["pension"] = float(pension["value"])
        out["pensionName"] = pension.get("name") or "Pensioen"
    if home:
        out["woz"] = float(home["woz"])
        out["mortgage"] = float(home["mortgage"])
        out["equity"] = out["woz"] - out["mortgage"]
        if home.get("note"):
            out["mortgageNote"] = home["note"]
    return out


def set_card(store, card: dict) -> dict:
    """Wat je nog moet betalen op je creditcard, als schuld. Vervangt het vorige bedrag van die kaart."""
    data = store.get_setting("manual") or {}
    name = f"Rabo creditcard ·{card['last4']}"
    debts = [d for d in data.get("debts") or [] if not str(d.get("name", "")).startswith("Rabo creditcard")]
    if card["owed"] > 0:
        debts.append({"name": name, "value": card["owed"]})
    data = update(data, {"debts": debts})
    store.set_setting("manual", data)
    return data
