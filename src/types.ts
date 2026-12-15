/** Clipboard mod, after roll ranges like `(30-33)` have been removed. */
export type ModKind =
  | "explicit"
  | "implicit"
  | "enchant"
  | "rune"
  | "crafted"
  | "desecrated"
  | "fractured"
  | "unique";

export type Category =
  | "weapon"
  | "armour"
  | "jewellery"
  | "jewel"
  | "waystone"
  | "gem"
  | "stackable"
  | "other";

export interface ParsedMod {
  /** Rolled line, tags and range brackets removed. */
  text: string;
  /** Same line with numbers replaced by `#`, matching trade stat text. */
  pattern: string;
  /** Rolled numbers, in order. The first is what the trade filter uses. */
  values: number[];
  kind: ModKind;
}

export interface ParsedItem {
  itemClass: string;
  rarity: string;
  name: string;
  baseType: string;
  category: Category;
  itemLevel?: number;
  quality?: number;
  sockets: number;
  stackSize?: number;
  stackMax?: number;
  gemLevel?: number;
  waystoneTier?: number;
  corrupted: boolean;
  fractured: boolean;
  unidentified: boolean;
  mirrored: boolean;
  /** Currency, runes, soul cores, omens, uncut gems: price from poe.ninja. */
  stackable: boolean;
  mods: ParsedMod[];
}

export interface StatEntry {
  id: string;
  text: string;
  group: string;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
  /** Set by the desktop shell when this response was written to the local trade log. */
  logPath?: string;
}

export interface HttpClient {
  request(
    url: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string },
  ): Promise<HttpResponse>;
}

export const USER_AGENT = "QuickPrice/0.1 (contact: github.com/adzj64)";

/** Enough comparable listings to quote a price. */
export const MIN_LISTINGS = 5;

/** Search attempts, including the relaxed ones. One fetch follows the last search. */
export const MAX_SEARCHES = 6;
