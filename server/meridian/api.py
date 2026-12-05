"""HTTP-API voor de app. Alles behalve /api/health en /api/koppel vraagt de apparaat-sleutel."""

import asyncio
import ipaddress
import logging
import os
import re
import time
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Literal

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from . import (__version__, alerts, appupdate, auth, banktx, benchmark, config, digest, income, maintenance, notify, performance, plans, portfolio, prices,
               profile, rebalance, reminders, returns, strategy, trading, yearly)
from .sources import manual, rabocsv, rabopdf
from .store import Store

state: dict = {}


@asynccontextmanager
async def lifespan(app: FastAPI):
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    config.master_key(create=True)  # eerste start: hoofdsleutel aanmaken als die er nog niet is
    state.setdefault("store", Store())
    state["client"] = httpx.AsyncClient(timeout=15, headers={"User-Agent": f"meridian/{__version__}"})
    s, c = state["store"], state["client"]
    loops = {
        "periodiek": plans.loop(s, c),  # periodiek inleggen
        "app-update": appupdate.loop(s),  # nieuwe app-versie melden
        "koersalerts": alerts.loop(s, c),
        "csv-herinnering": reminders.loop(s),  # wekelijkse herinnering Rabo-CSV
        "meldingen": digest.loop(s, c),  # weekoverzicht, mijlpalen, dividend, grote bewegingen
        "strategie": strategy.loop(s, c),  # BTC-ladder met ATH-pot
        "onderhoud": maintenance.loop(s, c),  # back-up, bronnen bijwerken, storingen
    }
    state["tasks"] = {name: asyncio.create_task(coro, name=name) for name, coro in loops.items()}
    yield
    # Netjes stoppen: taken afbreken en wachten tot ze echt klaar zijn, dan pas de verbinding dicht.
    for t in state["tasks"].values():
        t.cancel()
    await asyncio.gather(*state["tasks"].values(), return_exceptions=True)
    await c.aclose()


app = FastAPI(title="Meridian", version=__version__, lifespan=lifespan, docs_url=None, redoc_url=None)

