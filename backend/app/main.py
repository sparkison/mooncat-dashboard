import asyncio
import logging
import math
import re
import time
from contextlib import asynccontextmanager, suppress
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, HTTPException, Path, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StringConstraints

from . import collection, config, points, store, summary
from . import sheet as sheets
from .auth import COOKIE, MAX_AGE, Auth
from .chatgpt import ChatGPT, ChatGPTError
from .db import Database
from .ideas import Ideas, describe
from .items import KINDS, Items
from .sync import Sync

logging.basicConfig(level=config.LOG_LEVEL, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)  # its request log would include the sheet's address
log = logging.getLogger("mooncat-dashboard")

db = Database(config.DATA_DIR / "mooncat-dashboard.db")
auth = Auth(db)
sync = Sync(db)
SWATCHES = config.DATA_DIR / "swatches"
ADMIN = [Depends(auth.require)]
items = Items(db)
chatgpt = ChatGPT(config.DATA_DIR)
ideas = Ideas(db, chatgpt)
# What a locked-out browser may still ask for when PRIVATE is on: logging in, and the health check
PUBLIC_API = {"/api/auth", "/api/auth/login", "/api/auth/logout", "/api/health"}
REFRESH_COOLDOWN = 30
_last_refresh = -math.inf


async def renew_chatgpt():
    while True:
        try:
            await asyncio.to_thread(chatgpt.keep_fresh)
        except ChatGPTError as e:
            log.warning("ChatGPT: %s", e)
        await asyncio.sleep(86400)


@asynccontextmanager
async def lifespan(app: FastAPI):
    tasks = [asyncio.create_task(job) for job in (sync.run(), sync.read_pages(), renew_chatgpt())]
    yield
    for task in tasks:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


app = FastAPI(title="Minecat", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def private_mode(request: Request, call_next):
    """With PRIVATE on, no data leaves without the password. Page files hold no data, so they still load."""
    path = request.url.path
    if path == "/api/summary" and auth.is_manager(request):
        return await call_next(request)
    if config.PRIVATE and path.startswith("/api/") and path not in PUBLIC_API and not auth.authenticated(request):
        return JSONResponse({"detail": "This dashboard is locked."}, 401)
    return await call_next(request)


# --- data ------------------------------------------------------------------------------
@app.get("/api/overview")
def overview():
    """Everything the app shows, in one response: it's small, and the views all share it."""
    products = db.products()
    polishes = collection.owned(items.all("polishes"), products, SWATCHES)
    owned_ids = {p["product"]["id"] for p in polishes if p["product"]}
    wishlist = db.wishlist()
    details = db.details()
    shop = [
        {
            **p, "owned": p["id"] in owned_ids, "wished": p["id"] in wishlist,
            "rating": (d := details.get(p["id"], {})).get("rating"), "reviews": d.get("reviews", 0),
        }
        for p in products if p["kind"] != "other"
    ]
    return {
        "polishes": polishes,
        "money": collection.money(polishes),
        "finishes": collection.finish_counts(polishes),
        "collections": collection.collections(polishes, products),
        "checks": collection.checks(polishes) if products else [],
        "stamping": collection.stamping(items.all("stamping"), SWATCHES),
        "plates": items.all("plates"),
        "removed": [i for kind in KINDS for i in items.all(kind, hidden=True)],
        "shop": shop,
        "events": db.events(),
        "barcodes": db.barcodes(),
        "skittles": db.skittles(),
        "ideas": ideas.latest(),
        "points": points.summary(db.get_setting("points", []), products),
        "rewards": points.on_offer(db.get_setting("rewards", []), products),
    }


@app.get("/api/summary")
def manager_summary():
    """A few lines for dash-manager's page."""
    return summary.build(overview(), sync.status())


@app.get("/api/swatches/{name}")
def swatch(name: str):
    file = SWATCHES / name
    if not re.fullmatch(r"[a-z0-9-]+\.webp", name) or not file.is_file():
        raise HTTPException(404)
    return FileResponse(file, headers={"Cache-Control": "public, max-age=86400"})


# --- managing the collection -----------------------------------------------------------
Money = Annotated[float, Field(ge=0, le=100_000, allow_inf_nan=False)]
Text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]


class ItemFields(BaseModel):
    name: Annotated[Text, Field(min_length=1)] | None = None
    type: Text | None = None
    price: Money | None = None
    discount: Money | None = None
    rating: Annotated[int, Field(ge=1, le=5)] | None = None
    number: Text | None = None
    color: Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")] | None = None

    def changes(self) -> dict:
        """Only the fields that were sent. Rating is the one that can be cleared."""
        return {k: v for k, v in self.model_dump(exclude_unset=True).items() if v is not None or k == "rating"}


