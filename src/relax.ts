import type { ParsedMod } from "./types";
import { MAX_SEARCHES } from "./types";

export interface RelaxPlan {
  /** How many of the ranked mods to keep. 0 drops every mod. */
  modCount: number;
  /** Minimum roll as a fraction of the item's value. 0.87 is about 85–90%. */
  ratio: number;
  /** Subtracted from item level. A large delta removes the item-level filter. */
  ilvlDelta: number;
  useQuality: boolean;
  useSockets: boolean;
  useCorruption: boolean;
}

/**
 * Tight search first, then drop the least valuable mod, lower the floors,
 * and widen item level. Capped so one hotkey cannot fan out into a scrape.
 */
const STEPS: RelaxPlan[] = [
  { modCount: 4, ratio: 0.87, ilvlDelta: 2, useQuality: true, useSockets: true, useCorruption: true },
  { modCount: 4, ratio: 0.75, ilvlDelta: 5, useQuality: true, useSockets: true, useCorruption: true },
  { modCount: 3, ratio: 0.75, ilvlDelta: 5, useQuality: true, useSockets: true, useCorruption: true },
  { modCount: 2, ratio: 0.6, ilvlDelta: 10, useQuality: false, useSockets: true, useCorruption: true },
  { modCount: 1, ratio: 0.6, ilvlDelta: 15, useQuality: false, useSockets: false, useCorruption: false },
  { modCount: 0, ratio: 0, ilvlDelta: 99, useQuality: false, useSockets: false, useCorruption: false },
];

export function buildRelaxPlans(selected: ParsedMod[]): RelaxPlan[] {
  const available = selected.length;
  const plans = STEPS.map((step) => ({
    ...step,
    modCount: step.modCount === 0 ? 0 : Math.min(step.modCount, available),
  }));
  const unique: RelaxPlan[] = [];
  for (const plan of plans) {
    const previous = unique[unique.length - 1];
    if (previous && samePlan(previous, plan)) continue;
    unique.push(plan);
    if (unique.length >= MAX_SEARCHES) break;
  }
  return unique;
}

function samePlan(a: RelaxPlan, b: RelaxPlan): boolean {
  return (
    a.modCount === b.modCount &&
    a.ratio === b.ratio &&
    a.ilvlDelta === b.ilvlDelta &&
    a.useQuality === b.useQuality &&
    a.useSockets === b.useSockets &&
    a.useCorruption === b.useCorruption
  );
}

/** Index of the first search that returned enough listings, or the last try. */
export function firstSufficient(counts: number[], minimum: number): number {
  if (counts.length === 0) return 0;
  const found = counts.findIndex((count) => count >= minimum);
  return found === -1 ? counts.length - 1 : found;
}

/** Integer rolls floor. The first number of a range mod is the filter. */
export function scaledMin(value: number, ratio: number): number {
  if (!Number.isFinite(value) || value <= 0 || ratio <= 0) return 0;
  const scaled = value * ratio;
  if (Number.isInteger(value)) return Math.max(1, Math.floor(scaled));
  return Math.max(0.01, Math.floor(scaled * 100) / 100);
}
