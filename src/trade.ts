import { tradeHeaders } from "./http";
import { toExalted, type Rates } from "./money";
import { buildTradeQuery } from "./query";
import { RateLimiter } from "./rateLimit";
import { buildRelaxPlans } from "./relax";
import { parseStatCatalog } from "./stats";
import { MAX_SEARCHES, MIN_LISTINGS, type HttpClient, type HttpResponse, type ParsedItem, type ParsedMod, type StatEntry } from "./types";
import type { QueryMod } from "./query";
import type { RelaxPlan } from "./relax";

const TRADE = "https://www.pathofexile.com";
const CDN = "https://web.poecdn.com";

export class TradeError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: string,
    readonly headers: Record<string, string> = {},
    readonly logPath?: string,
  ) {
    super(message);
  }
}

/** 403 from the trade site, or a Cloudflare challenge page. */
export function isTradeBlocked(status: number, headers: Record<string, string>, body: string): boolean {
  if (status === 403) return true;
  const lower: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) lower[key.toLowerCase()] = value.toLowerCase();
  if (lower["cf-mitigated"]?.includes("challenge")) return true;
  return /just a moment|attention required|cf-browser-verification/i.test(body);
}

export function tradeFailureMessage(error: TradeError): string {
  if (error.status === 429) {
    return "The trade site asked us to slow down. Wait a moment and press the hotkey again.";
  }
  if (isTradeBlocked(error.status, error.headers, error.body)) {
    const saved = error.logPath ? ` Details were saved to ${error.logPath}.` : "";
    return `The trade site blocked this request.${saved}`;
  }
  return error.status > 0 ? `${error.message}.` : error.message;
}

function httpFailure(what: string, response: HttpResponse): TradeError {
  return new TradeError(`${what} ${response.status}`, response.status, response.body, response.headers, response.logPath);
}

export interface ListingPrice {
  exalted: number;
  amount: number;
  currency: string;
  account?: string;
}

export interface TradeSearch {
  queryId: string;
  total: number;
  url: string;
  planIndex: number;
  plansTried: number;
  mods: QueryMod[];
  listings: ListingPrice[];
  /** High means at least MIN_LISTINGS while every anchor mod was still required. */
  confidence: "high" | "low";
}

interface SearchResponse {
  id?: string;
  total?: number;
  result?: string[];
  error?: { message?: string };
}

let statCache: { at: number; entries: StatEntry[] } | null = null;
const searchCache = new Map<string, { at: number; payload: SearchResponse }>();
const STAT_TTL = 12 * 60 * 60 * 1000;
const SEARCH_TTL = 10 * 60 * 1000;

export async function loadStatCatalog(http: HttpClient, limiter: RateLimiter): Promise<StatEntry[]> {
  if (statCache && Date.now() - statCache.at < STAT_TTL) return statCache.entries;
  await limiter.acquire();
  const response = await http.request(`${CDN}/api/trade2/data/stats`, { headers: tradeHeaders() });
  limiter.observe(response.headers);
  if (response.status >= 400) throw httpFailure("Stat data", response);
  const entries = parseStatCatalog(JSON.parse(response.body));
  statCache = { at: Date.now(), entries };
  return entries;
}

/** Three real listings are enough to price. Do not keep loosening past that. */
export const ENOUGH_LISTINGS = 3;

export async function searchItem(options: {
  item: ParsedItem;
  selected: ParsedMod[];
  league: string;
  http: HttpClient;
  limiter: RateLimiter;
  rates: Rates;
  catalog: StatEntry[];
  signal?: AbortSignal;
  /** Extra T1/T2, damage, leech, or resist mods to add when the first search is too broad. */
  tightenWith?: ParsedMod[];
}): Promise<TradeSearch> {
  let selected = options.selected;
  const plans = buildRelaxPlans(selected).slice(0, MAX_SEARCHES);
  let fallback: { index: number; mods: QueryMod[]; payload: SearchResponse; total: number; confidence: "high" | "low" } | null =
    null;
  let last: { index: number; mods: QueryMod[]; payload: SearchResponse; total: number } | null = null;

  for (let index = 0; index < plans.length; index++) {
    throwIfAborted(options.signal);
    const plan = { ...plans[index], modCount: Math.min(plans[index].modCount, selected.length) };
    if (index > 0 && plans[index].modCount > selected.length) plan.modCount = selected.length;
    const built = buildTradeQuery(options.item, plan, selected, options.catalog);
    const body = JSON.stringify(built.body);
    const payload = await postSearch(options.league, body, options.http, options.limiter, options.signal);
    const total = payload.total ?? payload.result?.length ?? 0;
    last = { index, mods: built.mods, payload, total };
    if (index === 0 && total > 200 && options.tightenWith?.length && index + 1 < MAX_SEARCHES) {
      const extra = options.tightenWith.filter((mod) => !selected.some((kept) => kept.pattern === mod.pattern && kept.text === mod.text));
      if (extra.length) {
        selected = [...selected, ...extra].slice(0, 8);
        plans[index + 1] = { ...plans[index + 1], modCount: selected.length, ratio: 0.9 };
      }
    }
    if (payload.error || total <= 0) continue;
    const droppedAnchor = selected.slice(plan.modCount).some((mod) => mod.anchor) || plan.useAltStats;
    const confidence: "high" | "low" = !droppedAnchor && total >= MIN_LISTINGS ? "high" : "low";
    const step = { index, mods: built.mods, payload, total, confidence };
    if (total >= ENOUGH_LISTINGS && total <= 200) return await finishSearch(step, options, confidence);
    if (total >= ENOUGH_LISTINGS && !(index === 0 && total > 200 && options.tightenWith?.length)) {
      return await finishSearch(step, options, confidence);
    }
    if (!fallback) fallback = step;
  }
  if (fallback) return await finishSearch(fallback, options, fallback.confidence);
  if (last) {
    return {
      queryId: last.payload.id ?? "",
      total: last.total,
      url: tradeUrl(options.league, last.payload.id),
      planIndex: last.index,
      plansTried: last.index + 1,
      mods: last.mods,
      listings: [],
      confidence: "low",
    };
  }
  throw new TradeError("No comparable listings.", 0, "");
}

