"""SQLite storage. One connection shared across threads, guarded by a lock."""
import json
import sqlite3
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

SCHEMA = """
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
  id         INTEGER PRIMARY KEY,         -- Shopify product id
  listed     INTEGER NOT NULL DEFAULT 1,  -- 0: no longer in the store's feed
  available  INTEGER NOT NULL,
  price      REAL NOT NULL,
  data       TEXT NOT NULL                -- JSON, see store.parse_product
);
CREATE TABLE IF NOT EXISTS events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL,
  type       TEXT NOT NULL,               -- 'new' | 'restocked' | 'sold_out' | 'price'
  old_price  REAL,
  new_price  REAL,
  at         INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS events_at ON events (at);
CREATE TABLE IF NOT EXISTS items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL,               -- 'polishes' | 'stamping' | 'plates'
  sheet_key  TEXT,                        -- NULL: added in the dashboard
  position   INTEGER NOT NULL DEFAULT 0,  -- row order in the sheet
  base       TEXT NOT NULL,               -- JSON: from the sheet, or as entered in the dashboard
  edits      TEXT NOT NULL DEFAULT '{}',  -- JSON: dashboard changes that override the sheet
  hidden     INTEGER NOT NULL DEFAULT 0,  -- removed in the dashboard
  created_at INTEGER NOT NULL,
  UNIQUE (kind, sheet_key)
);
CREATE TABLE IF NOT EXISTS barcodes (
  code       TEXT PRIMARY KEY,            -- GTIN, 14 digits
  product_id INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS details (
  product_id INTEGER PRIMARY KEY,
  fetched_at INTEGER NOT NULL,
  data       TEXT NOT NULL                -- JSON, see details.parse; '{}' if the page is gone
);
CREATE TABLE IF NOT EXISTS skittles (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  style      TEXT NOT NULL,
  polishes   TEXT NOT NULL UNIQUE,        -- JSON: thumb to pinky, "item:<id>" or "product:<id>"
  name       TEXT,                        -- from ChatGPT
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS wishlist (
  product_id INTEGER PRIMARY KEY,
  added_at   INTEGER NOT NULL
);
"""


