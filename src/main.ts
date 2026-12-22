import { bindFromInput, isModifierKey, keyFromCode, mouseButtonName } from "./bind";
import { fetchClient } from "./http";
import { parseItem } from "./parser";
import { priceCheck, type PriceResult } from "./price";
import { RateLimiter } from "./rateLimit";
import type { HttpClient } from "./types";
import { isNewerVersion } from "./version";
import { renderOverlay, type OverlayModel } from "./view";
import "./overlay.css";

const LEAGUE_KEY = "quick-price-league";
const app = document.querySelector("#app")!;
const limiter = new RateLimiter();
let league = localStorage.getItem(LEAGUE_KEY) ?? "";
let http: HttpClient = fetchClient();
let checkId = 0;
let inflight: AbortController | null = null;
let updateReady = false;
let shown: OverlayModel = { kind: "idle" };
let hotkeyLabel = "Ctrl+D";
let capturing = false;

function show(model: OverlayModel) {
  shown = model;
  app.innerHTML = renderOverlay(model, league, updateReady, hotkeyLabel, capturing);
  document.querySelector("#close")?.addEventListener("click", () => hide());
  document.querySelector("#bind-hotkey")?.addEventListener("click", () => {
    void beginCapture();
  });
  document.querySelector("#open-settings")?.addEventListener("click", () => {
    void openSettings();
  });
  document.querySelector("#install-update")?.addEventListener("click", () => {
    void installUpdate();
  });
  const link = document.querySelector<HTMLAnchorElement>("#open-trade");
  link?.addEventListener("click", (event) => {
    event.preventDefault();
    const href = link.href;
    void openExternal(href);
  });
}

