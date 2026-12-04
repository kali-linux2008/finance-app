"""Echt rendement van je beleggingen, los van wat je erbij stort (tijdgewogen rendement, TWR).

Waarom: je totale vermogen stijgt ook als je geld inlegt. Het tijdgewogen rendement kijkt per periode
tussen twee metingen alleen naar de koerswinst: (waarde aan het eind − inleg in die periode) / waarde
aan het begin. Die stukjes worden aan elkaar geschakeld tot één index die bij 100 begint. Zo meten
fondsbeheerders hun prestaties ook, en is de vergelijking met de S&P 500 eerlijk.

- Gemeten wordt alleen wat echt belegd is: aandelen, ETF's en crypto. Vrij saldo bij Trading 212 en OKX
  is cash, geen belegging. Het telt wel mee om stortingen te volgen (geld gaat eerst naar je broker en
  daarna pas in een aandeel), maar de winst wordt gedeeld door wat er echt in posities zat.
  Spaargeld, betaalrekeningen en goud tellen niet mee.
- Inleg komt uit je Rabobank-afschrift (PDF of CSV): overboekingen naar Trading 212 of OKX.
"""

from datetime import datetime

from . import banktx, config
from .models import Position
from .store import Store

FLOW_CATS = ("t212", "okx", "abo")
YEAR_S = 365.25 * 86400


def is_broker_cash(p: Position) -> bool:
    return p.cat == "cash" and p.id.startswith(("t212", "okx"))


def investable(positions: list[Position]) -> float:
    """Alles bij je brokers: posities plus vrij saldo. Hiermee volgen we de stortingen."""
    return round(sum(p.value for p in positions if p.cat in ("eq", "cr") or is_broker_cash(p)), 2)


def broker_cash(positions: list[Position]) -> float:
    """Vrij saldo bij je brokers: cash, nog niet belegd."""
    return round(sum(p.value for p in positions if is_broker_cash(p)), 2)


def flows(store: Store) -> list[tuple[float, float]]:
    """Inleg naar je brokers als (tijdstip, bedrag): positief = erin gestort, negatief = eruit gehaald."""
    own, user_rules = banktx.own_ibans(store), banktx.rules(store)
    out = []
    for t in store.bank_tx():
        if banktx.categorize(t, own, user_rules) in FLOW_CATS:
            day = datetime.fromisoformat(t["date"]).replace(hour=12, tzinfo=config.TZ)
            out.append((day.timestamp(), -t["amount"]))  # geld van de bank af = inleg erbij
    return sorted(out)


def twr_index(snaps: list[tuple[float, float]], cash_flows: list[tuple[float, float]],
              cash: dict[float, float] | None = None) -> list[tuple[float, float]]:
    """Tijdgewogen index (start 100) per meting. Inleg telt aan het eind van de periode waarin hij viel.

    Met `cash` (vrij saldo bij je brokers per meting) wordt de winst gedeeld door wat er echt belegd was,
    niet door posities plus cash. Zo trekt geld dat stil op je broker staat je rendement niet omlaag.
    """
    if not snaps:
        return []
    cash = cash or {}
    out = [(snaps[0][0], 100.0)]
    idx = 100.0
    for (t0, v0), (t1, v1) in zip(snaps, snaps[1:]):
        f = sum(a for ft, a in cash_flows if t0 < ft <= t1)
        base = v0 - cash[t0] if t0 in cash and t1 in cash else v0
        # Bij (bijna) niets belegd zegt een percentage niets; ook niet als bijna alles nog cash is.
        if base > 1 and base >= 0.05 * v0:
            idx *= 1 + (v1 - f - v0) / base
        out.append((t1, round(idx, 4)))
    return out


def summary(index: list[tuple[float, float]]) -> dict:
    """Rendement over de hele reeks en, vanaf een half jaar verloop, per jaar."""
    if len(index) < 2:
        return {"twr": None, "annual": None, "years": 0.0}
    years = (index[-1][0] - index[0][0]) / YEAR_S
    growth = index[-1][1] / index[0][1]
    return {
        "twr": round((growth - 1) * 100, 2),
        "annual": round((growth ** (1 / years) - 1) * 100, 2) if years >= 0.5 and growth > 0 else None,
        "years": round(years, 2),
    }


def performance(store: Store, since: float) -> dict:
    """Index en samenvatting vanaf `since` (0 = alles)."""
    index = twr_index(store.invested_snapshots(since), flows(store), store.broker_cash_snapshots(since))
    return {"points": index, **summary(index)}
