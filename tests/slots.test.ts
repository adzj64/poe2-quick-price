import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { selectMods } from "../src/mods";
import { parseItem } from "../src/parser";
import { buildTradeQuery } from "../src/query";
import { buildRelaxPlans } from "../src/relax";
import type { StatEntry } from "../src/types";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../fixtures/items");
const read = (name: string) => parseItem(readFileSync(join(dir, name), "utf8"))!;
const text = (name: string) => selectMods(read(name)).map((mod) => mod.pattern).join(" | ");

const catalog: StatEntry[] = [
  { id: "explicit.stat_1573130764", text: "Adds # to # Fire damage to Attacks", group: "explicit" },
  { id: "explicit.stat_4067062424", text: "Adds # to # Cold damage to Attacks", group: "explicit" },
  { id: "explicit.stat_210067635", text: "#% increased Attack Speed (Local)", group: "explicit" },
  { id: "explicit.stat_681332047", text: "#% increased Attack Speed", group: "explicit" },
  { id: "explicit.stat_1202301673", text: "# to Level of all Projectile Skills", group: "explicit" },
  { id: "explicit.stat_2194114101", text: "#% increased Critical Hit Chance for Attacks", group: "explicit" },
  { id: "explicit.stat_2487305362", text: "#% increased Magnitude of Poison you inflict", group: "explicit" },
  { id: "explicit.stat_3917489142", text: "#% increased Rarity of Items found", group: "explicit" },
  { id: "explicit.stat_2144192055", text: "# to Evasion Rating", group: "explicit" },
  { id: "desecrated.stat_2144192055", text: "# to Evasion Rating", group: "desecrated" },
  { id: "explicit.stat_2901986750", text: "#% to all Elemental Resistances", group: "explicit" },
  { id: "implicit.stat_2901986750", text: "#% to all Elemental Resistances", group: "implicit" },
  { id: "pseudo.pseudo_total_all_elemental_resistances", text: "+#% total to all Elemental Resistances", group: "pseudo" },
  { id: "explicit.stat_3291658075", text: "#% increased Cold Damage", group: "explicit" },
  { id: "explicit.stat_2974417149", text: "#% increased Spell Damage", group: "explicit" },
  { id: "explicit.stat_2250533757", text: "#% increased Movement Speed", group: "explicit" },
];

describe("one real clipboard per slot", () => {
  it("prices a bow by added damage, not accuracy", () => {
    expect(text("bow-rare-advanced.txt")).toMatch(/adds # to #/i);
    expect(text("bow-rare-advanced.txt")).not.toMatch(/accuracy/i);
  });

  it("prices a crossbow and a mace without dropping their damage for a filler", () => {
    expect(text("weapon-rare.txt").length).toBeGreaterThan(0);
    expect(text("weapon-magic.txt").length).toBeGreaterThan(0);
  });

  it("prices a wand", () => {
    expect(read("wand-rare.txt").itemClass).toBe("Wands");
    expect(text("wand-rare.txt").length).toBeGreaterThan(0);
  });

  it("prices Agony Rod by projectile level, attack speed, crit, and both flat damage rolls", () => {
    const item = read("quiver-agony-rod.txt");
    expect(item).not.toBeNull();
    const selected = selectMods(item);
    const patterns = selected.map((mod) => mod.pattern).join(" | ");
    expect(patterns).toMatch(/Projectile Skills/);
    expect(patterns).toMatch(/Attack Speed/);
    expect(patterns).toMatch(/Critical Hit Chance/);
    expect(patterns).toMatch(/Fire damage to Attacks/i);
    expect(patterns).toMatch(/Cold damage to Attacks/i);
    expect(patterns).not.toMatch(/Accuracy/);
    expect(selected.find((mod) => mod.pattern.includes("Projectile"))?.protected).toBe(true);
    expect(buildRelaxPlans(selected).every((plan) => plan.modCount >= selected.filter((mod) => mod.protected).length)).toBe(true);
  });

  it("prices a body armour by life", () => {
    expect(text("armour-rare.txt")).toMatch(/maximum Life/);
    expect(read("armour-rare-advanced.txt").itemClass).toBe("Body Armours");
  });

  it("prices a helmet", () => {
    expect(read("unique-helmet.txt").itemClass).toBe("Helmets");
    expect(read("armour-normal.txt").itemClass).toBe("Helmets");
  });

  it("prices a focus", () => {
    expect(read("unique-focus.txt").itemClass).toBe("Foci");
    expect(text("unique-focus.txt").length).toBeGreaterThan(0);
  });

  it("prices Dragon Finger with the desecrated evasion and the T1 rarity, not intelligence", () => {
    const item = read("ring-dragon-finger.txt");
    const selected = selectMods(item);
    const patterns = selected.map((mod) => mod.pattern);
    expect(patterns.some((pattern) => /evasion rating/i.test(pattern))).toBe(true);
    expect(patterns.some((pattern) => /rarity of items found/i.test(pattern))).toBe(true);
    expect(patterns.some((pattern) => /fire damage to attacks/i.test(pattern))).toBe(true);
    expect(patterns.some((pattern) => /total elemental resistance/i.test(pattern))).toBe(true);
    expect(selected.find((mod) => /total elemental resistance/i.test(mod.pattern))?.values).toEqual([63]);
    expect(patterns.some((pattern) => /intelligence/i.test(pattern))).toBe(false);
    expect(selected.find((mod) => /evasion/i.test(mod.pattern))?.kind).toBe("desecrated");
    expect(selected.find((mod) => /rarity/i.test(mod.pattern))?.protected).toBe(true);
    const query = buildTradeQuery(item, buildRelaxPlans(selected)[0], selected, catalog);
    const evasion = query.mods.find((mod) => /evasion/i.test(mod.pattern));
    expect(evasion?.statId).toBe("desecrated.stat_2144192055");
    expect(query.mods.some((mod) => mod.statId === "explicit.stat_3917489142")).toBe(true);
  });

  it("keeps the flat evasion on a normal rare ring", () => {
    expect(text("ring-rare.txt")).toMatch(/Evasion Rating/);
    expect(text("ring-rare.txt")).not.toMatch(/Light Radius/);
  });
});
