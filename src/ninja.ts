import { tradeHeaders } from "./http";
import { moneyFromExalted, type Money, type Rates } from "./money";
import type { HttpClient, ParsedItem } from "./types";

const NINJA = "https://poe.ninja/poe2/api/economy";

/**
 * Every exchange category poe.ninja documents for PoE 2.
 * https://poe.ninja/docs/api (PoE 2 type table, fetched 15 Dec 2026).
 */
export const NINJA_TYPES = [
  "Currency",
  "Fragments",
  "Abyss",
  "UncutGems",
  "LineageSupportGems",
  "Essences",
  "SoulCores",
  "Idols",
  "Runes",
  "Ritual",
  "Expedition",
  "Delirium",
  "Breach",
  "Verisium",
  "Forgemarks",
] as const;

const TYPES_BY_HINT: { test: (item: ParsedItem) => boolean; types: string[] }[] = [
  { test: (item) => /bone|collarbone|jawbone|cranium|rib|abyss/i.test(item.name), types: ["Abyss"] },
  { test: (item) => /socketable/i.test(item.itemClass) && /rune/i.test(item.name), types: ["Runes"] },
  { test: (item) => /soul core/i.test(item.name), types: ["SoulCores"] },
  { test: (item) => /omen/i.test(item.itemClass) || /omen/i.test(item.name), types: ["Ritual"] },
  { test: (item) => /uncut|gem/i.test(item.itemClass) || item.rarity === "Gem", types: ["UncutGems", "LineageSupportGems"] },
  { test: (item) => /essence/i.test(item.name), types: ["Essences"] },
  { test: (item) => /logbook|expedition|saga|coinage/i.test(item.name), types: ["Expedition"] },
  { test: (item) => /emotion|delirium/i.test(item.name), types: ["Delirium"] },
  { test: (item) => /catalyst|breach/i.test(item.name), types: ["Breach"] },
  { test: (item) => /crest of the|verisium/i.test(item.name), types: ["Verisium"] },
  { test: (item) => /forgemark|bloodmark/i.test(item.name), types: ["Forgemarks"] },
  { test: (item) => /idol/i.test(item.name) || /idol/i.test(item.itemClass), types: ["Idols"] },
  { test: (item) => /ultimatum/i.test(item.name), types: ["Fragments"] },
  { test: () => true, types: ["Currency", "Fragments"] },
];

interface NinjaLine {
  id: string;
  name: string;
  detailsId: string;
  primaryValue: number;
  type: string;
}

interface CacheEntry {
  at: number;
  lines: NinjaLine[];
  rates: Rates;
}

const cache = new Map<string, CacheEntry>();
const TTL_MS = 30 * 60 * 1000;

export interface NinjaPrice {
  name: string;
  perUnit: Money;
  stack: Money;
  stackSize: number;
  rates: Rates;
  detailsId: string;
  type: string;
  sourceUrl: string;
}

export async function lookupStackable(
  item: ParsedItem,
  league: string,
  http: HttpClient,
): Promise<NinjaPrice | null> {
  const wanted = item.name.trim().toLowerCase();
  const types = typesFor(item);
  let rates: Rates | null = null;
  for (const type of types) {
    const overview = await loadOverview(league, type, http);
    rates = overview.rates;
    const line = overview.lines.find((entry) => entry.name.toLowerCase() === wanted);
    if (!line || !rates) continue;
    const stackSize = item.stackSize && item.stackSize > 0 ? item.stackSize : 1;
    const unitEx = line.primaryValue * rates.exaltedPerDivine;
    return {
      name: line.name,
      perUnit: moneyFromExalted(unitEx, rates),
      stack: moneyFromExalted(unitEx * stackSize, rates),
      stackSize,
      rates,
      detailsId: line.detailsId,
      type,
      sourceUrl: ninjaItemUrl(league, type, line.detailsId),
    };
  }
  return null;
}

export async function loadRates(league: string, http: HttpClient): Promise<Rates> {
  const overview = await loadOverview(league, "Currency", http);
  return overview.rates;
}

export function typesFor(item: ParsedItem): string[] {
  const list: string[] = [];
  for (const hint of TYPES_BY_HINT) {
    if (!hint.test(item)) continue;
    for (const type of hint.types) if (!list.includes(type)) list.push(type);
  }
  for (const type of NINJA_TYPES) if (!list.includes(type)) list.push(type);
  return list;
}

async function loadOverview(league: string, type: string, http: HttpClient): Promise<CacheEntry> {
  const key = `${league}\n${type}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit;
  const url = `${NINJA}/exchange/current/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`;
  const response = await http.request(url, { headers: tradeHeaders() });
  if (response.status >= 400) {
    if (type !== "Currency" && response.status < 500) {
      return { at: 0, lines: [], rates: { exaltedPerDivine: 1, chaosPerDivine: 0, divinePerUnit: new Map() } };
    }
    throw new Error(`poe.ninja ${type} returned ${response.status}`);
  }
  const payload = JSON.parse(response.body) as {
    core?: { rates?: { exalted?: number; chaos?: number } };
    lines?: { id?: string; primaryValue?: number }[];
    items?: { id?: string; name?: string; detailsId?: string }[];
  };
  const names = new Map((payload.items ?? []).map((item) => [item.id, item]));
  const lines: NinjaLine[] = [];
  for (const line of payload.lines ?? []) {
    const meta = names.get(line.id);
    if (!line.id || !meta?.name || line.primaryValue === undefined) continue;
    lines.push({
      id: line.id,
      name: meta.name,
      detailsId: meta.detailsId || line.id,
      primaryValue: line.primaryValue,
      type,
    });
  }
  const divinePerUnit = new Map<string, number>([["divine", 1]]);
  for (const line of lines) divinePerUnit.set(line.id.toLowerCase(), line.primaryValue);
  const chaosPrimary = divinePerUnit.get("chaos");
  const chaosRate = payload.core?.rates?.chaos;
  const entry: CacheEntry = {
    at: Date.now(),
    lines,
    rates: {
      exaltedPerDivine: payload.core?.rates?.exalted || 1,
      // core.rates.chaos is chaos per divine. The Chaos Orb line is the same rate as divines per orb.
      chaosPerDivine: chaosRate && chaosRate > 0 ? chaosRate : chaosPrimary && chaosPrimary > 0 ? 1 / chaosPrimary : 0,
      divinePerUnit,
    },
  };
  cache.set(key, entry);
  return entry;
}

function ninjaItemUrl(league: string, type: string, detailsId: string): string {
  const slug = league.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const folder = type === "Currency" ? "currency" : type.toLowerCase();
  return `https://poe.ninja/poe2/economy/${slug}/${folder}/${detailsId}`;
}

/** Test hook. */
export function clearNinjaCache() {
  cache.clear();
}
