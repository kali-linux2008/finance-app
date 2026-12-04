"""Waar je geld naartoe gaat, uit de transacties in je Rabo-CSV.

Elke transactie krijgt een soort:
- inleg bij Trading 212 of OKX (geld naar je beleggingen; terugstorten telt eraf);
- abonnementen: geld naar je Trading 212-rekening voor je abonnementen;
- eigen rekening: tussen je eigen Rabo-rekeningen (bijv. naar je spaarrekening);
- inkomsten en uitgaven: de rest.

Herkenning gaat eerst via je eigen regels (`python -m meridian bank regel …`), daarna op naam
of omschrijving ("Trading 212", "OKX"). Alles blijft op je eigen server.
"""

from collections import defaultdict
from datetime import date

from .sources import rabocsv
from .store import Store

CATEGORIES = {
    "t212": "Inleg Trading 212",
    "okx": "Inleg OKX",
    "abo": "Abonnementen (Trading 212)",
    "eigen": "Eigen rekening",
    "in": "Inkomsten",
    "uit": "Uitgaven",
}
TRANSFERS = ("t212", "okx", "abo")  # geld dat je zelf wegzet: inleg = wat eraf gaat
RULES_KEY = "bank.rules"
DEFAULT_NAMES = {"t212": ("trading 212", "trading212"), "okx": ("okx", "okcoin")}


def rules(store: Store) -> list[dict]:
    return store.get_setting(RULES_KEY) or []


def add_rule(store: Store, match: str, cat: str) -> list[dict]:
    match = match.strip().replace(" ", "") if _is_iban(match) else match.strip().lower()
    if not match or cat not in CATEGORIES:
        raise ValueError(f"Kies een soort: {', '.join(CATEGORIES)}")
    new = [r for r in rules(store) if r["match"] != match] + [{"match": match, "cat": cat}]
    store.set_setting(RULES_KEY, new)
    return new


def remove_rule(store: Store, index: int) -> list[dict]:
    cur = rules(store)
    if not 0 <= index < len(cur):
        raise ValueError("Die regel bestaat niet.")
    del cur[index]
    store.set_setting(RULES_KEY, cur)
    return cur


def _is_iban(s: str) -> bool:
    s = s.replace(" ", "")
    return len(s) >= 15 and s[:2].isalpha() and s[2:4].isdigit()


def own_ibans(store: Store) -> set[str]:
    linked = {a.get("iban") for a in (store.get_secret("rabobank") or {}).get("accounts") or []}
    return (set(rabocsv.state(store)["accounts"]) | linked | {t["iban"] for t in store.bank_tx()[-500:]}) - {None}


# Soort uitgave, op naam of omschrijving (kleine letters). De eerste die past, wint.
SPEND = {
    "wonen": ("Wonen", ("huur", "woonstichting", "woningcorporatie", "hypotheek", "vve ", "energie", "vattenfall", "eneco",
                        "essent", "greenchoice", "budget energie", "waterbedrijf", "vitens", "gemeente", "waterschap")),
    "verzekering": ("Verzekeringen", ("verzeker", "menzis", "zilveren kruis", "cz groep", "vgz", "ohra", "centraal beheer",
                                      "interpolis", "allianz", "nn schade", "zorgverzek")),
    "boodschappen": ("Boodschappen", ("albert heijn", "ah to go", "jumbo", "lidl", "aldi", "plus ", "dirk", "coop", "spar ",
                                      "dekamarkt", "vomar", "picnic", "hoogvliet", "poiesz", "bakker", "slager", "kruidvat", "etos")),
    "vervoer": ("Vervoer", ("shell", "bp ", "esso", "tango", "tinq", "total", "texaco", "gulf", "ns ", "ov-chipkaart", "translink",
                            "parkeer", "rijschool", "anwb", "garage", "apk", "autobedrijf", "tankstation", "q-park")),
    "abonnement": ("Abonnementen", ("abonnement", "netflix", "spotify", "disney", "videoland", "ziggo", "kpn", "odido",
                                    "t-mobile", "vodafone", "simyo", "youtube", "apple.com", "microsoft", "playstation")),  # geen "google": "Google Pay" staat bij elke pinbetaling met je telefoon
    "eten": ("Uit eten & afhalen", ("thuisbezorgd", "uber eats", "mcdonald", "burger king", "kfc", "domino", "new york pizza",
                                    "restaurant", "cafe", "café", "snackbar", "subway", "starbucks", "bedrijfsrest")),
    "winkelen": ("Winkelen", ("bol.com", "bolcom", "coolblue", "amazon", "mediamarkt", "action", "hema", "zalando", "ikea",
                              "gamma", "praxis", "karwei", "marktplaats", "aliexpress", "temu", "decathlon", "boekenhuis")),
    "zorg": ("Zorg", ("apotheek", "tandarts", "huisarts", "fysio", "ziekenhuis", "infomedics", "opticien")),
}
SPEND_OTHER = "overig"
SPEND_NAMES = {k: v[0] for k, v in SPEND.items()} | {SPEND_OTHER: "Overig"}


