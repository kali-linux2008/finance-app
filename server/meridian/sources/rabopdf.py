"""Rabobank-rekeningafschrift (PDF) inlezen: saldi en transacties, net als bij de CSV.

In de Rabo-app download je je transacties als PDF ("Rekeningafschrift"). Dat bestand zet
`pdftotext -layout` (poppler) om naar tekst met vaste kolommen; daaruit halen we per rekening
het eindsaldo en alle transacties. Per rekening controleren we: beginsaldo + alle bedragen
= eindsaldo. Klopt dat niet, dan slaan we niets op (liever geen cijfers dan foute).
Er gaat niets naar buiten: het bestand wordt alleen op je server gelezen en niet bewaard.
"""

import hashlib
import re
import subprocess
from datetime import date

from .rabocsv import CsvError

MAX_BYTES = 20_000_000
TIMEOUT = 90

KINDS = {"rabo free": "Betaalrekening", "rabo basisrekening": "Betaalrekening", "rabo totaalrekening": "Betaalrekening",
         "rabo spaarrekening": "Spaarrekening", "rabo beleggersrekening": "Beleggersrekening"}

IBAN = re.compile(r"^(NL\d\d [A-Z]{4} (?:\d{4} ){2}\d{2}) EUR\b")
TX = re.compile(r"^(\d\d-\d\d)\s+([a-z]{2})\s+(.*?)\s{2,}([\d.]+,\d\d)\s*$")
COUNTER_IBAN = re.compile(r"^([A-Z]{2}\d\d [A-Z]{4} [\d ]{10,14}?)\s+(.*)$")
COUNTER_NR = re.compile(r"^(\d{6,10})\s+(.*)$")
PROCESSED = re.compile(r"Verwerkingsdatum: (\d\d)-(\d\d)-(\d{4})")
SALDO = re.compile(r"(\d\d-\d\d-\d{4})\s+([\d.]+,\d\d)\s+(CR|D)\b")


class PdfError(CsvError):
    pass


def to_text(raw: bytes) -> str:
    if len(raw) > MAX_BYTES:
        raise PdfError("Dit bestand is te groot. Download een kortere periode.")
    if not raw.startswith(b"%PDF"):
        raise PdfError("Dit is geen PDF-bestand.")
    try:
        out = subprocess.run(["pdftotext", "-layout", "-enc", "UTF-8", "-", "-"], input=raw, capture_output=True,
                             timeout=TIMEOUT, check=True)
    except FileNotFoundError as e:
        raise PdfError("De server kan nog geen PDF lezen (pdftotext ontbreekt). Bouw de server opnieuw.") from e
    except subprocess.TimeoutExpired as e:
        raise PdfError("Het lezen van de PDF duurde te lang. Download een kortere periode.") from e
    except subprocess.CalledProcessError as e:
        raise PdfError("Deze PDF kan niet gelezen worden.") from e
    return out.stdout.decode("utf-8", "replace")


def _amount(s: str) -> float:
    return float(s.replace(".", "").replace(",", "."))


def _iso(d: str) -> str:
    day, month, year = d.split("-")
    return date(int(year), int(month), int(day)).isoformat()


