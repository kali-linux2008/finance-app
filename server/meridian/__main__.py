"""Beheer op de server: python -m meridian <opdracht>. Zie `python -m meridian help`."""

import asyncio
import getpass
import os
import re
import sys
from datetime import date, datetime

import httpx
from . import auth, config
from .sources import okx, rabobank, trading212, trezor
from .store import Store

try:
    import readline  # noqa: F401  (pijltjes en geschiedenis bij het typen van antwoorden)
except ImportError:  # niet op elk systeem aanwezig, bijv. Windows
    pass

HELP = """Meridian-server beheren

  python -m meridian init                  eenmalig: maakt de geheime hoofdsleutel aan (data/master.key)
  python -m meridian koppelcode            code om je telefoon te koppelen (10 min geldig)
  python -m meridian bron trading212       API-sleutel van Trading 212 opslaan (--demo voor oefenaccount)
  python -m meridian bron okx              API-sleutel van OKX opslaan (--demo voor demo-handel)
  python -m meridian bron trezor           publieke sleutel (xpub/zpub) van je Trezor opslaan
  python -m meridian bron rabobank         Rabobank koppelen via Enable Banking (ook om toestemming te vernieuwen)
  python -m meridian bron trading212-handel  handelssleutel van je Trading 212-oefenaccount (Practice)
  python -m meridian bron okx-handel       handelssleutel van OKX Demo trading
  python -m meridian bron weg <naam>       koppeling verwijderen (bijv. trading212 of okx-handel)
  python -m meridian handmatig             banksaldi (Rabobank), goud, pensioen en woning invullen
  python -m meridian status                alles ophalen en een overzicht tonen
  python -m meridian handel                handelen: sleutels, dagmaximum en het orderlogboek
  python -m meridian handel maximum 250    dagmaximum voor oefengeld in euro instellen
  python -m meridian handel echtgeld aan   handelen met echt geld toestaan (uit: handel echtgeld uit)
  python -m meridian handel echtgeld maximum 25   dagmaximum voor echt geld
  python -m meridian handel echtgeld strategie 100   hoogste aankoop per strategie-order (echt geld)
  python -m meridian handel periodiek      periodiek inleggen bekijken (aan / uit / maximum 400)
  (handelssleutel van je echte account: bron trading212-handel --echt / bron okx-handel --echt)
  python -m meridian melding               laatste meldingen tonen (melding test = testmelding)
  python -m meridian melding csv           wekelijkse herinnering voor je Rabo-afschrift (zo 10 / uit / test)
  python -m meridian melding soorten       koersalerts, dividend, mijlpalen, weekoverzicht aan/uit; doel <bedrag>
  python -m meridian bank                  waar je geld heen gaat (uit je Rabo-afschrift): inleg, abonnementen, uitgaven
  python -m meridian bank tegenpartijen    hoe je tegenrekeningen zijn ingedeeld · bank regel <IBAN> <soort>
  python -m meridian bank wis tot 2024-12-31   oude banktransacties weghalen (saldi blijven staan)
  python -m meridian rendement             nu waard vs. ingelegd per broker (start t212 5000 = eerdere stortingen)
  python -m meridian herbalanceren         doelverdeling en advies (doel aandelen 70 crypto 20 cash 10 goud 0 · bijkopen 375)
  python -m meridian box3                  vermogen op 1 januari en schatting · box3 tarieven <jaar> … (zelf invullen)
  python -m meridian strategie             BTC-ladder bekijken · strategie stop = alles pauzeren (noodstop)
  python -m meridian apparaten             gekoppelde telefoons tonen (apparaten weg 2 = één ontkoppelen)
  python -m meridian ontkoppel             alle telefoons ontkoppelen
"""

SOURCE_IDS = {"trading212": "t212", "t212": "t212", "okx": "okx", "trezor": "trezor", "rabobank": "rabobank",
              "trading212-handel": "t212.handel", "okx-handel": "okx.handel"}


def clean(text: str) -> str:
    """Haalt stuurcodes weg (bijv. ^[[D van pijltjestoetsen) en overbodige spaties."""
    text = re.sub(r"\x1b\[[0-9;]*[A-Za-z]|\x1b.?", "", text)
    return "".join(ch for ch in text if ch.isprintable()).strip()


def ask(prompt: str, default: str | None = None, secret: bool = False) -> str:
    hint = f" [{default}]" if default not in (None, "") else ""
    value = clean((getpass.getpass if secret else input)(f"{prompt}{hint}: "))
    return value or (default or "")


def parse_amount(raw: str) -> float:
    """Bedrag zoals een Nederlander het typt: 12400, 12.400, 12.400,50 of 1,5."""
    raw = raw.replace("€", "").replace(" ", "")
    if "," in raw or re.fullmatch(r"\d{1,3}(\.\d{3})+", raw):
        raw = raw.replace(".", "").replace(",", ".")
    return float(raw)


def ask_number(prompt: str, default: float | None = None) -> float | None:
    while True:
        raw = ask(prompt, None if default is None else f"{default:g}")
        if raw == "":
            return None
        try:
            return parse_amount(raw)
        except ValueError:
            print("  Vul een getal in, bijv. 12400 of 12.400,50")


