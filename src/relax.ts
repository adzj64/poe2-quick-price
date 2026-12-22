import { MAX_SEARCHES } from "./types";

export interface RankedForRelax {
  anchor?: boolean;
  protected?: boolean;
  text?: string;
}

export interface RelaxPlan {
  /** How many of the ranked mods to keep. Count searches keep every mod. */
  modCount: number;
  /** How many of the count-filter mods must match. Omitted means the query picks N or N-1. */
  countMin?: number;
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

/** Four or more mods start one short of the full set, so one miss still matches. */
export function startingCountMin(pool: number): number {
  if (pool <= 0) return 0;
  if (pool <= 3) return pool;
  return pool - 1;
}

/**
 * Keep every real mod. The first search asks for N or N-1 of them at about 90%.
 * Later searches only change the count, then the roll floor. Mods are not dropped.
 */
export function buildRelaxPlans(selected: RankedForRelax[]): RelaxPlan[] {
  const count = selected.length;
  const drafts: RelaxPlan[] = [];
  if (count === 0) {
    drafts.push(plan(0, 0, 99, false, false, false));
  } else {
    // countMin is filled in by the query from the stat filters that actually matched.
    drafts.push(plan(count, 0.9, 99, true, true, false));
    const first = startingCountMin(count);
    const looser = Math.max(count >= 2 ? 2 : 1, first - 1);
    if (looser < first) drafts.push({ ...plan(count, 0.9, 99, false, false, false), countMin: looser });
    drafts.push({ ...plan(count, MIN_ROLL_RATIO, 99, false, false, false), countMin: looser < first ? looser : first });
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
    a.countMin === b.countMin &&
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
