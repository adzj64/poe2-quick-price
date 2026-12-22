import { lookupExchange } from "./exchange";
import { parseTradeLeagues, parseNinjaLeagues, pickSoftcoreLeague, type League } from "./leagues";
import { loadRates, lookupStackable } from "./ninja";
import { tradeHeaders } from "./http";
import { comparableFloor, median, moneyFromExalted, undercutExalted, type Money, type Rates } from "./money";
import { selectMods } from "./mods";
import { parseItem } from "./parser";
import { RateLimiter } from "./rateLimit";
import { loadStatCatalog, searchItem, TradeError, tradeFailureMessage } from "./trade";
import type { QueryMod } from "./query";
import type { HttpClient, ParsedItem } from "./types";

const CDN = "https://web.poecdn.com";
const NINJA_LEAGUES = "https://poe.ninja/poe2/api/economy/leagues";
let leagueCache: { at: number; leagues: League[] } | null = null;
const PRICE_TTL = 3 * 60 * 1000;
const priceCache = new Map<string, { at: number; result: PriceResult }>();

export interface PriceQuote {
  ok: true;
  item: ParsedItem;
  league: string;
  source: "ninja" | "trade";
  listAt: Money;
  low?: Money;
  median?: Money;
  high?: Money;
  /** Community price of one unit, when the item is a stackable. */
  unit?: Money;
  stackSize?: number;
  mods: QueryMod[];
  countMin?: number;
  pool?: number;
  listings: number;
  total: number;
  relaxedSteps: number;
  tradeUrl: string;
  note?: string;
}

export interface PriceFailure {
  ok: false;
  error: string;
  item?: ParsedItem;
  league?: string;
  mods: QueryMod[];
  countMin?: number;
  pool?: number;
  tradeUrl?: string;
}

export type PriceResult = PriceQuote | PriceFailure;

export async function fetchLeagues(http: HttpClient, limiter: RateLimiter): Promise<League[]> {
  if (leagueCache && Date.now() - leagueCache.at < 60 * 60 * 1000) return leagueCache.leagues;
  await limiter.acquire();
  const response = await http.request(`${CDN}/api/trade2/data/leagues`, { headers: tradeHeaders() });
  limiter.observe(response.headers);
  if (response.status < 400) {
    const leagues = parseTradeLeagues(JSON.parse(response.body));
    if (leagues.length) {
      leagueCache = { at: Date.now(), leagues };
      return leagues;
    }
  }
  const fallback = await http.request(NINJA_LEAGUES, { headers: tradeHeaders() });
  if (fallback.status >= 400) {
    throw new Error(`Could not load leagues (trade ${response.status}, poe.ninja ${fallback.status})`);
  }
  const leagues = parseNinjaLeagues(JSON.parse(fallback.body));
  if (leagues.length) leagueCache = { at: Date.now(), leagues };
  return leagues;
}

