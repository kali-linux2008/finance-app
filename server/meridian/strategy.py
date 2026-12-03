"""BTC-ladder met ATH-pot: verkopen in treden op weg naar de top, daarna sparen in een pot en
na de top in drie delen terugkopen. Volledig automatisch op OKX (eerst op OKX Demo).

Drie fases:
1. `opbouw` (ACCUMULATE_AND_LADDER): elke maand de inleg in BTC; raakt de koers een trede, dan
   verkopen we dat percentage van de ladder-BTC. De opbrengst gaat in de pot (euro op OKX).
2. `pot` (ATH_REACHED_POT_BUILD): de koers raakte het ATH-doel. De maandinleg koopt geen BTC
   meer maar gaat in de pot. We houden de hoogste koers bij (de top).
3. `terugkoop` (REBUY_TRANCHES): de koers zakt tot onder een tranche (standaard −17/−29/−42%
   onder de top). Per tranche kopen we pot ÷ resterende tranches. Na de laatste begint de
   ladder opnieuw, geschaald naar de nieuwe top.

Het ATH-doel kiest de server met vaste, controleerbare regels (geen zelflerend model):
- conservatief: altijd het anker (bijv. € 120.000);
- gebalanceerd: het verlengde doel (bijv. € 150.000) zodra de koers boven 96% van het anker
  staat én de trendscore (wekelijkse RSI, afstand tot het 200-daags gemiddelde en 30-daags
  momentum) 75 of hoger is; eenmaal verlengd blijft het zo tot de top bereikt is;
- groei: altijd het verlengde doel.
Bij een verlengd doel komt er een trede bij op dat doel (20%). Is de beweeglijkheid (ATR) na de
top hoog, dan schuiven de nog niet gebruikte tranches naar −20/−35/−50%.

Alleen BTC op OKX telt mee; je Trezor wordt nooit verkocht. Elke order heeft een vaste id, zodat
hij nooit dubbel gaat, ook niet na een herstart.
"""

import asyncio
import logging
import time
import uuid
from datetime import datetime

import httpx

from . import config, notify, prices, trading
from .store import Store

log = logging.getLogger("meridian.strategy")

KEY = "strategies"
CHECK_EVERY = 120
RETRY_AFTER = 1800  # na een mislukte order: een half uur wachten
MAX_LOG = 60
PROFILES = ("conservatief", "gebalanceerd", "groei")
PHASES = {"opbouw": "Opbouw & verkoopladder", "pot": "ATH bereikt · pot-opbouw", "terugkoop": "Terugkopen in delen"}
TRANCHES = [0.17, 0.29, 0.42]  # onder de top
TRANCHES_WIDE = [0.20, 0.35, 0.50]
MOMENTUM_EXTEND = 75
BREAKOUT = 0.96  # 115.000 bij een anker van 120.000
ATR_WIDE = 4.0  # % gemiddelde dagbeweging waarboven de tranches verbreden
DEFAULT_LADDER = [(80000, 0.10), (85000, 0.10), (90000, 0.20), (95000, 0.20), (100000, 0.20), (120000, 0.20)]


class StrategyError(Exception):
    pass


# ---------------------------------------------------------------- opslag

def all_(store: Store) -> list[dict]:
    return store.get_setting(KEY) or []


def get(store: Store, sid: str) -> dict:
    s = next((x for x in all_(store) if x["id"] == sid), None)
    if not s:
        raise StrategyError("Deze strategie bestaat niet (meer).")
    return s


def _save(store: Store, s: dict) -> None:
    rest = [x for x in all_(store) if x["id"] != s["id"]]
    store.set_setting(KEY, rest + [s])


def _note(s: dict, text: str, kind: str = "info") -> None:
    s["log"] = ([{"at": time.time(), "text": text, "kind": kind}] + s.get("log", []))[:MAX_LOG]


def eur(v: float) -> str:
    return trading._eur(v)


# ---------------------------------------------------------------- aanmaken en aanpassen

