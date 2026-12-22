import type { Category, ModKind, ParsedItem, ParsedMod } from "./types";

const HELP =
  /^(right click|shift click|place into|place this|can be used|can only|skills can be|used automatically|while this item is active)/i;

const PROPERTY =
  /^(item level|quality|armour|evasion(?: rating)?|energy shield|physical damage|elemental damage|fire damage|cold damage|lightning damage|chaos damage|critical hit chance|attacks per second|reload time|spirit|sockets|stack size|waystone tier|waystone drop chance|pack size|rare monsters|magic monsters|revives available|block chance|requires|requirements|level|str|dex|int|reservation|support requirements|currently has|consumes|lasts|recovers|charm slots)\s*:/i;

const FLAG = /^(corrupted|mirrored|unidentified|fractured item)$/i;

export function parseItem(raw: string): ParsedItem | null {
  const text = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!text) return null;
  const sections = text.split(/\n--------\n/).map((part) =>
    part.split("\n").map((line) => line.trim()).filter((line) => line.length > 0),
  );
  const header = sections[0] ?? [];
  if (!header.some((line) => line.startsWith("Item Class:") || line.startsWith("Rarity:"))) {
    return null;
  }

  let itemClass = "";
  let rarity = "";
  const names: string[] = [];
  for (const line of header) {
    if (line.startsWith("Item Class:")) itemClass = line.slice("Item Class:".length).trim();
    else if (line.startsWith("Rarity:")) rarity = line.slice("Rarity:".length).trim();
    else if (grantedSkillMod(line)) continue;
    else names.push(line);
  }
  if (!rarity) return null;

  const item: ParsedItem = {
    itemClass,
    rarity,
    name: "",
    baseType: "",
    category: "other",
    sockets: 0,
    corrupted: false,
    fractured: false,
    unidentified: false,
    mirrored: false,
    stackable: false,
    mods: [],
  };
  assignNames(item, names);

  for (const lines of sections.slice(1)) {
    const kind = sectionKind(lines);
    if (kind === "flags") applyFlags(item, lines);
    else if (kind === "requirements" || kind === "props") readProperties(item, lines, kind === "requirements");
    else if (kind === "mods") {
      const props = lines.filter((line) => isPropertyLine(line));
      if (props.length) readProperties(item, props, false);
      item.mods.push(...parseModLines(lines.filter((line) => !isPropertyLine(line))));
    }
  }

  if (item.waystoneTier === undefined) {
    const tier = /(\bTier\s+)(\d+)/i.exec(item.baseType || item.name);
    if (tier) item.waystoneTier = Number(tier[2]);
  }
  item.category = categoryOf(item);
  item.stackable = isStackable(item);
  if (item.category === "stackable") item.category = "stackable";
  for (const line of text.split("\n")) {
    const grant = grantedSkillMod(line.trim());
    if (grant && !item.mods.some((mod) => mod.pattern === grant.pattern && mod.values[0] === grant.values[0])) {
      item.mods.push(grant);
    }
  }
  return item;
}

function assignNames(item: ParsedItem, names: string[]) {
  const rareLike = item.rarity === "Rare" || item.rarity === "Unique";
  if (rareLike && names.length >= 2) {
    item.name = names[0];
    item.baseType = names[1];
  } else if (names.length >= 1) {
    item.name = names[0];
    item.baseType = baseFromSingleName(item.rarity, names[0]);
  } else {
    item.name = item.itemClass;
    item.baseType = item.itemClass;
  }
}

/** Magic names are `Prefix Base of Suffix`. Normals may start with `Superior`. */
export function baseFromSingleName(rarity: string, name: string): string {
  if (rarity === "Normal") return name.replace(/^(Superior|Exceptional)\s+/i, "");
  if (rarity !== "Magic") return name;
  if (/^waystone\b/i.test(name)) return name.replace(/\s+of\s+.+$/i, "");
  let stem = name;
  const ofAt = stem.search(/\s+of\s+/i);
  if (ofAt > 0) stem = stem.slice(0, ofAt);
  const parts = stem.split(/\s+/);
  if (parts.length >= 2) return parts.slice(1).join(" ");
  return stem || name;
}

