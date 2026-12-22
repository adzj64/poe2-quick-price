import { scaledMin, startingCountMin } from "./relax";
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
  /** Stat filters inside the count group. Equipment filters such as evasion are separate. */
  pool: number;
  countMin: number;
  /** True when the count group is only filler, and the price mods are required separately. */
  fillerCount: boolean;
}

/** One trade-site search body for a relax step. */
export function buildTradeQuery(
  item: ParsedItem,
  plan: RelaxPlan,
  selected: ParsedMod[],
  catalog: StatEntry[],
): TradeQuery {
  const chosen = plan.modCount > 0 && plan.ratio > 0 ? selected : [];
  const mods: QueryMod[] = [];
  const filters: { id: string; value: { min: number }; disabled: boolean }[] = [];
  const filterScores: number[] = [];
  const equipment: Record<string, unknown> = {};
  for (const mod of chosen) {
    const rolled = searchedRoll(mod);
    // Granted skill levels and +level of skills are exact. Scaling 18 down to 16 prices the wrong roll.
    let min = keepsExactLevel(mod) ? Math.round(rolled) : scaledMin(rolled, plan.ratio);
    // Added damage is filtered on the average of the two rolls, same as the trade site.
    if (isAddedDamage(mod)) min = Math.floor(min);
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
    if (stat) {
      filters.push({ id: stat.id, value: { min }, disabled: false });
      filterScores.push("score" in mod && typeof mod.score === "number" ? mod.score : 1);
    }
  }

  const pool = filters.length;
  // Score-0 lines such as a ring's attributes stay in the search, but they cannot
  // stand in for the damage and leech rolls. Those stay required, and the count
  // applies to the filler. Otherwise every real mod is in one count group.
  const filler = filters.filter((_, index) => filterScores[index] === 0);
  const required = filters.filter((_, index) => filterScores[index] !== 0);
  const split = item.rarity !== "Unique" && filler.length > 0 && required.length >= 1;
  const countFilters = split ? filler : filters;
  const countPool = countFilters.length;
  // Filler stays in the query, but the first search only asks for one of those lines.
  // Requiring every attribute on Skull Finger left a single listing.
  const defaultMin = split ? Math.min(1, countPool) : startingCountMin(countPool);
  const countMin = Math.min(countPool, plan.countMin ?? defaultMin);
  const stats: Record<string, unknown>[] = [];
  if (item.rarity === "Unique" || countPool === 0 || (split && countMin <= 0)) {
    stats.push({ type: "and", filters: split ? required : filters });
  } else if (split) {
    stats.push({ type: "and", filters: required });
    stats.push({ type: "count", value: { min: countMin }, filters: countFilters });
  } else {
    stats.push({ type: "count", value: { min: countMin }, filters });
  }
  const query: Record<string, unknown> = {
    status: { option: "available" },
    stats,
  };

  if (item.rarity === "Unique" && item.name) query.name = item.name;
  // A rare is priced against the slot, the way a buyer searches. Locking the base
  // (Engraved Bracers) hid the glove listings that still had the same mods.
  const type = item.rarity === "Unique" ? tradeType(item) : undefined;
  if (type) query.type = type;

  const typeFilters: Record<string, unknown> = {};
  if (["Normal", "Magic", "Rare", "Unique"].includes(item.rarity)) {
    typeFilters.rarity = { option: item.rarity.toLowerCase() };
  }
  if (item.rarity !== "Unique") {
    const category = tradeCategory(item.itemClass);
    if (category) typeFilters.category = { option: category };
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

  return {
    body: { query, sort: { price: "asc" } },
    mods,
    pool: split ? countPool : pool,
    countMin: item.rarity === "Unique" ? pool : Math.max(0, countMin),
    fillerCount: split,
  };
}

function keepsExactLevel(mod: ParsedMod): boolean {
  return mod.kind === "skill" || /grants skill:/i.test(mod.pattern) || /level of all/i.test(mod.pattern);
}

function isAddedDamage(mod: ParsedMod): boolean {
  return /^adds # to #/i.test(mod.pattern) && mod.values.length >= 2;
}

/** Added-damage lines are searched on the average roll. Other lines use the first value. */
function searchedRoll(mod: ParsedMod): number {
  if (isAddedDamage(mod)) return (mod.values[0] + mod.values[1]) / 2;
  return mod.values[0] ?? 0;
}

function tradeType(item: ParsedItem): string | undefined {
  if (item.itemClass.toLowerCase().includes("waystone")) return "Waystone";
  const base = item.baseType.trim();
  return base || undefined;
}

/** PoE 2 trade category ids, from `/api/trade2/data/filters`. */
export function tradeCategory(itemClass: string): string | undefined {
  const name = itemClass.toLowerCase();
  if (name.includes("glove")) return "armour.gloves";
  if (name.includes("boot")) return "armour.boots";
  if (name.includes("helmet")) return "armour.helmet";
  if (name.includes("body")) return "armour.chest";
  if (name.includes("quiver")) return "armour.quiver";
  if (name.includes("focus") || name.includes("foci")) return "armour.focus";
  if (name.includes("buckler")) return "armour.buckler";
  if (name.includes("shield")) return "armour.shield";
  if (name.includes("ring")) return "accessory.ring";
  if (name.includes("amulet")) return "accessory.amulet";
  if (name.includes("belt")) return "accessory.belt";
  if (name.includes("jewel")) return "jewel";
  if (name.includes("waystone")) return "map.waystone";
  if (name.includes("crossbow")) return "weapon.crossbow";
  if (name.includes("bow")) return "weapon.bow";
  if (name.includes("quarterstaff") || name.includes("quarterstaves") || name.includes("warstaff") || name.includes("warstaves")) {
    return "weapon.warstaff";
  }
  if (name.includes("wand")) return "weapon.wand";
  if (name.includes("sceptre")) return "weapon.sceptre";
  if (name.includes("staff") || name.includes("staves")) return "weapon.staff";
  if (name.includes("claw")) return "weapon.claw";
  if (name.includes("dagger")) return "weapon.dagger";
  if (name.includes("spear")) return "weapon.spear";
  if (name.includes("flail")) return "weapon.flail";
  if (name.includes("talisman")) return "weapon.talisman";
  if (name.includes("sword")) return name.includes("two") ? "weapon.twosword" : "weapon.onesword";
  if (name.includes("axe")) return name.includes("two") ? "weapon.twoaxe" : "weapon.oneaxe";
  if (name.includes("mace")) return name.includes("two") ? "weapon.twomace" : "weapon.onemace";
  return undefined;
}
