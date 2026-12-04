"""Opslag in SQLite. Geheimen (API-sleutels, xpub) staan versleuteld met Fernet (AES + HMAC)."""

import json
import sqlite3
import threading
import time
from contextlib import contextmanager
from typing import Any, Iterator

from cryptography.fernet import Fernet

from . import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS secrets (source TEXT PRIMARY KEY, blob BLOB NOT NULL, updated REAL NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS devices (token_hash TEXT PRIMARY KEY, name TEXT NOT NULL, created REAL NOT NULL, last_seen REAL);
CREATE TABLE IF NOT EXISTS pair_codes (code_hash TEXT PRIMARY KEY, expires REAL NOT NULL, attempts INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS snapshots (ts REAL PRIMARY KEY, total REAL NOT NULL);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, ts REAL NOT NULL, request_id TEXT UNIQUE, broker TEXT NOT NULL, demo INTEGER NOT NULL,
  action TEXT NOT NULL, symbol TEXT NOT NULL, kind TEXT, amount REAL, qty REAL, price REAL,
  ok INTEGER NOT NULL, broker_id TEXT, message TEXT
);
CREATE TABLE IF NOT EXISTS pos_snap (day TEXT NOT NULL, id TEXT NOT NULL, tk TEXT NOT NULL, price REAL NOT NULL,
  PRIMARY KEY (day, id));
CREATE TABLE IF NOT EXISTS bank_tx (
  iban TEXT NOT NULL, seq INTEGER NOT NULL, date TEXT NOT NULL, amount REAL NOT NULL,
  counter_iban TEXT, counter_name TEXT, descr TEXT, PRIMARY KEY (iban, seq)
);
"""

BANK_TX_FIELDS = ("iban", "seq", "date", "amount", "counter_iban", "counter_name", "descr")

ORDER_FIELDS = ("id", "ts", "request_id", "broker", "demo", "action", "symbol", "kind", "amount", "qty", "price",
                "ok", "broker_id", "message")


class Store:
    def __init__(self, path=None, key: str | None = None):
        self.path = str(path or config.DB_PATH)
        if self.path != ":memory:":
            config.DATA_DIR.mkdir(parents=True, exist_ok=True)
        self._key = key
        self._conn = sqlite3.connect(self.path, check_same_thread=False, timeout=10)
        if self.path != ":memory:":
            # WAL: lezen en schrijven zitten elkaar niet in de weg (ook niet tijdens de back-up);
            # NORMAL is in WAL-modus veilig bij een stroomstoring en een stuk sneller.
            self._conn.execute("PRAGMA journal_mode=WAL")
            self._conn.execute("PRAGMA synchronous=NORMAL")
        self._conn.execute("PRAGMA busy_timeout=5000")
        self._conn.executescript(SCHEMA)
        # Oudere databases: kolom voor het belegde deel (voor het tijdgewogen rendement) erbij zetten.
        cols = {row[1] for row in self._conn.execute("PRAGMA table_info(snapshots)")}
        if "invested" not in cols:
            self._conn.execute("ALTER TABLE snapshots ADD COLUMN invested REAL")
        # Vrij saldo bij je brokers apart, zodat cash niet als belegging meetelt in je rendement.
        if "broker_cash" not in cols:
            self._conn.execute("ALTER TABLE snapshots ADD COLUMN broker_cash REAL")
        # Eén verbinding voor alle verzoeken; de app vraagt soms twee dingen tegelijk. Daarom om de beurt.
        self._lock = threading.RLock()

    @property
    def fernet(self) -> Fernet:
        return Fernet((self._key or config.master_key()).encode())

    @contextmanager
    def tx(self) -> Iterator[sqlite3.Connection]:
        with self._lock, self._conn:
            yield self._conn

    def _one(self, sql: str, params: tuple = ()) -> tuple | None:
        with self._lock:
            return self._conn.execute(sql, params).fetchone()

    def _all(self, sql: str, params: tuple = ()) -> list[tuple]:
        with self._lock:
            return self._conn.execute(sql, params).fetchall()

    def backup(self, dest: str) -> None:
        """Kopie van de hele database (ook terwijl de server draait)."""
        target = sqlite3.connect(dest)
        try:
            with self._lock:
                self._conn.backup(target)
        finally:
            target.close()

    # Geheimen per bron (versleuteld)
    def set_secret(self, source: str, data: dict[str, Any]) -> None:
        blob = self.fernet.encrypt(json.dumps(data).encode())
        with self.tx() as c:
            c.execute("REPLACE INTO secrets VALUES (?, ?, ?)", (source, blob, time.time()))

    def get_secret(self, source: str) -> dict[str, Any] | None:
        row = self._one("SELECT blob FROM secrets WHERE source = ?", (source,))
        return json.loads(self.fernet.decrypt(row[0])) if row else None

    def delete_secret(self, source: str) -> None:
        with self.tx() as c:
            c.execute("DELETE FROM secrets WHERE source = ?", (source,))

    def sources(self) -> list[str]:
        return [r[0] for r in self._all("SELECT source FROM secrets ORDER BY source")]

    # Gewone instellingen (bijv. handmatige bezittingen)
    def set_setting(self, key: str, value: Any) -> None:
        with self.tx() as c:
            c.execute("REPLACE INTO settings VALUES (?, ?)", (key, json.dumps(value)))

    def get_setting(self, key: str, default: Any = None) -> Any:
        row = self._one("SELECT value FROM settings WHERE key = ?", (key,))
        return json.loads(row[0]) if row else default

    # Waardeverloop voor de grafiek
    def add_snapshot(self, total: float, ts: float | None = None, min_gap: float = 600, invested: float | None = None,
                     broker_cash: float | None = None) -> None:
        """Bewaart het totaal (en het belegde deel, en het vrije saldo bij je brokers) hooguit eens per 10 minuten."""
        ts = ts or time.time()
        last = self._one("SELECT MAX(ts) FROM snapshots")[0]
        if last is not None and ts - last < min_gap:
            return
        with self.tx() as c:
            c.execute("INSERT OR REPLACE INTO snapshots (ts, total, invested, broker_cash) VALUES (?, ?, ?, ?)",
                      (ts, total, invested, broker_cash))

    def snapshots(self, since: float) -> list[tuple[float, float]]:
        return self._all("SELECT ts, total FROM snapshots WHERE ts >= ? ORDER BY ts", (since,))

    def invested_snapshots(self, since: float) -> list[tuple[float, float]]:
        """Waarde bij je brokers per meting (alleen metingen waarin dat is bijgehouden)."""
        return self._all("SELECT ts, invested FROM snapshots WHERE ts >= ? AND invested IS NOT NULL ORDER BY ts", (since,))

    def broker_cash_snapshots(self, since: float) -> dict[float, float]:
        """Vrij saldo bij je brokers per meting (nieuwere metingen)."""
        rows = self._all("SELECT ts, broker_cash FROM snapshots WHERE ts >= ? AND broker_cash IS NOT NULL", (since,))
        return {t: v for t, v in rows}

    def snapshot_before(self, ts: float) -> tuple[float, float] | None:
        return self._one("SELECT ts, total FROM snapshots WHERE ts < ? ORDER BY ts DESC LIMIT 1", (ts,))

    def prune_snapshots(self, now: float | None = None) -> None:
        """Ouder dan 2 dagen: alleen de laatste meting per dag bewaren."""
        now = now or time.time()
        cutoff = now - 2 * 86400
        with self.tx() as c:
            c.execute(
                """DELETE FROM snapshots WHERE ts < ? AND ts NOT IN (
                     SELECT MAX(ts) FROM snapshots WHERE ts < ? GROUP BY CAST(ts / 86400 AS INTEGER))""",
                (cutoff, cutoff),
            )

    # Banktransacties uit de Rabo-CSV (alleen op je eigen server).
    def add_bank_tx(self, rows: list[dict]) -> int:
        """Voegt transacties toe; dezelfde (rekening, volgnummer) nooit dubbel. Geeft het aantal nieuwe terug."""
        with self.tx() as c:
            before = c.total_changes
            c.executemany(f"INSERT OR IGNORE INTO bank_tx ({', '.join(BANK_TX_FIELDS)}) VALUES ({', '.join('?' * len(BANK_TX_FIELDS))})",
                          [[r.get(k) for k in BANK_TX_FIELDS] for r in rows])
            return c.total_changes - before

    def bank_tx(self, since: str = "0000-00-00") -> list[dict]:
        rows = self._all(f"SELECT {', '.join(BANK_TX_FIELDS)} FROM bank_tx WHERE date >= ? ORDER BY date, iban, seq", (since,))
        return [dict(zip(BANK_TX_FIELDS, r)) for r in rows]

    def delete_bank_tx_until(self, last_date: str) -> int:
        """Banktransacties tot en met deze datum weghalen. Geeft het aantal terug."""
        with self.tx() as c:
            return c.execute("DELETE FROM bank_tx WHERE date <= ?", (last_date,)).rowcount

    # Koers per positie per dag (voor de beste en slechtste van de week).
    def add_pos_snaps(self, day: str, rows: list[tuple[str, str, float]]) -> None:
        with self.tx() as c:
            c.executemany("INSERT OR REPLACE INTO pos_snap VALUES (?, ?, ?, ?)", [(day, i, tk, p) for i, tk, p in rows])

    def pos_snaps(self, since_day: str) -> list[tuple[str, str, str, float]]:
        return self._all("SELECT day, id, tk, price FROM pos_snap WHERE day >= ? ORDER BY day", (since_day,))

    def prune_old(self, before_date: str, before_ts: float) -> int:
        """Banktransacties en orderregels van vóór deze datum weghalen. Geeft het aantal regels terug."""
        with self.tx() as c:
            n = c.execute("DELETE FROM bank_tx WHERE date < ?", (before_date,)).rowcount
            n += c.execute("DELETE FROM orders WHERE ts < ?", (before_ts,)).rowcount
            n += c.execute("DELETE FROM pos_snap WHERE day < ?", (before_date,)).rowcount
        return n

    def optimize(self) -> None:
        with self._lock:
            self._conn.execute("PRAGMA optimize")

    # Orderlogboek: elke poging om te handelen, ook mislukte, annuleringen en wijzigingen.
    def log_order(self, **row: Any) -> dict:
        row = {"ts": time.time(), **row}
        cols = [k for k in ORDER_FIELDS if k in row]
        with self.tx() as c:
            cur = c.execute(f"INSERT INTO orders ({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))})",
                            [row[k] for k in cols])
        return {**row, "id": cur.lastrowid}

    def order_by_request(self, request_id: str) -> dict | None:
        row = self._one(f"SELECT {', '.join(ORDER_FIELDS)} FROM orders WHERE request_id = ?", (request_id,))
        return dict(zip(ORDER_FIELDS, row)) if row else None

    def orders_log(self, limit: int = 20) -> list[dict]:
        rows = self._all(f"SELECT {', '.join(ORDER_FIELDS)} FROM orders ORDER BY ts DESC LIMIT ?", (limit,))
        return [dict(zip(ORDER_FIELDS, r)) for r in rows]

    def traded_since(self, ts: float, demo: bool = True) -> float:
        """Totaal in euro van geslaagde kopen/verkopen sinds `ts` (voor het dagmaximum), oefengeld en echt geld apart."""
        row = self._one("SELECT COALESCE(SUM(amount), 0) FROM orders WHERE ok = 1 AND action IN ('kopen', 'verkopen') "
                        "AND ts >= ? AND demo = ?", (ts, int(demo)))
        return float(row[0])