function sectionKind(lines: string[]): "flags" | "note" | "help" | "requirements" | "props" | "mods" {
  if (lines.length === 0) return "note";
  if (lines.every((line) => FLAG.test(line))) return "flags";
  if (lines.every((line) => /^note:/i.test(line))) return "note";
  if (HELP.test(lines[0])) return "help";
  if (/^requirements?:/i.test(lines[0])) return "requirements";
  if (lines.every((line) => isPropertyLine(line) || /^note:/i.test(line))) return "props";
  if (lines.some((line) => line.startsWith("{") || looksLikeMod(line))) return "mods";
  return "help";
}

function isPropertyLine(line: string): boolean {
  return PROPERTY.test(line);
}

function looksLikeMod(line: string): boolean {
  if (line.startsWith("{")) return true;
  if (line.startsWith("+") || line.startsWith("Adds ") || line.startsWith("Gain ")) return true;
  return /\d/.test(line);
}

function applyFlags(item: ParsedItem, lines: string[]) {
  for (const line of lines) {
    if (/^corrupted$/i.test(line)) item.corrupted = true;
    else if (/^mirrored$/i.test(line)) item.mirrored = true;
    else if (/^unidentified$/i.test(line)) item.unidentified = true;
    else if (/^fractured item$/i.test(line)) item.fractured = true;
  }
}

function readProperties(item: ParsedItem, lines: string[], requirements: boolean) {
  for (const line of lines) {
    const split = line.indexOf(":");
    if (split < 0) continue;
    const key = line.slice(0, split).trim().toLowerCase();
    const value = line.slice(split + 1).trim();
    if (key === "quality") {
      const n = firstNumber(value);
      if (n !== undefined) item.quality = n;
    } else if (key === "item level") {
      const n = firstNumber(value);
      if (n !== undefined) item.itemLevel = n;
    } else if (key === "sockets") {
      item.sockets = value.split(/\s+/).filter((token) => /^[a-z]$/i.test(token)).length;
    } else if (key === "stack size") {
      const pair = /(\d+)\s*\/\s*(\d+)/.exec(normalizeNumericPunct(value));
      if (pair) {
        item.stackSize = Number(pair[1]);
        item.stackMax = Number(pair[2]);
      } else {
        const n = firstNumber(value);
        if (n !== undefined) item.stackSize = n;
      }
    } else if (key === "waystone tier") {
      const n = firstNumber(value);
      if (n !== undefined) item.waystoneTier = n;
    } else if (key === "evasion" || key === "evasion rating") {
      const n = firstNumber(value);
      if (n !== undefined) item.evasion = n;
    } else if (key === "armour") {
      const n = firstNumber(value);
      if (n !== undefined) item.armour = n;
    } else if (key === "energy shield") {
      const n = firstNumber(value);
      if (n !== undefined) item.energyShield = n;
    } else if (key === "level" && !requirements && item.rarity === "Gem") {
      const n = firstNumber(value);
      if (n !== undefined) item.gemLevel = n;
    }
  }
}

function parseModLines(lines: string[]): ParsedMod[] {
  const mods: ParsedMod[] = [];
  let kind: ModKind = "explicit";
  let tier: number | undefined;
  for (const line of lines) {
    if (line.startsWith("{") && line.endsWith("}")) {
      kind = kindFromHeader(line);
      const tierMatch = /tier:\s*(\d+)/i.exec(line);
      tier = tierMatch ? Number(tierMatch[1]) : undefined;
      continue;
    }
    if (/^note:/i.test(line)) continue;
    if (/levels from gem/i.test(line) || /from global modifiers/i.test(line)) continue;
    const grant = grantedSkillMod(line, tier);
    if (grant) {
      mods.push(grant);
      continue;
    }
    const tagged = consumeTag(line);
    const mod = lineToMod(tagged.line, tagged.tag ?? kind, tier);
    if (mod) mods.push(mod);
  }
  return mods;
}

function kindFromHeader(header: string): ModKind {
  const text = header.toLowerCase();
  if (text.includes("implicit")) return "implicit";
  if (text.includes("enchant")) return "enchant";
  if (text.includes("desecrated")) return "desecrated";
  if (text.includes("fractured")) return "fractured";
  if (text.includes("crafted") || text.includes("verisium") || text.includes("forgemark") || text.includes("alloy") || text.includes("scourge")) {
    return "crafted";
  }
  if (text.includes("unique")) return "unique";
  if (text.includes("rune") || text.includes("augment")) return "rune";
  return "explicit";
}

