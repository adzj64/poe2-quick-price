import { describe, expect, it } from "vitest";
import { undercutExalted, median } from "../src/money";
import { pickSoftcoreLeague } from "../src/leagues";
import { buildRelaxPlans, firstSufficient, scaledMin } from "../src/relax";
import type { ParsedMod } from "../src/types";

const mods: ParsedMod[] = [1, 2, 3, 4].map((value) => ({
  text: `mod ${value}`,
  pattern: `# mod ${value}`,
  values: [value * 10],
  kind: "explicit" as const,
}));

describe("relaxation", () => {
  it("starts tight and then drops mods, floors, and item level", () => {
    const plans = buildRelaxPlans(mods);
    expect(plans.length).toBeLessThanOrEqual(8);
    expect(plans[0]).toMatchObject({ modCount: 4, ratio: 0.9, useCorruption: true });
    expect(plans.some((plan) => plan.ilvlDelta > plans[0].ilvlDelta)).toBe(true);
    const dropped = plans.find((plan) => plan.modCount < plans[0].modCount);
    expect(dropped).toBeTruthy();
    expect(plans.every((plan) => plan.ratio === 0 || plan.ratio >= 0.85)).toBe(true);
    expect(plans[plans.length - 1].modCount).toBe(1);
    expect(plans.every((plan) => plan.modCount >= 1)).toBe(true);
  });

  it("does not drop anchor mods", () => {
    const anchored = mods.map((mod, index) => ({ ...mod, anchor: index < 2, protected: index < 2 }));
    const plans = buildRelaxPlans(anchored);
    expect(plans.every((plan) => plan.modCount >= 2)).toBe(true);
  });

  it("does not repeat an identical step when the item has fewer mods", () => {
    const plans = buildRelaxPlans(mods.slice(0, 2));
    const keys = plans.map((plan) => `${plan.modCount}:${plan.ratio}:${plan.ilvlDelta}:${plan.useAltStats}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(plans[0].modCount).toBe(2);
  });

  it("stops at the first search with enough listings", () => {
    expect(firstSufficient([1, 3, 8], 5)).toBe(2);
    expect(firstSufficient([9], 5)).toBe(0);
    expect(firstSufficient([1, 2], 5)).toBe(1);
  });

  it("sets minimums at about 87 percent of the roll", () => {
    expect(scaledMin(193, 0.87)).toBe(168);
    expect(scaledMin(40, 0.87)).toBe(35);
    expect(scaledMin(7.5, 0.87)).toBe(6.53);
  });

  it("lists a little under the cheapest price", () => {
    expect(undercutExalted(100)).toBeLessThan(100);
    expect(undercutExalted(100)).toBe(95);
    expect(undercutExalted(10)).toBeLessThan(10);
    expect(median([1, 4, 9])).toBe(4);
    expect(median([1, 4])).toBe(2.5);
  });

  it("picks the current softcore league instead of hardcore or standard", () => {
    expect(
      pickSoftcoreLeague([
        { id: "Conquerors of Wraeclast" },
        { id: "HC Conquerors of Wraeclast" },
        { id: "Standard" },
        { id: "Hardcore" },
      ]),
    ).toBe("Conquerors of Wraeclast");
  });
});
