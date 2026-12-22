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
let busy = false;
let updateReady = false;
let shown: OverlayModel = { kind: "idle" };
let hotkeyLabel = "Ctrl+D";

function show(model: OverlayModel) {
  shown = model;
  app.innerHTML = renderOverlay(model, league, updateReady, hotkeyLabel);
  document.querySelector("#close")?.addEventListener("click", () => hide());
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

async function checkClipboard(text: string) {
  if (busy) return;
  busy = true;
  const item = parseItem(text);
  await note(item ? `parse ok ${item.rarity} ${item.name}` : "parse failed");
  show({ kind: "loading" });
  let result: PriceResult;
  try {
    result = await priceCheck(text, league || undefined, http, limiter);
  } catch (error) {
    result = { ok: false, error: error instanceof Error ? error.message : String(error), mods: [] };
  }
  busy = false;
  if (result.ok) {
    league = result.league;
    localStorage.setItem(LEAGUE_KEY, league);
    await note(`price ok ${result.source} ${result.listAt.label}`);
    show({ kind: "quote", quote: result });
  } else {
    if (result.league) league = result.league;
    await note(`price failed ${result.error}`);
    show({ kind: "error", message: result.error, item: result.item });
  }
}

function inTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function installTauri() {
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  http = {
    request: (url, init) =>
      invoke("http_request", {
        req: {
          url,
          method: init?.method ?? "GET",
          headers: init?.headers ?? {},
          body: init?.body ?? null,
        },
      }),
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
    show(shown);
  });
  await listen<{ current: string; version: string }>("update-ready", (event) => {
    const payload = event.payload;
    if (!payload || !isNewerVersion(payload.current, payload.version)) return;
    updateReady = true;
    show(shown);
  });
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") void hide();
});

show({ kind: "idle" });
if (inTauri()) {
  void installTauri().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    show({ kind: "error", message: `The overlay failed to start. ${message}` });
  });
}
