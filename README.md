# QUICK PRICE

A small always-on-top price check for Path of Exile 2 on Windows.

Hover an item and press the price hotkey (**Ctrl+D** by default). While Path of Exile is the focused window, that one keypress sends a single Ctrl+Alt+C (the game's advanced copy, with mod tiers) and then reads the clipboard. The previous clipboard text is put back. Nothing else is sent: no clicks, no second key, no memory reads. If the game is not focused, Ctrl+D only reads the clipboard. The tray menu **Price clipboard** does the same, with no keystroke. The overlay opens in the centre of the monitor the game is on and does not take focus, so the next Ctrl+D still copies.

The app sits in the system tray. **Show** opens the window. The tray **Hotkey** menu switches among Ctrl+D, Ctrl+Shift+D, Alt+D, Ctrl+E, F2, Mouse4, and Mouse5. **Bind key...** or **Custom bind...**, or a click on the hotkey in the overlay, waits for any key or for Mouse4, Mouse5, or Middle Click, with or without Ctrl, Alt, or Shift. Left click and right click are not accepted. **Pause hotkey** unregisters the bind so another tool can use the same key. The choice is saved in `%LOCALAPPDATA%\quick-price\settings.json`. A mouse bind is watched only while Path of Exile is the focused window, and the click still reaches other apps. If the bind cannot be registered, the window opens on its own and says so.

On launch, and again every three hours, it asks GitHub if a newer installer has been published. Nothing is sent back. When one is ready, the tray and the overlay say **Update ready. Restart to install.** Click that, or quit the app, and the quiet installer runs. The first build that contains the updater still has to be installed by hand. After that, newer releases install themselves. Releases are full releases, not prereleases, because GitHub's `/releases/latest` does not serve a prerelease.

Startup, hotkey registration, each price request, the first clipboard line, and the parse result are appended to `%LOCALAPPDATA%\quick-price\app.log`.

## What it does

For a rare, unique, or other gear piece it reads the mods and weights them by tier and by what that slot pays for. On gloves that is attack speed, then flat added damage to attacks, then resistances and life, energy shield, or evasion. Two or more elemental resists are searched as one total elemental resistance, not as separate lines. A socketed `+6% to all Elemental Resistances` counts as 18 on that total, which is what the trade pseudo counts. A rare is searched by slot category, such as Gloves, not by one base type. Added damage uses the average of the two rolls. A high-tier mod is an anchor: later searches may drop a filler mod such as evasion, and they do not drop the anchor. Roll minimums stay at 85–90% of the roll. The first search uses about 90%.

It searches the public PoE 2 trade API (`POST /api/trade2/search/poe2/{league}`, then `GET /api/trade2/fetch`). No login and no POESESSID. If a search finds fewer than three listings, the next one is looser, at most three tries. A repeated check of the same item text is answered from memory for three minutes. A new hotkey cancels the search still in flight. The first search that finds three listings is the one that is priced, so a later search full of cheap leftovers cannot replace listings that still required the valuable mods. Four or more listings is a normal result. Fewer is shown with a low-confidence note, and the **list at** price is a little under the cheapest listing that sits with the rest of that set (a lone 1-exalted outlier under divine prices is ignored). Low, median, and high are those listings, in exalted or divine. The mods that were searched are listed. **Open trade** opens that exact search.

Stackables use the [poe.ninja PoE 2 economy API](https://poe.ninja/docs/api). Every exchange category they document is checked (currency, fragments, abyss bones, uncut gems, lineage gems, essences, soul cores, idols, runes, omens, expedition, liquid emotions, catalysts, verisium, and forgemarks). If the item is not in any of them, one bulk-exchange search prices it. The league list defaults to the current softcore trade league from `https://web.poecdn.com/api/trade2/data/leagues`, and falls back to poe.ninja's league list. Nothing is hardcoded.

### Why poe.ninja for stackables

Checked on 15 December 2026:

- `https://poe.ninja/poe2/api/economy/leagues` returned **Conquerors of Wraeclast** as the current league, and the currency, rune, soul core, uncut gem, and omen overviews all returned HTTP 200 with names that match clipboard text (`Divine Orb`, `Iron Rune`, `Soul Core of Jiquani`, `Uncut Skill Gem (Level 19)`). The same payload includes exalted and chaos per divine, which the gear prices need.
- `https://api.poe2scout.com/poe2/Leagues` also responded, and currency and rune category calls returned 200. Its category names are less obvious (soul cores and omens did not answer the names tried here), and the docs ask desktop apps to send a contact User-Agent rather than publishing a stable category list. poe.ninja's public economy page documents the categories this app needs, so that is the source the overlay uses. Results are cached for 30 minutes. poe.ninja asks desktop apps to cache and not to poll; this app does not poll.

Requests send `User-Agent: QuickPrice/0.1 (contact: github.com/adzj64)` and `X-Requested-With: XMLHttpRequest`. Trade calls are queued and wait on `X-Rate-Limit-*` and `Retry-After`. There is no account, no telemetry, and no paid API.

## What it does not do

This is a read-only tool, in the same spirit as Exiled Exchange 2.

- It does not read game memory, click, or send any input except one copy keystroke (Ctrl+Alt+C) per Ctrl+D press, and only while the game window is focused.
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

Item text lives in `fixtures/items/`. It is real clipboard text from MIT-licensed PoE 2 tools (see `fixtures/ATTRIBUTION.md`), covering currency, a skill gem, a rune, a soul core, waystones, normal and rare armour, a magic weapon, rare weapons, rare jewellery, uniques, corrupted items, and items with quality and sockets. `gloves-gloom-fist.txt` is the owner's rare Engraved Bracers in the same advanced-copy layout. Further tests cover mod choice, the relaxation steps, that gloves case (the searched mods, and a 7/12/12/15 divine set listing inside 5–10 divine), and the rate limiter.

`npm run live` hits the live league list, poe.ninja, and the trade search endpoint and writes `docs/live-output.txt`.

## Stash overlay

Tray **Stash overlay**, or **Ctrl+Shift+S**, opens a click-through badge window over the Path of Exile stash and a **WHOLE STASH** panel beside it. **Rescan tab** reads the open tab. If the tab is not the one just scanned, pick it in the panel and scan again. Each occupied fixed slot with a confirmed poe.ninja name gets a dark pill for `count × unit price`, in divines from 0.01 div and in exalted below that. The panel lists each supported currency tab (`?` until that tab is scanned), the grand total in divines and exalted, and the biggest stacks. Scans are saved in `%LOCALAPPDATA%\quick-price\stash-cache.json`. The badges and the panel hide when Path of Exile is not the focused window. Wildcard currency slots, and fixed slots whose item name is not confirmed, are left unpriced.

## Known gaps

- Gear prices need `www.pathofexile.com` search and fetch. Static data (leagues, stat ids) is on `web.poecdn.com`, which answers without a browser check. The search endpoint can return HTTP 403 to datacenter addresses. The overlay then says the trade site blocked the request and records the status and headers in `%LOCALAPPDATA%\quick-price\trade.log`. From a home Windows PC it is the same public request.
- Waystones are priced on the trade site. poe.ninja's public categories do not list them.
- One socket is ignored. Two or more become a minimum, then the relax steps can drop that filter.
- Mod text is matched to the official stat list. A mod the list does not phrase the same way is shown as unmatched and is not sent.
- The bind defaults to Ctrl+D. The tray menu or the overlay can switch it to another key or a mouse button, or pause it.
- Linux and macOS are not the target. The window code is Tauri, so they can build, but the copy keystroke and the game-monitor placement are Windows-only.
