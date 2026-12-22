import { formatSecondary } from "./money";
import type { PriceQuote } from "./price";
import type { ParsedItem } from "./types";

export type OverlayModel =
  | { kind: "idle" }
  | { kind: "loading"; note?: string }
  | { kind: "error"; message: string; item?: ParsedItem; mods?: PriceQuote["mods"]; tradeUrl?: string; countMin?: number; pool?: number }
  | { kind: "quote"; quote: PriceQuote };

export function renderOverlay(
  model: OverlayModel,
  league: string,
  updateReady = false,
  hotkey = "Ctrl+D",
  capturing = false,
): string {
  const body =
    model.kind === "idle"
      ? idleBody(hotkey)
      : model.kind === "loading"
        ? `<div class="status loading"><p class="kicker">PRICING</p><p class="big">${esc(model.note || "Checking the market…")}</p></div>`
        : model.kind === "error"
          ? errorBody(model.message, model.item, model.mods, model.tradeUrl, model.countMin, model.pool)
          : quoteBody(model.quote);
  const update = updateReady
    ? `<button class="update" type="button" id="install-update">Update ready. Restart to install.</button>`
    : "";
  const capture = capturing ? `<p class="capture">Press any key or mouse button... Esc to cancel</p>` : "";
  return `<section class="card">
    <header>
      <div class="brand">QUICK PRICE</div>
      <button class="hotkey" type="button" id="bind-hotkey" title="Bind key">${esc(hotkey)}</button>
      <div class="league">${esc(league || "League")}</div>
      <button class="hotkey" type="button" id="open-settings" title="Settings">Settings</button>
      <button class="close" type="button" id="close" aria-label="Close">×</button>
    </header>
    ${update}
    ${capture}
    ${body}
  </section>`;
}

function idleBody(hotkey: string): string {
  const paused = hotkey === "Paused";
  const prompt = paused ? "Hotkey paused" : `Hover an item, press ${esc(hotkey)}`;
  return `<div class="item">
      <div class="name">${prompt}</div>
      <div class="meta">While the game is focused, that sends one advanced copy and prices it. The window opens in the centre of the game's monitor.</div>
    </div>
    <p class="status">No memory reading. One copy keystroke per press, and only while Path of Exile is focused.</p>`;
}

function errorBody(
  message: string,
  item?: ParsedItem,
  mods?: PriceQuote["mods"],
  tradeUrl?: string,
  countMin?: number,
  pool?: number,
): string {
  const title = item ? `<div class="item"><div class="name">${esc(item.name)}</div><div class="meta">${esc(item.baseType)} · ${esc(item.rarity)}</div></div>` : "";
  const match = matchLine(countMin, pool);
  const filters = mods?.length
    ? `<ul class="mods">${mods.map((mod) => `<li><b>${esc(modFloor(mod))}</b> ${esc(mod.text)}</li>`).join("")}</ul>`
    : "";
  const link = tradeUrl ? `<footer><a id="open-trade" href="${esc(tradeUrl)}">Open trade</a></footer>` : "";
  return `${title}<p class="status error">${esc(message)}</p>${match}${filters}${link}`;
}

function quoteBody(quote: PriceQuote): string {
  const item = quote.item;
  const spread =
    quote.source === "trade" && quote.low && quote.median && quote.high
      ? `<div class="spread">
          <div><span>Low</span>${esc(quote.low.label)}</div>
          <div><span>Median</span>${esc(quote.median.label)}</div>
          <div><span>High</span>${esc(quote.high.label)}</div>
        </div>`
      : quote.unit
        ? `<div class="spread">
            <div><span>Each</span>${esc(quote.unit.label)}</div>
            <div><span>Stack</span>${esc(String(quote.stackSize ?? 1))}</div>
            <div><span>Market</span>${esc(quote.low?.label ?? "")}</div>
          </div>`
        : "";
  const match = matchLine(quote.countMin, quote.pool);
  const mods = quote.mods.length
    ? `<ul class="mods">${quote.mods
        .map((mod) => `<li><b>${esc(modFloor(mod))}</b> ${esc(mod.text)}</li>`)
        .join("")}</ul>`
    : "";
  const counts =
    quote.source === "trade"
      ? `<p class="status">${quote.listings} priced of ${quote.total} found${quote.relaxedSteps ? ` · relaxed ×${quote.relaxedSteps}` : ""}.</p>`
      : "";
  const note = quote.note ? `<p class="note">${esc(quote.note)}</p>` : "";
  const linkLabel = quote.source === "ninja" ? "Open poe.ninja" : "Open trade";
  return `<div class="item">
      <div class="name">${esc(item.name)}</div>
      <div class="meta">${esc(metaLine(item))}</div>
    </div>
    <div class="price">
      <div class="kicker">LIST AT</div>
      <div class="big">${esc(quote.listAt.label)}</div>
      <div class="sub">${esc(formatSecondary(quote.listAt))}</div>
    </div>
    ${spread}
    ${match}
    ${mods}
    ${counts}
    ${note}
    <footer><a id="open-trade" href="${esc(quote.tradeUrl)}">${linkLabel}</a></footer>`;
}

function matchLine(countMin?: number, pool?: number): string {
  if (!countMin || !pool || pool < 1) return "";
  return `<p class="status">Match &gt;= ${countMin} of ${pool}:</p>`;
}

function metaLine(item: ParsedItem): string {
  const bits = [
    item.itemClass,
    item.baseType !== item.name ? item.baseType : "",
    item.rarity,
    item.itemLevel ? `iLvl ${item.itemLevel}` : "",
  ];
  if (item.corrupted) bits.push("Corrupted");
  if (item.quality) bits.push(`${item.quality}% quality`);
  if (item.sockets) bits.push(`${item.sockets} sockets`);
  return bits.filter(Boolean).join(" · ");
}

function modFloor(mod: { statId?: string; min: number; kind: string; pattern: string }): string {
  if (!mod.statId) return "unmatched";
  if (mod.kind === "skill" || /grants skill:/i.test(mod.pattern)) return `Level ${trim(mod.min)}`;
  return `≥ ${trim(mod.min)}`;
}

function trim(value: number): string {
  if (value >= 100) return String(Math.round(value));
  if (value >= 10) return String(Math.round(value * 10) / 10);
  return String(Math.round(value * 100) / 100);
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}
