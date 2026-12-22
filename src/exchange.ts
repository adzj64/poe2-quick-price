import { tradeHeaders } from "./http";
import { moneyFromExalted, type Money, type Rates } from "./money";
import { RateLimiter } from "./rateLimit";
import type { HttpClient, ParsedItem } from "./types";

const CDN = "https://web.poecdn.com";
const TRADE = "https://www.pathofexile.com";

interface StaticEntry {
  id: string;
  text: string;
}

let staticCache: { at: number; entries: StaticEntry[] } | null = null;

export interface ExchangeQuote {
  name: string;
  perUnit: Money;
  stack: Money;
  stackSize: number;
  rates: Rates;
  tradeUrl: string;
  stock: number;
}

/** Bulk exchange when poe.ninja has no line for the item. One search, not a crawl. */
export async function lookupExchange(
  item: ParsedItem,
  league: string,
  http: HttpClient,
  limiter: RateLimiter,
  rates: Rates,
): Promise<ExchangeQuote | null> {
  const id = await currencyId(item.name, http, limiter);
  if (!id || id === "exalted") return null;
  const url = `${TRADE}/api/trade2/exchange/poe2/${encodeURIComponent(league)}`;
  const body = JSON.stringify({
    query: { status: { option: "online" }, have: ["exalted"], want: [id] },
    sort: { have: "asc" },
    engine: "new",
  });
  await limiter.acquire();
  const response = await http.request(url, {
    method: "POST",
    headers: tradeHeaders({ "Content-Type": "application/json", Referer: "https://www.pathofexile.com/trade2" }),
    body,
  });
  limiter.observe(response.headers);
  if (response.status >= 400) return null;
  const payload = JSON.parse(response.body) as {
    result?: Record<string, { listing?: { offers?: Offer[] } }>;
  };
  const offers: { exalted: number; stock: number }[] = [];
  for (const entry of Object.values(payload.result ?? {})) {
    for (const offer of entry.listing?.offers ?? []) {
      const priced = unitExalted(offer, rates);
      if (priced === null) continue;
      offers.push({ exalted: priced, stock: offer.item?.stock ?? 0 });
    }
  }
  if (!offers.length) return null;
  const stocked = offers.filter((offer) => offer.stock >= 5);
  const pool = (stocked.length ? stocked : offers).sort((a, b) => a.exalted - b.exalted);
  const best = pool[0];
  const stackSize = item.stackSize && item.stackSize > 0 ? item.stackSize : 1;
  return {
    name: item.name,
    perUnit: moneyFromExalted(best.exalted, rates),
    stack: moneyFromExalted(best.exalted * stackSize, rates),
    stackSize,
    rates,
    stock: best.stock,
    tradeUrl: `https://www.pathofexile.com/trade2/exchange/poe2/${encodeURIComponent(league)}`,
  };
}

interface Offer {
  exchange?: { currency?: string; amount?: number };
  item?: { currency?: string; amount?: number; stock?: number };
}

function unitExalted(offer: Offer, rates: Rates): number | null {
  const pay = offer.exchange?.amount;
  const get = offer.item?.amount;
  if (!pay || !get || get <= 0) return null;
  const currency = (offer.exchange?.currency ?? "").toLowerCase();
  const ratio = pay / get;
  if (currency === "exalted" || currency === "exa") return ratio;
  if (currency === "divine" || currency === "div") return ratio * rates.exaltedPerDivine;
  if ((currency === "chaos" || currency === "cha") && rates.chaosPerDivine > 0) {
    return (ratio / rates.chaosPerDivine) * rates.exaltedPerDivine;
  }
  return null;
}

async function currencyId(name: string, http: HttpClient, limiter: RateLimiter): Promise<string | null> {
  const entries = await loadStatic(http, limiter);
  const wanted = name.trim().toLowerCase();
  return entries.find((entry) => entry.text.toLowerCase() === wanted)?.id ?? null;
}

async function loadStatic(http: HttpClient, limiter: RateLimiter): Promise<StaticEntry[]> {
  if (staticCache && Date.now() - staticCache.at < 12 * 60 * 60 * 1000) return staticCache.entries;
  await limiter.acquire();
  const response = await http.request(`${CDN}/api/trade2/data/static`, { headers: tradeHeaders() });
  limiter.observe(response.headers);
  if (response.status >= 400) return [];
  const payload = JSON.parse(response.body) as { result?: { entries?: { id?: string; text?: string }[] }[] };
  const entries: StaticEntry[] = [];
  for (const group of payload.result ?? []) {
    for (const entry of group.entries ?? []) {
      if (entry.id && entry.text) entries.push({ id: entry.id, text: entry.text });
    }
  }
  staticCache = { at: Date.now(), entries };
  return entries;
}