# Alleen voor testen met de webversie van de app; de telefoon-app heeft dit niet nodig.
if origins := os.environ.get("MERIDIAN_CORS_ORIGINS"):
    app.add_middleware(CORSMiddleware, allow_origins=origins.split(","), allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Authorization", "Content-Type"])


MAX_BODY = 6_000_000  # ruim genoeg voor een Rabo-CSV; grotere verzoeken weigeren we meteen
MAX_BODY_PDF = rabopdf.MAX_BYTES  # een rekeningafschrift van jaren kan een paar MB zijn


# Alleen via Tailscale (versleuteld) en vanaf de server zelf. Je thuiswifi is onversleuteld: daar kan
# iemand je sleutel onderscheppen. Aanzetten in .env: MERIDIAN_ALLEEN_TAILSCALE=1
TRUSTED = [ipaddress.ip_network(n) for n in ("100.64.0.0/10", "fd7a:115c:a1e0::/48", "127.0.0.0/8", "::1/128",
                                             "172.16.0.0/12")]  # 172.16/12: Docker op de server zelf


def trusted_client(host: str | None) -> bool:
    try:
        ip = ipaddress.ip_address(host or "")
    except ValueError:
        return False
    if ip.version == 6 and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    return any(ip in n for n in TRUSTED)


@app.middleware("http")
async def safety(request, call_next):
    if os.environ.get("MERIDIAN_ALLEEN_TAILSCALE") == "1" and not trusted_client(request.client.host if request.client else None):
        return JSONResponse({"detail": "Alleen bereikbaar via Tailscale. Zet Tailscale aan op je telefoon en gebruik het 100.…-adres."},
                            status_code=403)
    size = request.headers.get("content-length")
    limit = MAX_BODY_PDF if request.url.path == "/api/bank/pdf" else MAX_BODY
    if size and size.isdigit() and int(size) > limit:
        return JSONResponse({"detail": "Dit verzoek is te groot."}, status_code=413)
    response = await call_next(request)
    # Bedragen en sleutels nooit in een cache, en geen verwijzingen naar buiten.
    response.headers.setdefault("Cache-Control", "no-store")
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    # Dit is een API, geen website: niets laden, niet in een frame, geen camera/locatie.
    response.headers.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    response.headers.setdefault("Cross-Origin-Resource-Policy", "same-origin")
    return response


def store() -> Store:
    return state["store"]


def client() -> httpx.AsyncClient:
    return state["client"]


# Te veel foute sleutels of koppelcodes vanaf één adres: even pauze (429), zodat raden geen zin heeft.
PAIR_LIMIT = auth.RateLimit(10, 600)
BAD_TOKEN_LIMIT = auth.RateLimit(30, 600)


def _ip(request: Request) -> str:
    return request.client.host if request.client else "?"


def device(request: Request, authorization: str = Header(default=""), s: Store = Depends(store)) -> None:
    token = authorization.removeprefix("Bearer ").strip()
    if token and len(token) <= 200 and auth.check_token(s, token):
        return
    if not BAD_TOKEN_LIMIT.hit(_ip(request)):
        raise HTTPException(429, "Te veel pogingen. Probeer het over 10 minuten opnieuw.")
    raise HTTPException(401, "Niet gekoppeld. Koppel de app opnieuw met een koppelcode.")


@app.get("/api/health")
def health() -> dict:
    tasks = {name: not t.done() for name, t in state.get("tasks", {}).items()}
    try:
        state["store"]._one("SELECT 1")
        db = True
    except Exception:  # noqa: BLE001
        db = False
    return {"ok": db and all(tasks.values()), "name": "meridian", "version": __version__, "db": db, "tasks": tasks}


class PairBody(BaseModel):
    code: str = Field(max_length=20)
    device: str = Field(default="telefoon", max_length=60)


@app.post("/api/koppel")
def pair(body: PairBody, request: Request, s: Store = Depends(store)) -> dict:
    if not PAIR_LIMIT.hit(_ip(request)):
        raise HTTPException(429, "Te veel pogingen. Probeer het over 10 minuten opnieuw.")
    token = auth.redeem_pair_code(s, body.code, body.device)
    if not token:
        raise HTTPException(403, "Koppelcode onjuist of verlopen. Maak een nieuwe op de server.")
    # Altijd laten weten: was jij dit niet, dan zie je het meteen en ontkoppel je hem.
    name = " ".join(body.device.split())[:60] or "telefoon"
    notify.add(s, "Nieuwe telefoon gekoppeld", f"{name} heeft nu toegang tot Meridian. Was jij dit niet? Ontkoppel hem via Meer → Server.", "warning")
    return {"token": token}


@app.get("/api/apparaten", dependencies=[Depends(device)])
def get_devices(authorization: str = Header(default=""), s: Store = Depends(store)) -> dict:
    return {"devices": auth.devices(s, authorization.removeprefix("Bearer ").strip())}


@app.delete("/api/apparaten/{ident}", dependencies=[Depends(device)])
def delete_device(ident: str, s: Store = Depends(store)) -> dict:
    if not auth.remove_device(s, ident):
        raise HTTPException(404, "Die telefoon is niet (meer) gekoppeld.")
    return {"devices": auth.devices(s)}


@app.get("/api/portfolio", dependencies=[Depends(device)])
async def get_portfolio(refresh: bool = False, s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    return await portfolio.build(s, c, force=refresh)


Period = Literal["1D", "1W", "1M", "1J", "Alles"]


@app.get("/api/history", dependencies=[Depends(device)])
def get_history(period: Period = "Alles", s: Store = Depends(store)) -> dict:
    return {"points": [{"t": t, "v": v} for t, v in portfolio.history(s, period)]}


@app.get("/api/prestatie", dependencies=[Depends(device)])
async def get_performance(period: Period = "1J", s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    """Tijdgewogen rendement van je beleggingen (zonder je inleg) naast de S&P 500 in euro."""
    span = portfolio.PERIOD_SECONDS[period]
    perf = performance.performance(s, time.time() - span if span else 0)
    pts = perf.pop("points")
    bench: list[float] = []
    if len(pts) >= 2:
        try:
            raw = benchmark.align([t for t, _ in pts], await benchmark.closes(c, period))
            bench = [round(v / raw[0] * 100, 4) for v in raw] if raw and raw[0] else []
        except benchmark.BenchError:
            bench = []
    return {
        **perf,
        "points": [{"t": t, "v": v} for t, v in pts],
        "bench": [{"t": t, "v": v} for (t, _), v in zip(pts, bench)],
        "benchName": benchmark.BENCH_NAME,
        "benchTwr": round(bench[-1] - 100, 2) if bench else None,
    }


@app.get("/api/cyclus", dependencies=[Depends(device)])
async def get_cycle(c: httpx.AsyncClient = Depends(client)) -> dict:
    """Hoe ver de S&P 500 en Bitcoin onder hun top staan."""
    return {"markets": await benchmark.cycle(c)}


@app.get("/api/candles/{ccy}", dependencies=[Depends(device)])
async def get_candles(ccy: str, period: Period = "1J", c: httpx.AsyncClient = Depends(client)) -> dict:
    if not ccy.isalnum() or len(ccy) > 10:
        raise HTTPException(400, "Ongeldige munt")
    try:
        pts = await prices.candles(c, ccy.upper(), period)
    except prices.PriceError as e:
        raise HTTPException(404, str(e)) from e
    if not pts:
        raise HTTPException(404, f"Geen koershistorie voor {ccy}")
    return {"points": [{"t": t, "v": v} for t, v in pts]}


@app.get("/api/candles/{ccy}/ohlc", dependencies=[Depends(device)])
async def get_ohlc(ccy: str, c: httpx.AsyncClient = Depends(client)) -> dict:
    if not ccy.isalnum() or len(ccy) > 10:
        raise HTTPException(400, "Ongeldige munt")
    try:
        return {"candles": await prices.ohlc(c, ccy.upper())}
    except prices.PriceError as e:
        raise HTTPException(404, str(e)) from e


# Handelen (stap 5: alleen oefengeld). De app bevestigt elke order eerst met vingerafdruk of pincode.

def _trade_error(e: trading.TradeError) -> HTTPException:
    return HTTPException(e.status, str(e))


@app.get("/api/handel", dependencies=[Depends(device)])
def trade_info(s: Store = Depends(store)) -> dict:
    return {"connected": trading.connected(s), "live": trading.live_allowed(s),
            "demo": {b: trading.is_demo(s, b) for b in trading.SECRET_IDS},
            "dayMax": trading.day_max(s), "usedToday": round(trading.used_today(s), 2),
            "liveDayMax": trading.day_max(s, False), "liveUsedToday": round(trading.used_today(s, False), 2)}


@app.get("/api/handel/positie/{pos_id}", dependencies=[Depends(device)])
async def trade_quote(pos_id: str, s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    try:
        return await trading.quote(s, c, pos_id)
    except trading.TradeError as e:
        raise _trade_error(e) from e


class OrderBody(BaseModel):
    posId: str
    side: Literal["kopen", "verkopen"]
    amount: float
    type: Literal["markt", "limiet"] = "markt"
    limitPct: float = 0
    requestId: str


@app.post("/api/handel/order", dependencies=[Depends(device)])
async def trade_order(body: OrderBody, s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    req = trading.OrderRequest(body.posId, body.side, body.amount, body.type, body.limitPct, body.requestId[:64])
    try:
        return await trading.place(s, c, req)
    except trading.TradeError as e:
        raise _trade_error(e) from e


@app.get("/api/handel/orders", dependencies=[Depends(device)])
async def trade_orders(s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    return await trading.open_orders(s, c)


class OrderRef(BaseModel):
    id: str
    limit: float | None = None


@app.post("/api/handel/orders/annuleer", dependencies=[Depends(device)])
async def trade_cancel(body: OrderRef, s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    try:
        return await trading.cancel(s, c, body.id)
    except trading.TradeError as e:
        raise _trade_error(e) from e


@app.post("/api/handel/orders/limiet", dependencies=[Depends(device)])
async def trade_amend(body: OrderRef, s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    if body.limit is None:
        raise HTTPException(422, "Geef een nieuwe limiet op")
    try:
        return await trading.amend(s, c, body.id, body.limit)
    except trading.TradeError as e:
        raise _trade_error(e) from e


# Periodiek inleggen. Het automatisch kopen zelf zet je aan op de server (handel periodiek aan).

def _plan_state(s: Store) -> dict:
    plan = plans.get_plan(s)
    return {"plan": plan, "total": plans.total(plan), "enabled": plans.enabled(s), "monthMax": plans.month_max(s),
            "nextRun": plans.next_run(s), "runs": s.get_setting("plan.runs") or []}


@app.get("/api/plan", dependencies=[Depends(device)])
def get_plan(s: Store = Depends(store)) -> dict:
    return _plan_state(s)


class PlanLine(BaseModel):
    posId: str
    amount: float
    tk: str = ""
    name: str = ""


class PlanBody(BaseModel):
    active: bool
    day: int = plans.DEFAULT_DAY
    lines: list[PlanLine]


@app.put("/api/plan", dependencies=[Depends(device)])
async def put_plan(body: PlanBody, s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    try:
        plan = plans.validate(s, body.model_dump())
        for line in plan["lines"]:
            prod = await trading.find_product(s, c, line["posId"])
            if prod.broker != "t212":
                raise trading.TradeError(f"{prod.tk}: periodiek inleggen kan voorlopig alleen bij Trading 212.")
            line["tk"], line["name"] = prod.tk, prod.name
    except trading.TradeError as e:
        raise _trade_error(e) from e
    s.set_setting("plan", plan)
    return _plan_state(s)


# Meldingen: de app haalt ze zelf op (op de achtergrond en bij openen).

@app.get("/api/meldingen", dependencies=[Depends(device)])
def get_events(na: int = 0, s: Store = Depends(store)) -> dict:
    return {"events": notify.events(s, na)}


class NotifySettings(BaseModel):
    types: dict[str, bool] = {}
    goal: float | None = None
    move: float | None = None


def _notify_settings(s: Store) -> dict:
    return {
        "types": digest.types(s),
        "labels": digest.TYPES,
        "goal": digest.goal(s),
        "move": float(s.get_setting(digest.MOVE_KEY, digest.DEFAULT_MOVE)),
        "csvReminder": reminders.describe(s),
    }


@app.get("/api/meldingen/instellingen", dependencies=[Depends(device)])
def get_notify_settings(s: Store = Depends(store)) -> dict:
    return _notify_settings(s)


@app.put("/api/meldingen/instellingen", dependencies=[Depends(device)])
def put_notify_settings(body: NotifySettings, s: Store = Depends(store)) -> dict:
    digest.set_types(s, body.types)
    if body.goal is not None:
        if not 1000 <= body.goal <= 100_000_000:
            raise HTTPException(400, "Kies een FIRE-doel tussen € 1.000 en € 100 miljoen.")
        s.set_setting(digest.GOAL_KEY, round(body.goal, 2))
        s.set_setting("goal.step", None)  # nieuw doel: mijlpalen opnieuw beginnen
    if body.move is not None:
        if not 1 <= body.move <= 50:
            raise HTTPException(400, "Kies een beweging tussen 1% en 50%.")
        s.set_setting(digest.MOVE_KEY, round(body.move, 1))
    return _notify_settings(s)


# Koersalerts en volglijst (alleen eigen bezit en crypto via OKX).

class AlertBody(BaseModel):
    key: str
    dir: Literal["boven", "onder"]
    price: float
    repeat: bool = False


class KeyBody(BaseModel):
    key: str


class IdBody(BaseModel):
    id: str


def _alert_error(e: alerts.AlertError) -> HTTPException:
    return HTTPException(400, str(e))


@app.get("/api/koers", dependencies=[Depends(device)])
async def get_quote(key: str, s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    q = (await alerts.quotes(s, c, [key])).get(key)
    if not q:
        raise HTTPException(404, "Geen koers gevonden voor deze belegging.")
    return {**q, "alerts": [a for a in alerts.get_alerts(s) if a["key"] == key]}


@app.get("/api/alerts", dependencies=[Depends(device)])
def get_alerts(s: Store = Depends(store)) -> dict:
    return {"alerts": alerts.get_alerts(s)}


@app.post("/api/alerts", dependencies=[Depends(device)])
async def post_alert(body: AlertBody, s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    try:
        alert = await alerts.add_alert(s, c, body.model_dump())
    except alerts.AlertError as e:
        raise _alert_error(e) from e
    return {"alert": alert, "alerts": alerts.get_alerts(s)}


@app.post("/api/alerts/verwijder", dependencies=[Depends(device)])
def delete_alert(body: IdBody, s: Store = Depends(store)) -> dict:
    alerts.remove_alert(s, body.id)
    return {"alerts": alerts.get_alerts(s)}


@app.get("/api/volglijst", dependencies=[Depends(device)])
async def get_watch(s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    return await alerts.watch_state(s, c)


@app.post("/api/volglijst", dependencies=[Depends(device)])
async def post_watch(body: KeyBody, s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    try:
        await alerts.add_watch(s, c, body.key)
    except alerts.AlertError as e:
        raise _alert_error(e) from e
    return await alerts.watch_state(s, c)


@app.post("/api/volglijst/verwijder", dependencies=[Depends(device)])
async def delete_watch(body: KeyBody, s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    alerts.remove_watch(s, body.key)
    return await alerts.watch_state(s, c)


@app.get("/api/zoek", dependencies=[Depends(device)])
async def search(q: str = "", s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    return {"results": await alerts.search(s, c, q[:40])}


# Rabobank-CSV (voor rekeningen die de bankkoppeling niet doorgeeft, zoals de spaarrekening).

class CsvBody(BaseModel):
    text: str


def _csv_state(s: Store) -> dict:
    st = rabocsv.state(s)
    return {
        "accounts": [{"iban": f"…{i[-4:]}", "balance": v["balance"], "date": v["date"], "kind": v.get("kind")}
                     for i, v in sorted(st["accounts"].items())],
        "uploaded": st.get("uploaded"),
        "reminder": reminders.describe(s),
    }


@app.get("/api/bank/csv", dependencies=[Depends(device)])
def get_csv(s: Store = Depends(store)) -> dict:
    return _csv_state(s)


@app.post("/api/bank/csv", dependencies=[Depends(device)])
def post_csv(body: CsvBody, s: Store = Depends(store)) -> dict:
    if len(body.text) > rabocsv.MAX_BYTES:
        raise HTTPException(400, "Dit bestand is te groot. Download een kortere periode (bijv. de laatste maand).")
    try:
        found = rabocsv.parse(body.text)
    except rabocsv.CsvError as e:
        raise HTTPException(400, str(e)) from e
    rabocsv.save(s, found)
    new_tx = s.add_bank_tx(rabocsv.transactions(body.text))
    return {**_csv_state(s), "found": len(found), "newTransactions": new_tx}


@app.post("/api/bank/pdf", dependencies=[Depends(device)])
async def post_pdf(request: Request, s: Store = Depends(store)) -> dict:
    """Rekeningafschrift uit de Rabo-app (PDF), als ruwe bytes. Het bestand wordt niet bewaard."""
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > rabopdf.MAX_BYTES:
            raise HTTPException(413, "Dit bestand is te groot. Download een kortere periode.")
    try:
        text = await run_in_threadpool(lambda: rabopdf.to_text(bytes(raw)))
        if rabopdf.is_card(text):
            card, txs = rabopdf.parse_card(text)
            manual.set_card(s, card)
            return {**_csv_state(s), "found": 0, "card": card, "newTransactions": s.add_bank_tx(txs)}
        found, txs = rabopdf.parse(text)
    except rabopdf.PdfError as e:
        raise HTTPException(400, str(e)) from e
    rabocsv.save(s, found)
    new_tx = s.add_bank_tx(txs)
    return {**_csv_state(s), "found": len(found), "newTransactions": new_tx}


@app.get("/api/bank/overzicht", dependencies=[Depends(device)])
def get_bank_summary(maanden: int = 12, s: Store = Depends(store)) -> dict:
    return {**banktx.summary(s, max(1, min(maanden, 36))), "rules": banktx.rules(s)}


@app.get("/api/bank/transacties", dependencies=[Depends(device)])
def get_bank_transactions(maand: str, s: Store = Depends(store)) -> dict:
    if not re.fullmatch(r"\d{4}-\d{2}", maand):
        raise HTTPException(400, "Kies een maand als 2026-11.")
    txs = banktx.transactions(s, maand)
    return {"month": maand, "transactions": txs, "categories": banktx.CATEGORIES, "spending": banktx.spending(txs)}


@app.get("/api/bank/vast", dependencies=[Depends(device)])
def get_bank_recurring(s: Store = Depends(store)) -> dict:
    """Vaste lasten en abonnementen die Meridian zelf herkent in je afschrift."""
    return banktx.recurring(s)


# Inkomen (dividend), Box 3 en het jaaroverzicht.

@app.get("/api/inkomen", dependencies=[Depends(device)])
async def get_income(vernieuw: bool = False, s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    items, err = await income.dividends(s, c, force=vernieuw)
    return {**income.summary(items), "connected": bool(s.get_secret("t212")), "error": err}


@app.get("/api/box3", dependencies=[Depends(device)])
async def get_box3(jaar: int | None = None, s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    year = jaar or datetime.now(config.TZ).year
    if not 2020 <= year <= 2100:
        raise HTTPException(400, "Onbekend jaar.")
    current = yearly.split((await portfolio.build(s, c))["positions"])
    return yearly.box3(s, year, current)


@app.get("/api/rapport", dependencies=[Depends(device)])
async def get_report(jaar: int | None = None, s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    year = jaar or datetime.now(config.TZ).year
    if not 2020 <= year <= 2100:
        raise HTTPException(400, "Onbekend jaar.")
    items, _ = await income.dividends(s, c)
    return yearly.report(s, year, items)


# Handmatige bezittingen en schulden (bankrekeningen, goud, pensioen, woning, overig).

@app.get("/api/handmatig", dependencies=[Depends(device)])
def get_manual(s: Store = Depends(store)) -> dict:
    return manual.public(s.get_setting("manual"))


@app.put("/api/handmatig", dependencies=[Depends(device)])
def put_manual(body: dict, s: Store = Depends(store)) -> dict:
    try:
        data = manual.update(s.get_setting("manual"), body)
    except manual.ManualError as e:
        raise HTTPException(400, str(e)) from e
    except (TypeError, ValueError, AttributeError) as e:
        raise HTTPException(400, "Een van de bedragen klopt niet.") from e
    s.set_setting("manual", data)  # de portefeuille leest dit bij elke opbouw opnieuw
    return manual.public(data)


# Profiel: naam en doelen.

@app.get("/api/profiel", dependencies=[Depends(device)])
def get_profile(s: Store = Depends(store)) -> dict:
    return profile.get(s)


@app.put("/api/profiel", dependencies=[Depends(device)])
def put_profile(body: dict, s: Store = Depends(store)) -> dict:
    try:
        return profile.update(s, body)
    except profile.ProfileError as e:
        raise HTTPException(400, str(e)) from e


@app.get("/api/rendement", dependencies=[Depends(device)])
async def get_returns(s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    return returns.compute(s, (await portfolio.build(s, c))["positions"])


class RuleBody(BaseModel):
    match: str
    cat: str


@app.post("/api/bank/regels", dependencies=[Depends(device)])
def post_bank_rule(body: RuleBody, s: Store = Depends(store)) -> dict:
    try:
        return {"rules": banktx.add_rule(s, body.match, body.cat)}
    except ValueError as e:
        raise HTTPException(400, str(e)) from e


# Herbalanceren: doelverdeling, advies bij bijkopen en voorgestelde orders.

class TargetsBody(BaseModel):
    targets: dict[str, float]


class RebalanceBody(BaseModel):
    orders: list[dict]
    requestId: str


@app.get("/api/herbalanceren", dependencies=[Depends(device)])
async def get_rebalance(bedrag: float | None = None, s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    targets = rebalance.get_targets(s)
    data = await portfolio.build(s, c)
    out = {"targets": targets, "classes": rebalance.CLASSES, "current": rebalance.current(data["positions"]),
           "rows": None, "buyOnly": None, "proposals": None}
    if not targets:
        return out
    amount = bedrag if bedrag is not None else plans.total(plans.get_plan(s))
    rows = rebalance.analyse(data["positions"], targets)
    out.update(rows=rows, amount=amount, buyOnly=rebalance.buy_only(rows, amount),
               proposals=rebalance.proposals(data["positions"], rows))
    return out


@app.put("/api/herbalanceren", dependencies=[Depends(device)])
def put_rebalance(body: TargetsBody, s: Store = Depends(store)) -> dict:
    try:
        targets = rebalance.validate(body.targets)
    except rebalance.RebalanceError as e:
        raise HTTPException(400, str(e)) from e
    s.set_setting(rebalance.KEY, targets)
    return {"targets": targets}


@app.post("/api/herbalanceren/uitvoeren", dependencies=[Depends(device)])
async def post_rebalance(body: RebalanceBody, s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    try:
        results = await rebalance.execute(s, c, body.orders, body.requestId)
    except rebalance.RebalanceError as e:
        raise HTTPException(400, str(e)) from e
    return {"results": results, "ok": all(r["ok"] for r in results)}


# Strategieën: BTC-ladder met ATH-pot (volledig automatisch op OKX).

@app.get("/api/strategie", dependencies=[Depends(device)])
async def get_strategies(s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    try:
        mk = await strategy.market(c)
    except prices.PriceError:
        mk = None
    return {"strategies": [strategy.view(x, mk) for x in strategy.all_(s)], "market": mk,
            "okx": {"connected": trading.connected(s)["okx"], "demo": trading.is_demo(s, "okx"), "live": trading.live_allowed(s),
                    "btc": await strategy.okx_btc(s, c)},
            "profiles": list(strategy.PROFILES)}


@app.post("/api/strategie", dependencies=[Depends(device)])
async def post_strategy(body: dict, s: Store = Depends(store), c: httpx.AsyncClient = Depends(client)) -> dict:
    try:
        price = (await strategy.market(c))["price"]
    except prices.PriceError as e:
        raise HTTPException(503, "Geen BTC-koers: probeer het zo nog eens.") from e
    try:
        new = strategy.validate(body, price, datetime.now(config.TZ))
    except strategy.StrategyError as e:
        raise HTTPException(400, str(e)) from e
    new["lastPrice"] = price
    strategy._note(new, f"Aangemaakt bij {strategy.eur(price)} met {new['btc']:.6f} BTC op OKX.")
    strategy._save(s, new)
    return strategy.view(new)


@app.put("/api/strategie/{sid}", dependencies=[Depends(device)])
def put_strategy(sid: str, body: dict, s: Store = Depends(store)) -> dict:
    try:
        return strategy.view(strategy.update(s, sid, body))
    except (strategy.StrategyError, TypeError, ValueError) as e:
        raise HTTPException(400, str(e) if isinstance(e, strategy.StrategyError) else "Een van de getallen klopt niet.") from e


@app.post("/api/strategie/{sid}/verwijder", dependencies=[Depends(device)])
def delete_strategy(sid: str, s: Store = Depends(store)) -> dict:
    try:
        strategy.remove(s, sid)
    except strategy.StrategyError as e:
        raise HTTPException(404, str(e)) from e
    return {"ok": True}


# App-updates: de nieuwste APK die op de server is gebouwd.

@app.get("/api/app", dependencies=[Depends(device)])
def get_app() -> dict:
    return {"available": appupdate.info()}


@app.get("/api/app/apk", dependencies=[Depends(device)])
def get_apk() -> FileResponse:
    if not appupdate.info():
        raise HTTPException(404, "Er staat geen nieuwe app klaar. Bouw hem op de server met build/android/bouw.sh.")
    return FileResponse(appupdate.apk_path(), media_type="application/vnd.android.package-archive", filename="meridian.apk")