def eur(v: float) -> str:
    """€ 1.438,92 (alleen het bedrag omzetten, niet de rest van de zin)."""
    return "€ " + f"{v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def describe(e: Exception) -> str:
    """Foutmelding die nooit leeg is (netwerkfouten van httpx hebben vaak geen tekst)."""
    text = str(e).strip()
    if isinstance(e, httpx.TimeoutException):
        return f"De dienst reageert te traag ({e.__class__.__name__}). Controleer de internetverbinding van de server."
    if isinstance(e, httpx.HTTPError):
        return f"Geen verbinding ({e.__class__.__name__}){': ' + text if text else ''}. Controleer de internetverbinding van de server."
    return text or e.__class__.__name__


def cmd_init() -> None:
    existed = bool(os.environ.get("MERIDIAN_MASTER_KEY")) or config.KEY_PATH.exists()
    config.master_key(create=True)
    Store()
    if existed:
        print("Er is al een hoofdsleutel. Niets veranderd.")
        return
    print(f"Hoofdsleutel aangemaakt in {config.KEY_PATH}.")
    print("Maak je een back-up van de map data/, dan zit deze sleutel erin. Bewaar die back-up veilig.")


async def _test(sid: str, secret: dict) -> None:
    fetch = {"t212": trading212.fetch, "okx": okx.fetch, "trezor": trezor.fetch, "rabobank": rabobank.fetch}[sid]
    async with httpx.AsyncClient(timeout=20) as c:
        res = await fetch(c, secret)
    print(f"Gelukt: {res.name} · {eur(res.value)} in {len(res.positions)} posities")
    for w in res.warnings:
        print("  Let op:", w)


def cmd_source(args: list[str]) -> None:
    s = Store()
    if not args:
        print(HELP)
        return
    if args[0] == "weg":
        sid = SOURCE_IDS.get(args[1] if len(args) > 1 else "")
        if not sid:
            print("Welke? trading212, okx, trezor, rabobank, trading212-handel of okx-handel")
            return
        s.delete_secret(sid)
        print("Koppeling verwijderd.")
        return
    sid = SOURCE_IDS.get(args[0])
    demo = "--demo" in args
    if sid in ("t212.handel", "okx.handel"):
        add_trade_key(s, sid, live="--echt" in args)
        return
    if sid == "rabobank":
        add_bank(s, new_app="--nieuw" in args)
        return
    if sid == "t212":
        print("Trading 212 → Instellingen → API: maak een sleutel met alleen leesrechten.")
        secret = {"key": ask("API-sleutel", secret=True), "secret": ask("API-geheim", secret=True), "demo": demo}
    elif sid == "okx":
        print("OKX → Profiel → API: maak een sleutel met alleen 'Lezen'. Nooit 'Opnemen'.")
        secret = {"key": ask("API-sleutel", secret=True), "secret": ask("Secret", secret=True),
                  "passphrase": ask("Passphrase", secret=True), "demo": demo}
        print("OKX-regio zoeken…")
        try:
            async def detect() -> str:
                async with httpx.AsyncClient(timeout=20) as c:
                    return await okx.find_domain(c, secret)
            secret["domain"] = asyncio.run(detect())
            print(f"Gevonden: {secret['domain']}")
        except Exception as e:
            print("Mislukt:", describe(e))
            return
    elif sid == "trezor":
        print("Trezor Suite → je Bitcoin-account → Details → Toon publieke sleutel.")
        secret = {"xpub": ask("Publieke sleutel (zpub/xpub of descriptor)"), "label": ask("Naam", "Trezor Safe 5")}
        trezor.parse(secret["xpub"])  # meteen fout melden bij een verkeerde sleutel
    else:
        print("Onbekende bron. Kies trading212, okx of trezor.")
        return
    print("Verbinding testen…")
    try:
        asyncio.run(_test(sid, secret))
    except Exception as e:
        print("Mislukt:", describe(e))
        if ask("Toch opslaan? (j/n)", "n").lower() != "j":
            return
    s.set_secret(sid, secret)
    print("Opgeslagen (versleuteld).")


def ask_pem() -> str:
    """Leest een geplakte privésleutel (meerdere regels) tot de END-regel."""
    print("Plak de inhoud van het .pem-bestand (van -----BEGIN tot en met -----END … KEY-----):")
    lines: list[str] = []
    while True:
        line = clean(input())
        if line:
            lines.append(line)
        if line.startswith("-----END"):
            return "\n".join(lines) + "\n"