class ItemIn(ItemFields):
    kind: Literal["polishes", "stamping", "plates"]
    name: Annotated[Text, Field(min_length=1)]


def existing(item_id: int) -> int:
    if not items.get(item_id):
        raise HTTPException(404, "That item no longer exists")
    return item_id


ItemId = Annotated[int, Depends(existing)]


@app.post("/api/items", dependencies=ADMIN)
def add_item(body: ItemIn):
    fields = body.changes()
    return {"id": items.add(fields.pop("kind"), fields)}


@app.patch("/api/items/{item_id}", dependencies=ADMIN)
def edit_item(item_id: ItemId, body: ItemFields):
    items.edit(item_id, body.changes())
    return {"ok": True}


@app.delete("/api/items/{item_id}", dependencies=ADMIN)
def remove_item(item_id: ItemId):
    items.set_hidden(item_id, True)
    return {"ok": True}


@app.post("/api/items/{item_id}/restore", dependencies=ADMIN)
def restore_item(item_id: ItemId):
    items.set_hidden(item_id, False)
    return {"ok": True}


@app.post("/api/items/{item_id}/reset", dependencies=ADMIN)
def reset_item(item_id: ItemId):
    items.reset(item_id)
    return {"ok": True}


class BarcodeIn(BaseModel):
    product_id: int


@app.put("/api/barcodes/{code}", dependencies=ADMIN)
def remember_barcode(code: Annotated[str, Path(pattern=r"^\d{8,14}$")], body: BarcodeIn):
    """For barcodes Mooncat's product pages don't have, or have wrong."""
    if not db.query("SELECT 1 FROM products WHERE id = ?", (body.product_id,)):
        raise HTTPException(404, "No such product")
    db.remember_barcode(code.zfill(14), body.product_id)
    return {"ok": True}


class PointsIn(BaseModel):
    text: Annotated[str, Field(max_length=1_000_000)]


@app.post("/api/points", dependencies=ADMIN)
def import_points(body: PointsIn):
    """The Activity History table, copied from Mooncat's rewards page."""
    before = db.get_setting("points", [])
    try:
        rows = points.merge(before, points.parse(body.text))
    except points.PointsError as e:
        raise HTTPException(422, str(e)) from e
    db.set_setting("points", rows)
    return {"rows": len(rows), "added": len(rows) - len(before)}


@app.delete("/api/points", dependencies=ADMIN)
def remove_points():
    db.set_setting("points", [])
    return {"ok": True}


class WishIn(BaseModel):
    wished: bool


@app.put("/api/wishlist/{product_id}", dependencies=ADMIN)
def set_wish(product_id: int, body: WishIn):
    if not db.query("SELECT 1 FROM products WHERE id = ?", (product_id,)):
        raise HTTPException(404, "No such product")
    db.set_wish(product_id, body.wished)
    return {"ok": True}


Hand = Annotated[
    list[Annotated[str, Field(pattern=r"^(item|product):\d{1,18}$")]], Field(min_length=5, max_length=5)
]


class SkittleIn(BaseModel):
    style: Literal["fade", "neighbors", "opposites", "accent", "rainbow", "chatgpt"]
    name: Annotated[Text, Field(min_length=1, max_length=80)] | None = None
    polishes: Hand


@app.post("/api/skittles", dependencies=ADMIN)
def save_skittle(body: SkittleIn):
    return {"id": db.save_skittle(body.style, body.polishes, body.name)}


@app.delete("/api/skittles/{skittle_id}", dependencies=ADMIN)
def remove_skittle(skittle_id: int):
    db.remove_skittle(skittle_id)
    return {"ok": True}


# --- ideas from ChatGPT ----------------------------------------------------------------
def plan_guard(request: Request) -> None:
    """The saved sign-in can spend the plan's allowance, so this is never open to the whole network."""
    if not auth.required:
        raise HTTPException(403, "Set ADMIN_PASSWORD to use ChatGPT.")
    auth.require(request)


PLAN = [Depends(plan_guard)]


@app.get("/api/chatgpt")
def chatgpt_status(request: Request):
    allowed = auth.required and auth.authenticated(request)
    return {
        "needs_password": not auth.required,
        "connected": chatgpt.connected,
        "email": chatgpt.email if allowed else None,
        "running": ideas.running,
        "error": ideas.error if allowed else None,
    }


class ConnectIn(BaseModel):
    other_account: bool = False


@app.post("/api/chatgpt/connect", dependencies=PLAN)
def chatgpt_connect(body: ConnectIn):
    return {"url": chatgpt.start(body.other_account)}


class FinishIn(BaseModel):
    address: Annotated[str, StringConstraints(strip_whitespace=True, max_length=8000)]


