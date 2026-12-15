# QUICK PRICE

A small always-on-top price check for Path of Exile 2 on Windows.

Copy an item in game with **Ctrl+C** (the game writes the item text to the clipboard). Press **Ctrl+D**. A window opens next to the cursor and shows a price. The app also sits in the system tray: right-click the icon and choose **Price clipboard** if the hotkey does not fire. **Show** opens the window. If Ctrl+D cannot be registered, the window opens on its own and says so.

Startup, hotkey registration, each price request, the first clipboard line, and the parse result are appended to `%LOCALAPPDATA%\quick-price\app.log`.

## What it does

For a rare, unique, or other gear piece it reads the mods and picks the ones that move the price for that item class: life, resistances, spirit, energy shield, movement speed on boots, added damage, attack speed, critical chance, and skill levels. It sets each minimum at about 87% of the roll (inside the 85–90% band). Item level, quality, rune sockets, and corruption are included when they matter.

It searches the public PoE 2 trade API (`POST /api/trade2/search/poe2/{league}`, then `GET /api/trade2/fetch`). No login and no POESESSID. If fewer than five listings come back, it relaxes on its own, in at most six searches: lower the floors, drop the least useful mod, widen item level, then drop quality, sockets, and corruption. The big number is a **list at** price a little under the cheapest priced result, so it sells. Low, median, and high are the priced listings that came back, shown in exalted or divine using the current rate. The mods that were searched are listed. **Open trade** opens that exact search.

Stackables (currency, runes, soul cores, uncut gems, omens, and lineage gems when poe.ninja lists them) use the [poe.ninja PoE 2 economy API](https://poe.ninja/docs/api). The league list defaults to the current softcore trade league from `https://web.poecdn.com/api/trade2/data/leagues`, and falls back to poe.ninja's league list. Nothing is hardcoded.

### Why poe.ninja for stackables

Checked on 15 December 2026:

- `https://poe.ninja/poe2/api/economy/leagues` returned **Conquerors of Wraeclast** as the current league, and the currency, rune, soul core, uncut gem, and omen overviews all returned HTTP 200 with names that match clipboard text (`Divine Orb`, `Iron Rune`, `Soul Core of Jiquani`, `Uncut Skill Gem (Level 19)`). The same payload includes exalted and chaos per divine, which the gear prices need.
- `https://api.poe2scout.com/poe2/Leagues` also responded, and currency and rune category calls returned 200. Its category names are less obvious (soul cores and omens did not answer the names tried here), and the docs ask desktop apps to send a contact User-Agent rather than publishing a stable category list. poe.ninja's public economy page documents the categories this app needs, so that is the source the overlay uses. Results are cached for 30 minutes. poe.ninja asks desktop apps to cache and not to poll; this app does not poll.

Requests send `User-Agent: QuickPrice/0.1 (contact: github.com/adzj64)` and `X-Requested-With: XMLHttpRequest`. Trade calls are queued and wait on `X-Rate-Limit-*` and `Retry-After`. There is no account, no telemetry, and no paid API.

## What it does not do

This is a read-only tool, in the same spirit as Exiled Exchange 2.

- It does not read game memory.
- It does not inject input, send keystrokes, or click inside the game. You press Ctrl+C yourself.
- It does not automate trades, whispers, or listings.
- It does not ask you to log in.

## Try it on Windows without installing Node or Rust

The installer is built by GitHub Actions on `windows-latest` and uploaded as a workflow artifact. It is not signed.

1. Open the [Windows installer workflow](https://github.com/adzj64/poe2-quick-price/actions/workflows/windows.yml) and pick the latest run on this branch.
2. Download the **quick-price-windows** artifact and unzip it.
3. Run the `*-setup.exe` inside. The installed app does not open a console window. Look for the QUICK PRICE tray icon. Ctrl+D, or the tray menu **Price clipboard**, opens the overlay.

Windows SmartScreen will warn that the app is unrecognized, because the installer is unsigned. Choose **More info**, then **Run anyway**. That warning goes away only after the binary is signed.

If a gear price fails, the window says **the trade site blocked this request** and writes the status and response headers to:

`%LOCALAPPDATA%\quick-price\trade.log`

That is usually `C:\Users\<you>\AppData\Local\quick-price\trade.log`. Send that file back. A successful search is logged there too, so the first home run is useful either way. Cookies and authorization headers are not written.

## Build and run on Windows

You need Node.js 22+, the [Rust toolchain](https://rustup.rs) (stable, 1.92 or newer), and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) (Visual Studio C++ build tools and the WebView2 runtime, which Windows 11 already has). The Actions build above is the way to try it without installing those.

```bash
npm install
npm test
npm run tauri dev
```

`npm run tauri dev` starts the overlay. It stays hidden until **Ctrl+D**. A release installer:

```bash
npm run tauri build
```

The NSIS installer is written under `src-tauri/target/release/bundle/`.

Electron is not used. Tauri is enough: the window, the global hotkey, and the clipboard read are a thin Rust shell, and HTTP goes through Rust so the trade site's lack of CORS headers does not matter. The pricing code is TypeScript and is what the tests run.

## Tests

```bash
npm test
```

Item text lives in `fixtures/items/`. It is real clipboard text from MIT-licensed PoE 2 tools (see `fixtures/ATTRIBUTION.md`), covering currency, a skill gem, a rune, a soul core, waystones, normal and rare armour, a magic weapon, rare weapons, rare jewellery, uniques, corrupted items, and items with quality and sockets. Further tests cover mod choice, the relaxation steps, and the rate limiter.

`npm run live` hits the live league list, poe.ninja, and the trade search endpoint and writes `docs/live-output.txt`.

## Known gaps

- Gear prices need `www.pathofexile.com` search and fetch. Static data (leagues, stat ids) is on `web.poecdn.com`, which answers without a browser check. The search endpoint can return HTTP 403 to datacenter addresses. The overlay then says the trade site blocked the request and records the status and headers in `%LOCALAPPDATA%\quick-price\trade.log`. From a home Windows PC it is the same public request.
- Waystones are priced on the trade site. poe.ninja's public categories do not list them.
- One socket is ignored. Two or more become a minimum, then the relax steps can drop that filter.
- Mod text is matched to the official stat list. A mod the list does not phrase the same way is shown as unmatched and is not sent.
- The hotkey is Ctrl+D. It is not configurable yet.
- Linux and macOS are not the target. The window code is Tauri, so they can build, but the cursor position is only read on Windows.
