"""Rabobank-saldi uit een CSV-bestand (Rabo Online Bankieren → Download transacties → CSV).

Voor rekeningen die de bankkoppeling niet doorgeeft, zoals je spaarrekening. Elke regel in
het bestand heeft het saldo ná die transactie ("Saldo na trn"); per rekening nemen we de
nieuwste regel. Er gaat niets naar buiten: het bestand wordt alleen op je server gelezen.
"""

import csv
import io
import time
from datetime import date

from ..models import Position, SourceResult
from ..store import Store

KEY = "rabocsv"
STALE_DAYS = 14
MAX_BYTES = 5_000_000


class CsvError(Exception):
    pass


def decode(raw: bytes) -> str:
    if len(raw) > MAX_BYTES:
        raise CsvError("Dit bestand is te groot. Download een kortere periode (bijv. de laatste maand).")
    for enc in ("utf-8-sig", "cp1252"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("latin-1")


def amount(raw: str) -> float:
    """'+1234,56', '-12,50' of '1.234,56' → float."""
    s = raw.strip().replace(" ", "").replace("\u00a0", "")
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    return float(s)


def parse(text: str) -> dict[str, dict]:
    """Per IBAN het saldo van de nieuwste transactie: {iban: {balance, date, cur}}."""
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")), delimiter=",", quotechar='"')
    fields = reader.fieldnames or []
    if "IBAN/BBAN" not in fields or "Saldo na trn" not in fields:
        raise CsvError("Dit is geen CSV-bestand van de Rabobank. Kies bij het downloaden het formaat CSV.")
    latest: dict[str, tuple] = {}
    for r in reader:
        iban = (r.get("IBAN/BBAN") or "").strip().replace(" ", "")
        if not iban or not (r.get("Saldo na trn") or "").strip():
            continue
        try:
            when = date.fromisoformat((r.get("Datum") or "").strip())
            seq = int((r.get("Volgnr") or "0").strip() or 0)
            bal = amount(r["Saldo na trn"])
        except ValueError:
            continue
        if iban not in latest or (when, seq) > latest[iban][:2]:
            latest[iban] = (when, seq, bal, (r.get("Munt") or "EUR").strip() or "EUR")
    if not latest:
        raise CsvError("Geen saldo gevonden in dit bestand. Staan er transacties in de gekozen periode?")
    return {iban: {"balance": round(b, 2), "date": d.isoformat(), "cur": cur} for iban, (d, _, b, cur) in latest.items()}


def transactions(text: str) -> list[dict]:
    """Alle transacties uit het bestand (zonder omschrijvingen langer dan nodig)."""
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")), delimiter=",", quotechar='"')
    out = []
    for r in reader:
        try:
            out.append({
                "iban": (r.get("IBAN/BBAN") or "").strip().replace(" ", ""),
                "seq": int((r.get("Volgnr") or "0").strip() or 0),
                "date": date.fromisoformat((r.get("Datum") or "").strip()).isoformat(),
                "amount": round(amount(r.get("Bedrag") or ""), 2),
                "counter_iban": (r.get("Tegenrekening IBAN/BBAN") or "").strip().replace(" ", "") or None,
                "counter_name": (r.get("Naam tegenpartij") or "").strip()[:70] or None,
                "descr": " ".join((r.get(f"Omschrijving-{i}") or "").strip() for i in (1, 2, 3)).strip()[:120] or None,
            })
        except ValueError:
            continue
    return [t for t in out if t["iban"] and t["seq"]]


def save(store: Store, parsed: dict[str, dict], now: float | None = None) -> dict:
    """Voegt toe aan wat er al was; een ouder bestand overschrijft geen nieuwer saldo."""
    now = now or time.time()
    data = store.get_setting(KEY) or {"accounts": {}, "uploaded": None}
    for iban, v in parsed.items():
        old = data["accounts"].get(iban)
        if not old or v["date"] >= old["date"]:
            data["accounts"][iban] = {**(old or {}), **{k: x for k, x in v.items() if x is not None}}
    data["uploaded"] = now
    store.set_setting(KEY, data)
    return data


def state(store: Store) -> dict:
    return store.get_setting(KEY) or {"accounts": {}, "uploaded": None}


def kinds(store: Store, today: date | None = None) -> dict[str, str]:
    """Per rekening "Spaarrekening" of "Betaalrekening".

    De CSV zegt niet wat voor rekening het is. Een spaarrekening heeft (bijna) alleen
    overboekingen van en naar je eigen rekeningen; een betaalrekening ook winkels, salaris enz.
    """
    own = set(state(store)["accounts"])
    counts: dict[str, list[int]] = {}
    for t in store.bank_tx(date.fromordinal((today or date.today()).toordinal() - 365).isoformat()):
        c = counts.setdefault(t["iban"], [0, 0])
        c[0] += 1
        c[1] += (t.get("counter_iban") or "") in own
    return {i: "Spaarrekening" if n and mine / n >= 0.8 else "Betaalrekening" for i, (n, mine) in counts.items()}


def source(store: Store, skip_ibans: set[str], today: date | None = None) -> SourceResult | None:
    """Rekeningen uit de CSV die niet al via de bankkoppeling binnenkomen (lege rekeningen niet)."""
    accounts = {i: v for i, v in state(store)["accounts"].items() if i not in skip_ibans and v["balance"]}
    if not accounts:
        return None
    today = today or date.today()
    res = SourceResult(id=KEY, name="Rabobank (CSV)", sub="uit je CSV-bestand")
    kind = kinds(store, today)
    for iban, v in sorted(accounts.items()):
        if v.get("cur", "EUR") != "EUR":
            continue
        d = date.fromisoformat(v["date"])
        name = v.get("kind") or kind.get(iban, "Spaarrekening")
        res.positions.append(Position(
            id=f"rabocsv-{iban[-6:]}", tk="RABO", name=f"{name} ·{iban[-4:]}", cls="Cash", cat="cash",
            src="Rabobank", value=v["balance"], tile=3 if name == "Spaarrekening" else 4,  # 3 = spaargeld (noodbuffer)
            note=f"Saldo uit je Rabobank-afschrift, laatste transactie op {d.day}-{d.month}-{d.year}.",
        ))
        if (today - d).days > STALE_DAYS + 30:
            res.warnings.append(f"Rabobank ·{iban[-4:]}: het saldo is van {d.day}-{d.month}. Stuur een nieuw afschrift.")
    return res