def validate(data: dict, price: float | None, today: datetime | None = None) -> dict:
    """Controleert wat de app stuurt en maakt er een nieuwe strategie van. De eerste maandinleg
    is op de eerstvolgende inlegdag (niet meteen als die dag deze maand al geweest is)."""
    try:
        anchor = float(data.get("anchorAth") or 120000)
        extended = float(data.get("extendedAth") or 150000)
        monthly = float(data.get("monthly") if data.get("monthly") is not None else 125)
        day = int(data.get("day") or 1)
        btc = float(data.get("btc") or 0)
        max_order = float(data.get("maxOrder") or 1000)
        avg = float(data.get("avgPrice") or 0)
    except (TypeError, ValueError) as e:
        raise StrategyError("Een van de getallen klopt niet.") from e
    profile = data.get("profile") or "conservatief"
    if profile not in PROFILES:
        raise StrategyError("Kies conservatief, gebalanceerd of groei.")
    if not 1000 <= anchor <= 10_000_000 or extended < anchor:
        raise StrategyError("Het verlengde ATH-doel moet hoger zijn dan het anker.")
    if not 0 <= monthly <= 5000 or not 1 <= day <= 28:
        raise StrategyError("Maandinleg tussen € 0 en € 5.000, op dag 1 tot 28.")
    if btc < 0 or not 10 <= max_order <= 100_000:
        raise StrategyError("Kies een maximum per order tussen € 10 en € 100.000.")
    rungs = data.get("ladder") or [{"price": p, "pct": pct} for p, pct in DEFAULT_LADDER]
    if not 1 <= len(rungs) <= 12:
        raise StrategyError("Kies 1 tot 12 treden.")
    ladder = []
    for r in sorted(rungs, key=lambda r: float(r["price"])):
        p, pct = float(r["price"]), float(r["pct"])
        if p <= 0 or not 0 < pct <= 1:
            raise StrategyError("Elke trede heeft een koers en een percentage tussen 1 en 100%.")
        ladder.append({"price": round(p, 2), "pct": round(pct, 4)})
    if len({r["price"] for r in ladder}) != len(ladder):
        raise StrategyError("Twee treden hebben dezelfde koers.")
    tranche_pct = [float(x) for x in (data.get("tranches") or TRANCHES)]
    if len(tranche_pct) != 3 or not all(0 < x < 0.9 for x in tranche_pct) or tranche_pct != sorted(tranche_pct):
        raise StrategyError("Drie terugkoopniveaus, oplopend, tussen 1% en 90% onder de top.")
    now_steps = {float(x) for x in data.get("executeNow") or []}
    for r in ladder:
        hit = price is not None and price >= r["price"]
        r["status"] = "wacht" if not hit else ("nu" if r["price"] in now_steps else "overgeslagen")
    return {
        "id": uuid.uuid4().hex[:10], "name": str(data.get("name") or "BTC-ladder")[:40], "asset": "BTC",
        "active": True, "created": time.time(), "phase": "opbouw", "profile": profile,
        "anchorAth": anchor, "extendedAth": extended, "athTarget": anchor, "extended": False,
        "btc": round(btc, 8), "avgPrice": avg or None, "pot": 0.0, "monthly": round(monthly, 2), "day": day,
        "lastDca": f"{today.year}-{today.month:02d}" if today and today.day >= day else None, "maxOrder": max_order, "top": None, "wide": False, "cycle": 1,
        "ladder": [{**r, "step": i + 1} for i, r in enumerate(ladder)],
        "tranchePct": tranche_pct,
        "tranches": [{"tranche": i + 1, "pct": x, "price": None, "status": "wacht"} for i, x in enumerate(tranche_pct)],
        "log": [],
    }


def update(store: Store, sid: str, data: dict) -> dict:
    """Pauzeren/hervatten en de veilige instellingen aanpassen (niet de ladder midden in een cyclus)."""
    s = get(store, sid)
    if "active" in data:
        s["active"] = bool(data["active"])
        _note(s, "Hervat." if s["active"] else "Gepauzeerd: er worden geen orders geplaatst.")
    if "monthly" in data:
        m = float(data["monthly"])
        if not 0 <= m <= 5000:
            raise StrategyError("Maandinleg tussen € 0 en € 5.000.")
        s["monthly"] = round(m, 2)
    if "maxOrder" in data:
        m = float(data["maxOrder"])
        if not 10 <= m <= 100_000:
            raise StrategyError("Kies een maximum per order tussen € 10 en € 100.000.")
        s["maxOrder"] = m
    if "profile" in data:
        if data["profile"] not in PROFILES:
            raise StrategyError("Kies conservatief, gebalanceerd of groei.")
        s["profile"] = data["profile"]
    _save(store, s)
    return s


