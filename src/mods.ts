import type { Category, ParsedItem, ParsedMod } from "./types";

const MIN_SCORE = 50;
/** Kept even when the search has to loosen. Resist-only leftovers are not this. */
const ANCHOR_SCORE = 80;

export interface RankedMod extends ParsedMod {
  score: number;
  anchor: boolean;
  protected: boolean;
}

export type ScoreItem = {
  itemClass: string;
  category: Category;
  mods: ParsedMod[];
  rarity?: string;
  evasion?: number;
  armour?: number;
  energyShield?: number;
};

/**
 * Rank mods by what the slot pays for, then by tier (T1 above T5).
 * Two or more elemental resists become one total-resistance pseudo.
 * The best added-damage line is kept; a much smaller second line is not.
 */
export function selectMods(item: ScoreItem): RankedMod[] {
  return rankMods(item).slice(0, 8);
}

/** Every mod worth searching, before the search cap. */
export function rankMods(item: ScoreItem): RankedMod[] {
  // A socketed rune is not a unique roll. Pricing the unique on that rune skews the comps.
  const rolls = item.rarity === "Unique" ? item.mods.filter((mod) => mod.kind !== "rune") : item.mods;
  const prepared = withPseudos(rolls);
  let ranked = prepared
    .map((mod) => scoreOne(item, mod))
    .filter((mod) => mod.score >= MIN_SCORE);
  ranked = demoteWeakerDamage(ranked);
  ranked.push(...defenceMods(item));
  ranked.sort((a, b) => Number(b.protected) - Number(a.protected) || b.score - a.score);
  return ranked;
}

export function scoreMod(item: Pick<ScoreItem, "itemClass" | "category">, mod: ParsedMod): number {
  return scoreOne(item, mod).score;
}

function scoreOne(item: Pick<ScoreItem, "itemClass" | "category">, mod: ParsedMod): RankedMod {
  const pattern = mod.pattern.toLowerCase();
  const has = (word: string) => pattern.includes(word);
  const slot = slotOf(item.itemClass);
  let score = 0;

  if (has("total elemental resistance")) score = Math.max(score, totalResScore(mod.values[0] ?? 0));
  else if (has("to fire resistance") || has("to cold resistance") || has("to lightning resistance")) {
    score = Math.max(score, 62);
  }
  if (has("to chaos resistance")) score = Math.max(score, 70);
  if (has("to all elemental resistances")) score = Math.max(score, 84);
  if (has("maximum life") && !has("minion")) score = Math.max(score, slot === "body" || slot === "jewellery" ? 96 : 88);
  if (has("to spirit") || has("increased spirit")) score = Math.max(score, 84);
  if (has("level of all")) score = Math.max(score, 98);
  if (mod.kind === "skill" || pattern.startsWith("grants skill:")) score = Math.max(score, 120);
  if (has("maximum mana")) score = Math.max(score, 32);

  if (has("movement speed") && slot === "boots") score = Math.max(score, 100);
  else if (has("movement speed")) score = Math.max(score, 24);

  if (has("attack speed")) {
    const weight = slot === "gloves" || slot === "weapon" || slot === "quiver" ? 100 : slot === "jewellery" ? 78 : 40;
    score = Math.max(score, weight);
  }
  if (has("adds # to #") && (has("attack") || slot === "weapon" || slot === "gloves" || slot === "quiver" || slot === "jewellery")) {
    score = Math.max(score, addedDamageScore(mod, slot));
  }
  if (has("leech") && (has("as mana") || has("as life")) && !has("against")) {
    score = Math.max(score, slot === "jewellery" || slot === "gloves" || slot === "weapon" || slot === "quiver" ? 94 : 64);
  }
  if (has("critical hit chance") && (slot === "weapon" || slot === "jewellery" || slot === "quiver")) {
    score = Math.max(score, 84);
  }
  if (has("spell damage") && (slot === "weapon" || slot === "jewellery" || slot === "focus")) score = Math.max(score, 86);

  if (slot === "body" || slot === "helmet" || slot === "boots" || slot === "shield") {
    if (has("energy shield") || has("evasion") || has("increased armour") || has("to armour")) score = Math.max(score, 64);
  }

  if (has("rarity of items found") && !has("map") && !has("per socket") && !has("low life")) {
    score = Math.max(score, slot === "jewellery" || slot === "jewel" ? 100 : 74);
  }
  if ((has("to evasion") || has("to armour") || has("to energy shield")) && slot === "jewellery") {
    const flat = mod.values[0] ?? 0;
    if (flat >= 50) score = Math.max(score, 98);
  }
  if (has("increased cold damage") || has("increased fire damage") || has("increased lightning damage")) {
    const roll = mod.values[0] ?? 0;
    if (roll >= 25 && (slot === "jewellery" || slot === "weapon" || slot === "quiver" || slot === "gloves")) {
      score = Math.max(score, 72);
    }
  }

  if (has("light radius") || has("stun threshold") || has("accuracy") || has("players ")) score = Math.min(score, 15);
  if (mod.kind === "rune" || mod.kind === "enchant") score = Math.round(score * 0.55);
  if (mod.kind === "desecrated" || mod.kind === "crafted") score = Math.max(score, 92);
  score = Math.round(score * tierFactor(mod.tier));
  const guard = isProtected(slot, pattern, mod, score);
  return { ...mod, score, anchor: score >= ANCHOR_SCORE || guard, protected: guard };
}

