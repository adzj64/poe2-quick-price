export interface Rates {
  exaltedPerDivine: number;
  chaosPerDivine: number;
  /** Trade currency id -> price of one unit in divines. */
  divinePerUnit: Map<string, number>;
}

export interface Money {
  exalted: number;
  divine: number;
  /** Chaos Orb equivalent. Absent when the chaos rate is not known yet. */
  chaos?: number;
  /** Short label, divines once the price is at least one divine. */
  label: string;
}

export function emptyRates(): Rates {
  return { exaltedPerDivine: 1, chaosPerDivine: 0, divinePerUnit: new Map([["divine", 1], ["exalted", 1]]) };
}

export function toExalted(amount: number, currency: string, rates: Rates): number | null {
  const key = currency.toLowerCase();
  const aliases: Record<string, string> = { exa: "exalted", ex: "exalted", div: "divine", cha: "chaos" };
  const id = aliases[key] ?? key;
  if (id === "divine") return amount * rates.exaltedPerDivine;
  if (id === "exalted") return amount;
  if (id === "chaos" && rates.chaosPerDivine > 0) return (amount / rates.chaosPerDivine) * rates.exaltedPerDivine;
  const divine = rates.divinePerUnit.get(id);
  if (divine === undefined) return null;
  return divine * rates.exaltedPerDivine * amount;
}

export function moneyFromExalted(exalted: number, rates: Rates): Money {
  const divine = rates.exaltedPerDivine > 0 ? exalted / rates.exaltedPerDivine : 0;
  const chaos = rates.chaosPerDivine > 0 ? divine * rates.chaosPerDivine : undefined;
  return { exalted, divine, chaos, label: formatPrice(exalted, divine) };
}

/**
 * Line under LIST AT. Divines show the exalted price, exalt prices show divines,
 * and either one adds the chaos equivalent when that rate is known.
 * Chaos is omitted below half an orb.
 */
export function formatSecondary(money: Money): string {
  const parts: string[] = [];
  if (money.label.endsWith("div")) parts.push(`${trimNumber(money.exalted)} ex`);
  else if (money.divine >= 0.01) parts.push(`${trimNumber(money.divine)} div`);
  if (money.chaos !== undefined && money.chaos >= 0.5) parts.push(`${formatChaos(money.chaos)} chaos`);
  return parts.join(" · ");
}

function formatChaos(value: number): string {
  if (value >= 10) return String(Math.round(value));
  return String(Math.round(value * 10) / 10);
}

export function formatPrice(exalted: number, divine: number): string {
  if (divine >= 1) return `${trimNumber(divine)} div`;
  return `${trimNumber(exalted)} ex`;
}

/** Slot badges and stash totals: divines from 0.01 div, otherwise exalted. */
export function formatBadge(divine: number, exalted: number): string {
  if (divine >= 0.01) return `${trimNumber(divine)} div`;
  return `${trimNumber(exalted)} ex`;
}

export function trimNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  if (Math.abs(value) >= 100) return String(Math.round(value));
  if (Math.abs(value) >= 10) return String(Math.round(value * 10) / 10);
  return String(Math.round(value * 100) / 100);
}

/**
 * Cheapest listing that is still in the same band as the median.
 * A 1-exalted outlier under a handful of divine listings is not the price.
 */
export function comparableFloor(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const mid = median(sorted);
  const sane = sorted.filter((value) => value >= mid * 0.4);
  return sane[0] ?? sorted[0];
}

/** Slightly under the anchor so the item sells. Never rounds back up to it. */
export function undercutExalted(exalted: number): number {
  if (exalted <= 0) return 0;
  const raw = exalted * 0.95;
  const stepped = raw >= 50 ? Math.floor(raw) : raw >= 5 ? Math.floor(raw * 10) / 10 : Math.floor(raw * 100) / 100;
  if (stepped > 0 && stepped < exalted) return stepped;
  const tick = exalted >= 50 ? 1 : exalted >= 5 ? 0.1 : 0.01;
  return Math.max(0, Math.round((exalted - tick) * 100) / 100);
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}