def add_bank(s: Store, new_app: bool = False) -> None:
    """Rabobank koppelen of de toestemming (max. 180 dagen) vernieuwen."""
    secret = s.get_secret("rabobank") or {}
    if new_app or not secret.get("app_id"):
        print("1. Ga op je computer naar enablebanking.com → Control Panel → Applications → Register new application.")
        print("   Kies Production, laat de sleutel in je browser maken (je downloadt dan een .pem-bestand)")
        print(f"   en vul bij Allowed redirect URLs in: {rabobank.DEFAULT_REDIRECT}")
        print("2. Activeer de applicatie door je eigen rekening te koppelen (\"Link accounts\" → Rabobank).")
        print("   Dat is de gratis variant voor je eigen rekeningen.\n")
        app_id = ask("Application ID (de lange code van je applicatie)")
        pem = ask_pem()
        rabobank.check_key(pem)
        secret = {"app_id": app_id, "key_pem": pem, "redirect": ask("Redirect-URL", rabobank.DEFAULT_REDIRECT)}
    redirect = secret.get("redirect") or rabobank.DEFAULT_REDIRECT

    async def begin() -> tuple[str, str]:
        async with httpx.AsyncClient(timeout=30) as c:
            return await rabobank.start(c, secret, redirect)

    try:
        url, state = asyncio.run(begin())
    except Exception as e:
        print("Mislukt:", describe(e))
        return
    print("\nOpen dit adres op je telefoon of computer en log in bij de Rabobank:\n")
    print(url)
    print("\nGeef toestemming en vink je rekeningen aan. Daarna kom je op een pagina die niet laadt")
    print(f"({redirect}?…). Dat hoort zo: kopieer het hele adres uit de adresbalk en plak het hier.")
    try:
        code = rabobank.code_from(ask("Adres"), state)

        async def done() -> dict:
            async with httpx.AsyncClient(timeout=30) as c:
                new = await rabobank.finish(c, secret, code)
                await _test("rabobank", new)
                return new

        secret = asyncio.run(done())
    except Exception as e:
        print("Mislukt:", describe(e))
        return
    s.set_secret("rabobank", secret)
    left = rabobank.days_left(secret.get("valid_until"))
    print("Opgeslagen (versleuteld)." + (f" Toestemming geldig tot over {left} dagen." if left is not None else ""))
    if not any(a.get("savings") for a in secret["accounts"]):
        print("Je spaarrekening zit er niet bij (de Rabobank geeft die meestal niet door via PSD2).")
        print("Vul hem in met `python -m meridian handmatig` (bank: Rabobank, Spaarrekening? j); die telt dan gewoon mee.")
    else:
        print("Rabo-saldi die je bij `handmatig` invulde, telt Meridian nu niet meer mee.")
    print("Verwijder het .pem-bestand van je computer als je het nergens anders nodig hebt.")


def add_trade_key(s: Store, sid: str, live: bool = False) -> None:
    """Handelssleutel opslaan, apart van de leessleutel. Standaard oefengeld; met --echt je echte account."""
    from . import trading

    if live and not trading.live_allowed(s):
        print("Handelen met echt geld staat uit. Zet het eerst aan met: python -m meridian handel echtgeld aan")
        return
    if live:
        print("LET OP: deze sleutel handelt met ECHT GELD op je echte account.")
        print(f"Dagmaximum voor echt geld: {eur(trading.day_max(s, False))}. Geef nooit het recht om op te nemen.")
    else:
        print("Let op: deze sleutel mag kopen en verkopen, met oefengeld (demo).")
    if sid == "t212.handel":
        if live:
            print("Trading 212 → je echte account → Instellingen → API → nieuwe sleutel.")
        else:
            print("Trading 212 → wissel naar je oefenaccount (Practice) → Instellingen → API.")
        print("Rechten: Account data, Metadata, Portfolio en Orders. Beperk de sleutel bij voorkeur tot het IP-adres van je thuisnetwerk.")
        secret = {"key": ask("API-sleutel", secret=True), "secret": ask("API-geheim", secret=True), "demo": not live}
        test = trading212.fetch
    else:
        if live:
            print("OKX → Profiel → API → Create API key (je echte account).")
        else:
            print("OKX → Trade → Demo trading → Profiel → Demo trading API → Create API key.")
        print("Rechten: Read en Trade. NOOIT Withdraw. Zet bij voorkeur het IP-adres van je thuisnetwerk erbij.")
        secret = {"key": ask("API-sleutel", secret=True), "secret": ask("Secret", secret=True),
                  "passphrase": ask("Passphrase", secret=True), "demo": not live}
        print("OKX-regio zoeken…")
        try:
            async def detect() -> str:
                async with httpx.AsyncClient(timeout=20) as c:
                    return await okx.find_domain(c, secret)
            secret["domain"] = asyncio.run(detect())
            print(f"Gevonden: {secret['domain']}")
        except Exception as e:
            print("Mislukt:", describe(e))
            return
        test = okx.fetch
    print("Verbinding testen…")
    try:
        async def run():
            async with httpx.AsyncClient(timeout=20) as c:
                return await test(c, secret)
        res = asyncio.run(run())
        print(f"Gelukt: {'echt account' if live else 'oefenaccount'} met {eur(res.value)} in {len(res.positions)} posities")
    except Exception as e:
        print("Mislukt:", describe(e))
        if sid == "t212.handel" and "401" in str(e) and not live:
            print("Tip: maak de sleutel aan terwijl je in je oefenaccount (Practice) zit; een sleutel van je echte "
                  "account werkt hier niet. Plak sleutel en geheim elk apart en typ één opdracht tegelijk.")
        return
    s.set_secret(sid, secret)
    print("Opgeslagen (versleuteld). Je kunt nu vanuit de app handelen met " + ("ECHT GELD." if live else "oefengeld."))


