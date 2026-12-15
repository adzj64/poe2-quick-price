import { fetchClient } from "./http";
import { priceCheck, type PriceResult } from "./price";
import { RateLimiter } from "./rateLimit";
import type { HttpClient } from "./types";
import { renderOverlay, type OverlayModel } from "./view";
import "./overlay.css";

const HOTKEY = "CommandOrControl+D";
const LEAGUE_KEY = "quick-price-league";
const app = document.querySelector("#app")!;
const limiter = new RateLimiter();
let league = localStorage.getItem(LEAGUE_KEY) ?? "";
let http: HttpClient = fetchClient();
let busy = false;

function show(model: OverlayModel) {
  app.innerHTML = renderOverlay(model, league);
  document.querySelector("#close")?.addEventListener("click", () => hide());
  const link = document.querySelector<HTMLAnchorElement>("#open-trade");
  link?.addEventListener("click", (event) => {
    event.preventDefault();
    const href = link.href;
    void openExternal(href);
  });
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

async function checkClipboard(text: string) {
  if (busy) return;
  busy = true;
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
    show({ kind: "quote", quote: result });
  } else {
    if (result.league) league = result.league;
    show({ kind: "error", message: result.error, item: result.item });
  }
}

function inTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function installTauri() {
  const { invoke } = await import("@tauri-apps/api/core");
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  const { PhysicalPosition } = await import("@tauri-apps/api/dpi");
  const { register } = await import("@tauri-apps/plugin-global-shortcut");
  const { readText } = await import("@tauri-apps/plugin-clipboard-manager");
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
  await register(HOTKEY, async () => {
    const text = (await readText()) ?? "";
    const [x, y] = await invoke<[number, number]>("cursor_position");
    const win = getCurrentWindow();
    await win.setPosition(new PhysicalPosition(x + 16, y + 16));
    await win.show();
    await checkClipboard(text);
  });
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") void hide();
});

show({ kind: "idle" });
if (inTauri()) void installTauri();
