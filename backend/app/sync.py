"""Keeps the catalog and the sheet fresh. The two are independent: one failing doesn't stop the other."""
import asyncio
import logging
import time

import httpx

from . import config, sheet, store
from .db import Database
from .items import Items

log = logging.getLogger("mooncat-dashboard")
HEADERS = {"User-Agent": "collection-tracker/1.0"}


class Sync:
    def __init__(self, db: Database):
        self.db = db
        self.errors: dict[str, str | None] = {"store": None, "sheet": None}
        self._lock = asyncio.Lock()
        self._store_failures = 0
        self._store_blocked_until = 0.0

    @property
    def sheet_url(self) -> str:
        saved = self.db.get_setting("sheet_url")
        return config.SHEET_URL if saved is None else saved  # "" means disconnected on purpose

    def status(self) -> dict:
        return {
            source: {"last_sync": self.db.get_setting(f"{source}_synced_at"), "error": self.errors[source]}
            for source in self.errors
        } | {"syncing": self._lock.locked(), "sheet_connected": bool(self.sheet_url)}

    async def run(self) -> None:
        """Checks every minute what's due, so restarts don't cause extra requests."""
        while True:
            due = [s for s in self.errors if self._due(s)]
            if due:
                await self.sync(due)
            await asyncio.sleep(60)

    def _due(self, source: str) -> bool:
        last = self.db.get_setting(f"{source}_attempted_at", 0)
        if source == "store" and self._store_failures:
            return time.time() >= self._store_blocked_until
        return time.time() - last >= config.SYNC_INTERVAL

    async def sync(self, sources: list[str] | None = None) -> None:
        jobs = {"store": self._sync_store, "sheet": self._sync_sheet}
        async with self._lock:
            await asyncio.gather(*(asyncio.to_thread(self._run, s, jobs[s]) for s in sources or jobs))

    def _run(self, source: str, job) -> None:
        if source == "store" and time.time() < self._store_blocked_until:
            return  # also applies to the Refresh button
        self.db.set_setting(f"{source}_attempted_at", int(time.time()))
        try:
            with httpx.Client(timeout=30, follow_redirects=True, headers=HEADERS) as client:
                if job(client):
                    self.db.set_setting(f"{source}_synced_at", int(time.time()))
            self.errors[source] = None
        except (store.StoreError, sheet.SheetError) as e:
            self.errors[source] = str(e)
            if source == "store":
                self._back_off(getattr(e, "retry_after", None))
        except httpx.HTTPError as e:
            self.errors[source] = f"Couldn't connect ({type(e).__name__})"
        except Exception:
            log.exception("%s sync failed", source)
            self.errors[source] = "Something unexpected went wrong; see the server log"
        if self.errors[source]:
            log.warning("%s sync: %s", source, self.errors[source])

    def _back_off(self, retry_after: int | None) -> None:
        """Waits at least as long as the store asked, doubling each time, up to the normal interval."""
        wait = max(retry_after or 60, 60) * 2**self._store_failures
        self._store_failures = min(self._store_failures + 1, 10)
        self._store_blocked_until = time.time() + min(wait, max(config.SYNC_INTERVAL, retry_after or 0))

    def _sync_store(self, client: httpx.Client) -> bool:
        self.save_catalog(store.fetch(client, config.STORE_URL))
        self._store_failures = 0
        return True

    def save_catalog(self, products: list[dict]) -> None:
        known = self.db.query("SELECT COUNT(*) AS n FROM products WHERE listed = 1")[0]["n"]
        if len(products) < known / 2:
            raise store.StoreError(f"That's only {len(products)} of about {known} products, so nothing was changed")
        self.db.save_products(products)

    def _sync_sheet(self, client: httpx.Client) -> bool:
        if not self.sheet_url:
            return False
        Items(self.db).sync(sheet.fetch(client, self.sheet_url))
        return True