def cmd_trade(args: list[str]) -> None:
    from . import trading

    s = Store()
    if args[:1] == ["echtgeld"]:
        cmd_live(s, args[1:])
        return
    if args[:1] == ["periodiek"]:
        cmd_plan(s, args[1:])
        return
    if args[:1] == ["maximum"]:
        try:
            value = parse_amount(args[1])
        except (IndexError, ValueError):
            print("Gebruik: python -m meridian handel maximum 250")
            return
        if value < 0:
            print("Het maximum kan niet negatief zijn.")
            return
        s.set_setting("trade.daymax", value)
        print(f"Dagmaximum ingesteld op {eur(value)}.")
        return
    print(f"Handelen · echt geld staat {'AAN' if trading.live_allowed(s) else 'uit'}\n")
    for broker, ok in trading.connected(s).items():
        kind = "oefengeld" if trading.is_demo(s, broker) else "ECHT GELD"
        print(f"  {'✓' if ok else '·'} {trading.NAMES[broker]:<12} {f'handelssleutel ({kind})' if ok else 'geen handelssleutel'}")
    print(f"\n  Oefengeld: dagmaximum {eur(trading.day_max(s))} · vandaag {eur(trading.used_today(s))}")
    print(f"  Echt geld: dagmaximum {eur(trading.day_max(s, False))} · vandaag {eur(trading.used_today(s, False))}"
          f" · strategie hooguit {eur(trading.strategy_max(s))} per order\n")
    rows = s.orders_log(20)
    if not rows:
        print("Nog geen orders.")
    for r in rows:
        when = datetime.fromtimestamp(r["ts"]).strftime("%d-%m %H:%M")
        amount = eur(r["amount"]) if r["amount"] else ""
        mark = ("✓" if r["ok"] else "✗") + ("" if r["demo"] else " €")
        print(f"  {mark} {when}  {r['action']:<9} {r['symbol'][:16]:<16} {amount:>12}  {r['message'] or ''}")


def cmd_live(s: Store, args: list[str]) -> None:
    """Echt geld aan- of uitzetten, en het dagmaximum daarvoor."""
    from . import trading

    if args[:1] == ["uit"]:
        s.set_setting("trade.live", False)
        print("Handelen met echt geld staat UIT. De app kan alleen nog oefenen.")
        return
    if args[:1] == ["maximum"]:
        try:
            value = parse_amount(args[1])
        except (IndexError, ValueError):
            print("Gebruik: python -m meridian handel echtgeld maximum 25")
            return
        s.set_setting("trade.daymax.live", max(value, 0))
        print(f"Dagmaximum voor echt geld: {eur(max(value, 0))}.")
        return
    if args[:1] == ["strategie"]:
        try:
            value = parse_amount(args[1])
        except (IndexError, ValueError):
            print("Gebruik: python -m meridian handel echtgeld strategie 100")
            return
        s.set_setting("trade.strategymax.live", max(value, 0))
        print(f"Hoogste aankoop per strategie-order met echt geld: {eur(max(value, 0))}.")
        return
    if args[:1] == ["aan"]:
        print("Hiermee kan de app kopen en verkopen met ECHT GELD, met elke order bevestigd met je vingerafdruk of pincode.")
        print(f"Dagmaximum voor echt geld: {eur(trading.day_max(s, False))} (aanpassen: handel echtgeld maximum <bedrag>).")
        print("Uitzetten kan altijd met: python -m meridian handel echtgeld uit")
        if ask("Typ ECHT GELD om te bevestigen").upper() != "ECHT GELD":
            print("Niet aangezet.")
            return
        s.set_setting("trade.live", True)
        print("Echt geld staat AAN. Voeg nu een handelssleutel van je echte account toe, bijv.:")
        print("  python -m meridian bron okx-handel --echt")
        return
    print("Gebruik: python -m meridian handel echtgeld aan | uit | maximum <bedrag> | strategie <bedrag>")


def cmd_plan(s: Store, args: list[str]) -> None:
    """Periodiek inleggen: tonen, aan/uit en maandmaximum."""
    from . import plans

    if args[:1] == ["uit"]:
        s.set_setting("plan.enabled", False)
        print("Periodiek inleggen staat UIT. De server koopt niets meer automatisch.")
        return
    if args[:1] == ["maximum"]:
        try:
            value = max(parse_amount(args[1]), 0)
        except (IndexError, ValueError):
            print("Gebruik: python -m meridian handel periodiek maximum 400")
            return
        s.set_setting("plan.monthmax", value)
        print(f"Maandmaximum voor periodiek inleggen: {eur(value)}.")
        return
    if args[:1] == ["aan"]:
        plan = plans.get_plan(s)
        print("Hiermee koopt de server elke maand automatisch, zonder vingerafdruk, volgens het plan in de app.")
        print(f"Plan nu: {eur(plans.total(plan))} per maand op dag {plan['day']} · maandmaximum {eur(plans.month_max(s))}.")
        print("Uitzetten kan altijd met: python -m meridian handel periodiek uit")
        if ask("Typ JA om aan te zetten").upper() != "JA":
            print("Niet aangezet.")
            return
        s.set_setting("plan.enabled", True)
        print("Periodiek inleggen staat AAN.")
        return
    plan = plans.get_plan(s)
    print(f"Periodiek inleggen · automatisch kopen staat {'AAN' if plans.enabled(s) else 'uit'}")
    print(f"Plan in de app: {'actief' if plan['active'] else 'gepauzeerd'} · dag {plan['day']} · "
          f"{eur(plans.total(plan))} per maand · maandmaximum {eur(plans.month_max(s))}\n")
    for line in plan["lines"]:
        print(f"   {line['tk'] or line['posId']:<8} {line['name'][:30]:<30} {eur(line['amount']):>12}")
    if (nxt := plans.next_run(s)) and plans.enabled(s):
        print(f"\nVolgende inleg: {datetime.fromtimestamp(nxt).strftime('%d-%m-%Y %H:%M')}")
    for run in (s.get_setting("plan.runs") or [])[:5]:
        when = datetime.fromtimestamp(run["at"]).strftime("%d-%m %H:%M")
        print(f"  {'✓' if run['ok'] else '✗'} {when}  {run['message']}")