async function finishSearch(
  step: { index: number; mods: QueryMod[]; payload: SearchResponse; total: number },
  options: { http: HttpClient; limiter: RateLimiter; rates: Rates; league: string; signal?: AbortSignal },
  confidence: "high" | "low",
): Promise<TradeSearch> {
  const listings = await fetchPrices(step.payload, options);
  return {
    queryId: step.payload.id ?? "",
    total: step.total,
    url: tradeUrl(options.league, step.payload.id),
    planIndex: step.index,
    plansTried: step.index + 1,
    mods: step.mods,
    listings,
    confidence,
  };
}

async function postSearch(
  league: string,
  body: string,
  http: HttpClient,
  limiter: RateLimiter,
  signal?: AbortSignal,
): Promise<SearchResponse> {
  const cacheKey = `${league}\n${body}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < SEARCH_TTL) return cached.payload;
  const url = `${TRADE}/api/trade2/search/poe2/${encodeURIComponent(league)}`;
  throwIfAborted(signal);
  await limiter.acquire();
  throwIfAborted(signal);
  const response = await http.request(url, {
    method: "POST",
    headers: tradeHeaders({ "Content-Type": "application/json", Referer: "https://www.pathofexile.com/trade2" }),
    body,
    signal,
  });
  limiter.observe(response.headers);
  if (response.status === 429 || response.status === 503) {
    throwIfAborted(signal);
    await limiter.acquire();
    throwIfAborted(signal);
    const retry = await http.request(url, {
      method: "POST",
      headers: tradeHeaders({ "Content-Type": "application/json", Referer: "https://www.pathofexile.com/trade2" }),
      body,
      signal,
    });
    limiter.observe(retry.headers);
    if (retry.status >= 400) throw httpFailure("Trade search", retry);
    const payload = JSON.parse(retry.body) as SearchResponse;
    searchCache.set(cacheKey, { at: Date.now(), payload });
    return payload;
  }
  if (response.status >= 400) throw httpFailure("Trade search", response);
  const payload = JSON.parse(response.body) as SearchResponse;
  searchCache.set(cacheKey, { at: Date.now(), payload });
  return payload;
}

async function fetchPrices(
  payload: SearchResponse,
  options: { http: HttpClient; limiter: RateLimiter; rates: Rates; signal?: AbortSignal },
): Promise<ListingPrice[]> {
  const ids = (payload.result ?? []).slice(0, 10);
  if (!payload.id || ids.length === 0) return [];
  const url = `${TRADE}/api/trade2/fetch/${ids.join(",")}?query=${encodeURIComponent(payload.id)}&realm=poe2`;
  throwIfAborted(options.signal);
  await options.limiter.acquire();
  throwIfAborted(options.signal);
  const response = await options.http.request(url, {
    headers: tradeHeaders({ Referer: "https://www.pathofexile.com/trade2" }),
    signal: options.signal,
  });
  options.limiter.observe(response.headers);
  if (response.status >= 400) throw httpFailure("Trade fetch", response);
  const data = JSON.parse(response.body) as {
    result?: { listing?: { price?: { amount?: number; currency?: string }; account?: { name?: string } } }[];
  };
  const listings: ListingPrice[] = [];
  for (const row of data.result ?? []) {
    const price = row.listing?.price;
    if (!price?.currency || price.amount === undefined) continue;
    const exalted = toExalted(price.amount, price.currency, options.rates);
    if (exalted === null) continue;
    listings.push({
      exalted,
      amount: price.amount,
      currency: price.currency,
      account: row.listing?.account?.name,
    });
  }
  listings.sort((a, b) => a.exalted - b.exalted);
  return listings;
}

export function tradeUrl(league: string, queryId: string | undefined): string {
  const leaguePath = encodeURIComponent(league);
  if (!queryId) return `https://www.pathofexile.com/trade2/search/poe2/${leaguePath}`;
  return `https://www.pathofexile.com/trade2/search/poe2/${leaguePath}/${queryId}`;
}

export function clearTradeCache() {
  statCache = null;
  searchCache.clear();
}

export function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new TradeError("Price check cancelled.", 0, "");
}
