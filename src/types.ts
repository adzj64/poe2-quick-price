/** Clipboard mod, after roll ranges like `(30-33)` have been removed. */
export type ModKind =
  | "explicit"
  | "implicit"
  | "enchant"
  | "rune"
  | "crafted"
  | "desecrated"
  | "fractured"
  | "unique"
  | "skill";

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
  /** Rolled numbers, in order. Added damage is searched on the average of the pair. */
  values: number[];
  kind: ModKind;
  /** Advanced-copy tier, 1 being the best. Absent on a plain Ctrl+C line. */
  tier?: number;
  /** Trade stat group when it is not the mod kind, such as `pseudo`. */
  statGroup?: string;
  /** Set when this line is already a known trade stat. */
  statId?: string;
  /** High-tier slot mods. A search may lower these, and only drops them after that fails. */
  anchor?: boolean;
  /** The mods that make the item. Relaxation does not drop these while any listings still use them. */
  protected?: boolean;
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
  /** Property-line defence, used as an equipment filter when the roll is high. */
  armour?: number;
  evasion?: number;
  energyShield?: number;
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
    init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
  ): Promise<HttpResponse>;
}

export const USER_AGENT = "QuickPrice/0.1 (contact: github.com/adzj64)";

/** Enough comparable listings to call the match high confidence. */
export const MIN_LISTINGS = 4;

/** Search attempts per item, including the fallbacks. One fetch follows the chosen search. */
export const MAX_SEARCHES = 3;
