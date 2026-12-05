"""Jaarcijfers: je vermogen op de Box 3-peildatum (1 januari) en een maand- en jaaroverzicht.

Box 3: de server legt op 1 januari je vermogen vast, apart voor banktegoeden en overige
bezittingen (aandelen, ETF's, crypto, goud). De tarieven (heffingsvrij vermogen, forfaitaire
rendementen, tarief) veranderen elk jaar; die vul je zelf in met de cijfers van de
Belastingdienst (`python -m meridian box3 tarieven …`). Zonder tarieven geen schatting, alleen
de waarden op de peildatum. Dit is een schatting, geen aangifte.
"""

import time
from datetime import date, datetime

from . import banktx, config
from .store import Store

PEIL_KEY = "box3.peil.{year}"
PARAMS_KEY = "box3.params.{year}"


def _ts(d: date) -> float:
    return datetime(d.year, d.month, d.day, tzinfo=config.TZ).timestamp()


def _stable(p: dict) -> bool:
    """Stablecoins (USDC e.d.) tonen we als cash, maar voor de belasting zijn het crypto: overige bezittingen."""
    return p.get("cat") == "cash" and str(p.get("id", "")).startswith("okx-") and p.get("tk") not in ("EUR",)


def split(positions: list[dict]) -> dict:
    bank = sum(float(p.get("value") or 0) for p in positions if p.get("cat") == "cash" and not _stable(p))
    other = sum(float(p.get("value") or 0) for p in positions if p.get("cat") in ("eq", "cr", "gold") or _stable(p))
    return {"bank": round(bank, 2), "other": round(other, 2), "total": round(bank + other, 2)}


def capture(store: Store, positions: list[dict], now: datetime) -> dict | None:
    """Eenmaal per jaar, zo vroeg mogelijk na 1 januari: het vermogen op de peildatum vastleggen."""
    key = PEIL_KEY.format(year=now.year)
    if store.get_setting(key) or not positions:
        return None
    row = {**split(positions), "at": now.timestamp(), "exact": now.month == 1 and now.day == 1}
    store.set_setting(key, row)
    return row


def peil(store: Store, year: int) -> dict | None:
    """Waarde op 1 januari: vastgelegd, of anders het laatste totaal van vóór die dag (zonder uitsplitsing)."""
    row = store.get_setting(PEIL_KEY.format(year=year))
    if row:
        return row
    snap = store.snapshot_before(_ts(date(year, 1, 1)) + 86400)
    if snap and snap[0] >= _ts(date(year - 1, 12, 25)):
        return {"bank": None, "other": None, "total": round(snap[1], 2), "at": snap[0], "exact": False}
    return None


def set_params(store: Store, year: int, free: float, bank_pct: float, other_pct: float, rate_pct: float) -> dict:
    if not (0 <= free <= 10_000_000 and 0 <= bank_pct <= 20 and 0 <= other_pct <= 20 and 0 <= rate_pct <= 100):
        raise ValueError("Een van de getallen klopt niet (percentages als 1,28 / 6 / 36).")
    params = {"free": free, "bank": bank_pct, "other": other_pct, "rate": rate_pct}
    store.set_setting(PARAMS_KEY.format(year=year), params)
    return params


def box3(store: Store, year: int, current: dict | None = None) -> dict:
    """Peildatum, tarieven en (als beide bekend zijn) de geschatte belasting.

    Rekenwijze (zonder schulden): rendement = bank × % bank + overig × % overig;
    effectief % = rendement ÷ grondslag; belastbaar = (grondslag − heffingsvrij) × effectief %;
    belasting = belastbaar × tarief.
    """
    p = peil(store, year)
    params = store.get_setting(PARAMS_KEY.format(year=year))
    out = {"year": year, "peil": p, "params": params, "estimate": None, "current": current}
    base = p
    if p and p.get("bank") is None and current and current.get("total"):
        # Alleen een totaal bekend: verdelen zoals je vermogen nu verdeeld is (schatting).
        share = current["bank"] / current["total"]
        base = {**p, "bank": round(p["total"] * share, 2), "other": round(p["total"] * (1 - share), 2), "splitGuessed": True}
        out["peil"] = base
    if base and params and base.get("bank") is not None:
        grond = base["bank"] + base["other"]
        rendement = base["bank"] * params["bank"] / 100 + base["other"] * params["other"] / 100
        eff = rendement / grond if grond else 0
        taxable = max(grond - params["free"], 0)
        voordeel = taxable * eff
        out["estimate"] = {"grondslag": round(grond, 2), "rendement": round(rendement, 2), "effectief": round(eff * 100, 3),
                           "belastbaar": round(taxable, 2), "voordeel": round(voordeel, 2),
                           "belasting": round(voordeel * params["rate"] / 100, 2)}
    return out


def report(store: Store, year: int, dividends: list[dict], today: date | None = None) -> dict:
    """Per maand: waarde aan het begin en eind, inleg, dividend, inkomsten en uitgaven; plus het jaartotaal."""
    today = today or date.today()
    bank = {m["month"]: m for m in banktx.summary(store, 36, today)["months"]}
    rows = []
    last_month = 12 if year < today.year else today.month
    for m in range(1, last_month + 1):
        start = date(year, m, 1)
        end = date(year + (m == 12), m % 12 + 1, 1)
        s = store.snapshot_before(_ts(start) + 6 * 3600)  # eerste meting van de maand (of de laatste ervoor)
        e = store.snapshot_before(min(_ts(end), time.time()) + 1)
        key = f"{year}-{m:02d}"
        b = bank.get(key, {})
        inleg = round(sum(b.get(c, 0.0) for c in banktx.TRANSFERS), 2)
        div = round(sum(d["amount"] for d in dividends if d["date"].startswith(key)), 2)
        start_v = s[1] if s and s[0] >= _ts(start) - 7 * 86400 else None
        end_v = e[1] if e and e[0] >= _ts(start) else None
        rows.append({"month": key, "start": start_v, "end": end_v, "inleg": inleg, "dividend": div,
                     "in": round(b.get("in", 0.0), 2), "uit": round(-b.get("uit", 0.0), 2),
                     "result": round(end_v - start_v - inleg, 2) if start_v is not None and end_v is not None else None})
    first = next((r["start"] for r in rows if r["start"] is not None), None)
    last = next((r["end"] for r in reversed(rows) if r["end"] is not None), None)
    tot = {k: round(sum(r[k] for r in rows), 2) for k in ("inleg", "dividend", "in", "uit")}
    result = round(last - first - tot["inleg"], 2) if first is not None and last is not None else None
    return {"year": year, "months": rows, "start": first, "end": last, **tot, "result": result,
            "resultPct": round(result / (first + tot["inleg"]) * 100, 2) if result is not None and (first + tot["inleg"]) else None}