def cmd_notify(args: list[str]) -> None:
    """Meldingen voor de app tonen, of een testmelding klaarzetten."""
    from . import notify

    s = Store()
    if args[:1] == ["csv"]:
        cmd_csv_reminder(s, args[1:])
        return
    if args[:1] == ["soorten"]:
        cmd_notify_types(s, args[1:])
        return
    if args[:1] == ["test"]:
        notify.add(s, "Meridian", f"Testmelding ({datetime.now():%H:%M:%S}): meldingen werken.")
        print("Testmelding klaargezet. De app laat hem zien zodra hij bij de server kijkt:")
        print("meteen als je hem opent, en anders binnen ongeveer een kwartier.")
        return
    items = notify.events(s)[-10:]
    if not items:
        print("Nog geen meldingen.")
    for e in items:
        print(f"  {datetime.fromtimestamp(e['at']).strftime('%d-%m %H:%M')}  {e['title']}: {e['body']}")


def cmd_notify_types(s: Store, args: list[str]) -> None:
    """melding soorten [<soort> aan|uit] of melding soorten doel <bedrag>."""
    from . import digest

    names = {"koers": "price", "koersalerts": "price", "dividend": "div", "doel": "goal", "mijlpalen": "goal", "week": "week", "weekoverzicht": "week", "orders": "order", "order": "order"}
    if len(args) >= 2 and args[0] == "doel" and args[1] not in ("aan", "uit"):
        try:
            value = parse_amount(args[1])
        except ValueError:
            value = 0
        if value < 1000:
            print("Gebruik: melding soorten doel 500000")
            return
        s.set_setting(digest.GOAL_KEY, value)
        s.set_setting("goal.step", None)
    elif len(args) >= 2 and args[0] in names and args[1] in ("aan", "uit"):
        digest.set_types(s, {names[args[0]]: args[1] == "aan"})
    elif args:
        print("Gebruik: melding soorten week uit · melding soorten dividend aan · melding soorten doel 500000")
        return
    for k, label in digest.TYPES.items():
        print(f"  {'✓' if digest.types(s)[k] else '·'} {label}")
    print(f"  FIRE-doel: {eur(digest.goal(s))} (mijlpaal elke 10%) · weekoverzicht zondag 18:00")


def cmd_csv_reminder(s: Store, args: list[str]) -> None:
    """melding csv [aan|uit|test|<dag> <uur>]: de wekelijkse herinnering voor de Rabo-CSV."""
    from . import notify, reminders

    cur = reminders.settings(s)
    if args[:1] in (["aan"], ["uit"]):
        cur["on"] = args[0] == "aan"
    elif args[:1] == ["test"]:
        notify.add(s, "Rabobank-afschrift", "Testherinnering: tik hier om je PDF of CSV te kiezen.", "csv")
        print("Testherinnering klaargezet.")
        return
    elif args:
        day = args[0][:2].lower()
        if day not in reminders.DAYS or len(args) < 2 or not args[1].isdigit() or not 0 <= int(args[1]) <= 23:
            print("Gebruik: melding csv zo 10   (dag ma/di/wo/do/vr/za/zo en een uur 0–23)")
            return
        cur.update(on=True, day=reminders.DAYS.index(day), hour=int(args[1]))
    if args:
        s.set_setting(reminders.KEY, cur)
    print(f"Herinnering Rabo-afschrift: {reminders.describe(s)}.")
    print("Aanpassen: melding csv zo 10 · melding csv uit · melding csv test")


