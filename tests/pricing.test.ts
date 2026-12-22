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
import { clearTradeCache, searchItem } from "../src/trade";
import type { HttpClient, StatEntry } from "../src/types";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../fixtures/items");
const read = (name: string) => parseItem(readFileSync(join(dir, name), "utf8"))!;

const catalog: StatEntry[] = [
  { id: "explicit.stat_210067635", text: "#% increased Attack Speed (Local)", group: "explicit" },
  { id: "explicit.stat_1573130764", text: "Adds # to # Fire damage to Attacks", group: "explicit" },
  { id: "explicit.stat_3032590688", text: "Adds # to # Physical Damage to Attacks", group: "explicit" },
  { id: "pseudo.pseudo_total_elemental_resistance", text: "+#% total Elemental Resistance", group: "pseudo" },
  { id: "explicit.stat_3299347043", text: "# to maximum Life", group: "explicit" },
  { id: "explicit.stat_1050105434", text: "# to maximum Mana", group: "explicit" },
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

  it("keeps every real mod, including mana, in the count pool", () => {
    const patterns = selected.map((mod) => mod.pattern);
    expect(patterns.some((pattern) => pattern.includes("Attack Speed"))).toBe(true);
    expect(patterns.some((pattern) => /fire damage to attacks/i.test(pattern))).toBe(true);
    expect(patterns.some((pattern) => /total elemental resistance/i.test(pattern))).toBe(true);
    expect(patterns.some((pattern) => pattern.includes("maximum Mana"))).toBe(true);
    expect(patterns.some((pattern) => /physical damage to attacks/i.test(pattern))).toBe(true);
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
    expect(plans.length).toBeLessThanOrEqual(3);
    expect(plans.every((plan) => plan.ratio === 0 || plan.ratio >= 0.85)).toBe(true);
    const first = buildTradeQuery(item, plans[0], selected, catalog);
    const ids = first.mods.map((mod) => mod.statId);
    expect(ids).toContain("explicit.stat_210067635");
    expect(ids).toContain("explicit.stat_1573130764");
    expect(ids).toContain("pseudo.pseudo_total_elemental_resistance");
    expect(ids).toContain("ev");
    const body = first.body as { query: { stats: { type: string; value?: { min: number }; filters: unknown[] }[] } };
    expect(body.query.stats[0].type).toBe("count");
    expect(body.query.stats[0].filters.length).toBe(first.pool);
    expect(body.query.stats[0].value?.min).toBe(first.pool <= 3 ? first.pool : first.pool - 1);
    expect(first.countMin).toBe(first.pool - 1);
    const attack = first.mods.find((mod) => mod.statId === "explicit.stat_210067635");
    const fire = first.mods.find((mod) => mod.statId === "explicit.stat_1573130764");
    expect(attack?.min).toBeGreaterThanOrEqual(13);
    expect(fire?.min).toBeGreaterThanOrEqual(26);
  });

  it("keeps total res, attack speed, and fire on the runed Gloom Fist and never strips it to 11% and 17", () => {
    const runed = read("gloves-gloom-fist-runed.txt");
    const picked = selectMods(runed);
    expect(runed.evasion).toBe(167);
    expect(runed.mods.some((mod) => mod.kind === "rune" && /all Elemental Resistances/.test(mod.pattern))).toBe(true);
    const resist = picked.find((mod) => /total elemental resistance/i.test(mod.pattern));
    expect(resist?.values).toEqual([80]);
    expect(resist?.protected).toBe(true);
    expect(picked.some((mod) => /maximum Mana/i.test(mod.pattern))).toBe(true);
    expect(picked.some((mod) => /physical damage to attacks/i.test(mod.pattern))).toBe(true);
    expect(picked.some((mod) => /attack speed/i.test(mod.pattern))).toBe(true);
    expect(picked.some((mod) => mod.pattern === "equipment.ev")).toBe(true);

    const plans = buildRelaxPlans(picked);
    for (const plan of plans) {
      const query = buildTradeQuery(runed, plan, picked, catalog);
      const body = query.body as {
        query: {
          type?: string;
          filters?: { type_filters?: { filters?: { category?: { option?: string } } } };
          stats: { type: string; value?: { min: number }; filters: { id: string; value: { min: number } }[] }[];
        };
      };
      expect(body.query.type).toBeUndefined();
      expect(body.query.stats[0].type).toBe("count");
      expect(body.query.filters?.type_filters?.filters?.category?.option).toBe("armour.gloves");
      const attack = query.mods.find((mod) => /attack speed/i.test(mod.pattern));
      const fire = query.mods.find((mod) => /fire damage to attacks/i.test(mod.pattern));
      const total = query.mods.find((mod) => /total elemental resistance/i.test(mod.pattern));
      expect(total?.statId).toBe("pseudo.pseudo_total_elemental_resistance");
      expect(attack?.min).toBeGreaterThanOrEqual(13);
      expect(fire?.min).toBeGreaterThanOrEqual(25);
      expect(attack?.min === 11 && fire?.min === 17 && !total).toBe(false);
    }
    const first = buildTradeQuery(runed, plans[0], picked, catalog);
    expect(first.mods.find((mod) => /attack speed/i.test(mod.pattern))?.min).toBeGreaterThanOrEqual(14);
    expect(first.mods.find((mod) => /fire damage to attacks/i.test(mod.pattern))?.min).toBeGreaterThanOrEqual(26);
    expect(first.mods.find((mod) => /total elemental resistance/i.test(mod.pattern))?.min).toBeGreaterThanOrEqual(72);
    expect(first.mods.find((mod) => /physical damage to attacks/i.test(mod.pattern))?.min).toBeGreaterThanOrEqual(11);
    expect(first.mods.find((mod) => mod.pattern === "equipment.ev")?.min).toBeGreaterThanOrEqual(150);
    const firstBody = first.body as { query: { stats: { type: string; value: { min: number }; filters: { id: string }[] }[] } };
    expect(firstBody.query.stats[0].type).toBe("count");
    expect(firstBody.query.stats[0].filters.map((filter) => filter.id)).toEqual(
      expect.arrayContaining([
        "explicit.stat_210067635",
        "explicit.stat_1573130764",
        "explicit.stat_3032590688",
        "explicit.stat_1050105434",
        "pseudo.pseudo_total_elemental_resistance",
      ]),
    );
    expect(firstBody.query.stats[0].value.min).toBe(first.pool - 1);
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
            return { status: 200, headers: {}, body: JSON.stringify({ id: "tight", total: 3, result: ["a", "b", "c"] }) };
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
    expect(found.listings.map((listing) => listing.amount)).toEqual([7, 12, 12]);
  });

  it("lowers the count when the first search is empty, and keeps every mod in the pool", async () => {
    let searches = 0;
    const seen: { min: number; ids: string[]; evasion: boolean }[] = [];
    const http: HttpClient = {
      async request(url, init) {
        if (!url.includes("/search/")) {
          return {
            status: 200,
            headers: {},
            body: JSON.stringify({
              result: [
                { listing: { price: { amount: 12, currency: "divine" } } },
                { listing: { price: { amount: 42, currency: "divine" } } },
                { listing: { price: { amount: 100, currency: "divine" } } },
              ],
            }),
          };
        }
        searches += 1;
        const body = JSON.parse(init?.body ?? "{}") as {
          query: {
            stats: { type: string; value: { min: number }; filters: { id: string }[] }[];
            filters?: { equipment_filters?: { filters?: { ev?: unknown } } };
          };
        };
        const ids = body.query.stats[0].filters.map((filter) => filter.id);
        const evasion = Boolean(body.query.filters?.equipment_filters?.filters?.ev);
        seen.push({ min: body.query.stats[0].value.min, ids, evasion });
        expect(body.query.stats[0].type).toBe("count");
        return {
          status: 200,
          headers: {},
          body: JSON.stringify(
            searches === 1 ? { id: "none", total: 0, result: [] } : { id: "resists", total: 3, result: ["a", "b", "c"] },
          ),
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
    expect(searches).toBe(2);
    expect(found.queryId).toBe("resists");
    expect(seen[0].min).toBe(seen[0].ids.length - 1);
    expect(seen[1].min).toBe(seen[0].min - 1);
    expect(seen[1].ids).toEqual(seen[0].ids);
    expect(seen.every((step) => step.evasion)).toBe(true);
    const ids = found.mods.map((mod) => mod.statId);
    expect(ids).toContain("explicit.stat_210067635");
    expect(ids).toContain("explicit.stat_1573130764");
    expect(ids).toContain("pseudo.pseudo_total_elemental_resistance");
    const attack = found.mods.find((mod) => mod.statId === "explicit.stat_210067635");
    const fire = found.mods.find((mod) => mod.statId === "explicit.stat_1573130764");
    expect(attack?.min).toBeGreaterThanOrEqual(13);
    expect(fire?.min).toBeGreaterThanOrEqual(26);
  });

  it("stops after three searches even when every search is empty", async () => {
    clearTradeCache();
    let searches = 0;
    const http: HttpClient = {
      async request(url) {
        if (url.includes("/search/")) {
          searches += 1;
          return { status: 200, headers: {}, body: JSON.stringify({ id: "none", total: 0, result: [] }) };
        }
        return { status: 200, headers: {}, body: JSON.stringify({ result: [] }) };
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
    expect(found.listings).toEqual([]);
    expect(found.total).toBe(0);
    expect(found.url).toContain("/Standard/none");
    expect(searches).toBeGreaterThan(0);
    expect(searches).toBeLessThanOrEqual(3);
  });

  it("stops a superseded search instead of spending more trade requests", async () => {
    clearTradeCache();
    let searches = 0;
    const controller = new AbortController();
    const http: HttpClient = {
      async request(url, init) {
        if (init?.signal?.aborted) throw new DOMException("Price check cancelled.", "AbortError");
        if (url.includes("/search/")) {
          searches += 1;
          controller.abort();
          return { status: 200, headers: {}, body: JSON.stringify({ id: "slow", total: 0, result: [] }) };
        }
        return { status: 200, headers: {}, body: JSON.stringify({ result: [] }) };
      },
    };
    await expect(
      searchItem({
        item,
        selected,
        league: "Standard",
        http,
        limiter: new RateLimiter(),
        rates: { exaltedPerDivine: 145, chaosPerDivine: 26, divinePerUnit: new Map() },
        catalog,
        signal: controller.signal,
      }),
    ).rejects.toThrow(/cancelled/);
    expect(searches).toBe(1);
  });
});

describe("skull finger ring", () => {
  it("keeps all three flat attack rolls and T1 mana leech", () => {
    const item = read("ring-skull-finger.txt");
    const selected = selectMods(item);
    const patterns = selected.map((mod) => mod.pattern).join(" | ");
    expect(patterns).toMatch(/Physical Damage to Attacks/i);
    expect(patterns).toMatch(/Fire Damage to Attacks/i);
    expect(patterns).toMatch(/Lightning Damage to Attacks/i);
    expect(patterns).toMatch(/Leech #% of Physical Attack Damage as Mana/i);
    expect(patterns).toMatch(/Dexterity/);
    expect(patterns).toMatch(/Intelligence/);
    expect(patterns).toMatch(/Cast Speed/);
    expect(selected.find((mod) => /Leech/i.test(mod.pattern))?.protected).toBe(true);
    const plans = buildRelaxPlans(selected);
    const first = buildTradeQuery(item, plans[0], selected, [
      ...catalog,
      { id: "explicit.stat_4067062424", text: "Adds # to # Lightning damage to Attacks", group: "explicit" },
      { id: "explicit.stat_707457662", text: "Leech #% of Physical Attack Damage as Mana", group: "explicit" },
      { id: "explicit.stat_3261801346", text: "# to Dexterity", group: "explicit" },
      { id: "explicit.stat_328541901", text: "# to Intelligence", group: "explicit" },
      { id: "implicit.stat_2891184298", text: "#% increased Cast Speed", group: "implicit" },
    ]);
    const body = first.body as {
      query: {
        filters?: { type_filters?: { filters?: { category?: { option?: string } } } };
        stats: { type: string; value: { min: number }; filters: { id: string }[] }[];
      };
    };
    expect(body.query.filters?.type_filters?.filters?.category?.option).toBe("accessory.ring");
    const required = body.query.stats.find((group) => group.type === "and");
    const counted = body.query.stats.find((group) => group.type === "count");
    expect(required?.filters.map((filter) => filter.id)).toEqual(
      expect.arrayContaining([
        "explicit.stat_3032590688",
        "explicit.stat_1573130764",
        "explicit.stat_4067062424",
        "explicit.stat_707457662",
      ]),
    );
    expect(counted?.filters.map((filter) => filter.id)).toEqual(
      expect.arrayContaining(["explicit.stat_3261801346", "explicit.stat_328541901", "implicit.stat_2891184298"]),
    );
    expect(counted?.value.min).toBe(1);
    expect(first.mods.find((mod) => /Physical Damage/i.test(mod.pattern))?.min).toBeGreaterThanOrEqual(9);
    expect(first.mods.find((mod) => /Fire Damage/i.test(mod.pattern))?.min).toBeGreaterThanOrEqual(25);
    expect(first.mods.find((mod) => /Lightning Damage/i.test(mod.pattern))?.min).toBeGreaterThanOrEqual(27);
    expect(first.mods.find((mod) => /Leech/i.test(mod.pattern))?.min).toBeGreaterThanOrEqual(6);
  });
});

describe("stormbound chiming staff", () => {
  it("keeps the granted skill, extra lightning damage, and life on kill on a magic staff", () => {
    const item = read("staff-stormbound-chiming.txt");
    expect(item.rarity).toBe("Magic");
    expect(item.baseType).toBe("Chiming Staff");
    expect(item.itemLevel).toBe(81);
    expect(item.category).toBe("weapon");
    const selected = selectMods(item);
    const patterns = selected.map((mod) => mod.pattern);
    expect(patterns).toEqual(
      expect.arrayContaining([
        "Grants Skill: Level # Sigil of Power",
        "Gain #% of Damage as Extra Lightning Damage",
        "Gain # Life per enemy killed",
      ]),
    );
    const query = buildTradeQuery(item, buildRelaxPlans(selected)[0], selected, [
      { id: "skill.sigil_of_power", text: "Grants Skill: Level # Sigil of Power", group: "skill" },
      { id: "explicit.stat_3278136794", text: "Gain #% of Damage as Extra Lightning Damage", group: "explicit" },
      { id: "explicit.stat_3695891184", text: "Gain # Life per enemy killed", group: "explicit" },
    ]);
    const body = query.body as {
      query: {
        filters?: { type_filters?: { filters?: { category?: { option?: string }; rarity?: { option?: string } } } };
        stats: { type: string; value?: { min: number }; filters: { id: string; value: { min: number } }[] }[];
      };
    };
    expect(body.query.filters?.type_filters?.filters?.category?.option).toBe("weapon.staff");
    expect(body.query.filters?.type_filters?.filters?.rarity?.option).toBe("magic");
    const required = body.query.stats.find((group) => group.type === "and");
    const counted = body.query.stats.find((group) => group.type === "count");
    expect(required?.filters.map((filter) => filter.id)).toEqual(
      expect.arrayContaining(["skill.sigil_of_power", "explicit.stat_3278136794"]),
    );
    expect(counted?.filters.map((filter) => filter.id)).toEqual(["explicit.stat_3695891184"]);
    expect(counted?.value?.min).toBe(1);
    expect(query.mods.find((mod) => mod.statId === "skill.sigil_of_power")?.min).toBe(20);
    expect(query.mods.find((mod) => mod.statId === "explicit.stat_3278136794")?.min).toBeGreaterThanOrEqual(52);
    expect(query.mods.find((mod) => mod.statId === "explicit.stat_3695891184")?.min).toBeGreaterThanOrEqual(72);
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
