import os
import tempfile

# Tests mogen nooit in de echte data-map schrijven (hoofdsleutel, database).
os.environ["MERIDIAN_DATA"] = tempfile.mkdtemp(prefix="meridian-test-")

import pytest
from cryptography.fernet import Fernet

from meridian import benchmark, portfolio, prices
from meridian.sources import trading212, trezor
from meridian.store import Store


@pytest.fixture
def store():
    return Store(":memory:", key=Fernet.generate_key().decode())


@pytest.fixture(autouse=True)
def clear_caches():
    prices._cache.clear()
    benchmark._cache.clear()
    trading212._meta.clear()
    portfolio._cache.clear()
    trezor._preferred = None
    from meridian import api
    api.PAIR_LIMIT.clear()
    api.BAD_TOKEN_LIMIT.clear()
    yield


@pytest.fixture(autouse=True)
def no_retry_wait(monkeypatch):
    from meridian import net

    async def instant(_):
        pass
    monkeypatch.setattr(net, "_sleep", instant)


@pytest.fixture(autouse=True)
def no_tailscale_only(monkeypatch):
    """De echte .env kan 'alleen Tailscale' aanzetten; de testclient komt niet van een Tailscale-adres."""
    monkeypatch.delenv("MERIDIAN_ALLEEN_TAILSCALE", raising=False)