def remove(store: Store, sid: str) -> None:
    get(store, sid)
    store.set_setting(KEY, [x for x in all_(store) if x["id"] != sid])


# ---------------------------------------------------------------- marktgegevens en regels

def rsi(closes: list[float], n: int = 14) -> float | None:
    if len(closes) <= n:
        return None
    gains = losses = 0.0
    for a, b in zip(closes[-n - 1:-1], closes[-n:]):
        d = b - a
        gains += max(d, 0)
        losses += max(-d, 0)
    if losses == 0:
        return 100.0
    rs = gains / losses
    return 100 - 100 / (1 + rs)


def indicators(daily: list[dict], weekly: list[dict]) -> dict:
    """Trendscore (0–100) en beweeglijkheid uit dag- en weekcandles (oud → nieuw)."""
    closes = [c["c"] for c in daily]
    last = closes[-1] if closes else None
    sma200 = sum(closes[-200:]) / len(closes[-200:]) if len(closes) >= 50 else None
    dist = (last / sma200 - 1) * 100 if last and sma200 else None
    mom30 = (last / closes[-31] - 1) * 100 if len(closes) > 30 else None
    rsi_w = rsi([c["c"] for c in weekly])
    trs = [max(c["h"] - c["l"], abs(c["h"] - p["c"]), abs(c["l"] - p["c"])) / p["c"] * 100
           for p, c in zip(daily[-31:-1], daily[-30:])] if len(daily) > 30 else []
    atr = sum(trs) / len(trs) if trs else None
    parts = []
    if rsi_w is not None:
        parts.append((0.4, rsi_w))
    if dist is not None:
        parts.append((0.3, min(100, max(0, 50 + dist * 2))))
    if mom30 is not None:
        parts.append((0.3, min(100, max(0, 50 + mom30 * 2.5))))
    score = sum(w * v for w, v in parts) / sum(w for w, _ in parts) if parts else None
    r = lambda v: None if v is None else round(v, 1)  # noqa: E731
    return {"rsiWeekly": r(rsi_w), "sma200Dist": r(dist), "momentum30": r(mom30), "atrPct": r(atr), "score": r(score)}


def choose_target(s: dict, price: float, ind: dict) -> tuple[float, str]:
    """(ATH-doel, uitleg). Alleen in de opbouwfase; daarna ligt het doel vast."""
    anchor, ext = s["anchorAth"], s["extendedAth"]
    if s["profile"] == "conservatief":
        return anchor, f"Conservatief: het doel blijft de vorige top van {eur(anchor)}."
    if s["profile"] == "groei":
        return ext, f"Groei: de ladder loopt door tot {eur(ext)}."
    if s.get("extended"):
        return ext, f"Doel eerder verlengd naar {eur(ext)} (sterke uitbraak); dat blijft zo tot de top."
    score = ind.get("score")
    if price >= anchor * BREAKOUT and score is not None and score >= MOMENTUM_EXTEND:
        return ext, f"Sterke uitbraak: koers boven {eur(anchor * BREAKOUT)} en trendscore {score:.0f} (≥ {MOMENTUM_EXTEND}). Doel {eur(ext)}."
    why = f"trendscore {score:.0f}" if score is not None else "nog geen trendscore"
    return anchor, f"Gebalanceerd: doel {eur(anchor)} ({why}; verlengen vanaf {MOMENTUM_EXTEND} boven {eur(anchor * BREAKOUT)})."


_market: tuple[float, dict] = (0.0, {})


async def market(client: httpx.AsyncClient) -> dict:
    """Koers en indicatoren voor BTC; de indicatoren een uur bewaard."""
    global _market
    price, chg = await prices.eur_price(client, "BTC")
    if time.time() - _market[0] > 3600 or not _market[1]:
        try:
            daily = await prices.ohlc(client, "BTC", "1Dutc", 220)
            weekly = await prices.ohlc(client, "BTC", "1Wutc", 30)
            _market = (time.time(), indicators(daily, weekly))
        except prices.PriceError:
            if not _market[1]:
                _market = (time.time() - 3000, {"rsiWeekly": None, "sma200Dist": None, "momentum30": None, "atrPct": None, "score": None})
    return {"price": price, "dayChange": chg, **_market[1]}


