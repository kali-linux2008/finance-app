

def test_only_tailscale_when_switched_on(monkeypatch):
    from meridian import api as _api
    assert _api.trusted_client("100.110.125.65") and _api.trusted_client("127.0.0.1") and _api.trusted_client("172.18.0.1")
    assert _api.trusted_client("::ffff:100.73.31.66") and _api.trusted_client("fd7a:115c:a1e0::1")
    assert not _api.trusted_client("192.168.2.42") and not _api.trusted_client("8.8.8.8") and not _api.trusted_client(None)


def test_tailscale_only_refuses_wifi(monkeypatch):
    from fastapi.testclient import TestClient
    from meridian import api as _api
    monkeypatch.setenv("MERIDIAN_ALLEEN_TAILSCALE", "1")
    with TestClient(_api.app, client=("192.168.2.42", 5000)) as c:
        assert c.get("/api/health").status_code == 403
    with TestClient(_api.app, client=("100.110.125.65", 5000)) as c:
        assert c.get("/api/health").status_code == 200