def cmd_bank(args: list[str]) -> None:
    """bank [overzicht] · bank tegenpartijen · bank regel <IBAN-of-naam> <soort> · bank regel weg <nr>
    · bank wis tot <jjjj-mm-dd>"""
    from . import banktx

    s = Store()
    if args[:2] == ["wis", "tot"]:
        try:
            until = date.fromisoformat(args[2]).isoformat() if len(args) == 3 else ""
        except ValueError:
            until = ""
        if not until:
            print("Gebruik: bank wis tot 2024-12-31   (haalt alle transacties tot en met die dag weg)")
            return
        if input(f"Alle banktransacties tot en met {until} weghalen? Typ ja: ").strip().lower() != "ja":
            print("Niets weggehaald.")
            return
        print(f"{s.delete_bank_tx_until(until)} transacties weggehaald. Je saldi blijven staan.")
        return
    soorten = ", ".join(banktx.CATEGORIES)
    if args[:2] == ["regel", "weg"] and len(args) == 3 and args[2].isdigit():
        try:
            banktx.remove_rule(s, int(args[2]) - 1)
        except ValueError as e:
            print("Mislukt:", e)
            return
        args = ["regels"]
    elif args[:1] == ["regel"]:
        if len(args) < 3:
            print(f"Gebruik: bank regel <IBAN of naam> <soort>   (soort: {soorten})")
            return
        try:
            banktx.add_rule(s, " ".join(args[1:-1]), args[-1])
        except ValueError as e:
            print("Mislukt:", e)
            return
        args = ["regels"]
    if args[:1] == ["regels"]:
        for i, r in enumerate(banktx.rules(s), 1):
            print(f"  {i}. {r['match']:<34} → {banktx.CATEGORIES[r['cat']]}")
        if not banktx.rules(s):
            print("Nog geen eigen regels.")
        return
    if args[:1] == ["tegenpartijen"]:
        for r in banktx.counterparties(s):
            label = r["name"] or "?"
            print(f"  {label[:28]:<28} {r['iban'] or '':<22} {r['count']:>3}×  {eur(r['total']):>12}  {banktx.CATEGORIES[r['cat']]}")
        print(f"\nIets verkeerd ingedeeld? bank regel <IBAN> <soort>   (soort: {soorten})")
        return
    data = banktx.summary(s)
    if not data["count"]:
        print("Nog geen transacties. Stuur je Rabo-afschrift (PDF of CSV) vanuit de app (Meer → Rabobank-afschrift).")
        return
    inv = data["invested"]
    print(f"Sinds {data['since']}: ingelegd bij Trading 212 {eur(inv['t212'])}, OKX {eur(inv['okx'])}, "
          f"naar je abonnementenrekening {eur(inv['abo'])}\n")
    print("Maand     Trading 212        OKX   Abonnem.  Inkomsten   Uitgaven")
    for m in data["months"]:
        print(f"  {m['month']}  {eur(m['t212']):>10} {eur(m['okx']):>10} {eur(m['abo']):>10} {eur(m['in']):>10} {eur(m['uit']):>10}")
    print("\nControleren hoe alles is ingedeeld: python -m meridian bank tegenpartijen")


def cmd_box3(args: list[str]) -> None:
    """box3 [jaar] · box3 tarieven <jaar> heffingsvrij <€> sparen <%> overig <%> tarief <%>"""
    from . import yearly

    s = Store()
    if args[:1] == ["tarieven"]:
        try:
            year = int(args[1])
            kv = dict(zip(args[2::2], (float(x.replace(",", ".")) for x in args[3::2])))
            p = yearly.set_params(s, year, kv["heffingsvrij"], kv["sparen"], kv["overig"], kv["tarief"])
        except (IndexError, KeyError, ValueError) as e:
            print("Mislukt:", e if isinstance(e, ValueError) and str(e).startswith("Een") else
                  "gebruik: box3 tarieven <jaar> heffingsvrij <€> sparen <%> overig <%> tarief <%>  (cijfers van belastingdienst.nl)")
            return
        print(f"Opgeslagen voor {year}: heffingsvrij {eur(p['free'])}, sparen {p['bank']}%, overig {p['other']}%, tarief {p['rate']}%.")
        return
    year = int(args[0]) if args and args[0].isdigit() else datetime.now(config.TZ).year
    b = yearly.box3(s, year)
    if not b["peil"]:
        print(f"Nog geen vermogen op 1 januari {year} bekend. De server legt het vast op 1 januari.")
    else:
        p = b["peil"]
        split = f" (sparen {eur(p['bank'])}, overig {eur(p['other'])})" if p.get("bank") is not None else " (niet uitgesplitst)"
        print(f"Vermogen op 1 januari {year}: {eur(p['total'])}{split}{'' if p.get('exact') else ' · benadering'}")
    if not b["params"]:
        print(f"Nog geen tarieven voor {year}. Zoek ze op bij belastingdienst.nl en vul in:")
        print(f"  python -m meridian box3 tarieven {year} heffingsvrij <€> sparen <%> overig <%> tarief <%>")
    elif b["estimate"]:
        e = b["estimate"]
        print(f"Geschatte Box 3-belasting {year}: {eur(e['belasting'])} (belastbaar {eur(e['belastbaar'])} × {e['effectief']}% × tarief)")


def cmd_strategy(args: list[str]) -> None:
    """strategie · strategie stop (alles pauzeren) · strategie start <id>"""
    from . import strategy

    s = Store()
    items = strategy.all_(s)
    if args[:1] == ["stop"]:
        for x in items:
            strategy.update(s, x["id"], {"active": False})
        print(f"{len(items)} strategie(ën) gepauzeerd. Er worden geen orders meer geplaatst.")
        return
    if args[:1] == ["start"] and len(args) == 2:
        try:
            strategy.update(s, args[1], {"active": True})
        except strategy.StrategyError as e:
            print("Mislukt:", e)
            return
        print("Hervat.")
        return
    if not items:
        print("Nog geen strategieën. Maak er een in de app: Orders → Strategieën.")
        return
    for x in items:
        v = strategy.view(x)
        print(f"{x['id']}  {x['name']}  {'actief' if x['active'] else 'gepauzeerd'} · {v['phaseName']} · cyclus {x['cycle']}")
        print(f"   {x['btc']:.6f} BTC op OKX · pot {eur(x['pot'])} · ATH-doel {eur(x['athTarget'])}")
        if v["next"]:
            print(f"   Volgende: {v['next']}")
        for e in x.get("log", [])[:3]:
            print(f"   {datetime.fromtimestamp(e['at']):%d-%m %H:%M}  {e['text']}")
    print("\nNoodstop: python -m meridian strategie stop")