async def okx_btc(store: Store, client: httpx.AsyncClient) -> float | None:
    """Hoeveel BTC er op het OKX-handelsaccount staat (om de ladder mee te beginnen)."""
    secret = store.get_secret(trading.SECRET_IDS["okx"])
    if not secret:
        return None
    try:
        pair = await trading._okx_pair(client, secret, "BTC")
        return (await trading._okx_account(client, secret, "BTC", pair["quote"]))[0]
    except Exception:  # noqa: BLE001 - alleen een voorstel; de app laat dan een leeg veld zien
        return None


# ---------------------------------------------------------------- één ronde

def _tranche_prices(s: dict) -> None:
    pcts = TRANCHES_WIDE if s.get("wide") else s["tranchePct"]
    for t, pct in zip(s["tranches"], pcts):
        if t["status"] == "wacht":
            t["pct"] = pct
            t["price"] = round(s["top"] * (1 - pct), 2) if s.get("top") else None


def _due_dca(s: dict, now: datetime) -> bool:
    month = f"{now.year}-{now.month:02d}"
    return s["monthly"] > 0 and now.day >= s["day"] and s.get("lastDca") != month


async def _order(store: Store, client: httpx.AsyncClient, s: dict, item: dict | None, side: str, rid: str, *,
                 eur_amount: float | None = None, qty: float | None = None, action: str) -> dict | None:
    """Plaatst één order; bij een fout: melden en het item een half uur laten rusten."""
    if item is not None and item.get("tried") and time.time() - item["tried"] < RETRY_AFTER:
        return None
    if eur_amount is not None and eur_amount > s["maxOrder"]:
        eur_amount = s["maxOrder"]
    try:
        res = await trading.okx_market(store, client, "BTC", side, eur=eur_amount, qty=qty, request_id=rid, action=action)
    except trading.TradeError as e:
        if item is not None:
            item["tried"] = time.time()
            item["error"] = str(e)
        _note(s, f"Mislukt ({action}): {e}", "warning")
        notify.add(store, f"{s['name']}: order mislukt", f"{action}: {e} Ik probeer het over een half uur opnieuw.", "warning")
        return None
    if item is not None:
        item.pop("error", None)
        item.pop("tried", None)
    return res