@app.post("/api/chatgpt/finish", dependencies=PLAN)
def chatgpt_finish(body: FinishIn):
    try:
        chatgpt.finish(body.address)
    except ChatGPTError as e:
        raise HTTPException(422, str(e)) from e
    return {"ok": True}


@app.delete("/api/chatgpt", dependencies=PLAN)
def chatgpt_disconnect():
    return {"confirmed": chatgpt.disconnect()}


class AskIn(BaseModel):
    request: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = ""
    buying: bool = False
    starters: Annotated[list[Hand], Field(max_length=12)] = []


@app.post("/api/chatgpt/ask", dependencies=PLAN, status_code=202)
def chatgpt_ask(body: AskIn):
    if not chatgpt.connected:
        raise HTTPException(409, "Connect ChatGPT in Settings first.")
    data = overview()
    question = describe(data["polishes"], data["shop"], body.request, body.starters)
    if not ideas.start(question, body.request, body.buying):
        raise HTTPException(409, "ChatGPT is still working on the last request.")
    return {"ok": True}


# --- syncing ---------------------------------------------------------------------------
@app.get("/api/status")
def status():
    return sync.status()


@app.post("/api/refresh")
async def refresh():
    """Open to everyone, so limited to one run per REFRESH_COOLDOWN."""
    global _last_refresh
    wait = _last_refresh + REFRESH_COOLDOWN - time.monotonic()
    if wait > 0:
        return {"refreshed": False, "retry_in": math.ceil(wait), **sync.status()}
    _last_refresh = time.monotonic()
    await sync.sync()
    return {"refreshed": True, "retry_in": REFRESH_COOLDOWN, **sync.status()}


class CatalogIn(BaseModel):
    products: Annotated[list[dict], Field(min_length=1, max_length=5000)]


@app.post("/api/catalog", dependencies=ADMIN)
def upload_catalog(body: CatalogIn):
    """For when the store won't answer the server: its products.json pages, saved from a browser."""
    try:
        products = {p["id"]: store.parse_product(p, config.STORE_URL) for p in body.products}
    except (KeyError, TypeError, ValueError, AttributeError) as e:
        raise HTTPException(422, "That isn't Mooncat's products.json") from e
    try:
        sync.save_catalog(list(products.values()))
    except store.StoreError as e:
        raise HTTPException(422, f"{e}. Did you include every page?") from e
    db.set_setting("store_synced_at", int(time.time()))
    return {"count": len(products)}


class SheetIn(BaseModel):
    url: str


@app.get("/api/sheet", dependencies=ADMIN)
def get_sheet():
    return {"url": sync.sheet_url}


@app.put("/api/sheet", dependencies=ADMIN)
async def set_sheet(body: SheetIn):
    """An empty link disconnects the sheet; its items stay as they are."""
    url = body.url.strip()
    if url and not sheets.sheet_id(url):
        raise HTTPException(422, "That doesn't look like a Google Sheets link")
    db.set_setting("sheet_url", url)
    await sync.sync(["sheet"])
    return sync.status()


# --- admin lock ------------------------------------------------------------------------
class PasswordIn(BaseModel):
    password: str


@app.get("/api/auth")
def auth_status(request: Request):
    return {"required": auth.required, "authenticated": auth.authenticated(request), "private": config.PRIVATE}


@app.post("/api/auth/login")
async def auth_login(body: PasswordIn, response: Response):
    if not auth.required:
        return {"required": False, "authenticated": True, "private": False}
    if not auth.check_password(body.password):
        await asyncio.sleep(1)  # slow down guessing
        raise HTTPException(401, "Wrong password")
    response.set_cookie(COOKIE, auth.make_token(), max_age=MAX_AGE, httponly=True, samesite="strict")
    return {"required": True, "authenticated": True, "private": config.PRIVATE}


@app.post("/api/auth/logout")
def auth_logout(response: Response):
    response.delete_cookie(COOKIE)
    return {"required": auth.required, "authenticated": not auth.required, "private": config.PRIVATE}


@app.get("/api/health")
def health():
    return {"ok": True}


# --- frontend --------------------------------------------------------------------------
if config.STATIC_DIR.is_dir():
    app.mount("/assets", StaticFiles(directory=config.STATIC_DIR / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    async def spa(path: str):
        if path.startswith("api/"):
            raise HTTPException(404)
        root = config.STATIC_DIR.resolve()
        file = (root / path).resolve()
        if path and file.is_file() and root in file.parents:
            return FileResponse(file)
        return FileResponse(config.STATIC_DIR / "index.html")
else:
    log.info("No frontend build at %s; serving API only", config.STATIC_DIR)
