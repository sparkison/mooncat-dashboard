"""The collection itself: polishes, stamping polishes and plates.

Items come from the sheet, from the dashboard, or both. What the sheet says is kept in `base`, and what was
changed in the dashboard in `edits`, so an edit survives every sync and can be undone. Removing only hides an
item, so the next sync doesn't bring it back and it can be restored.
"""
import json
import time
from collections import Counter

from .collection import slug
from .db import Database

KINDS = ("polishes", "stamping", "plates")
DEFAULTS = {
    "name": "", "type": "", "price": 0.0, "discount": 0.0, "total": 0.0, "rating": None, "number": "", "tab": None,
    "color": None,
}


class Items:
    def __init__(self, db: Database):
        self.db = db

    def all(self, kind: str, hidden: bool = False) -> list[dict]:
        rows = self.db.query(
            "SELECT * FROM items WHERE kind = ? AND hidden = ? ORDER BY created_at, position, id", (kind, int(hidden))
        )
        return [self._view(r) for r in rows]

    def get(self, item_id: int) -> dict | None:
        rows = self.db.query("SELECT * FROM items WHERE id = ?", (item_id,))
        return self._view(rows[0]) if rows else None

    @staticmethod
    def _view(row: dict) -> dict:
        base, edits = json.loads(row["base"]), json.loads(row["edits"])
        return {
            **DEFAULTS, **base, **edits,
            "id": row["id"], "kind": row["kind"], "from_sheet": row["sheet_key"] is not None, "edited": sorted(edits),
        }

    # --- changes made in the dashboard -----------------------------------------------
    def add(self, kind: str, fields: dict) -> int:
        with self.db.transaction() as conn:
            return conn.execute(
                "INSERT INTO items (kind, base, created_at) VALUES (?, ?, ?)",
                (kind, json.dumps(_with_total(fields, {})), int(time.time())),
            ).lastrowid

    def edit(self, item_id: int, fields: dict) -> None:
        with self.db.transaction() as conn:
            row = dict(conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone())
            base, edits = json.loads(row["base"]), json.loads(row["edits"])
            changes = _with_total(fields, {**DEFAULTS, **base, **edits})
            if row["sheet_key"] is None:
                base |= changes
            else:
                edits |= changes
                edits = {k: v for k, v in edits.items() if v != base.get(k, DEFAULTS[k])}
            conn.execute(
                "UPDATE items SET base = ?, edits = ? WHERE id = ?", (json.dumps(base), json.dumps(edits), item_id)
            )

    def reset(self, item_id: int) -> None:
        """Back to what the sheet says."""
        self.db.execute("UPDATE items SET edits = '{}' WHERE id = ?", (item_id,))

    def set_hidden(self, item_id: int, hidden: bool) -> None:
        self.db.execute("UPDATE items SET hidden = ? WHERE id = ?", (int(hidden), item_id))

    # --- sheet sync ------------------------------------------------------------------
    def sync(self, sheet: dict[str, list[dict]]) -> None:
        now = int(time.time())
        with self.db.transaction() as conn:
            for kind in KINDS:
                incoming = _keyed(sheet[kind])
                known = {
                    r["sheet_key"]: dict(r)
                    for r in conn.execute("SELECT * FROM items WHERE kind = ? AND sheet_key IS NOT NULL", (kind,))
                }
                gone = {k: r for k, r in known.items() if k not in incoming}
                gone_at = {(json.loads(r["base"]).get("tab"), r["position"]): k for k, r in gone.items()}
                by_hand = {
                    slug(json.loads(r["base"])["name"]): dict(r)
                    for r in conn.execute(
                        "SELECT * FROM items WHERE kind = ? AND sheet_key IS NULL AND hidden = 0", (kind,)
                    )
                }
                for key, (position, fields) in incoming.items():
                    row = known.get(key)
                    if not row:  # a new name on the same row is the same item, respelled
                        old_key = gone_at.pop((fields.get("tab"), position), None)
                        row = gone.pop(old_key) if old_key else None
                    if not row and (row := by_hand.pop(slug(fields["name"]), None)):
                        # added here first and to the sheet later: one item, keeping what was entered here
                        conn.execute(
                            "UPDATE items SET edits = ? WHERE id = ?",
                            (json.dumps(_differences(json.loads(row["base"]), fields)), row["id"]),
                        )
                    if row:
                        conn.execute(
                            "UPDATE items SET sheet_key = ?, position = ?, base = ? WHERE id = ?",
                            (key, position, json.dumps(fields), row["id"]),
                        )
                    else:
                        conn.execute(
                            "INSERT INTO items (kind, sheet_key, position, base, created_at) VALUES (?, ?, ?, ?, ?)",
                            (kind, key, position, json.dumps(fields), now),
                        )
                for row in gone.values():
                    if row["edits"] == "{}":
                        conn.execute("DELETE FROM items WHERE id = ?", (row["id"],))
                    else:  # someone put work into it here, so keep it as a dashboard item
                        merged = json.loads(row["base"]) | json.loads(row["edits"])
                        conn.execute(
                            "UPDATE items SET sheet_key = NULL, base = ?, edits = '{}' WHERE id = ?",
                            (json.dumps(merged), row["id"]),
                        )


def _differences(entered: dict, fields: dict) -> dict:
    """What was filled in by hand and differs from the sheet; anything left blank follows the sheet."""
    edits = {
        k: v for k, v in entered.items()
        if k not in ("total", "tab") and v != DEFAULTS.get(k) and v != fields.get(k)
    }
    edits.pop("name", None)  # same name, give or take punctuation
    return _with_total(edits, fields)


def _with_total(fields: dict, current: dict) -> dict:
    if "price" in fields or "discount" in fields:
        price = fields.get("price", current.get("price", 0))
        discount = fields.get("discount", current.get("discount", 0))
        fields = {**fields, "total": round(max(price - discount, 0), 2)}
    return fields


def _keyed(rows: list[dict]) -> dict[str, tuple[int, dict]]:
    """Keys rows by tab and name; a second bottle of the same polish gets its own key."""
    seen: Counter = Counter()
    result = {}
    for position, fields in enumerate(rows):
        key = f"{fields.get('tab') or ''}/{slug(fields['name'])}"
        seen[key] += 1
        result[f"{key}/{seen[key]}"] = (position, fields)
    return result
