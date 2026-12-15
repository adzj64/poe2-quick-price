import type { Category, ParsedItem, ParsedMod } from "./types";

const MIN_SCORE = 40;
const MAX_KEPT = 6;

/**
 * Rank the mods that actually move the price for this item class.
 * The first entries are the ones a search should require. Low-value lines
 * (light radius, stun threshold, accuracy) stay out.
 */
export function selectMods(item: Pick<ParsedItem, "itemClass" | "category" | "mods">): ParsedMod[] {
  const ranked = item.mods
    .map((mod) => ({ mod, score: scoreMod(item, mod) }))
    .filter((entry) => entry.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score || (b.mod.values[0] ?? 0) - (a.mod.values[0] ?? 0));
  return ranked.slice(0, MAX_KEPT).map((entry) => entry.mod);
}

export function scoreMod(
  item: Pick<ParsedItem, "itemClass" | "category">,
  mod: ParsedMod,
): number {
  const pattern = mod.pattern.toLowerCase();
  const has = (word: string) => pattern.includes(word);
  let score = 0;

  if (has("maximum life") && !has("minion")) score = Math.max(score, 92);
  if (has("to all elemental resistances")) score = Math.max(score, 88);
  if (has("to fire resistance") || has("to cold resistance") || has("to lightning resistance")) {
    score = Math.max(score, 78);
  }
  if (has("to chaos resistance")) score = Math.max(score, 74);
  if (has("to spirit") || has("increased spirit")) score = Math.max(score, 84);
  if (has("level of all")) score = Math.max(score, 96);
  if (has("movement speed") && item.itemClass.toLowerCase().includes("boot")) score = Math.max(score, 100);
  else if (has("movement speed")) score = Math.max(score, 28);

  score = Math.max(score, scoreForCategory(item.category, has));

  if (has("light radius")) score = 0;
  if (has("players ")) score = 0;
  if (mod.kind === "rune") score = Math.round(score * 0.65);
  if (mod.kind === "enchant") score = Math.round(score * 0.5);
  if (has("minion")) score = Math.min(score, 35);
  return score;
}

function scoreForCategory(category: Category, has: (word: string) => boolean): number {
  let score = 0;
  if (category === "weapon") {
    if (has("physical damage")) score = Math.max(score, 90);
    if (has("fire damage") || has("cold damage") || has("lightning damage") || has("elemental damage")) {
      score = Math.max(score, 86);
    }
    if (has("attack speed")) score = Math.max(score, 90);
    if (has("critical hit chance")) score = Math.max(score, 84);
    if (has("critical damage")) score = Math.max(score, 48);
    if (has("accuracy")) score = Math.max(score, 22);
    if (has("spell damage")) score = Math.max(score, 80);
    if (has("life per enemy") || has("mana per enemy")) score = Math.max(score, 24);
  }
  if (category === "armour") {
    if (has("energy shield")) score = Math.max(score, 70);
    if (has(" armour") || has("# armour") || patternHasDefence(has)) score = Math.max(score, 58);
    if (has("to strength") || has("to dexterity") || has("to intelligence")) score = Math.max(score, 50);
    if (has("stun threshold")) score = Math.max(score, 18);
    if (has("bleeding")) score = Math.max(score, 16);
  }
  if (category === "jewellery" || category === "jewel") {
    if (has("maximum life")) score = Math.max(score, 94);
    if (has("resistance")) score = Math.max(score, 80);
    if (has("spell damage") || has("physical damage") || has("elemental damage")) score = Math.max(score, 72);
    if (has("to strength") || has("to dexterity") || has("to intelligence")) score = Math.max(score, 64);
    if (has("rarity of items")) score = Math.max(score, 55);
    if (has("maximum mana")) score = Math.max(score, 40);
  }
  if (category === "waystone") {
    if (has("rarity of items")) score = Math.max(score, 80);
    if (has("monster packs") || has("pack size")) score = Math.max(score, 86);
    if (has("quantity")) score = Math.max(score, 70);
  }
  return score;
}

function patternHasDefence(has: (word: string) => boolean): boolean {
  return has("increased armour") || has("to armour") || has("evasion");
}
