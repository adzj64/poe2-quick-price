import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { scoreMod, selectMods } from "../src/mods";
import { parseItem } from "../src/parser";
import { buildTradeQuery } from "../src/query";
import { buildRelaxPlans } from "../src/relax";
import { matchStat } from "../src/stats";
import type { ParsedMod, StatEntry } from "../src/types";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../fixtures/items");
const read = (name: string) => parseItem(readFileSync(join(dir, name), "utf8"))!;

const catalog: StatEntry[] = [
  { id: "explicit.stat_3299347043", text: "# to maximum Life", group: "explicit" },
  { id: "explicit.stat_770672621", text: "Minions have #% increased maximum Life", group: "explicit" },
  { id: "explicit.stat_3372524247", text: "#% to Fire Resistance", group: "explicit" },
  { id: "explicit.stat_4220027924", text: "#% to Cold Resistance", group: "explicit" },
  { id: "explicit.stat_4015621042", text: "#% increased Energy Shield", group: "explicit" },
  { id: "explicit.stat_3489782002", text: "# to maximum Energy Shield", group: "explicit" },
  { id: "explicit.stat_210067635", text: "#% increased Attack Speed (Local)", group: "explicit" },
  { id: "explicit.stat_681332047", text: "#% increased Attack Speed", group: "explicit" },
  { id: "explicit.stat_1037193709", text: "Adds # to # Cold Damage", group: "explicit" },
  { id: "explicit.stat_3336890334", text: "Adds # to # Lightning Damage", group: "explicit" },
];

describe("mod selection", () => {
  it("keeps life and resistances on a rare armour and drops stun threshold", () => {
    const item = read("armour-rare.txt");
    const selected = selectMods(item);
    const patterns = selected.map((mod) => mod.pattern);
    expect(patterns[0]).toBe("# to maximum Life");
    expect(patterns.some((pattern) => /total elemental resistance/i.test(pattern))).toBe(true);
    expect(patterns.some((pattern) => pattern === "#% to Fire Resistance")).toBe(false);
    expect(patterns.some((pattern) => pattern.includes("Stun"))).toBe(false);
    expect(patterns.some((pattern) => pattern.includes("Light Radius"))).toBe(false);
  });

  it("keeps weapon damage and attack speed, not accuracy", () => {
    const item = read("bow-rare-advanced.txt");
    const patterns = selectMods(item).map((mod) => mod.pattern);
    expect(patterns.some((pattern) => /lightning damage/i.test(pattern))).toBe(true);
    expect(patterns.some((pattern) => pattern.includes("Accuracy"))).toBe(false);
  });

  it("drops light radius on an advanced bow", () => {
    const item = read("bow-rare-advanced.txt");
    const selected = selectMods(item);
    expect(selected.some((mod) => /light radius/i.test(mod.text))).toBe(false);
    expect(selected.some((mod) => mod.pattern.includes("Lightning"))).toBe(true);
  });

  it("ranks movement speed first on boots", () => {
    const speed: ParsedMod = {
      text: "30% increased Movement Speed",
      pattern: "#% increased Movement Speed",
      values: [30],
      kind: "explicit",
    };
    const life: ParsedMod = {
      text: "+40 to maximum Life",
      pattern: "# to maximum Life",
      values: [40],
      kind: "explicit",
    };
    const item = {
      itemClass: "Boots",
      category: "armour" as const,
      mods: [life, speed],
    };
    expect(scoreMod(item, speed)).toBeGreaterThan(scoreMod(item, life));
    expect(selectMods(item)[0].pattern).toContain("Movement Speed");
  });

  it("resolves trade stat ids and sets minimums near 87%", () => {
    const item = read("armour-rare.txt");
    const selected = selectMods(item);
    const plan = buildRelaxPlans(selected)[0];
    const query = buildTradeQuery(item, plan, selected, catalog);
    const life = query.mods.find((mod) => mod.pattern === "# to maximum Life");
    expect(life?.statId).toBe("explicit.stat_3299347043");
    expect(life?.min).toBe(174);
    const speed = matchStat("#% increased Attack Speed", "explicit", "weapon", catalog);
    expect(speed?.id).toBe("explicit.stat_210067635");
    const globalSpeed = matchStat("#% increased Attack Speed", "explicit", "jewellery", catalog);
    expect(globalSpeed?.id).toBe("explicit.stat_681332047");
    const body = query.body as { query: { type?: string; filters: { type_filters: { filters: { category?: { option: string }; ilvl?: { min: number } } }; equipment_filters: { filters: { rune_sockets: { min: number } } }; misc_filters: { filters: { corrupted: { option: string } } } } } };
    expect(body.query.type).toBeUndefined();
    expect(body.query.filters.type_filters.filters.category?.option).toBe("armour.chest");
    expect(body.query.filters.type_filters.filters.ilvl).toBeUndefined();
    expect(body.query.filters.equipment_filters.filters.rune_sockets.min).toBe(3);
    expect(body.query.filters.misc_filters.filters.corrupted.option).toBe("true");
  });
});