def parse(text: str) -> tuple[dict[str, dict], list[dict]]:
    """({iban: {balance, date, cur, kind}}, [transacties]) uit de tekst van een Rabo-afschrift."""
    if "Rekeningafschrift" not in text or "Bedrag bij (credit)" not in text:
        raise PdfError("Dit is geen rekeningafschrift van de Rabobank.")
    lines = text.split("\n")
    accounts: dict[str, dict] = {}
    txs: list[dict] = []
    product = None
    acct = None
    credit_col = None
    cur: dict | None = None
    skip = False
    want: str | None = None  # "begin" of "eind": de volgende saldoregel hoort daarbij
    pending: dict[str, tuple] = {}  # saldi staan op het afschrift vóór het rekeningnummer

    def flush() -> None:
        nonlocal cur
        if cur and cur["date"]:
            txs.append(cur)
        cur = None

    for line in lines:
        s = line.strip()
        # Paginawissel midden in een transactie: kop van de nieuwe pagina overslaan.
        if s == "Blad" and cur:
            skip = True
        if skip:
            if "Bedrag bij (credit)" in line:
                credit_col = line.index("Bedrag bij (credit)")
            if s == "datum":
                skip = False
            continue
        if s.lower() in KINDS:
            product = KINDS[s.lower()]
        m = IBAN.match(s)
        if m:
            flush()
            acct = m.group(1).replace(" ", "")
            a = accounts.setdefault(acct, {"kind": product, "begin": None, "end": None, "date": None, "sum": 0.0})
            if "begin" in pending and a["begin"] is None:
                a["begin"] = pending["begin"][0]
            if "eind" in pending:
                a["end"], a["date"] = pending["eind"]
            pending = {}
            continue
        if "Bedrag bij (credit)" in line:
            credit_col = line.index("Bedrag bij (credit)")
        if "Beginsaldo" in line:
            want = "begin"
            continue
        if "Eindsaldo" in line:
            want = "eind"
            continue
        if want:
            ms = SALDO.search(line)
            if ms:
                pending[want] = (_amount(ms.group(2)) * (1 if ms.group(3) == "CR" else -1), _iso(ms.group(1)))
                want = None
                continue
        mt = TX.match(line)
        if mt and acct and credit_col is not None:
            flush()
            v = _amount(mt.group(4))
            credit = len(line.rstrip()) > credit_col + 5
            rest = mt.group(3)
            counter_iban, name = None, rest
            if mi := COUNTER_IBAN.match(rest):
                counter_iban, name = mi.group(1).replace(" ", ""), mi.group(2)
            elif mn := COUNTER_NR.match(rest):
                name = mn.group(2)
            cur = {"iban": acct, "amount": v if credit else -v, "counter_iban": counter_iban,
                   "counter_name": name.strip()[:70] or None, "descr": [], "date": None}
            continue
        if cur:
            if mp := PROCESSED.search(line):
                cur["date"] = f"{mp.group(3)}-{mp.group(2)}-{mp.group(1)}"
                flush()
            elif s and not s.startswith(("CR = tegoed", "D = tekort")):
                cur["descr"].append(s)
    flush()

    for t in txs:
        accounts[t["iban"]]["sum"] += t["amount"]
    out: dict[str, dict] = {}
    for iban, a in accounts.items():
        if a["end"] is None or a["date"] is None:
            continue
        if a["begin"] is not None and abs(a["begin"] + a["sum"] - a["end"]) > 0.005:
            raise PdfError(f"Rekening ·{iban[-4:]} klopt niet na het inlezen. Er is niets opgeslagen; stuur me de foutmelding.")
        out[iban] = {"balance": round(a["end"], 2), "date": a["date"], "cur": "EUR", "kind": a["kind"]}
    if not out:
        raise PdfError("Geen saldo gevonden in deze PDF.")
    return out, _with_seq(txs)


def _with_seq(txs: list[dict]) -> list[dict]:
    """Een PDF heeft geen volgnummer: we maken er een uit de inhoud, zodat dezelfde transactie
    bij een volgende PDF niet dubbel wordt opgeslagen."""
    seen: dict[str, int] = {}
    rows = []
    for t in txs:
        descr = " ".join(t["descr"]).strip()[:120] or None
        key = f"{t['iban']}|{t['date']}|{t['amount']:.2f}|{t['counter_iban']}|{t['counter_name']}|{descr}"
        n = seen.get(key, 0)
        seen[key] = n + 1
        seq = int.from_bytes(hashlib.sha256(f"{key}|{n}".encode()).digest()[:7], "big") + 10**12
        rows.append({"iban": t["iban"], "seq": seq, "date": t["date"], "amount": round(t["amount"], 2),
                     "counter_iban": t["counter_iban"], "counter_name": t["counter_name"], "descr": descr})
    return rows


# ---------------------------------------------------------------- creditcard

CARD_NR = re.compile(r"Kaartnummer\s+\*{4} \*{4} \*{4} (\d{4})")
CARD_PERIOD = re.compile(r"Periode\s+(\d\d-\d\d-\d{4})\s+t/m\s+(\d\d-\d\d-\d{4})")
CARD_TX = re.compile(r"^\s*(\d\d-\d\d-\d{4})\s+(.*?)\s{2,}(-?[\d.]+,\d\d)\s*$")


def is_card(text: str) -> bool:
    return "Transactieoverzicht" in text and bool(CARD_NR.search(text))


def parse_card(text: str) -> tuple[dict, list[dict]]:
    """Transactieoverzicht van een Rabo-creditcard: ({last4, owed, date}, [transacties]).

    Wat je met de kaart betaalt, schrijft de bank later in één keer af van je betaalrekening.
    Tot dan is het een schuld (`owed`). Een storting bij je broker via de kaart (bijv. Google Pay
    naar Trading 212) telt zo ook mee als inleg, net als een overboeking van je bank.
    """
    if not is_card(text):
        raise PdfError("Dit is geen transactieoverzicht van een Rabo-creditcard.")
    last4 = CARD_NR.search(text).group(1)
    period = CARD_PERIOD.search(text)
    end = _iso(period.group(2)) if period else None
    acct = f"CARD{last4}"
    txs = []
    for line in text.split("\n"):
        m = CARD_TX.match(line)
        if not m or "Periode" in line:
            continue
        name = " ".join(m.group(2).split())[:70]
        txs.append({"iban": acct, "amount": _amount(m.group(3).lstrip("-")) * (-1 if m.group(3).startswith("-") else 1),
                    "counter_iban": None, "counter_name": name or None, "descr": [], "date": _iso(m.group(1))})
    owed = round(-sum(t["amount"] for t in txs), 2)
    return {"last4": last4, "owed": max(owed, 0.0), "date": end or max((t["date"] for t in txs), default=None)}, _with_seq(txs)