def cmd_returns(args: list[str]) -> None:
    """rendement · rendement start <t212|okx> <bedrag> (stortingen van vóór je eerste CSV)"""
    from . import portfolio, returns

    s = Store()
    if args[:1] == ["start"]:
        if len(args) != 3:
            print("Gebruik: rendement start t212 5000   (wat je vóór je eerste Rabo-CSV al had gestort)")
            return
        try:
            returns.set_start(s, args[1], parse_amount(args[2]))
        except ValueError as e:
            print("Mislukt:", e)
            return

    async def run() -> dict:
        async with httpx.AsyncClient(timeout=20) as c:
            return await portfolio.build(s, c)

    r = returns.compute(s, asyncio.run(run())["positions"])
    print("Broker         nu waard     ingelegd     verschil")
    for b in r["brokers"]:
        pct = f"  ({b['pct']:+.1f}%)".replace(".", ",") if b["pct"] is not None else ""
        print(f"  {b['name']:<12} {eur(b['value']):>12} {eur(b['invested']):>12} {eur(b['gain']):>12}{pct}")
    print(f"\nStortingen uit je Rabo-CSV sinds {r['since'] or '(nog geen CSV)'}, plus je startbedrag "
          f"(t212 {eur(r['start']['t212'])}, okx {eur(r['start']['okx'])}).")
    print("Startbedrag aanpassen: python -m meridian rendement start t212 5000")


def cmd_rebalance(args: list[str]) -> None:
    """herbalanceren [doel aandelen 70 crypto 20 cash 10 goud 0] [bijkopen <bedrag>]"""
    from . import portfolio, rebalance

    s = Store()
    names = {"aandelen": "eq", "eq": "eq", "crypto": "cr", "cr": "cr", "cash": "cash", "goud": "gold", "gold": "gold"}
    if args[:1] == ["doel"]:
        pairs = args[1:]
        try:
            if len(pairs) % 2:
                raise rebalance.RebalanceError("Geef steeds een klasse en een percentage.")
            wanted = {}
            for name, pct in zip(pairs[::2], pairs[1::2]):
                if name.lower() not in names:
                    raise rebalance.RebalanceError(f"Onbekende klasse: {name} (aandelen, crypto, cash of goud)")
                wanted[names[name.lower()]] = pct.rstrip("%")
            s.set_setting(rebalance.KEY, rebalance.validate(wanted))
        except rebalance.RebalanceError as e:
            print("Mislukt:", e)
            return
    targets = rebalance.get_targets(s)
    if not targets:
        print("Nog geen doelverdeling. Bijvoorbeeld: python -m meridian herbalanceren doel aandelen 70 crypto 20 cash 10 goud 0")
        return

    async def run() -> dict:
        async with httpx.AsyncClient(timeout=20) as c:
            return await portfolio.build(s, c)

    data = asyncio.run(run())
    rows = rebalance.analyse(data["positions"], targets)
    if not sum(r["value"] for r in rows):
        print("Nog geen saldi gevonden. Controleer je bronnen met: python -m meridian status")
        return
    print("Klasse              nu        doel   verschil")
    for r in rows:
        print(f"  {r['name']:<16} {r['pct']:>5.1f}%   {r['target']:>3}%   {eur(r['diff']):>12}")
    amount = parse_amount(args[1]) if args[:1] == ["bijkopen"] and len(args) > 1 else None
    if amount:
        print(f"\nAdvies bij {eur(amount)} bijkopen:")
        for b in rebalance.buy_only(rows, amount):
            print(f"  {b['name']:<16} {eur(b['amount']):>12}")
    prop = rebalance.proposals(data["positions"], rows)
    if prop["orders"] or prop["manual"]:
        print("\nOm in één keer op je doel te komen (uitvoeren doe je in de app):")
        for o in prop["orders"]:
            print(f"  {o['side']:<9} {o['tk']:<6} {eur(o['amount']):>12}  via {o['brokerName']}")
        for m in prop["manual"]:
            print(f"  zelf doen: {m['text']}")
    else:
        print("\nJe zit op je doel. Niets te doen.")


