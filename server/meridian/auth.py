"""Je telefoon koppelen: eenmalige koppelcode (10 min geldig) → lange geheime sleutel voor de app."""

import hashlib
import secrets
import time

from .store import Store

CODE_TTL = 600
MAX_ATTEMPTS = 5


def _h(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


def new_pair_code(store: Store) -> str:
    code = f"{secrets.randbelow(1_000_000):06d}"
    with store.tx() as c:
        c.execute("DELETE FROM pair_codes WHERE expires < ?", (time.time(),))
        c.execute("INSERT INTO pair_codes VALUES (?, ?, 0)", (_h(code), time.time() + CODE_TTL))
    return code


def redeem_pair_code(store: Store, code: str, device: str) -> str | None:
    """Geeft een nieuwe apparaat-sleutel terug, of None bij een ongeldige/verlopen code."""
    now = time.time()
    with store.tx() as c:
        c.execute("DELETE FROM pair_codes WHERE expires < ? OR attempts >= ?", (now, MAX_ATTEMPTS))
        row = c.execute("SELECT code_hash FROM pair_codes WHERE code_hash = ?", (_h(code.strip()),)).fetchone()
        if not row:
            # Elke foute poging telt mee voor alle open codes, zodat raden geen zin heeft.
            c.execute("UPDATE pair_codes SET attempts = attempts + 1")
            return None
        c.execute("DELETE FROM pair_codes WHERE code_hash = ?", (row[0],))
        token = secrets.token_urlsafe(32)
        c.execute("INSERT INTO devices VALUES (?, ?, ?, NULL)", (_h(token), device[:60] or "telefoon", now))
    return token


SEEN_EVERY = 300  # "laatst gezien" hooguit elke 5 minuten bijwerken, niet bij elk verzoek
IDLE_MAX = 180 * 86400  # een telefoon die een half jaar niets vroeg, is (waarschijnlijk) weg: sleutel vervalt


def check_token(store: Store, token: str) -> bool:
    h, now = _h(token), time.time()
    row = store._one("SELECT last_seen, created FROM devices WHERE token_hash = ?", (h,))
    if not row:
        return False
    if now - (row[0] or row[1]) > IDLE_MAX:
        with store.tx() as c:
            c.execute("DELETE FROM devices WHERE token_hash = ?", (h,))
        return False
    if row[0] is None or now - row[0] > SEEN_EVERY:
        with store.tx() as c:
            c.execute("UPDATE devices SET last_seen = ? WHERE token_hash = ?", (now, h))
    return True


def device_id(token_hash: str) -> str:
    """Kort, openbaar kenmerk van een gekoppelde telefoon (nooit de sleutel zelf)."""
    return token_hash[:12]


def devices(store: Store, current_token: str | None = None) -> list[dict]:
    me = _h(current_token) if current_token else None
    rows = store._all("SELECT token_hash, name, created, last_seen FROM devices ORDER BY created")
    return [{"id": device_id(h), "name": n, "created": c, "lastSeen": ls, "current": h == me} for h, n, c, ls in rows]


def remove_device(store: Store, ident: str) -> bool:
    if len(ident) != 12 or not all(ch in "0123456789abcdef" for ch in ident):
        return False
    with store.tx() as c:
        return c.execute("DELETE FROM devices WHERE substr(token_hash, 1, 12) = ?", (ident,)).rowcount > 0


class RateLimit:
    """Hooguit `limit` keer per `window` seconden per sleutel (bijv. een IP-adres). Alleen in het geheugen."""

    def __init__(self, limit: int, window: float):
        self.limit, self.window = limit, window
        self.hits: dict[str, list[float]] = {}

    def hit(self, key: str, now: float | None = None) -> bool:
        """Telt een poging; False als het er te veel zijn."""
        now = time.time() if now is None else now
        recent = [t for t in self.hits.get(key, []) if now - t < self.window]
        if len(recent) >= self.limit:
            self.hits[key] = recent
            return False
        recent.append(now)
        self.hits[key] = recent
        if len(self.hits) > 10_000:  # nooit onbeperkt groeien
            self.hits = {k: v for k, v in self.hits.items() if v and now - v[-1] < self.window}
        return True

    def clear(self) -> None:
        self.hits.clear()
