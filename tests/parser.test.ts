import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseItem } from "../src/parser";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../fixtures/items");
const read = (name: string) => readFileSync(join(dir, name), "utf8");

describe("parser", () => {
  it("parses every fixture", () => {
    for (const name of readdirSync(dir).filter((file) => file.endsWith(".txt"))) {
      const item = parseItem(read(name));
      expect(item, name).not.toBeNull();
      expect(item!.name.length, name).toBeGreaterThan(0);
      expect(item!.rarity, name).toBeTruthy();
    }
  });

  it("parses a currency stack", () => {
    const item = parseItem(read("currency-divine.txt"))!;
    expect(item.rarity).toBe("Currency");
    expect(item.name).toBe("Divine Orb");
    expect(item.stackSize).toBe(260);
    expect(item.stackMax).toBe(10);
    expect(item.stackable).toBe(true);
    expect(item.category).toBe("stackable");
  });

  it("parses a skill gem", () => {
    const item = parseItem(read("skill-gem.txt"))!;
    expect(item.itemClass).toBe("Skill Gems");
    expect(item.rarity).toBe("Gem");
    expect(item.name).toBe("Spark");
    expect(item.gemLevel).toBe(27);
    expect(item.quality).toBe(20);
    expect(item.sockets).toBe(5);
    expect(item.category).toBe("gem");
  });

  it("parses a rune", () => {
    const item = parseItem(read("rune.txt"))!;
    expect(item.name).toBe("Iron Rune");
    expect(item.itemClass).toBe("Socketable");
    expect(item.stackSize).toBe(32);
    expect(item.stackable).toBe(true);
  });

  it("parses a soul core", () => {
    const item = parseItem(read("soul-core.txt"))!;
    expect(item.name).toBe("Soul Core of Jiquani");
    expect(item.stackSize).toBe(3);
    expect(item.stackable).toBe(true);
  });

  it("parses a waystone", () => {
    const item = parseItem(read("waystone-rare.txt"))!;
    expect(item.itemClass).toBe("Waystones");
    expect(item.rarity).toBe("Rare");
    expect(item.name).toBe("Putrid Order");
    expect(item.baseType).toBe("Waystone (Tier 15)");
    expect(item.waystoneTier).toBe(15);
    expect(item.itemLevel).toBe(80);
    expect(item.category).toBe("waystone");
    expect(item.mods.map((mod) => mod.text)).toContain("26% increased number of Monster Packs");
  });

  it("parses normal armour", () => {
    const item = parseItem(read("armour-normal.txt"))!;
    expect(item.itemClass).toBe("Helmets");
    expect(item.rarity).toBe("Normal");
    expect(item.name).toBe("Superior Divine Crown");
    expect(item.baseType).toBe("Divine Crown");
    expect(item.quality).toBe(9);
    expect(item.itemLevel).toBe(81);
    expect(item.category).toBe("armour");
    expect(item.mods).toHaveLength(0);
  });

  it("parses a magic weapon and a magic charm", () => {
    const mace = parseItem(read("weapon-magic.txt"))!;
    expect(mace.rarity).toBe("Magic");
    expect(mace.baseType).toBe("Temple Maul");
    expect(mace.itemLevel).toBe(32);
    expect(mace.category).toBe("weapon");
    expect(mace.mods.map((mod) => mod.pattern)).toContain("Adds # to # Lightning Damage");
    expect(mace.mods.find((mod) => mod.pattern.includes("Strength"))?.values).toEqual([8]);

    const charm = parseItem(read("charm-magic.txt"))!;
    expect(charm.rarity).toBe("Magic");
    expect(charm.baseType).toBe("Golden Charm");
    expect(charm.itemLevel).toBe(82);
  });

  it("parses rare armour with quality, sockets, and corruption", () => {
    const item = parseItem(read("armour-rare.txt"))!;
    expect(item.rarity).toBe("Rare");
    expect(item.name).toBe("Golem Hide");
    expect(item.baseType).toBe("Expert Hexer's Robe");
    expect(item.quality).toBe(20);
    expect(item.sockets).toBe(3);
    expect(item.corrupted).toBe(true);
    expect(item.itemLevel).toBe(80);
    expect(item.category).toBe("armour");
    const life = item.mods.find((mod) => mod.pattern === "# to maximum Life");
    expect(life?.values).toEqual([193]);
    expect(item.mods.find((mod) => mod.text.includes("Armour, Evasion"))?.kind).toBe("rune");
  });

  it("parses an advanced rare armour with roll ranges", () => {
    const item = parseItem(read("armour-rare-advanced.txt"))!;
    expect(item.baseType).toBe("Soldier Cuirass");
    expect(item.quality).toBe(20);
    expect(item.sockets).toBe(3);
    expect(item.corrupted).toBe(false);
    const armour = item.mods.find((mod) => mod.pattern === "#% increased Armour" && mod.kind === "explicit");
    expect(armour?.values[0]).toBe(103);
    const desecrated = item.mods.find((mod) => mod.kind === "desecrated");
    expect(desecrated?.values).toEqual([256]);
  });

  it("parses a rare weapon", () => {
    const item = parseItem(read("weapon-rare.txt"))!;
    expect(item.itemClass).toBe("Crossbows");
    expect(item.name).toBe("Gale Core");
    expect(item.baseType).toBe("Sturdy Crossbow");
    expect(item.mods.map((mod) => mod.pattern)).toContain("#% increased Attack Speed");
    expect(item.mods.find((mod) => mod.pattern === "Adds # to # Cold Damage")?.values).toEqual([2, 3]);
  });

  it("parses rare jewellery", () => {
    const item = parseItem(read("ring-rare.txt"))!;
    expect(item.itemClass).toBe("Rings");
    expect(item.name).toBe("Rune Loop");
    expect(item.baseType).toBe("Prismatic Ring");
    expect(item.category).toBe("jewellery");
    expect(item.mods.find((mod) => mod.kind === "implicit")?.pattern).toBe("#% to all Elemental Resistances");
    expect(item.mods.find((mod) => mod.pattern === "#% to Cold Resistance")?.values).toEqual([15]);
  });

  it("parses a unique and a corrupted unique", () => {
    const focus = parseItem(read("unique-focus.txt"))!;
    expect(focus.rarity).toBe("Unique");
    expect(focus.name).toBe("The Eternal Spark");
    expect(focus.baseType).toBe("Crystal Focus");
    expect(focus.category).toBe("armour");
    expect(focus.mods.filter((mod) => mod.kind === "unique").length).toBeGreaterThanOrEqual(4);
    expect(focus.corrupted).toBe(false);

    const helmet = parseItem(read("unique-helmet.txt"))!;
    expect(helmet.name).toBe("Atziri's Disdain");
    expect(helmet.baseType).toBe("Gold Circlet");
    expect(helmet.corrupted).toBe(true);
    expect(helmet.quality).toBe(20);
    expect(helmet.sockets).toBe(1);
    expect(helmet.mods.find((mod) => mod.kind === "enchant")?.pattern).toBe("# to Spirit");
  });

  it("parses an omen and a corrupted quiver", () => {
    const omen = parseItem(read("omen.txt"))!;
    expect(omen.name).toBe("Omen of Dextral Alchemy");
    expect(omen.stackable).toBe(true);

    const quiver = parseItem(read("quiver-rare-corrupted.txt"))!;
    expect(quiver.corrupted).toBe(true);
    expect(quiver.baseType).toBe("Primed Quiver");
    expect(quiver.mods.find((mod) => mod.pattern.includes("Projectile"))?.values).toEqual([1]);
  });
});
