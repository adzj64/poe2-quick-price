import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { selectMods } from "../src/mods";
import { grantedSkillMod, parseItem } from "../src/parser";
import { buildTradeQuery } from "../src/query";
import { buildRelaxPlans } from "../src/relax";
import { matchStat } from "../src/stats";
import type { PriceQuote } from "../src/price";
import { renderOverlay } from "../src/view";
import type { StatEntry } from "../src/types";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../fixtures/items");
const read = (name: string) => parseItem(readFileSync(join(dir, name), "utf8"))!;

const catalog: StatEntry[] = [
  { id: "skill.blazing_vortex", text: "Grants Skill: Level # Blazing Vortex", group: "skill" },
  { id: "explicit.stat_210067635", text: "#% increased Attack Speed (Local)", group: "explicit" },
  { id: "explicit.stat_681332047", text: "#% increased Attack Speed", group: "explicit" },
  { id: "explicit.stat_709508406", text: "Adds # to # Fire Damage", group: "explicit" },
  { id: "explicit.stat_1545858329", text: "# to Level of all Lightning Spell Skills", group: "explicit" },
  { id: "explicit.stat_2974417149", text: "#% increased Spell Damage", group: "explicit" },
];

const plain = `Item Class: Bows
Rarity: Unique
The Flame of Hope
Tribal Bow
--------
Quality: +20%
--------
Sockets: S S
--------
Item Level: 80
--------
Grants Skill: Level 18 Blazing Vortex
18% increased Attack Speed
Adds 148 to 466 Fire Damage
5% increased Attack Speed (rune)
`;

describe("granted skills and unique rune mods", () => {
  it("reads the granted skill from a plain copy and from the advanced roll range", () => {
    const basic = parseItem(plain)!;
    const grant = basic.mods.find((mod) => mod.kind === "skill");
    expect(grant?.text).toBe("Grants Skill: Level 18 Blazing Vortex");
    expect(grant?.pattern).toBe("Grants Skill: Level # Blazing Vortex");
    expect(grant?.values).toEqual([18]);
    expect(basic.mods.find((mod) => mod.kind === "rune")?.text).toBe("5% increased Attack Speed");

    const advanced = read("unique-flame-of-hope.txt");
    expect(advanced.name).toBe("The Flame of Hope");
    expect(advanced.baseType).toBe("Tribal Bow");
    expect(advanced.itemLevel).toBe(80);
    expect(advanced.quality).toBe(20);
    expect(advanced.sockets).toBe(2);
    expect(advanced.mods.find((mod) => mod.kind === "skill")?.values).toEqual([18]);
    expect(grantedSkillMod("Grants Level 18 Blazing Vortex Skill")?.pattern).toBe(
      "Grants Skill: Level # Blazing Vortex",
    );
  });

  it("keeps a granted skill that sits in the properties section", () => {
    const item = parseItem(`Item Class: Bows
Rarity: Unique
The Flame of Hope
Tribal Bow
--------
Grants Skill: Level 18 Blazing Vortex
Quality: +20%
Sockets: S S
--------
Item Level: 80
--------
18% increased Attack Speed
`)!;
    expect(item.name).toBe("The Flame of Hope");
    expect(item.mods.find((mod) => mod.kind === "skill")?.values).toEqual([18]);
  });

  it("matches the skill stat and searches the exact level, not a scaled roll", () => {
    const item = read("unique-flame-of-hope.txt");
    const selected = selectMods(item);
    const grant = selected.find((mod) => mod.kind === "skill");
    expect(grant?.protected).toBe(true);
    expect(grant?.anchor).toBe(true);
    expect(selected.some((mod) => mod.kind === "rune")).toBe(false);
    expect(selected.some((mod) => mod.text === "5% increased Attack Speed")).toBe(false);
    expect(selected.some((mod) => mod.pattern === "#% increased Attack Speed")).toBe(true);

    const matched = matchStat("Grants Skill: Level # Blazing Vortex", "skill", "weapon", catalog);
    expect(matched?.id).toBe("skill.blazing_vortex");

    const plans = buildRelaxPlans(selected);
    const guards = selected.filter((mod) => mod.protected).length;
    expect(plans.every((plan) => plan.modCount >= guards)).toBe(true);
    for (const plan of plans) {
      const query = buildTradeQuery(item, plan, selected, catalog);
      const skill = query.mods.find((mod) => mod.kind === "skill");
      if (!skill) continue;
      expect(skill.statId).toBe("skill.blazing_vortex");
      expect(skill.min).toBe(18);
      const body = query.body as { query: { stats: { filters: { id: string; value: { min: number } }[] }[] } };
      const filter = body.query.stats[0].filters.find((entry) => entry.id === "skill.blazing_vortex");
      expect(filter?.value.min).toBe(18);
      expect(query.mods.some((mod) => mod.text === "5% increased Attack Speed")).toBe(false);
    }
    const loose = plans.find((plan) => plan.ratio > 0 && plan.ratio < 0.9)!;
    const loosened = buildTradeQuery(item, loose, selected, catalog);
    const speed = loosened.mods.find((mod) => mod.pattern === "#% increased Attack Speed");
    expect(speed?.min).toBeLessThan(18);
    expect(loosened.mods.find((mod) => mod.kind === "skill")?.min).toBe(18);
  });

  it("keeps +level of skills exact on a rare wand while other rolls relax", () => {
    const item = read("wand-rare.txt");
    const selected = selectMods(item);
    const level = selected.find((mod) => /level of all/i.test(mod.pattern));
    expect(level?.protected).toBe(true);
    expect(level?.values).toEqual([5]);
    const plans = buildRelaxPlans(selected);
    expect(plans.every((plan) => plan.modCount >= selected.filter((mod) => mod.protected).length)).toBe(true);
    const loose = plans.find((plan) => plan.ratio > 0 && plan.ratio < 0.9)!;
    const query = buildTradeQuery(item, loose, selected, catalog);
    const skill = query.mods.find((mod) => /level of all/i.test(mod.pattern));
    expect(skill?.statId).toBe("explicit.stat_1545858329");
    expect(skill?.min).toBe(5);
    const spell = query.mods.find((mod) => mod.pattern === "#% increased Spell Damage");
    expect(spell?.min).toBeLessThan(81);
  });

  it("shows the granted skill level in the overlay filter list", () => {
    const item = read("unique-flame-of-hope.txt");
    const quote = {
      ok: true,
      item,
      league: "Standard",
      source: "trade",
      listAt: { exalted: 2700, divine: 9, label: "9 div" },
      mods: [
        {
          text: "Grants Skill: Level 18 Blazing Vortex",
          pattern: "Grants Skill: Level # Blazing Vortex",
          statId: "skill.blazing_vortex",
          min: 18,
          kind: "skill",
        },
      ],
      listings: 4,
      total: 4,
      relaxedSteps: 0,
      tradeUrl: "https://www.pathofexile.com/trade2/search/poe2/Standard",
    } as PriceQuote;
    const html = renderOverlay({ kind: "quote", quote }, "Standard", false, "Ctrl+Shift+D");
    expect(html).toContain("Level 18");
    expect(html).toContain("Grants Skill: Level 18 Blazing Vortex");
    expect(html).toContain("Ctrl+Shift+D");
    expect(html).not.toContain("5% increased Attack Speed");
  });
});
