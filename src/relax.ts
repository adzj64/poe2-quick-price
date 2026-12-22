import { MAX_SEARCHES } from "./types";

export interface RankedForRelax {
  anchor?: boolean;
  protected?: boolean;
  text?: string;
}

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
  /** Retry the same mods with the other trade stat (global instead of local, desecrated instead of explicit). */
  useAltStats: boolean;
}

/**
 * Tight search first, then drop the least valuable mod, lower the floors,
 * and widen item level. Capped so one hotkey cannot fan out into a scrape.
 */
/** Rolls stay inside this floor. 15% attack speed becomes 14%, then 13%, not 11%. */
export const MIN_ROLL_RATIO = 0.85;

/**
 * Drop item level and filler first. Tier 1 and tier 2 rolls stay at 85–90%.
 * Protected mods (attack speed, a real flat-damage roll, a big resist total)
 * stay in every plan. An empty plan is only for an item with no mods.
 */
export function buildRelaxPlans(selected: RankedForRelax[]): RelaxPlan[] {
  const count = selected.length;
  const guards = selected.filter((mod) => mod.protected).length;
  const minKeep = count === 0 ? 0 : Math.max(guards, 1);
  const drafts: RelaxPlan[] = [];
  if (count === 0) {
    drafts.push(plan(0, 0, 99, false, false, false));
  } else {
    drafts.push(plan(count, 0.9, 5, true, true, false));
    drafts.push(plan(count, 0.9, 99, false, false, false));
    for (let keep = count - 1; keep >= minKeep; keep -= 1) {
      drafts.push(plan(keep, 0.9, 99, false, false, false));
    }
    drafts.push(plan(minKeep, MIN_ROLL_RATIO, 99, false, false, false));
    drafts.push(plan(minKeep, MIN_ROLL_RATIO, 99, false, false, true));
  }
  const unique: RelaxPlan[] = [];
  for (const step of drafts) {
    const previous = unique[unique.length - 1];
    if (previous && samePlan(previous, step)) continue;
    unique.push(step);
    if (unique.length >= MAX_SEARCHES) break;
  }
  return unique;
}

function plan(
  modCount: number,
  ratio: number,
  ilvlDelta: number,
  useCorruption: boolean,
  useSockets: boolean,
  useAltStats: boolean,
): RelaxPlan {
  return {
    modCount,
    ratio,
    ilvlDelta,
    useQuality: ratio >= 0.9,
    useSockets,
    useCorruption,
    useAltStats,
  };
}

function samePlan(a: RelaxPlan, b: RelaxPlan): boolean {
  return (
    a.modCount === b.modCount &&
    a.ratio === b.ratio &&
    a.ilvlDelta === b.ilvlDelta &&
    a.useQuality === b.useQuality &&
    a.useSockets === b.useSockets &&
    a.useCorruption === b.useCorruption &&
    a.useAltStats === b.useAltStats
  );
}

/** Index of the first search that returned enough listings, or the last try. */
export function firstSufficient(counts: number[], minimum: number): number {
  if (counts.length === 0) return 0;
  const found = counts.findIndex((count) => count >= minimum);
  return found === -1 ? counts.length - 1 : found;
}

/** About 90% of the roll, rounded. Never above the roll itself. */
export function scaledMin(value: number, ratio: number): number {
  if (!Number.isFinite(value) || value <= 0 || ratio <= 0) return 0;
  const scaled = value * ratio;
  const rounded = Number.isInteger(value) ? Math.round(scaled) : Math.round(scaled * 100) / 100;
  return Math.max(1, Math.min(rounded, value));
}