def spend_group(tx: dict) -> str:
    """Soort uitgave voor een uitgave (Wonen, Boodschappen, …), anders "overig"."""
    text = f" {tx.get('counter_name') or ''} {tx.get('descr') or ''} ".lower()
    for key, (_, words) in SPEND.items():
        if any(w in text for w in words):
            return key
    return SPEND_OTHER


def spending(txs: list[dict]) -> list[dict]:
    """Uitgaven van een lijst transacties (met soort "uit") per soort, grootste eerst."""
    per: dict[str, float] = {}
    for t in txs:
        if t.get("cat") == "uit" and t["amount"] < 0:
            g = t.get("group") or spend_group(t)
            per[g] = per.get(g, 0.0) - t["amount"]
    return [{"group": g, "name": SPEND_NAMES[g], "amount": round(v, 2)} for g, v in sorted(per.items(), key=lambda kv: -kv[1])]


def categorize(tx: dict, own: set[str], user_rules: list[dict]) -> str:
    text = f"{tx.get('counter_name') or ''} {tx.get('descr') or ''}".lower()
    for r in user_rules:
        if r["match"] == (tx.get("counter_iban") or "") or (not _is_iban(r["match"]) and r["match"] in text):
            return r["cat"]
    if tx.get("counter_iban") and tx["counter_iban"] in own:
        return "eigen"
    for cat, names in DEFAULT_NAMES.items():
        if any(n in text for n in names):
            return cat
    return "in" if tx["amount"] > 0 else "uit"


def summary(store: Store, months: int = 12, today: date | None = None) -> dict:
    """Per maand (nieuwste eerst) wat er per soort ging, plus de totale inleg sinds de eerste transactie."""
    today = today or date.today()
    txs = store.bank_tx()
    own, user_rules = own_ibans(store), rules(store)
    per_month: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    totals: dict[str, float] = defaultdict(float)
    for t in txs:
        cat = categorize(t, own, user_rules)
        value = -t["amount"] if cat in TRANSFERS else t["amount"]
        per_month[t["date"][:7]][cat] += value
        if cat in TRANSFERS:
            totals[cat] += value
    first_month = f"{today.year}-{today.month:02d}"
    keys = []
    y, m = today.year, today.month
    for _ in range(months):
        keys.append(f"{y}-{m:02d}")
        y, m = (y, m - 1) if m > 1 else (y - 1, 12)
    rows = [{"month": k, **{c: round(per_month[k].get(c, 0.0), 2) for c in CATEGORIES}} for k in keys if k in per_month]
    return {
        "categories": CATEGORIES,
        "months": rows,
        "invested": {c: round(totals.get(c, 0.0), 2) for c in TRANSFERS},
        "since": txs[0]["date"] if txs else None,
        "count": len(txs),
        "current": first_month,
    }


def transactions(store: Store, month: str) -> list[dict]:
    """Alle transacties van één maand (jjjj-mm), nieuwste eerst, met hun soort."""
    own, user_rules = own_ibans(store), rules(store)
    txs = [t for t in store.bank_tx(f"{month}-01") if t["date"].startswith(month)]
    accounts = {i: v.get("kind") or "Rekening" for i, v in rabocsv.state(store)["accounts"].items()}
    out = []
    for t in sorted(txs, key=lambda t: (t["date"], t["seq"]), reverse=True):
        cat = categorize(t, own, user_rules)
        out.append({"date": t["date"], "amount": t["amount"], "name": t.get("counter_name"), "descr": t.get("descr"), "cat": cat,
                    "group": spend_group(t) if cat == "uit" else None,
                    "account": f"{accounts.get(t['iban'], 'Rekening')} ·{t['iban'][-4:]}"})
    return out