async function openSettings() {
  if (!inTauri()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("open_settings");
}

async function installUpdate() {
  if (!inTauri()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("install_update");
}

async function hide() {
  if (inTauri()) {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().hide();
    return;
  }
  show({ kind: "idle" });
}

async function openExternal(url: string) {
  if (inTauri()) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
    return;
  }
  window.open(url, "_blank", "noopener");
}

async function note(line: string) {
  if (!inTauri()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("app_log", { line });
}

async function logTradeWait(ms: number) {
  if (!inTauri()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("trade_log_line", { line: `rate-limit wait ${ms}ms` });
}

async function checkClipboard(text: string) {
  inflight?.abort();
  if (inTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("cancel_http").catch(() => undefined);
  }
  const id = ++checkId;
  const controller = new AbortController();
  inflight = controller;
  limiter.setWaitListener((ms) => {
    if (id !== checkId || ms <= 1000) return;
    const seconds = Math.max(1, Math.ceil(ms / 1000));
    show({ kind: "loading", note: `Rate limited — waiting ${seconds}s…` });
    void logTradeWait(ms);
  });
  const item = parseItem(text);
  await note(item ? `parse ok ${item.rarity} ${item.name}` : "parse failed");
  if (id !== checkId) return;
  show({ kind: "loading" });
  let result: PriceResult;
  try {
    result = await priceCheck(text, league || undefined, http, limiter, controller.signal);
  } catch (error) {
    result = { ok: false, error: error instanceof Error ? error.message : String(error), mods: [] };
  }
  if (id !== checkId || controller.signal.aborted || (!result.ok && result.error === "Price check cancelled.")) return;
  if (result.ok) {
    league = result.league;
    localStorage.setItem(LEAGUE_KEY, league);
    await note(`price ok ${result.source} ${result.listAt.label}`);
    show({ kind: "quote", quote: result });
  } else {
    if (result.league) league = result.league;
    await note(`price failed ${result.error}`);
    show({
      kind: "error",
      message: result.error,
      item: result.item,
      mods: result.mods,
      tradeUrl: result.tradeUrl,
      countMin: result.countMin,
      pool: result.pool,
    });
  }
}

function inTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function installTauri() {
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  http = {
    request: (url, init) => {
      if (init?.signal?.aborted) return Promise.reject(new DOMException("Price check cancelled.", "AbortError"));
      return invoke("http_request", {
        req: {
          url,
          method: init?.method ?? "GET",
          headers: init?.headers ?? {},
          body: init?.body ?? null,
        },
      });
    },
  };
  await invoke("app_log", { line: "webview ready" });
  hotkeyLabel = (await invoke<string>("hotkey_label")) || hotkeyLabel;
  show(shown);
  const status = await invoke<string>("startup_status");
  if (status.startsWith("hotkey failed")) {
    show({
      kind: "error",
      message: `${hotkeyLabel} is not registered (${status}). Use the tray icon menu: Price clipboard.`,
    });
  }
  await listen<string>("price-request", (event) => {
    void checkClipboard(event.payload ?? "");
  });
  await listen<string>("hotkey-failed", (event) => {
    show({
      kind: "error",
      message: `${hotkeyLabel} is not registered (${event.payload}). Use the tray icon menu: Price clipboard.`,
    });
  });
  await listen<string>("hotkey-changed", (event) => {
    hotkeyLabel = event.payload || hotkeyLabel;
    if (!capturing) show(shown);
  });
  await listen<string>("league-changed", (event) => {
    if (!event.payload) return;
    league = event.payload;
    localStorage.setItem(LEAGUE_KEY, league);
    show(shown);
  });
  await listen("bind-start", () => {
    capturing = true;
    show(shown);
  });
  await listen("stash-scan", () => {
    void invokeOverlayScan();
  });
  await listen<string>("stash-rescan", (event) => {
    void scanStash(event.payload || "currency");
  });
  await listen<boolean>("stash-overlay", (event) => {
    if (event.payload) void scanStash(stashTab);
  });
  await listen<{ current: string; version: string }>("update-ready", (event) => {
    const payload = event.payload;
    if (!payload || !isNewerVersion(payload.current, payload.version)) return;
    updateReady = true;
    show(shown);
  });
}

let stashTab = "currency";
let stashLeague = "";

async function currentLeague(): Promise<string> {
  const { parseNinjaLeagues, pickSoftcoreLeague } = await import("./leagues");
  const response = await http.request("https://poe.ninja/poe2/api/economy/leagues", {
    headers: { Accept: "application/json" },
  });
  if (response.status >= 400) throw new Error("Could not load the league list.");
  return pickSoftcoreLeague(parseNinjaLeagues(JSON.parse(response.body)));
}

async function invokeOverlayScan() {
  if (!inTauri()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("set_stash_overlay", { visible: true });
}

async function scanStash(tabId: string) {
  if (!inTauri()) return;
  stashTab = tabId;
  const { invoke } = await import("@tauri-apps/api/core");
  const { emit } = await import("@tauri-apps/api/event");
  try {
    await emit("stash-status", "Scanning…");
    const frame = await invoke<{ x: number; y: number; width: number; height: number; rgb: number[] }>("capture_game");
    const { layoutById } = await import("./stash/layouts");
    const { scanLayout } = await import("./stash/scan");
    const { cropPanel, locatePanel } = await import("./stash/locate");
    const { emptyCache, priceSlots, tabTotal } = await import("./stash/value");
    type StashCache = import("./stash/value").StashCache;
    const layout = layoutById(tabId);
    if (!layout) throw new Error("Pick a currency tab, then scan again.");
    const image = { width: frame.width, height: frame.height, data: Uint8Array.from(frame.rgb) };
    const place = locatePanel(image, layout);
    const panel = cropPanel(image, place);
    const slots = scanLayout(panel, layout);
    if (!stashLeague) {
      stashLeague = league || (await currentLeague());
    }
    const priced = await priceSlots(slots, stashLeague, http);
    const totals = tabTotal(priced.slots);
    let cache: StashCache = emptyCache();
    const saved = await invoke<string>("read_stash_cache");
    if (saved) {
      try {
        cache = JSON.parse(saved) as StashCache;
      } catch {
        cache = emptyCache();
      }
    }
    cache.league = stashLeague;
    cache.tabs[layout.id] = {
      id: layout.id,
      label: layout.label,
      scannedAt: new Date().toISOString(),
      divine: totals.divine,
      exalted: totals.exalted,
      stacks: priced.slots,
    };
    await invoke("write_stash_cache", { text: JSON.stringify(cache) });
    const badges = priced.slots
      .filter((slot) => slot.label)
      .map((slot) => ({
        x: slot.x,
        y: slot.y,
        w: slot.w,
        h: slot.h,
        label: slot.label,
      }));
    await invoke("place_stash_overlay", {
      x: frame.x + place.x,
      y: frame.y + place.y,
      width: place.width,
      height: place.height,
    });
    await emit("stash-badges", badges);
    await emit("stash-cache", cache);
    await emit("stash-tab", layout.id);
    const named = priced.slots.filter((slot) => slot.label).length;
    await emit(
      "stash-status",
      slots.length ? `${layout.label}: ${named} priced stacks.` : `No ${layout.label} slots read. Pick the open tab and rescan.`,
    );
    await invoke("app_log", { line: `stash scan ${layout.id} ${slots.length} slots ${named} priced` });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await emit("stash-status", message);
    await invoke("app_log", { line: `stash scan failed ${message}` });
  }
}

async function beginCapture() {
  capturing = true;
  show(shown);
  if (!inTauri()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("start_bind");
}

async function endCapture() {
  capturing = false;
  show(shown);
  if (!inTauri()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("finish_bind");
}

async function saveBind(hotkey: string) {
  if (!inTauri()) {
    hotkeyLabel = hotkey;
    await endCapture();
    return;
  }
  const { invoke } = await import("@tauri-apps/api/core");
  try {
    hotkeyLabel = await invoke<string>("set_hotkey_bind", { hotkey });
    await endCapture();
  } catch (error) {
    capturing = false;
    const message = error instanceof Error ? error.message : String(error);
    show({ kind: "error", message });
    await invoke("finish_bind");
  }
}

document.addEventListener("keydown", (event) => {
  if (!capturing) {
    if (event.key === "Escape") void hide();
    return;
  }
  event.preventDefault();
  if (event.key === "Escape") {
    void endCapture();
    return;
  }
  if (isModifierKey(event.key)) return;
  const key = keyFromCode(event.code);
  if (!key) return;
  const bind = bindFromInput({ ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, key });
  if (bind) void saveBind(bind);
});

function blockSideButton(event: MouseEvent) {
  if (capturing && (event.button === 3 || event.button === 4)) event.preventDefault();
}

document.addEventListener("mousedown", (event) => {
  blockSideButton(event);
  if (!capturing) return;
  const key = mouseButtonName(event.button);
  if (!key) return;
  event.preventDefault();
  const bind = bindFromInput({ ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, key });
  if (bind) void saveBind(bind);
});
document.addEventListener("mouseup", blockSideButton);
document.addEventListener("auxclick", blockSideButton);

show({ kind: "idle" });
if (inTauri()) {
  void installTauri().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    show({ kind: "error", message: `The overlay failed to start. ${message}` });
  });
}