async def tick(store: Store, client: httpx.AsyncClient, s: dict, mk: dict, now: datetime) -> dict:
    """Eén ronde voor één strategie. Past `s` aan; de aanroeper slaat op."""
    price = mk["price"]
    s["lastPrice"], s["lastCheck"] = price, time.time()
    demo = trading.is_demo(store, "okx")
    tag = " (demo)" if demo else ""

    # 1. Het ATH-doel (alleen tijdens de opbouw)
    if s["phase"] == "opbouw":
        target, why = choose_target(s, price, mk)
        if target != s["athTarget"]:
            _note(s, f"ATH-doel {eur(s['athTarget'])} → {eur(target)}. {why}")
        s["athTarget"], s["why"] = target, why
        if target == s["extendedAth"] and s["profile"] != "conservatief":
            if s["profile"] == "gebalanceerd":
                s["extended"] = True
            if not any(r["price"] == s["extendedAth"] for r in s["ladder"]):
                s["ladder"].append({"step": len(s["ladder"]) + 1, "price": s["extendedAth"], "pct": 0.20, "status": "wacht"})
                _note(s, f"Trede {len(s['ladder'])} toegevoegd: 20% verkopen op {eur(s['extendedAth'])}.")

    # 2. Verkoopladder (ook de treden die bij het aanmaken "nu" kregen)
    if s["phase"] == "opbouw":
        for r in s["ladder"]:
            if r["status"] == "nu" or (r["status"] == "wacht" and price >= r["price"]):
                want = s["btc"] * r["pct"]
                if want <= 0:
                    r["status"] = "overgeslagen"
                    continue
                res = await _order(store, client, s, r, "verkopen", f"st{s['id']}c{s['cycle']}s{r['step']}",
                                   qty=want, action="ladder-verkoop")
                if res:
                    s["btc"] = round(s["btc"] - res["qty"], 8)
                    s["pot"] = round(s["pot"] + res["eur"], 2)
                    r.update(status="uitgevoerd", at=time.time(), qty=res["qty"], eur=res["eur"], fill=res["price"])
                    _note(s, f"Trede {r['step']}: {res['qty']:.6f} BTC verkocht voor {eur(res['eur'])}{tag}. Pot {eur(s['pot'])}.", "ok")
                    notify.add(store, f"{s['name']}: trede {r['step']} verkocht",
                               f"{res['qty']:.6f} BTC voor {eur(res['eur'])} bij {eur(price)}{tag}. Pot nu {eur(s['pot'])}.", "ok")

    # 3. ATH bereikt: naar pot-opbouw
    if s["phase"] == "opbouw" and price >= s["athTarget"]:
        s["phase"], s["top"] = "pot", price
        _tranche_prices(s)
        _note(s, f"ATH-doel {eur(s['athTarget'])} bereikt. De maandinleg gaat nu in de pot.", "ok")
        notify.add(store, f"{s['name']}: ATH bereikt", f"BTC staat op {eur(price)}. Vanaf nu gaat je {eur(s['monthly'])} per maand "
                   f"in de pot ({eur(s['pot'])}); terugkopen vanaf {eur(s['tranches'][0]['price'])}.", "ok")

    # 4. Na de top: top bijhouden, tranches eventueel verbreden, terugkopen
    if s["phase"] in ("pot", "terugkoop"):
        if s["phase"] == "pot" and price > (s["top"] or 0):
            s["top"] = price
        if (mk.get("atrPct") or 0) > ATR_WIDE and not s.get("wide") and all(t["status"] == "wacht" for t in s["tranches"]):
            s["wide"] = True
            _note(s, f"Hoge beweeglijkheid ({mk['atrPct']:.1f}% per dag): terugkoop naar −20/−35/−50% onder de top.")
        _tranche_prices(s)
        for t in s["tranches"]:
            if t["status"] != "wacht" or t["price"] is None or price > t["price"]:
                continue
            left = sum(1 for x in s["tranches"] if x["status"] == "wacht")
            spend = round(s["pot"] / left, 2)
            if spend < trading.MIN_EUR:
                t["status"] = "overgeslagen"
                continue
            res = await _order(store, client, s, t, "kopen", f"st{s['id']}c{s['cycle']}t{t['tranche']}",
                               eur_amount=spend, action="ladder-terugkoop")
            if res:
                s["phase"] = "terugkoop"
                s["btc"] = round(s["btc"] + res["qty"], 8)
                s["pot"] = round(max(s["pot"] - res["eur"], 0), 2)
                t.update(status="uitgevoerd", at=time.time(), qty=res["qty"], eur=res["eur"], fill=res["price"])
                _note(s, f"Tranche {t['tranche']}: {eur(res['eur'])} → {res['qty']:.6f} BTC{tag}. Pot {eur(s['pot'])}.", "ok")
                notify.add(store, f"{s['name']}: tranche {t['tranche']} gekocht",
                           f"{eur(res['eur'])} BTC gekocht bij {eur(price)}{tag}. Pot nog {eur(s['pot'])}.", "ok")
        if all(t["status"] != "wacht" for t in s["tranches"]):
            _new_cycle(s, price)

    # 5. Maandinleg: BTC kopen (opbouw) of in de pot (na de ATH)
    if _due_dca(s, now):
        month = f"{now.year}-{now.month:02d}"
        if s["phase"] == "opbouw":
            dca = {"tried": s.get("dcaTried")}
            res = await _order(store, client, s, dca, "kopen", f"st{s['id']}m{month}", eur_amount=s["monthly"], action="ladder-inleg")
            s["dcaTried"] = dca.get("tried")
            if res:
                s["btc"] = round(s["btc"] + res["qty"], 8)
                s["lastDca"] = month
                s.pop("dcaTried", None)
                _note(s, f"Maandinleg: {eur(res['eur'])} → {res['qty']:.6f} BTC{tag}.", "ok")
        else:
            s["pot"] = round(s["pot"] + s["monthly"], 2)
            s["lastDca"] = month
            _note(s, f"Maandinleg {eur(s['monthly'])} in de pot (zet hem zelf op OKX). Pot {eur(s['pot'])}.", "ok")
    return s


