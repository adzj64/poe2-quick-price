import { formatBadge, type Rates } from "../money";
import { lookupStackable } from "../ninja";
import type { HttpClient, ParsedItem } from "../types";
import type { ScannedSlot } from "./scan";

export interface PricedSlot extends ScannedSlot {
  divine: number;
  exalted: number;
  label: string;
}

export interface TabScan {
  id: string;
  label: string;
  scannedAt: string;
  divine: number;
  exalted: number;
  stacks: PricedSlot[];
}

export interface StashCache {
  league: string;
  tabs: Record<string, TabScan>;
}

export function emptyCache(): StashCache {
  return { league: "", tabs: {} };
}

function stackableItem(name: string, count: number): ParsedItem {
  return {
    itemClass: "Stackable Currency",
    rarity: "Currency",
    name,
    baseType: name,
    category: "stackable",
    sockets: 0,
    stackSize: count,
    corrupted: false,
    fractured: false,
    unidentified: false,
    mirrored: false,
    stackable: true,
    mods: [],
  };
}

export async function priceSlots(
  slots: ScannedSlot[],
  league: string,
  http: HttpClient,
): Promise<{ slots: PricedSlot[]; rates: Rates | null }> {
  const priced: PricedSlot[] = [];
  let rates: Rates | null = null;
  for (const slot of slots) {
    if (!slot.name) {
      priced.push({ ...slot, divine: 0, exalted: 0, label: "" });
      continue;
    }
    const quote = await lookupStackable(stackableItem(slot.name, slot.count), league, http);
    if (!quote) {
      priced.push({ ...slot, divine: 0, exalted: 0, label: "" });
      continue;
    }
    rates = quote.rates;
    priced.push({
      ...slot,
      divine: quote.stack.divine,
      exalted: quote.stack.exalted,
      label: formatBadge(quote.stack.divine, quote.stack.exalted),
    });
  }
  return { slots: priced, rates };
}

export function tabTotal(slots: PricedSlot[]): { divine: number; exalted: number } {
  return slots.reduce(
    (sum, slot) => ({ divine: sum.divine + slot.divine, exalted: sum.exalted + slot.exalted }),
    { divine: 0, exalted: 0 },
  );
}

export function biggestStacks(cache: StashCache, limit = 10): { line: string; divine: number }[] {
  const stacks = Object.values(cache.tabs).flatMap((tab) =>
    tab.stacks.filter((slot) => slot.name && slot.divine > 0),
  );
  stacks.sort((a, b) => b.divine - a.divine);
  return stacks.slice(0, limit).map((slot) => ({
    divine: slot.divine,
    line: `${slot.count} × ${slot.name} — ${slot.label}`,
  }));
}

export function pricedCount(cache: StashCache): number {
  return Object.values(cache.tabs).reduce(
    (sum, tab) => sum + tab.stacks.filter((slot) => slot.name && slot.divine > 0).length,
    0,
  );
}
