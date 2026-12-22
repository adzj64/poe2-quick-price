import { scaledMin } from "./relax";
import type { RelaxPlan } from "./relax";
import { altStat, matchStat } from "./stats";
import type { ParsedItem, ParsedMod, StatEntry } from "./types";

export interface QueryMod {
  text: string;
  pattern: string;
  statId?: string;
  min: number;
  kind: ParsedMod["kind"];
}

export interface TradeQuery {
  body: unknown;
  mods: QueryMod[];
}

/** One trade-site search body for a relax step. */
export function buildTradeQuery(
  item: ParsedItem,
  plan: RelaxPlan,
  selected: ParsedMod[],
  catalog: StatEntry[],
): TradeQuery {
  const chosen = plan.modCount > 0 && plan.ratio > 0 ? selected.slice(0, plan.modCount) : [];
  const mods: QueryMod[] = [];
  const filters = [];
  const equipment: Record<string, unknown> = {};
  for (const mod of chosen) {
    const rolled = mod.values[0] ?? 0;
    // Granted skill levels and +level of skills are exact. Scaling 18 down to 16 prices the wrong roll.
    const min = keepsExactLevel(mod) ? Math.round(rolled) : scaledMin(rolled, plan.ratio);
    if (min <= 0) continue;
    if (mod.pattern === "equipment.ev" || mod.pattern === "equipment.ar" || mod.pattern === "equipment.es") {
      const id = mod.pattern.split(".")[1];
      equipment[id] = { min };
      mods.push({ text: mod.text, pattern: mod.pattern, statId: id, min, kind: mod.kind });
      continue;
    }
    let stat = mod.statId
      ? catalog.find((entry) => entry.id === mod.statId) ?? { id: mod.statId, text: mod.pattern, group: mod.statGroup ?? "explicit" }
      : matchStat(mod.pattern, mod.kind, item.category, catalog);
    if (plan.useAltStats && stat) stat = altStat(stat, mod.pattern, catalog) ?? stat;
    mods.push({ text: mod.text, pattern: mod.pattern, statId: stat?.id, min, kind: mod.kind });
    if (stat) filters.push({ id: stat.id, value: { min }, disabled: false });
  }

  const query: Record<string, unknown> = {
    status: { option: "available" },
    stats: [{ type: "and", filters }],
  };

  if (item.rarity === "Unique" && item.name) query.name = item.name;
  const type = tradeType(item);
  if (type) query.type = type;

  const typeFilters: Record<string, unknown> = {};
  if (["Normal", "Magic", "Rare", "Unique"].includes(item.rarity)) {
    typeFilters.rarity = { option: item.rarity.toLowerCase() };
  }
  if (item.itemLevel && plan.ilvlDelta < 50) {
    typeFilters.ilvl = { min: Math.max(1, item.itemLevel - plan.ilvlDelta) };
  }
  if (plan.useQuality && item.category === "weapon" && item.quality !== undefined && item.quality >= 16) {
    typeFilters.quality = { min: scaledMin(item.quality, 0.85) };
  }

  const misc: Record<string, unknown> = {};
  if (item.corrupted && plan.useCorruption) misc.corrupted = { option: "true" };
  if (item.gemLevel) misc.gem_level = { min: item.gemLevel };

  if (plan.useSockets && item.sockets >= 2) equipment.rune_sockets = { min: item.sockets };

  const mapFilters: Record<string, unknown> = {};
  if (item.waystoneTier) mapFilters.map_tier = { min: item.waystoneTier };

  const grouped: Record<string, unknown> = {};
  if (Object.keys(typeFilters).length) grouped.type_filters = { filters: typeFilters };
  if (Object.keys(misc).length) grouped.misc_filters = { filters: misc };
  if (Object.keys(equipment).length) grouped.equipment_filters = { filters: equipment };
  if (Object.keys(mapFilters).length) grouped.map_filters = { filters: mapFilters };
  if (Object.keys(grouped).length) query.filters = grouped;

  return { body: { query, sort: { price: "asc" } }, mods };
}

function keepsExactLevel(mod: ParsedMod): boolean {
  return mod.kind === "skill" || /grants skill:/i.test(mod.pattern) || /level of all/i.test(mod.pattern);
}

function tradeType(item: ParsedItem): string | undefined {
  if (item.itemClass.toLowerCase().includes("waystone")) return "Waystone";
  const base = item.baseType.trim();
  return base || undefined;
}
