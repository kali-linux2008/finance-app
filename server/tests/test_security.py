"""Beveiliging: koppelen, sleutels, apparaten, pogingen beperken en veilige headers."""

import time

from fastapi.testclient import TestClient

from meridian import api, auth, notify


def _pair(c, store, name="Pixel 9"):
    return c.post("/api/koppel", json={"code": auth.new_pair_code(store), "device": name}).json()["token"]


def test_new_device_is_announced_and_can_be_revoked(store, monkeypatch):
    monkeypatch.setitem(api.state, "store", store)
    with TestClient(api.app) as c:
        mine = _pair(c, store, "Mijn telefoon")
        other = _pair(c, store, "Onbekend toestel")
        assert [e["title"] for e in notify.events(store)].count("Nieuwe telefoon gekoppeld") >= 1
        h = {"Authorization": f"Bearer {mine}"}
        devs = c.get("/api/apparaten", headers=h).json()["devices"]
        assert [d["name"] for d in devs] == ["Mijn telefoon", "Onbekend toestel"]
        assert [d["current"] for d in devs] == [True, False]
        assert all(len(d["id"]) == 12 and "token" not in d for d in devs)
        assert c.delete(f"/api/apparaten/{devs[1]['id']}", headers=h).status_code == 200
        assert c.get("/api/portfolio", headers={"Authorization": f"Bearer {other}"}).status_code == 401
        assert c.delete("/api/apparaten/zzz", headers=h).status_code == 404
        assert c.delete("/api/apparaten/' OR 1=1 --", headers=h).status_code in (404, 405)
        assert c.get("/api/apparaten", headers=h).status_code == 200  # eigen sleutel werkt nog


def test_idle_device_expires(store):
    token = auth.redeem_pair_code(store, auth.new_pair_code(store), "oud")
    assert auth.check_token(store, token)
    with store.tx() as cur:
        cur.execute("UPDATE devices SET last_seen = ?", (time.time() - auth.IDLE_MAX - 10,))
    assert not auth.check_token(store, token)
    assert store._all("SELECT * FROM devices") == []


def test_guessing_is_rate_limited(store, monkeypatch):
    monkeypatch.setitem(api.state, "store", store)
    with TestClient(api.app) as c:
        codes = [c.post("/api/koppel", json={"code": "000000"}).status_code for _ in range(12)]
        assert codes[:10] == [403] * 10 and codes[10:] == [429, 429]
        bad = [c.get("/api/portfolio", headers={"Authorization": "Bearer nope"}).status_code for _ in range(32)]
        assert bad[:30] == [401] * 30 and bad[30:] == [429, 429]


def test_oversized_inputs_are_refused(store, monkeypatch):
    monkeypatch.setitem(api.state, "store", store)
    with TestClient(api.app) as c:
        assert c.post("/api/koppel", json={"code": "1" * 500}).status_code == 422
        assert c.get("/api/portfolio", headers={"Authorization": "Bearer " + "a" * 5000}).status_code == 401


def test_security_headers(store, monkeypatch):
    monkeypatch.setitem(api.state, "store", store)
    with TestClient(api.app) as c:
        r = c.get("/api/health")
        for k in ("Cache-Control", "X-Content-Type-Options", "Content-Security-Policy", "X-Frame-Options", "Referrer-Policy"):
            assert k in r.headers
        assert r.headers["Cache-Control"] == "no-store"


def test_rate_limit_window():
    rl = auth.RateLimit(2, 60)
    assert rl.hit("a", 0) and rl.hit("a", 1) and not rl.hit("a", 2)
    assert rl.hit("b", 2)
    assert rl.hit("a", 61)