export async function priceCheck(
  text: string,
  league: string | undefined,
  http: HttpClient,
  limiter: RateLimiter = new RateLimiter(),
  signal?: AbortSignal,
): Promise<PriceResult> {
  const cacheKey = `${league ?? ""}\n${text}`;
  const cached = priceCache.get(cacheKey);
  if (cached && Date.now() - cached.at < PRICE_TTL) return cached.result;

  const item = parseItem(text);
  if (!item) return { ok: false, error: "Clipboard is not a Path of Exile 2 item.", mods: [] };
  if (signal?.aborted) return { ok: false, error: "Price check cancelled.", item, mods: [] };

  let leagues: League[];
  try {
    leagues = await fetchLeagues(http, limiter);
  } catch (error) {
    return { ok: false, error: errorMessage(error), item, mods: [] };
  }
  const chosen = league && leagues.some((entry) => entry.id === league) ? league : pickSoftcoreLeague(leagues);

  if (item.stackable || item.rarity === "Gem" || item.category === "waystone" && item.rarity === "Normal") {
    try {
      const hit = await lookupStackable(item, chosen, http);
      if (hit) {
        const anchor = hit.stack.exalted;
        return {
          ok: true,
          item,
          league: chosen,
          source: "ninja",
          listAt: moneyFromExalted(undercutExalted(anchor), hit.rates),
          unit: hit.perUnit,
          stackSize: hit.stackSize,
          low: hit.stack,
          median: hit.stack,
          high: hit.stack,
          mods: [],
          listings: 0,
          total: 0,
          relaxedSteps: 0,
          tradeUrl: hit.sourceUrl,
          note: `poe.ninja ${hit.type} average. List price is 5% under that, for a quick sale.`,
        };
      }
    } catch (error) {
      if (!item.stackable) {
        /* A gem can still be priced on the trade site. */
      } else {
        return { ok: false, error: errorMessage(error), item, league: chosen, mods: [] };
      }
    }
    if (item.stackable) {
      try {
        const rates = await loadRates(chosen, http);
        const exchanged = await lookupExchange(item, chosen, http, limiter, rates);
        if (exchanged) {
          return {
            ok: true,
            item,
            league: chosen,
            source: "trade",
            listAt: moneyFromExalted(undercutExalted(exchanged.stack.exalted), rates),
            unit: exchanged.perUnit,
            stackSize: exchanged.stackSize,
            low: exchanged.stack,
            median: exchanged.stack,
            high: exchanged.stack,
            mods: [],
            listings: 1,
            total: 1,
            relaxedSteps: 0,
            tradeUrl: exchanged.tradeUrl,
            note: `No poe.ninja price. Trade exchange, cheapest offer with ${exchanged.stock} in stock.`,
          };
        }
      } catch (error) {
        return { ok: false, error: errorMessage(error), item, league: chosen, mods: [] };
      }
      return {
        ok: false,
        error: `No poe.ninja or exchange price for ${item.name} in ${chosen}.`,
        item,
        league: chosen,
        mods: [],
      };
    }
  }

  let rates: Rates;
  try {
    rates = await loadRates(chosen, http);
  } catch (error) {
    return { ok: false, error: errorMessage(error), item, league: chosen, mods: [] };
  }

  const selected = selectMods(item);
  try {
    const catalog = await loadStatCatalog(http, limiter);
    const found = await searchItem({
      item,
      selected,
      league: chosen,
      http,
      limiter,
      rates,
      catalog,
      signal,
    });
    if (found.listings.length === 0) {
      return {
        ok: false,
        error: found.total === 0 ? "No comparable listings." : "Listings came back without a price.",
        item,
        league: chosen,
        mods: found.mods,
        countMin: found.countMin,
        pool: found.pool,
        tradeUrl: found.url,
      };
    }
    const values = found.listings.map((listing) => listing.exalted);
    const floor = comparableFloor(values);
    const high = values[values.length - 1] ?? floor;
    const mid = median(values);
    const steps = found.plansTried;
    const widened = steps > 1 ? `Widened the search ${steps - 1} time${steps - 1 === 1 ? "" : "s"}, keeping the best mods.` : "";
    const lowConfidence =
      found.confidence === "low"
        ? `Low confidence: ${found.listings.length} comparable listing${found.listings.length === 1 ? "" : "s"}. List price is the cheapest of those.`
        : "";
    const quote: PriceResult = {
      ok: true,
      item,
      league: chosen,
      source: "trade",
      listAt: moneyFromExalted(undercutExalted(floor), rates),
      low: moneyFromExalted(floor, rates),
      median: moneyFromExalted(mid, rates),
      high: moneyFromExalted(high, rates),
      mods: found.mods,
      countMin: found.countMin,
      pool: found.pool,
      listings: found.listings.length,
      total: found.total,
      relaxedSteps: Math.max(0, steps - 1),
      tradeUrl: found.url,
      note: [widened, lowConfidence].filter(Boolean).join(" ") || undefined,
    };
    priceCache.set(cacheKey, { at: Date.now(), result: quote });
    return quote;
  } catch (error) {
    if (signal?.aborted || (error instanceof TradeError && error.message === "Price check cancelled.")) {
      return { ok: false, error: "Price check cancelled.", item, league: chosen, mods: [] };
    }
    const mods = selected.map((mod) => ({
      text: mod.text,
      pattern: mod.pattern,
      min: 0,
      kind: mod.kind,
    }));
    return { ok: false, error: errorMessage(error), item, league: chosen, mods };
  }
}

export function clearPriceCache() {
  priceCache.clear();
}

function errorMessage(error: unknown): string {
  if (error instanceof TradeError) return tradeFailureMessage(error);
  return error instanceof Error ? error.message : String(error);
}
