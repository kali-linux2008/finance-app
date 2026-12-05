import httpx
import respx

from meridian import config, portfolio, prices
from meridian.models import Position
from meridian.sources import okx

OKX = "https://eea.okx.com"
SECRET = {"key": "K", "secret": "S", "passphrase": "P", "domain": OKX}


def crypto(id_, value, qty, cost=None):
    return Position(id=id_, tk="BTC", name="Bitcoin", cls="Crypto", cat="cr", src=id_, value=value, tile=2,
                    qty=qty, unit="BTC", price=value / qty, cur="EUR", cost=cost)


def test_merge_keeps_cost_when_almost_all_is_known():
    merged = portfolio.merge_crypto([crypto("okx-BTC", 900, 0.0216, cost=1417.79), crypto("trezor-BTC", 6, 0.00015)])
    assert merged[0].cost == 1423.79  # het Trezor-stukje zonder aankoopprijs telt als ± 0
    unknown = portfolio.merge_crypto([crypto("okx-BTC", 100, 0.002, cost=150), crypto("trezor-BTC", 800, 0.02)])
    assert unknown[0].cost is None  # te veel onbekend: liever geen getal dan een fout getal


@respx.mock
async def test_okx_cost_from_average_price_in_dollars():
    prices._cache.clear()
    respx.get(f"{OKX}/api/v5/account/balance").respond(json={"code": "0", "data": [{"details": [
        {"ccy": "XRP", "eq": "134.05715949", "openAvgPx": "1.31274"}, {"ccy": "USDC", "eq": "66.06", "openAvgPx": ""}]}]})
    respx.get(f"{OKX}/api/v5/asset/balances").respond(json={"code": "0", "data": []})
    tickers = {"XRP-EUR": "0.6948", "USDC-EUR": "0.926"}
    respx.get(url__startswith=f"{config.OKX_URL}/api/v5/market/ticker").mock(side_effect=lambda r: httpx.Response(
        200, json={"code": "0", "data": [{"last": tickers.get(r.url.params["instId"], "1"), "sodUtc0": "0.7"}]}))
    async with httpx.AsyncClient() as c:
        res = await okx.fetch(c, SECRET)
    by = {p.tk: p for p in res.positions}
    assert by["XRP"].cost == round(134.05715949 * 1.31274 * 0.926, 2)  # ± € 162,96
    assert by["USDC"].cat == "cash" and by["USDC"].cost is None