def counterparties(store: Store, days_back: int = 120, today: date | None = None) -> list[dict]:
    """De meest voorkomende tegenrekeningen, om regels te kunnen maken."""
    today = today or date.today()
    since = date.fromordinal(today.toordinal() - days_back).isoformat()
    own, user_rules = own_ibans(store), rules(store)
    seen: dict[str, dict] = {}
    for t in store.bank_tx(since):
        key = t.get("counter_iban") or (t.get("counter_name") or "?")
        row = seen.setdefault(key, {"iban": t.get("counter_iban"), "name": t.get("counter_name"), "count": 0, "total": 0.0,
                                    "cat": categorize(t, own, user_rules)})
        row["count"] += 1
        row["total"] = round(row["total"] + t["amount"], 2)
    return sorted(seen.values(), key=lambda r: (-r["count"], r["total"]))[:25]


# Vaste lasten en abonnementen: wat elke maand (ongeveer) hetzelfde afgaat. Een winkel waar je vaak
# komt (Albert Heijn) telt niet: daar wisselt het bedrag en betaal je vaak meer keren per maand.
RECUR_MONTHS = 6      # zo ver kijken we terug
RECUR_MIN = 3         # in minstens zoveel verschillende maanden
RECUR_SPREAD = 0.35   # bedragen mogen hooguit zoveel van het midden afwijken (energie wisselt wat)


def _key(t: dict) -> str:
    if t.get("counter_iban"):
        return t["counter_iban"]
    return " ".join((t.get("counter_name") or t.get("descr") or "?").lower().split())[:40]


def _median(v: list[float]) -> float:
    s = sorted(v)
    n = len(s)
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def _add_month(d: date) -> date:
    y, m = (d.year, d.month + 1) if d.month < 12 else (d.year + 1, 1)
    for day in (d.day, 30, 29, 28):
        try:
            return date(y, m, day)
        except ValueError:
            continue
    return date(y, m, 28)


def recurring(store: Store, today: date | None = None) -> dict:
    """Vaste lasten: tegenpartijen die in minstens 3 van de laatste 6 maanden ongeveer hetzelfde afschreven."""
    today = today or date.today()
    y, m = today.year, today.month - RECUR_MONTHS
    while m < 1:
        y, m = y - 1, m + 12
    since = f"{y}-{m:02d}-01"
    own, user_rules = own_ibans(store), rules(store)
    groups: dict[str, list[dict]] = defaultdict(list)
    for t in store.bank_tx(since):
        if t["amount"] < 0 and categorize(t, own, user_rules) == "uit":
            groups[_key(t)].append(t)
    items = []
    for txs in groups.values():
        months = {t["date"][:7] for t in txs}
        if len(months) < RECUR_MIN or len(txs) > len(months) * 2:
            continue
        amounts = [-t["amount"] for t in txs]
        mid = _median(amounts)
        if mid <= 0 or any(abs(a - mid) / mid > RECUR_SPREAD for a in amounts[-RECUR_MIN:]):
            continue
        last = txs[-1]
        nxt = _add_month(date.fromisoformat(last["date"]))
        per_month = sum(amounts) / len(months) if len(txs) > len(months) else mid
        items.append({
            "name": last.get("counter_name") or last.get("descr") or "Onbekend",
            "group": spend_group(last), "groupName": SPEND_NAMES[spend_group(last)],
            "amount": round(mid, 2), "perMonth": round(per_month, 2), "months": len(months),
            "last": last["date"], "next": nxt.isoformat() if nxt >= today else None,
        })
    items.sort(key=lambda i: -i["perMonth"])
    total = round(sum(i["perMonth"] for i in items), 2)
    return {"items": items, "perMonth": total, "perYear": round(total * 12, 2), "since": since}
