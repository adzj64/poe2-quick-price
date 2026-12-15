import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { comparableFloor, undercutExalted } from "../src/money";
import { selectMods } from "../src/mods";
import { parseItem } from "../src/parser";
import { buildTradeQuery } from "../src/query";
import { RateLimiter } from "../src/rateLimit";
import { buildRelaxPlans } from "../src/relax";
import { searchItem } from "../src/trade";
import type { HttpClient, StatEntry } from "../src/types";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../fixtures/items");
const read = (name: string) => parseItem(readFileSync(join(dir, name), "utf8"))!;

const catalog: StatEntry[] = [
  { id: "explicit.stat_210067635", text: "#% increased Attack Speed (Local)", group: "explicit" },
  { id: "explicit.stat_1573130764", text: "Adds # to # Fire damage to Attacks", group: "explicit" },
  { id: "explicit.stat_3032590688", text: "Adds # to # Physical Damage to Attacks", group: "explicit" },
  { id: "pseudo.pseudo_total_elemental_resistance", text: "+#% total Elemental Resistance", group: "pseudo" },
  { id: "explicit.stat_3299347043", text: "# to maximum Life", group: "explicit" },
  { id: "explicit.stat_4059447844", text: "+# to maximum Mana", group: "explicit" },
];

describe("gloom fist gloves", () => {
  const item = read("gloves-gloom-fist.txt");
  const selected = selectMods(item);

  it("parses the advanced copy, including tiers and evasion", () => {
    expect(item.name).toBe("Gloom Fist");
    expect(item.baseType).toBe("Engraved Bracers");
    expect(item.itemLevel).toBe(77);
    expect(item.quality).toBe(20);
    expect(item.evasion).toBe(197);
    expect(item.sockets).toBe(1);
    expect(item.mods.find((mod) => mod.pattern.includes("Attack Speed"))?.tier).toBe(1);
    expect(item.mods.find((mod) => mod.pattern.includes("Fire"))?.tier).toBe(2);
  });

  it("requires attack speed, the fire flat, and total res, not mana or the small phys", () => {
    const patterns = selected.map((mod) => mod.pattern);
    expect(patterns.some((pattern) => pattern.includes("Attack Speed"))).toBe(true);
    expect(patterns.some((pattern) => /fire damage to attacks/i.test(pattern))).toBe(true);
    expect(patterns.some((pattern) => /total elemental resistance/i.test(pattern))).toBe(true);
    expect(patterns.some((pattern) => pattern.includes("maximum Mana"))).toBe(false);
    expect(patterns.some((pattern) => /physical damage to attacks/i.test(pattern))).toBe(false);
    expect(selected.filter((mod) => mod.anchor).map((mod) => mod.pattern).join(" ")).toMatch(/Attack Speed/);
    expect(selected.find((mod) => /fire damage to attacks/i.test(mod.pattern))?.anchor).toBe(true);
    expect(selected.find((mod) => /total elemental resistance/i.test(mod.pattern))?.anchor).toBe(true);
  });

  it("never relaxes away those anchors", () => {
    const plans = buildRelaxPlans(selected);
    const anchors = selected.filter((mod) => mod.anchor).length;
    expect(anchors).toBeGreaterThanOrEqual(3);
    const guards = selected.filter((mod) => mod.protected).length;
    expect(guards).toBeGreaterThanOrEqual(2);
    for (const plan of plans) expect(plan.modCount).toBeGreaterThanOrEqual(guards);
    expect(plans.some((plan) => plan.ratio === 0.7 && plan.modCount === selected.length)).toBe(true);
    const first = buildTradeQuery(item, plans[0], selected, catalog);
    const ids = first.mods.map((mod) => mod.statId);
    expect(ids).toContain("explicit.stat_210067635");
    expect(ids).toContain("explicit.stat_1573130764");
    expect(ids).toContain("pseudo.pseudo_total_elemental_resistance");
    expect(ids).toContain("ev");
    const attack = first.mods.find((mod) => mod.statId === "explicit.stat_210067635");
    const fire = first.mods.find((mod) => mod.statId === "explicit.stat_1573130764");
    expect(attack?.min).toBeGreaterThanOrEqual(13);
    expect(fire?.min).toBeGreaterThanOrEqual(26);
  });

  it("prices a 7/12/12/15 divine set inside the 5 to 10 divine band", () => {
    const rates = { exaltedPerDivine: 145, chaosPerDivine: 26, divinePerUnit: new Map<string, number>() };
    const ex = [7, 12, 12, 15].map((divine) => divine * rates.exaltedPerDivine);
    const floor = comparableFloor(ex);
    const list = undercutExalted(floor) / rates.exaltedPerDivine;
    expect(list).toBeGreaterThanOrEqual(5);
    expect(list).toBeLessThanOrEqual(10);
    expect(list).toBeLessThan(7);
  });

  it("ignores a 1 ex listing sitting under a divine cluster", () => {
    const rates = { exaltedPerDivine: 145, chaosPerDivine: 26, divinePerUnit: new Map<string, number>() };
    const ex = [1, 7 * 145, 12 * 145, 15 * 145];
    const list = undercutExalted(comparableFloor(ex)) / rates.exaltedPerDivine;
    expect(list).toBeGreaterThanOrEqual(5);
    expect(list).toBeLessThan(7);
  });

  it("prices the first search that finds listings and does not replace it with a looser flood", async () => {
    let searches = 0;
    const http: HttpClient = {
      async request(url, init) {
        if (url.includes("/search/")) {
          searches += 1;
          const body = JSON.parse(init?.body ?? "{}") as { query: { stats: { filters: unknown[] }[] } };
          const filters = body.query.stats[0].filters.length;
          if (searches === 1) {
            expect(filters).toBeGreaterThanOrEqual(3);
            return { status: 200, headers: {}, body: JSON.stringify({ id: "tight", total: 2, result: ["a", "b"] }) };
          }
          return { status: 200, headers: {}, body: JSON.stringify({ id: "wide", total: 800, result: ["c"] }) };
        }
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            result: [
              { listing: { price: { amount: 7, currency: "divine" } } },
              { listing: { price: { amount: 12, currency: "divine" } } },
            ],
          }),
        };
      },
    };
    const found = await searchItem({
      item,
      selected,
      league: "Standard",
      http,
      limiter: new RateLimiter(),
      rates: { exaltedPerDivine: 145, chaosPerDivine: 26, divinePerUnit: new Map() },
      catalog,
    });
    expect(searches).toBe(1);
    expect(found.confidence).toBe("low");
    expect(found.queryId).toBe("tight");
    expect(found.listings.map((listing) => listing.amount)).toEqual([7, 12]);
  });

  it("keeps lowering, then drops filler, and still prices attack speed plus fire when the strict searches are empty", async () => {
    let searches = 0;
    const http: HttpClient = {
      async request(url, init) {
        if (!url.includes("/search/")) {
          return {
            status: 200,
            headers: {},
            body: JSON.stringify({ result: [{ listing: { price: { amount: 6, currency: "divine" } } }] }),
          };
        }
        searches += 1;
        const body = JSON.parse(init?.body ?? "{}") as { query: { stats: { filters: { id: string }[] }[] } };
        const ids = body.query.stats[0].filters.map((filter) => filter.id);
        const strict = ids.some((id) => id.includes("pseudo"));
        return {
          status: 200,
          headers: {},
          body: JSON.stringify(strict ? { id: "none", total: 0, result: [] } : { id: "attack", total: 4, result: ["a"] }),
        };
      },
    };
    const found = await searchItem({
      item,
      selected,
      league: "HC Test",
      http,
      limiter: new RateLimiter(),
      rates: { exaltedPerDivine: 145, chaosPerDivine: 26, divinePerUnit: new Map() },
      catalog,
    });
    expect(searches).toBeGreaterThan(1);
    expect(found.queryId).toBe("attack");
    expect(found.confidence).toBe("low");
    const ids = found.mods.map((mod) => mod.statId);
    expect(ids).toContain("explicit.stat_210067635");
    expect(ids).toContain("explicit.stat_1573130764");
    expect(ids.some((id) => id?.includes("pseudo"))).toBe(false);
  });
});