class Database:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._lock = threading.RLock()
        with self._lock:
            self._conn.execute("PRAGMA journal_mode=WAL")
            self._conn.executescript(SCHEMA)
            if "name" not in {r["name"] for r in self._conn.execute("PRAGMA table_info(skittles)")}:
                self._conn.execute("ALTER TABLE skittles ADD COLUMN name TEXT")  # made before names existed
            self._conn.commit()

    def query(self, sql: str, params: tuple | list = ()) -> list[dict]:
        with self._lock:
            return [dict(r) for r in self._conn.execute(sql, params).fetchall()]

    def execute(self, sql: str, params: tuple | list = ()) -> None:
        with self._lock, self._conn:
            self._conn.execute(sql, params)

    @contextmanager
    def transaction(self) -> Iterator[sqlite3.Connection]:
        with self._lock, self._conn:
            yield self._conn

    # --- settings ------------------------------------------------------------------
    def get_setting(self, key: str, default: Any = None) -> Any:
        rows = self.query("SELECT value FROM settings WHERE key = ?", (key,))
        return json.loads(rows[0]["value"]) if rows else default

    def set_setting(self, key: str, value: Any) -> None:
        self.execute(
            "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, json.dumps(value)),
        )

    # --- products ------------------------------------------------------------------
    def products(self) -> list[dict]:
        return [
            {**json.loads(r["data"]), "listed": bool(r["listed"])}
            for r in self.query("SELECT data, listed FROM products ORDER BY id DESC")
        ]

    def save_products(self, products: list[dict]) -> None:
        """Replaces the catalog and records what changed since last time, all in one transaction."""
        now = int(time.time())
        with self._lock, self._conn:
            before = {r["id"]: r for r in self.query("SELECT id, listed, available, price FROM products")}
            for p in products:
                old = before.get(p["id"])
                if before:  # the very first sync isn't news
                    self._record_changes(old, p, now)
                self._conn.execute(
                    "INSERT INTO products (id, listed, available, price, data) VALUES (?, 1, ?, ?, ?) "
                    "ON CONFLICT(id) DO UPDATE SET listed = 1, available = excluded.available, "
                    "price = excluded.price, data = excluded.data",
                    (p["id"], int(p["available"]), p["price"], json.dumps(p)),
                )
            gone = before.keys() - {p["id"] for p in products}
            self._conn.executemany("UPDATE products SET listed = 0 WHERE id = ?", [(i,) for i in gone])

    def _record_changes(self, old: dict | None, p: dict, now: int) -> None:
        def add(kind: str, old_price: float | None = None) -> None:
            self._conn.execute(
                "INSERT INTO events (product_id, type, old_price, new_price, at) VALUES (?, ?, ?, ?, ?)",
                (p["id"], kind, old_price, p["price"], now),
            )

        if old is None:
            add("new")
            return
        if bool(old["available"]) != p["available"]:
            add("restocked" if p["available"] else "sold_out")
        if old["price"] != p["price"]:
            add("price", old["price"])

    def events(self, limit: int = 100) -> list[dict]:
        return self.query("SELECT * FROM events ORDER BY at DESC, id DESC LIMIT ?", (limit,))

    # --- details from product pages -------------------------------------------------
    def details(self) -> dict[int, dict]:
        return {r["product_id"]: json.loads(r["data"]) for r in self.query("SELECT product_id, data FROM details")}

    def save_details(self, product_id: int, data: dict) -> None:
        row = (product_id, int(time.time()), json.dumps(data))
        self.execute("INSERT OR REPLACE INTO details VALUES (?, ?, ?)", row)

    def details_due(self, before: int) -> list[dict]:
        """Single bottles whose page was never read (newest first), then those last read before a time."""
        return self.query(
            "SELECT p.id, json_extract(p.data, '$.url') AS url FROM products p "
            "LEFT JOIN details d ON d.product_id = p.id "
            "WHERE p.listed = 1 AND json_extract(p.data, '$.kind') IN ('polish', 'care') "
            "AND (d.fetched_at IS NULL OR d.fetched_at < ?) ORDER BY d.fetched_at IS NOT NULL, d.fetched_at, p.id DESC",
            (before,),
        )

    # --- barcodes ------------------------------------------------------------------
    def barcodes(self) -> dict[str, int]:
        """From Mooncat's product pages, and learned by scanning, which wins."""
        found = {d["barcode"]: i for i, d in self.details().items() if d.get("barcode")}
        return found | {r["code"]: r["product_id"] for r in self.query("SELECT * FROM barcodes")}

    def remember_barcode(self, code: str, product_id: int) -> None:
        self.execute("INSERT OR REPLACE INTO barcodes VALUES (?, ?)", (code, product_id))

    # --- skittles ------------------------------------------------------------------
    def skittles(self) -> list[dict]:
        rows = self.query("SELECT id, style, name, polishes FROM skittles ORDER BY id DESC")
        return [{**r, "polishes": json.loads(r["polishes"])} for r in rows]

    def save_skittle(self, style: str, polishes: list[str], name: str | None = None) -> int:
        """Saving the same one twice keeps the first."""
        row = json.dumps(polishes)
        self.execute(
            "INSERT OR IGNORE INTO skittles (style, polishes, name, created_at) VALUES (?, ?, ?, ?)",
            (style, row, name, int(time.time())),
        )
        return self.query("SELECT id FROM skittles WHERE polishes = ?", (row,))[0]["id"]

    def remove_skittle(self, skittle_id: int) -> None:
        self.execute("DELETE FROM skittles WHERE id = ?", (skittle_id,))

    # --- wishlist ------------------------------------------------------------------
    def wishlist(self) -> set[int]:
        return {r["product_id"] for r in self.query("SELECT product_id FROM wishlist")}

    def set_wish(self, product_id: int, wished: bool) -> None:
        if wished:
            self.execute("INSERT OR IGNORE INTO wishlist VALUES (?, ?)", (product_id, int(time.time())))
        else:
            self.execute("DELETE FROM wishlist WHERE product_id = ?", (product_id,))