def _new_cycle(s: dict, price: float) -> None:
    """Alle tranches gedaan: nieuwe ladder, geschaald naar de top van deze cyclus."""
    top = s["top"] or s["athTarget"]
    factor = top / s["anchorAth"]
    s["cycle"] += 1
    s["anchorAth"], s["extendedAth"] = round(top, 2), round(s["extendedAth"] * factor, 2)
    s["athTarget"], s["extended"], s["wide"], s["top"], s["phase"] = s["anchorAth"], False, False, None, "opbouw"
    old = [r for r in s["ladder"] if r["price"] <= s["anchorAth"] / factor]  # zonder de verlengde trede
    s["ladder"] = [{"step": i + 1, "price": round(r["price"] * factor, -2), "pct": r["pct"],
                    "status": "overgeslagen" if price >= round(r["price"] * factor, -2) else "wacht"} for i, r in enumerate(old)]
    s["tranches"] = [{"tranche": i + 1, "pct": x, "price": None, "status": "wacht"} for i, x in enumerate(s["tranchePct"])]
    _note(s, f"Cyclus {s['cycle']}: nieuwe ladder tot {eur(s['anchorAth'])} (vorige top). Treden onder {eur(price)} overgeslagen.", "ok")


# ---------------------------------------------------------------- voor de app en de lus

def next_dca(s: dict, now: datetime | None = None) -> str | None:
    """Datum (jjjj-mm-dd) van de volgende maandinleg."""
    if not s["monthly"]:
        return None
    now = now or datetime.now(config.TZ)
    y, m = now.year, now.month
    if s.get("lastDca") == f"{y}-{m:02d}":  # deze maand al gedaan: volgende maand
        y, m = (y, m + 1) if m < 12 else (y + 1, 1)
    return f"{y}-{m:02d}-{s['day']:02d}"


def view(s: dict, mk: dict | None = None) -> dict:
    """Wat de app laat zien: de strategie plus wat er nu gebeurt en wat de volgende stap is."""
    price = (mk or {}).get("price") or s.get("lastPrice")
    nxt = None
    if s["phase"] == "opbouw":
        r = next((r for r in s["ladder"] if r["status"] in ("wacht", "nu")), None)
        if r:
            nxt = f"Trede {r['step']}: {round(r['pct'] * 100):.0f}% verkopen op {eur(r['price'])}"
        else:
            nxt = f"Wachten op het ATH-doel van {eur(s['athTarget'])}"
    else:
        t = next((t for t in s["tranches"] if t["status"] == "wacht" and t["price"]), None)
        if t:
            nxt = f"Tranche {t['tranche']}: terugkopen op {eur(t['price'])}"
    value = s["btc"] * price if price else None
    return {**s, "phaseName": PHASES[s["phase"]], "price": price, "market": mk, "next": nxt, "nextDca": next_dca(s),
            "btcValue": round(value, 2) if value else None}


async def run_all(store: Store, client: httpx.AsyncClient, now: datetime | None = None) -> None:
    active = [s for s in all_(store) if s.get("active")]
    if not active:
        return
    mk = await market(client)
    now = now or datetime.now(config.TZ)
    for s in active:
        s = await tick(store, client, s, mk, now)
        # Opnieuw lezen: intussen kan de app hem gepauzeerd of verwijderd hebben.
        cur = next((x for x in all_(store) if x["id"] == s["id"]), None)
        if cur is not None:
            s.update({k: cur[k] for k in ("active", "monthly", "maxOrder", "profile")})
            _save(store, s)


async def loop(store: Store, client: httpx.AsyncClient) -> None:
    await asyncio.sleep(60)
    while True:
        try:
            await run_all(store, client)
        except Exception:  # noqa: BLE001
            log.exception("Strategie: onverwachte fout")
        await asyncio.sleep(CHECK_EVERY)