def cmd_manual() -> None:
    s = Store()
    data = s.get_setting("manual") or {}
    print("Laat een vraag leeg om hem over te slaan of de huidige waarde te houden.\n")

    banks = data.get("banks", [])
    if banks:
        print("Huidige rekeningen:")
        for b in banks:
            print(f"  - {b['bank']} · {b['name']} ({b['kind']}): € {b['value']:g}")
        if ask("Opnieuw invullen? (j/n)", "n").lower() == "j":
            banks = []
    if not banks:
        while True:
            name = ask("Naam rekening (bijv. 'Rabobank Betaalrekening', leeg = klaar)")
            if not name:
                break
            bank = ask("Bank", name.split()[0])
            kind = "spaar" if ask("Spaarrekening? (j/n)", "n").lower() == "j" else "betaal"
            value = ask_number("Saldo in euro") or 0
            rate = ask("Rente (bijv. '1,5% rente', leeg = geen)") if kind == "spaar" else ""
            banks.append({"name": name, "bank": bank, "kind": kind, "value": value, **({"rate": rate} if rate else {})})
    data["banks"] = banks

    grams = ask_number("Goud in gram", data.get("gold_grams") or None)
    data["gold_grams"] = grams or 0
    if grams:
        data["gold_price"] = ask_number("Reserveprijs per gram als de koers niet lukt", data.get("gold_price"))

    pension = ask_number("Opgebouwd pensioen in euro (UPO)", (data.get("pension") or {}).get("value"))
    data["pension"] = {"name": ask("Pensioenfonds", (data.get("pension") or {}).get("name") or "Pensioen"), "value": pension} if pension else None

    home = data.get("home") or {}
    woz = ask_number("WOZ-waarde woning", home.get("woz"))
    if woz:
        mortgage = ask_number("Hypotheek (restschuld)", home.get("mortgage")) or 0
        data["home"] = {"woz": woz, "mortgage": mortgage, "note": ask("Omschrijving hypotheek", home.get("note") or "")}
    else:
        data["home"] = None
    s.set_setting("manual", data)
    print("\nOpgeslagen.")


def cmd_status() -> None:
    from . import portfolio

    async def run() -> dict:
        async with httpx.AsyncClient(timeout=20) as c:
            return await portfolio.build(Store(), c, force=True, wait=None)

    p = asyncio.run(run())
    print(f"Belegd vermogen: {eur(p['total'])}\n")
    for src in p["sources"]:
        mark = {"ok": "✓", "oud": "~", "fout": "✗"}[src["status"]]
        took = f"{src['took']:>6.1f} s" if src.get("took") is not None else " " * 8
        print(f" {mark} {src['name']:<24} {eur(src['value']):>14} {took}" + (f"   {src['error']}" if src["error"] else ""))
    print()
    for pos in p["positions"]:
        print(f"   {pos['tk']:<6} {pos['name'][:28]:<28} {eur(pos['value']):>14}")
    for w in p["warnings"]:
        print("Let op:", w)


def cmd_devices(remove: bool = False, args: list[str] | None = None) -> None:
    """apparaten · apparaten weg <nr> (één telefoon) · ontkoppel (alle telefoons)"""
    s = Store()
    if remove:
        with s.tx() as c:
            c.execute("DELETE FROM devices")
        print("Alle telefoons ontkoppeld. Koppel opnieuw met een koppelcode.")
        return
    rows = s._all("SELECT token_hash, name, created, last_seen FROM devices ORDER BY created")
    args = args or []
    if args[:1] == ["weg"]:
        if len(args) != 2 or not args[1].isdigit() or not 1 <= int(args[1]) <= len(rows):
            print("Gebruik: apparaten weg <nummer>   (het nummer zie je bij: apparaten)")
            return
        with s.tx() as c:
            c.execute("DELETE FROM devices WHERE token_hash = ?", (rows[int(args[1]) - 1][0],))
        print(f"{rows[int(args[1]) - 1][1]} ontkoppeld. Die telefoon kan niet meer bij je gegevens.")
        return
    if not rows:
        print("Nog geen telefoon gekoppeld.")
    for i, (_, name, created, seen) in enumerate(rows, 1):
        when = datetime.fromtimestamp(seen or created).strftime("%d-%m-%Y %H:%M")
        print(f"  {i}. {name:<20} gekoppeld {datetime.fromtimestamp(created):%d-%m-%Y} · laatst gezien {when}")
    if rows:
        print("Eén telefoon ontkoppelen: apparaten weg <nummer>")


def main(argv: list[str]) -> None:
    cmd, args = (argv[0], argv[1:]) if argv else ("help", [])
    if cmd == "init":
        cmd_init()
    elif cmd == "koppelcode":
        code = auth.new_pair_code(Store())
        print(f"Koppelcode: {code[:3]} {code[3:]}  (10 minuten geldig)")
        print("Vul deze in de app in: tik rechtsboven op JV → Server.")
    elif cmd == "bron":
        cmd_source(args)
    elif cmd == "handmatig":
        cmd_manual()
    elif cmd == "status":
        cmd_status()
    elif cmd == "melding":
        cmd_notify(args)
    elif cmd == "rendement":
        cmd_returns(args)
    elif cmd == "bank":
        cmd_bank(args)
    elif cmd == "herbalanceren":
        cmd_rebalance(args)
    elif cmd == "box3":
        cmd_box3(args)
    elif cmd == "strategie":
        cmd_strategy(args)
    elif cmd == "handel":
        cmd_trade(args)
    elif cmd == "apparaten":
        cmd_devices(args=args)
    elif cmd == "ontkoppel":
        cmd_devices(remove=True)
    else:
        print(HELP)


if __name__ == "__main__":
    main(sys.argv[1:])