/** Mods a buyer pays for. See docs/slot-weights.md. Resist totals are anchors, not guards. */
function isProtected(slot: string, pattern: string, mod: ParsedMod, score: number): boolean {
  if (mod.kind === "desecrated" || mod.kind === "crafted") return true;
  if (mod.kind === "skill" || /^grants skill:/i.test(pattern)) return true;
  if (/^#% increased attack speed$/.test(pattern)) return slot === "gloves" || slot === "weapon" || slot === "quiver" || slot === "jewel";
  if (/^adds # to # .*damage to attacks$/.test(pattern) && score >= 70) return true;
  if (/leech #% of physical attack damage as (mana|life)$/.test(pattern) && (mod.tier ?? 3) <= 2) return true;
  if (/^# to level of all /.test(pattern)) return true;
  if (pattern === "#% increased movement speed" && slot === "boots") return true;
  if (pattern === "#% increased critical hit chance for attacks" || pattern === "#% increased critical hit chance for spells") {
    return (mod.values[0] ?? 0) >= 15;
  }
  if (pattern === "#% increased rarity of items found" && (slot === "jewellery" || slot === "jewel")) {
    return (mod.tier ?? 3) <= 2 || (mod.values[0] ?? 0) >= 14;
  }
  if (pattern === "# to maximum life" && (slot === "body" || slot === "helmet" || slot === "boots" || slot === "belt")) {
    return (mod.values[0] ?? 0) >= 60;
  }
  // A real resist total is what the buyer is paying for. Drop evasion or item level first.
  if (/total elemental resistance/.test(pattern)) return (mod.values[0] ?? 0) >= 55;
  if ((pattern === "# to evasion rating" || pattern === "# to armour" || pattern === "# to maximum energy shield") && slot === "jewellery") {
    return (mod.values[0] ?? 0) >= 50;
  }
  if ((pattern === "#% increased spell damage" || pattern === "#% increased cast speed") && (slot === "weapon" || slot === "focus" || slot === "shield")) {
    return true;
  }
  return false;
}

function slotOf(itemClass: string): string {
  const name = itemClass.toLowerCase();
  if (name.includes("glove")) return "gloves";
  if (name.includes("boot")) return "boots";
  if (name.includes("helmet")) return "helmet";
  if (name.includes("body")) return "body";
  if (name.includes("shield") || name.includes("buckler") || name.includes("foc")) return "shield";
  if (name.includes("quiver")) return "quiver";
  if (name.includes("ring") || name.includes("amulet") || name.includes("belt")) return "jewellery";
  if (/bow|crossbow|mace|axe|sword|spear|quarterstaff|staff|wand|sceptre|dagger|flail|claw/.test(name)) return "weapon";
  return "other";
}

function tierFactor(tier: number | undefined): number {
  if (tier === undefined) return 1;
  if (tier <= 1) return 1.2;
  if (tier === 2) return 1.1;
  if (tier === 3) return 1;
  if (tier === 4) return 0.82;
  return 0.68;
}

function totalResScore(total: number): number {
  if (total >= 80) return 90;
  if (total >= 55) return 84;
  if (total >= 35) return 72;
  return 58;
}

function addedDamageScore(mod: ParsedMod, slot: string): number {
  const average = mod.values.reduce((sum, value) => sum + value, 0) / Math.max(1, mod.values.length);
  const score = average >= 24 ? 96 : average >= 16 ? 86 : average >= 10 ? 68 : 42;
  if (slot !== "gloves" && slot !== "weapon" && slot !== "quiver" && slot !== "jewellery") return score - 20;
  return score;
}

/**
 * One flat damage line can be filler beside a much larger one.
 * Two or more attack flats are the item, including a smaller physical roll
 * next to fire and lightning, so they stay together.
 */
function demoteWeakerDamage(mods: RankedMod[]): RankedMod[] {
  const attacks = mods.filter((mod) => /adds # to #/i.test(mod.pattern) && /damage/i.test(mod.pattern));
  if (attacks.length !== 2) return mods;
  const best = Math.max(...attacks.map((mod) => mod.score));
  return mods
    .map((mod) => {
      if (!attacks.includes(mod) || mod.score >= best * 0.65) return mod;
      const average = mod.values.reduce((sum, value) => sum + value, 0) / Math.max(1, mod.values.length);
      if (average >= 8) return mod;
      return { ...mod, score: 30, anchor: false, protected: false };
    })
    .filter((mod) => mod.score >= MIN_SCORE);
}

function withPseudos(mods: ParsedMod[]): ParsedMod[] {
  let next = mods;
  // Trade's total elemental resistance includes implicits, explicit lines, and socketed runes.
  // +1% to all elemental resistances is +3% on that total.
  const elemental = next.filter(isTotalResistSource);
  if (elemental.length >= 2) {
    const total = elemental.reduce((sum, mod) => sum + elementalContribution(mod), 0);
    const pseudo: ParsedMod = {
      text: `${total}% total Elemental Resistance`,
      pattern: "+#% total Elemental Resistance",
      values: [total],
      kind: "explicit",
      tier: Math.min(...elemental.map((mod) => mod.tier ?? 3)),
      statGroup: "pseudo",
      statId: "pseudo.pseudo_total_elemental_resistance",
    };
    const drop = new Set(elemental);
    next = [...next.filter((mod) => !drop.has(mod)), pseudo];
  }
  const allRes = next.filter(isAllElementalResist);
  if (allRes.length >= 2) {
    const total = allRes.reduce((sum, mod) => sum + (mod.values[0] ?? 0), 0);
    const pseudo: ParsedMod = {
      text: `${total}% total to all Elemental Resistances`,
      pattern: "+#% total to all Elemental Resistances",
      values: [total],
      kind: "explicit",
      tier: Math.min(...allRes.map((mod) => mod.tier ?? 2)),
      statGroup: "pseudo",
      statId: "pseudo.pseudo_total_all_elemental_resistances",
    };
    const drop = new Set(allRes);
    next = [...next.filter((mod) => !drop.has(mod)), pseudo];
  }
  return next;
}

function isElementalResist(mod: ParsedMod): boolean {
  const pattern = mod.pattern.toLowerCase();
  return (
    /#% to (fire|cold|lightning) resistance/.test(pattern) &&
    !pattern.includes("maximum") &&
    !pattern.includes("chaos")
  );
}

function isAllElementalResist(mod: ParsedMod): boolean {
  return /#% to all elemental resistances$/i.test(mod.pattern);
}

function isTotalResistSource(mod: ParsedMod): boolean {
  return isElementalResist(mod) || isAllElementalResist(mod);
}

function elementalContribution(mod: ParsedMod): number {
  const value = mod.values[0] ?? 0;
  return isAllElementalResist(mod) ? value * 3 : value;
}

function defenceMods(item: ScoreItem): RankedMod[] {
  const out: RankedMod[] = [];
  const add = (pattern: string, text: string, value: number | undefined) => {
    if (!value || value < 80) return;
    out.push({
      text,
      pattern,
      values: [value],
      kind: "explicit",
      score: 58,
      anchor: false,
      protected: false,
    });
  };
  add("equipment.ev", `${item.evasion} Evasion`, item.evasion);
  add("equipment.ar", `${item.armour} Armour`, item.armour);
  add("equipment.es", `${item.energyShield} Energy Shield`, item.energyShield);
  return out.slice(0, 1);
}
