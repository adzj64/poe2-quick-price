import { formatBadge } from "./money";
import { STASH_LAYOUTS } from "./stash/layouts";
import { biggestStacks, pricedCount, type StashCache } from "./stash/value";
import "./stash.css";

const root = document.querySelector("#stash")!;
let cache: StashCache = { league: "", tabs: {} };
let status = "";
let tabId = "currency";

function render() {
  const rows = STASH_LAYOUTS.map((layout) => {
    const tab = cache.tabs[layout.id];
    const value = tab ? formatBadge(tab.divine, tab.exalted) : "?";
    return `<div class="row"><span>${layout.label}</span><span>${value}</span></div>`;
  }).join("");
  const divine = Object.values(cache.tabs).reduce((sum, tab) => sum + tab.divine, 0);
  const exalted = Object.values(cache.tabs).reduce((sum, tab) => sum + tab.exalted, 0);
  const top = biggestStacks(cache, 10);
  const extra = Math.max(0, pricedCount(cache) - top.length);
  const options = STASH_LAYOUTS.map(
    (layout) => `<option value="${layout.id}" ${layout.id === tabId ? "selected" : ""}>${layout.label}</option>`,
  ).join("");
  root.innerHTML = `<section class="panel">
    <h1>WHOLE STASH</h1>
    ${rows}
    <div class="total"><span>Total</span><span>${formatBadge(divine, exalted)}</span></div>
    <div class="muted">${Math.round(exalted)} ex</div>
    <h2>YOUR BIGGEST STACKS</h2>
    ${top.map((stack) => `<div class="stack">${stack.line}</div>`).join("") || `<div class="muted">Scan a currency tab.</div>`}
    ${extra ? `<div class="muted">and ${extra} more</div>` : ""}
    <div class="actions">
      <button type="button" id="rescan">Rescan tab</button>
      <button type="button" id="hide">Hide</button>
      <select id="tab">${options}</select>
    </div>
    ${status ? `<p class="status">${status}</p>` : ""}
  </section>`;
  document.querySelector("#rescan")?.addEventListener("click", () => {
    void rescan();
  });
  document.querySelector("#hide")?.addEventListener("click", () => {
    void hidePanel();
  });
  document.querySelector("#tab")?.addEventListener("change", (event) => {
    tabId = (event.target as HTMLSelectElement).value;
  });
}

async function hidePanel() {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("hide_stash_overlay");
}

async function rescan() {
  status = "Scanning…";
  render();
  const { invoke } = await import("@tauri-apps/api/core");
  const { emit } = await import("@tauri-apps/api/event");
  await emit("stash-rescan", tabId);
  await invoke("app_log", { line: `stash rescan ${tabId}` });
}

async function boot() {
  render();
  if (!("__TAURI_INTERNALS__" in window)) return;
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const saved = await invoke<string>("read_stash_cache");
  if (saved) {
    try {
      cache = JSON.parse(saved) as StashCache;
    } catch {
      cache = { league: "", tabs: {} };
    }
  }
  render();
  await listen<StashCache>("stash-cache", (event) => {
    cache = event.payload ?? cache;
    status = "";
    render();
  });
  await listen<string>("stash-status", (event) => {
    status = event.payload ?? "";
    render();
  });
  await listen<string>("stash-tab", (event) => {
    if (event.payload) tabId = event.payload;
    render();
  });
}

void boot();
