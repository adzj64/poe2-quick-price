import type { SlotRect } from "./ocr";

export interface StashSlot extends SlotRect {
  name: string;
  ninjaType: string;
}

export interface StashLayout {
  id: string;
  label: string;
  width: number;
  height: number;
  slots: StashSlot[];
}

function slot(name: string, ninjaType: string, x: number, y: number, w: number, h: number): StashSlot {
  return { name, ninjaType, x, y, w, h };
}

function grid(
  names: string[][],
  ninjaType: string,
  x: number,
  y: number,
  pitchX: number,
  pitchY: number,
  w: number,
  h: number,
): StashSlot[] {
  const slots: StashSlot[] = [];
  names.forEach((row, rowIndex) => {
    row.forEach((name, colIndex) => {
      slots.push(slot(name, ninjaType, x + colIndex * pitchX, y + rowIndex * pitchY, w, h));
    });
  });
  return slots;
}

const ESSENCE_LEFT = [
  "the Body",
  "the Mind",
  "Enhancement",
  "Abrasion",
  "Flames",
  "Ice",
  "Electricity",
  "Ruin",
  "Battle",
  "Sorcery",
];
const ESSENCE_RIGHT = ["Seeking", "Insulation", "Thawing", "Grounding", "Alacrity", "Opulence", "Command"];
const ESSENCE_TIERS = ["Lesser Essence of", "Essence of", "Greater Essence of", "Perfect Essence of"];

function essenceGrid(families: string[], x: number): StashSlot[] {
  return grid(
    families.map((family) => ESSENCE_TIERS.map((tier) => `${tier} ${family}`)),
    "Essences",
    x,
    28,
    familyPitch(families),
    122,
    102,
    116,
  );
}

function familyPitch(families: string[]): number {
  return families === ESSENCE_RIGHT ? 116 : 108;
}

const RUNE_TIERS = ["Lesser", "", "Greater"] as const;

function runeFamily(family: string, tier: (typeof RUNE_TIERS)[number]): string {
  return tier ? `${tier} ${family} Rune` : `${family} Rune`;
}

function runeBlock(families: string[], x: number, y: number): StashSlot[] {
  return grid(
    families.map((family) => RUNE_TIERS.map((tier) => runeFamily(family, tier))),
    "Runes",
    x,
    y,
    122,
    135,
    116,
    116,
  );
}

/**
 * Slot boxes measured on Adam's stash screenshots.
 * A blank name is a fixed slot whose item is not confirmed, or a wildcard slot.
 * Those stacks are counted and left unpriced.
 */
