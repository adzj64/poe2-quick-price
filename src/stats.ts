import type { Category, ModKind, StatEntry } from "./types";

interface RawGroup {
  id?: string;
  entries?: { id?: string; text?: string }[];
}

/** `GET /api/trade2/data/stats` — groups of `{ id, text }`. */
export function parseStatCatalog(payload: unknown): StatEntry[] {
  const result = (payload as { result?: RawGroup[] })?.result;
  if (!Array.isArray(result)) return [];
  const entries: StatEntry[] = [];
  for (const group of result) {
    if (!group?.id || !Array.isArray(group.entries)) continue;
    for (const entry of group.entries) {
      if (entry?.id && entry.text) entries.push({ id: entry.id, text: entry.text, group: group.id });
    }
  }
  return entries;
}

/**
 * Match a clipboard pattern (`#% to Fire Resistance`) to a trade stat id.
 * Weapon and armour locals (`(Local)` on the trade side only) win for
 * attack speed, added damage, and defence rolls.
 */
export function matchStat(
  pattern: string,
  kind: ModKind,
  category: Category,
  catalog: StatEntry[],
): StatEntry | undefined {
  const group = kind === "unique" ? "explicit" : kind;
  const inGroup = catalog.filter((entry) => entry.group === group);
  const pool = inGroup.length > 0 ? inGroup : catalog.filter((entry) => entry.group === "explicit");
  const wanted = normalizeStatText(pattern);
  const hits = pool.filter((entry) => normalizeStatText(stripLocal(entry.text)) === wanted || normalizeStatText(entry.text) === wanted);
  if (hits.length === 0) return undefined;
  const wantLocal = preferLocal(category, pattern);
  if (wantLocal) return hits.find((entry) => /\(local\)/i.test(entry.text)) ?? hits[0];
  return hits.find((entry) => !/\(local\)/i.test(entry.text)) ?? hits[0];
}

function stripLocal(text: string): string {
  return text.replace(/\s*\(local\)\s*/gi, " ").replace(/\s+/g, " ").trim();
}

/** `+#%` and `#%` are the same placeholder, and the trade text is not case sensitive. */
export function normalizeStatText(text: string): string {
  return text
    .toLowerCase()
    .replace(/\+\s*#/g, "#")
    .replace(/\s+/g, " ")
    .trim();
}

function preferLocal(category: Category, pattern: string): boolean {
  const text = pattern.toLowerCase();
  if (category === "weapon" || category === "armour") {
    return /attack speed|physical damage|critical hit chance|accuracy|adds # to #|energy shield|armour|evasion|block/.test(text);
  }
  return false;
}
