<h1><img src="frontend/public/favicon.svg" alt="" width="40" align="top"> Minecat</h1>

A self-hosted dashboard for a [Mooncat](https://www.mooncat.com) nail polish collection. It combines a Google Sheet of purchases with Mooncat's live catalog. Runs as a single Docker container. A personal project, not affiliated with Mooncat.

- **Dashboard:** what was spent, saved and received free, favorite finishes, progress through each Mooncat set, and what's worth a look in the store.
- **Points:** Mooncat reward points earned and spent, the free polishes they bought, and which current rewards the balance covers. Mooncat has no export, so the history is copied from its rewards page and pasted in.
- **Collection:** every polish with its swatch, finish, rating and price. Search, filter by finish, rating, freebies or retired shades, and sort by rainbow, optionally with the missing polishes shown in between.
- **Ideas:** skittle manicures (a different polish on each nail) matched by color from what's owned, optionally with one or two to buy, plus in-stock colors the collection doesn't have. Good ones can be saved. That part is color math in the browser. Optionally, ChatGPT makes suggestions too (see below).
- **Shop:** Mooncat's catalog marked with what's owned, a wishlist, and "last chance" shades that won't be restocked.
- **Stamping:** stamping polishes and Maniology plates.
- **Edit anything:** add, change, rate and remove items in the dashboard, with or without a Google Sheet. Add a polish straight from the shop.
- **Scan boxes:** point the camera at the back of a box, or take a photo of several. Barcodes come from Mooncat's product pages; one it doesn't know is matched by reading the name printed above it, then remembered. All of it runs in the browser. (Live camera needs HTTPS or localhost; on plain `http://` it takes a photo instead.)

## Screenshots

The purchases, ratings and points are made up.

![Dashboard: spending, savings, latest additions and Mooncat points](docs/screenshots/dashboard.webp)

![The store on the dashboard, in dark mode: wishlist, last chance and newest polishes](docs/screenshots/store.webp)

![Ideas: skittle manicures suggested by ChatGPT, each shown as five nails](docs/screenshots/ideas.webp)

| Collection, sorted by rainbow | Shop, in dark mode |
| --- | --- |
| ![Collection sorted by color, with ratings and prices](docs/screenshots/collection.webp) | ![Shop with polishes in stock that aren't owned yet](docs/screenshots/shop.webp) |

On a phone, the tabs move to a bottom bar:

<p>
  <img src="docs/screenshots/mobile-collection.webp" alt="Collection on a phone" width="260">
  &nbsp;
  <img src="docs/screenshots/mobile-ideas.webp" alt="Ideas on a phone, in dark mode" width="260">
</p>

## Run it

```sh
cp .env.example .env   # fill in SHEET_URL, or connect the sheet later
docker compose up -d
```

Open `http://<your-server>:7210`. The sheet can also be connected on the Settings page. Everything is stored in `./data`; back that folder up.

| Variable | Default | |
|---|---|---|
| `SHEET_URL` | *(none)* | Google Sheet link, shared as "anyone with the link can view" |
| `ADMIN_PASSWORD` | *(none)* | Password for making changes. Viewing stays open. Unlocking lasts 30 days per browser. |
| `PRIVATE` | `false` | Set to `true` to lock the whole dashboard behind `ADMIN_PASSWORD`, viewing included. It won't start without a password. |
| `SYNC_INTERVAL` | `3600` | Seconds between checks of the sheet (at least 300) |
| `STORE_SYNC_INTERVAL` | `86400` | Seconds between checks of the store (at least 3600) |
| `PORT` | `7210` | Web port inside the container |
| `DATA_DIR` | `/data` | SQLite database and swatches |

It's meant for a home network. Don't expose it to the internet without authentication in front, such as Cloudflare Access.

### In dash-manager

[dash-manager](https://github.com/sparkison/dash-manager) runs Minecat next to other dashboards in one container, with updates at the press of a button. Paste `https://github.com/sparkison/mooncat-dashboard` under **Add an app** on its admin page.

To move an existing Minecat there, stop it and copy its `data` folder to dash-manager's `data/apps/mooncat-dashboard` before installing.

## The sheet

The sheet is optional and only ever read. Where it and the dashboard differ, the dashboard wins:

- **Edited here:** only the changed fields stop following the sheet. "Use the sheet's values" undoes that.
- **Removed here:** stays removed. Restore it from Settings.
- **Deleted from the sheet:** goes from the dashboard too, unless it was edited here.
- **Added here and later to the sheet:** treated as one item, matched by name.
- **Renamed in the sheet:** stays the same item, as long as it's on the same row.

Tabs are recognised by their headers, so a "2027" tab laid out like "2026" is picked up by itself:

| Tab | Headers |
|---|---|
| Polishes | Name, Type, Price, Discount, Total, Review |
| Stamping polishes | Name, Type, Price, Discount, Total |
| Plates | Maniology Plate, Number |

A polish with a total of $0 counts as a bonus. If its price is $0 too, it's valued at Mooncat's current price.

Names are matched to the store, allowing for small spelling differences. Settings lists anything that looks like a typo.

**Swatches:** pictures in the sheet aren't part of its CSV export, so they're imported by hand. Rerun this after adding some; polishes without one show Mooncat's photo.

```sh
backend/.venv/bin/python tools/import_swatches.py "<sheet link>"   # downloads the whole sheet, about 170 MB
```

## ChatGPT

Optional. On the Ideas tab, ChatGPT can suggest skittles and polishes to buy, using a ChatGPT plan instead of an API key. It uses OpenAI's [Sign in with ChatGPT for open-source apps](https://developers.openai.com/siwc/token-sharing-open-source), which is a preview and may change.

1. Set `ADMIN_PASSWORD`. Without one, anybody on the network could spend the plan's allowance, so it stays off.
2. In Settings, choose **Continue with ChatGPT**, sign in, and allow plan usage.
3. The browser ends on a `127.0.0.1` page that can't load. That's expected: copy its address and paste it into Settings.

**What's sent:** names, colors, finishes and star ratings of owned polishes, what's in stock at Mooncat, and the request. Not prices paid. Suggestions that aren't real, owned or in stock are dropped, and the last answer is kept.

**The sign-in** is stored in `data/chatgpt.json`, readable only by the app's user. Keep it private, backups included. Disconnect in Settings, or in ChatGPT under Settings > Security and login. Usage limits are under [Settings > Usage](https://chatgpt.com/settings/usage).

## The store

Mooncat runs on Shopify, which publishes the catalog as JSON at `/products.json`. A check is two requests. If the store asks to slow down, the app leaves it alone until the next day's check. A warning only shows once the catalog is two weeks old.

Checks run through `curl` (included in the Docker image), because Mooncat's host answers Python's HTTP clients with "429 too many requests" even on the first request. If `curl` gets refused too, the last catalog stays in use, and Settings lets you update it with files saved from a browser.

**Product pages:** barcodes, review scores, application advice and ingredients are only on each product's own page. The app reads those in the background, one every 5 seconds (about 25 minutes the first time), and keeps them in its database. After that it only reads new releases, and rereads each page every 90 days. It stops for at least an hour if the store objects or a page looks wrong.

- **Available:** price, in stock or not, photos, finishes, colors, set membership, retired / won't-restock / low-stock labels. These labels are Mooncat's own product tags, which it could change at any time.
- **Not available:** exact stock counts, past prices, and anything in a Mooncat account (orders, reward points).
- New releases, restocks, sell-outs and price changes are recorded from the first check onward.

## Development

```sh
cd backend && uv venv --seed --python 3.12 .venv && .venv/bin/pip install -r requirements-dev.txt
DATA_DIR=../data .venv/bin/uvicorn app.main:app --reload --port 7210   # API on :7210

cd frontend && npm install && npm run dev   # app on :5173, using that API
```

Without [uv](https://docs.astral.sh/uv/), use `python3.12 -m venv .venv` instead.

Checks: `ruff check` in the root, `pytest` in `backend`, and `npm run lint`, `npm test` and `npm run build` in `frontend`.

The UI is React + Vite + Tailwind with [shadcn/ui](https://ui.shadcn.com), in the [Catppuccin Latte & Mocha](https://shadcnthemes.com/themes/catppuccin-latte-mocha) theme.

### Releases

Every push to `main` is tested, checked for known vulnerabilities, and published as the `latest` Docker image. A version tag also makes a release, with the bundle that dash-manager installs:

```sh
git tag v1.2.3 && git push origin v1.2.3
```

The version in the footer comes from that tag. To try a build in dash-manager before releasing it, build the frontend, run `scripts/bundle.sh`, and choose the file it makes under **Install from a file**.

## License

[MIT](LICENSE) © 2026 [sparkison](https://github.com/sparkison). It covers the code, not the product photos and names, which belong to their owners.