function consumeTag(line: string): { line: string; tag?: ModKind } {
  const match = /\s+\((rune|enchant|implicit|desecrated|crafted|fractured)\)\s*$/i.exec(line);
  if (!match) return { line };
  return {
    line: line.slice(0, match.index).trim(),
    tag: match[1].toLowerCase() as ModKind,
  };
}

/**
 * Trade skill stats are `Grants Skill: Level # <Skill>`.
 * A clipboard line may also say `Grants Level 18 Blazing Vortex`.
 * The level is kept as an integer. Roll ranges are removed first.
 */
export function grantedSkillMod(raw: string, tier?: number): ParsedMod | null {
  const tagged = consumeTag(raw.trim());
  let line = tagged.line.replace(/\([^)]*\d[^)]*\)/g, "").replace(/\s+/g, " ").trim();
  const match =
    /^grants skill:\s*level\s+(\d+)\s+(.+)$/i.exec(line) || /^grants level\s+(\d+)\s+(.+)$/i.exec(line);
  if (!match) return null;
  const level = Number(match[1]);
  const name = match[2].replace(/\s+skill$/i, "").trim();
  if (!name || !Number.isInteger(level) || level <= 0) return null;
  return {
    text: `Grants Skill: Level ${level} ${name}`,
    pattern: `Grants Skill: Level # ${name}`,
    values: [level],
    kind: "skill",
    tier,
  };
}

function lineToMod(line: string, kind: ModKind, tier: number | undefined): ParsedMod | null {
  if (/unscalable value/i.test(line)) return null;
  const parsed = modPattern(line);
  if (!parsed || parsed.values.length === 0) return null;
  return { ...parsed, kind, tier };
}

/** Trade stat text uses `#` and keeps a trailing `%`. `+35%` becomes `#%`. */
export function modPattern(raw: string): { text: string; pattern: string; values: number[] } | null {
  let text = normalizeNumericPunct(raw);
  text = text.replace(/\([^)]*\d[^)]*\)/g, "");
  text = text.replace(/\s+\((augmented|unmet|fire|cold|lightning|chaos|physical)\)/gi, "");
  text = text.replace(/\s+/g, " ").trim();
  if (!text) return null;
  const values: number[] = [];
  const pattern = text
    .replace(/[+-]?\d+(?:\.\d+)?/g, (token) => {
      values.push(Number(token));
      return "#";
    })
    .replace(/\s+/g, " ")
    .trim();
  return { text, pattern, values };
}

export function normalizeNumericPunct(value: string): string {
  let text = value.replace(/(\d),(\d{3})(?!\d)/g, "$1$2");
  text = text.replace(/(\d),(\d{1,2})(?!\d)/g, "$1.$2");
  return text;
}

function firstNumber(value: string): number | undefined {
  const match = /[+-]?\d+(?:\.\d+)?/.exec(normalizeNumericPunct(value));
  return match ? Number(match[0]) : undefined;
}

export function categoryOf(item: Pick<ParsedItem, "itemClass" | "rarity" | "stackable">): Category {
  if (isStackable(item)) return "stackable";
  const name = item.itemClass.toLowerCase();
  if (name.includes("waystone")) return "waystone";
  if (name.includes("gem")) return "gem";
  if (/ring|amulet|belt/.test(name)) return "jewellery";
  if (name.includes("jewel")) return "jewel";
  if (name.includes("quiver")) return "weapon";
  if (/bow|crossbow|mace|axe|sword|spear|quarterstaff|quarterstaves|staff|staves|wand|sceptre|dagger|flail|talisman|claw/.test(name)) {
    return "weapon";
  }
  if (/body|helmet|glove|boot|shield|foci|focus|buckler|armour/.test(name)) return "armour";
  return "other";
}

export function isStackable(item: { itemClass: string; rarity: string }): boolean {
  if (item.rarity === "Currency") return true;
  const name = item.itemClass.toLowerCase();
  return name.includes("omen") || name.includes("socketable") || name.includes("uncut") || name.includes("stackable");
}