export const STASH_LAYOUTS: StashLayout[] = [
  {
    id: "currency",
    label: "Currency",
    width: 1630,
    height: 1314,
    slots: [
      slot("Orb of Transmutation", "Currency", 22, 124, 118, 128),
      slot("Greater Orb of Transmutation", "Currency", 144, 124, 118, 128),
      slot("Perfect Orb of Transmutation", "Currency", 266, 124, 118, 128),
      slot("Orb of Alchemy", "Currency", 427, 124, 118, 128),
      slot("Vaal Orb", "Currency", 562, 124, 118, 128),
      slot("Orb of Annulment", "Currency", 685, 114, 118, 128),
      slot("Lesser Jeweller's Orb", "Currency", 859, 124, 118, 128),
      slot("Greater Jeweller's Orb", "Currency", 981, 124, 118, 128),
      slot("Perfect Jeweller's Orb", "Currency", 1103, 124, 118, 128),
      slot("Orb of Augmentation", "Currency", 22, 259, 118, 128),
      slot("Greater Orb of Augmentation", "Currency", 144, 259, 118, 128),
      slot("Perfect Orb of Augmentation", "Currency", 254, 257, 118, 128),
      slot("Orb of Chance", "Currency", 424, 250, 120, 128),
      slot("Fracturing Orb", "Currency", 556, 250, 120, 128),
      slot("Divine Orb", "Currency", 708, 255, 122, 123),
      slot("Artificer's Orb", "Currency", 1090, 255, 118, 128),
      slot("Regal Orb", "Currency", 22, 394, 118, 128),
      slot("Greater Regal Orb", "Currency", 154, 390, 123, 122),
      slot("Perfect Regal Orb", "Currency", 276, 391, 122, 120),
      slot("Mirror of Kalandra", "Currency", 500, 400, 90, 90),
      slot("Hinekora's Lock", "Currency", 630, 385, 120, 120),
      slot("Arcanist's Etcher", "Currency", 842, 430, 124, 124),
      slot("Armourer's Scrap", "Currency", 977, 431, 124, 123),
      slot("Blacksmith's Whetstone", "Currency", 1112, 430, 124, 123),
      slot("Exalted Orb", "Currency", 32, 525, 124, 123),
      slot("Greater Exalted Orb", "Currency", 154, 525, 122, 123),
      slot("Perfect Exalted Orb", "Currency", 274, 520, 118, 128),
      slot("Glassblower's Bauble", "Currency", 956, 559, 118, 128),
      slot("Gemcutter's Prism", "Currency", 1112, 565, 123, 123),
      slot("Chaos Orb", "Currency", 22, 658, 126, 128),
      slot("Greater Chaos Orb", "Currency", 154, 660, 122, 123),
      slot("Perfect Chaos Orb", "Currency", 274, 655, 118, 128),
      slot("Transmutation Shard", "Currency", 368, 910, 118, 120),
      slot("Regal Shard", "Currency", 505, 916, 123, 123),
      slot("Chance Shard", "Currency", 640, 916, 123, 123),
      slot("Artificer's Shard", "Currency", 775, 916, 123, 123),
    ],
  },
  {
    id: "fragments",
    label: "Fragments",
    width: 1236,
    height: 1252,
    slots: [
      slot("Breach Splinter", "Breach", 128, 390, 120, 119),
      slot("An Audience with the King", "Fragments", 73, 832, 120, 120),
      slot("Head of the King", "Fragments", 208, 833, 224, 119),
      slot("Call of the Shadows", "Fragments", 448, 832, 120, 120),
    ],
  },
  {
    id: "runes",
    label: "Runes",
    width: 1279,
    height: 1266,
    slots: [
      ...runeBlock(["Desert", "Iron", "Rebirth", "Resolve"], 36, 150),
      ...runeBlock(["Glacial", "Body", "Inspiration", "Adept"], 455, 150),
      ...runeBlock(["Storm", "Mind", "Stone", "Robust"], 875, 150),
      slot("", "Runes", 848, 856, 119, 118),
      slot("", "Runes", 983, 856, 119, 118),
      slot("", "Runes", 39, 991, 118, 119),
      slot("", "Runes", 173, 991, 119, 118),
      slot("", "Runes", 578, 991, 120, 119),
      slot("", "Runes", 848, 991, 119, 119),
      slot("", "Runes", 983, 991, 119, 119),
      slot("", "Runes", 38, 1126, 119, 118),
      slot("", "Runes", 443, 1126, 119, 118),
      slot("", "Runes", 578, 1126, 120, 118),
      slot("", "Runes", 714, 1126, 118, 118),
      slot("", "Runes", 848, 1126, 120, 118),
      slot("", "Runes", 984, 1126, 118, 118),
    ],
  },
  {
    id: "socketables",
    label: "Kalguuran",
    width: 1270,
    height: 1263,
    slots: [],
  },
  {
    id: "talismans",
    label: "Ancient",
    width: 1260,
    height: 1255,
    slots: [],
  },
  {
    id: "idols",
    label: "Idols",
    width: 1294,
    height: 1240,
    slots: [],
  },
  {
    id: "soulcores",
    label: "Soul Cores",
    width: 1288,
    height: 1252,
    slots: [],
  },
  {
    id: "ritual",
    label: "Ritual",
    width: 1270,
    height: 1240,
    slots: [
      slot("Head of the King", "Fragments", 529, 41, 221, 116),
      slot("Call of the Shadows", "Fragments", 782, 41, 118, 116),
      slot("Omen of Bartering", "Ritual", 669, 242, 119, 120),
      slot("Omen of Gambling", "Ritual", 791, 242, 119, 119),
      slot("Omen of Resurgence", "Ritual", 189, 418, 119, 119),
      slot("Omen of Dextral Exaltation", "Ritual", 310, 418, 120, 119),
      slot("Omen of Greater Exaltation", "Ritual", 432, 418, 119, 119),
      slot("Omen of Catalysing Exaltation", "Ritual", 371, 539, 119, 119),
      slot("Omen of Chance", "Ritual", 641, 715, 119, 119),
      slot("Omen of the Blessed", "Ritual", 817, 715, 118, 119),
      slot("Omen of Dextral Crystallisation", "Ritual", 223, 882, 119, 128),
      slot("Omen of Sinistral Crystallisation", "Ritual", 344, 890, 119, 119),
      slot("Omen of Refreshment", "Ritual", 189, 1093, 119, 119),
      slot("Omen of Amelioration", "Ritual", 432, 1093, 119, 119),
    ],
  },
  {
    id: "abyss",
    label: "Abyss",
    width: 1248,
    height: 1216,
    slots: [
      slot("Preserved Cranium", "Abyss", 568, 298, 119, 119),
      slot("Preserved Jawbone", "Abyss", 568, 430, 119, 119),
      slot("Preserved Collarbone", "Abyss", 503, 563, 119, 119),
      slot("Preserved Rib", "Abyss", 568, 695, 119, 119),
      slot("Omen of the Sovereign", "Ritual", 239, 1024, 119, 119),
      slot("Omen of Abyssal Echoes", "Ritual", 371, 1024, 119, 119),
      slot("Omen of the Liege", "Ritual", 635, 1024, 120, 119),
      slot("Omen of Sinistral Necromancy", "Ritual", 900, 1024, 119, 119),
      slot("Omen of the Blackblooded", "Ritual", 1032, 1024, 120, 119),
    ],
  },
  {
    id: "expedition",
    label: "Expedition",
    width: 1270,
    height: 1231,
    slots: [
      slot("Expedition Logbook", "Expedition", 289, 74, 120, 118),
      slot("Expedition Logbook", "Expedition", 426, 74, 116, 116),
      slot("Expedition Logbook", "Expedition", 830, 74, 117, 116),
      slot("Verisium", "Verisium", 362, 519, 124, 124),
      slot("Exceptional Verisium", "Verisium", 492, 519, 119, 119),
      slot("Medved's Crest of the Circle", "Verisium", 357, 654, 118, 118),
      slot("Olroth's Crest of the Sun", "Verisium", 627, 654, 119, 118),
      slot("Uhtred's Crest of the Chalice", "Verisium", 762, 654, 118, 119),
      slot("Adaptive Alloy", "Verisium", 154, 803, 119, 117),
      slot("Expansive Alloy", "Verisium", 424, 803, 119, 117),
      slot("Prismatic Alloy", "Verisium", 559, 803, 119, 117),
      slot("Swift Alloy", "Verisium", 695, 803, 118, 117),
      slot("Celestial Alloy", "Verisium", 965, 803, 118, 117),
      slot("Mystic Alloy", "Verisium", 223, 938, 116, 116),
      slot("Transcendent Alloy", "Verisium", 358, 938, 116, 116),
      slot("", "Verisium", 628, 938, 115, 116),
      slot("Blazing Flux", "Expedition", 359, 1087, 115, 116),
      slot("Chilling Flux", "Expedition", 493, 1087, 116, 116),
      slot("Crackling Flux", "Expedition", 628, 1087, 116, 116),
      slot("Void Flux", "Expedition", 763, 1087, 117, 116),
    ],
  },
  {
    id: "delirium",
    label: "Delirium",
    width: 1273,
    height: 1249,
    slots: [
      slot("Diluted Liquid Guilt", "Delirium", 274, 387, 119, 119),
      slot("Simulacrum", "Fragments", 585, 461, 119, 119),
      slot("Potent Liquid Melancholy", "Delirium", 719, 1002, 118, 117),
    ],
  },
  {
    id: "breach",
    label: "Breach",
    width: 1282,
    height: 1257,
    slots: [],
  },
  {
    id: "essence",
    label: "Essence",
    width: 1278,
    height: 1251,
    slots: [
      ...essenceGrid(ESSENCE_LEFT, 52),
      ...essenceGrid(ESSENCE_RIGHT, 756),
      slot("Essence of Hysteria", "Essences", 633, 878, 106, 105),
      slot("Essence of the Breach", "Essences", 773, 877, 107, 108),
      slot("Essence of Horror", "Essences", 525, 999, 107, 107),
      slot("Essence of Insanity", "Essences", 633, 999, 106, 106),
      slot("Essence of the Abyss", "Essences", 525, 1121, 107, 106),
    ],
  },
];

export function layoutById(id: string): StashLayout | undefined {
  return STASH_LAYOUTS.find((layout) => layout.id === id);
}

export function scaleSlot(slotRect: SlotRect, layout: StashLayout, width: number, height: number): SlotRect {
  const sx = width / layout.width;
  const sy = height / layout.height;
  return { x: slotRect.x * sx, y: slotRect.y * sy, w: slotRect.w * sx, h: slotRect.h * sy };
}