describe("other item classes", () => {
  it("keeps life and a resist total on a rare body, not stun threshold", () => {
    const selected = selectMods(read("armour-rare.txt"));
    expect(selected[0].pattern).toMatch(/maximum Life/);
    expect(selected.some((mod) => /total elemental resistance/i.test(mod.pattern))).toBe(true);
    expect(selected.some((mod) => /stun/i.test(mod.pattern))).toBe(false);
    expect(selected.filter((mod) => mod.anchor).length).toBeGreaterThanOrEqual(2);
  });

  it("keeps life or resists on a rare ring", () => {
    const selected = selectMods(read("ring-rare.txt"));
    const text = selected.map((mod) => mod.pattern).join(" ");
    expect(text).toMatch(/resistance|maximum Life|Strength/i);
    expect(selected.some((mod) => /light radius/i.test(mod.text))).toBe(false);
  });

  it("keeps attack speed and added damage on a rare weapon", () => {
    const selected = selectMods(read("bow-rare-advanced.txt"));
    expect(selected.filter((mod) => /adds # to #/i.test(mod.pattern)).length).toBeGreaterThanOrEqual(1);
    expect(selected.some((mod) => /accuracy|light radius/i.test(mod.pattern))).toBe(false);
    expect(buildRelaxPlans(selected).every((plan) => plan.modCount >= selected.filter((mod) => mod.protected).length)).toBe(true);
  });
});
