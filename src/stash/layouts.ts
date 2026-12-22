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

function essenceLeft(): StashSlot[] {
  const rows = [
    ["Lesser Essence of the Body", "Essence of the Body", "Greater Essence of the Body", "Perfect Essence of the Body"],
    ["Lesser Essence of the Mind", "Essence of the Mind", "Greater Essence of the Mind", "Perfect Essence of the Mind"],
    ["Lesser Essence of Enhancement", "Essence of Enhancement", "Greater Essence of Enhancement", "Perfect Essence of Enhancement"],
    ["Lesser Essence of Abrasion", "Essence of Abrasion", "Greater Essence of Abrasion", "Perfect Essence of Abrasion"],
    ["Lesser Essence of Flames", "Essence of Flames", "Greater Essence of Flames", "Perfect Essence of Flames"],
    ["Lesser Essence of Ice", "Essence of Ice", "Greater Essence of Ice", "Perfect Essence of Ice"],
    ["Lesser Essence of Electricity", "Essence of Electricity", "Greater Essence of Electricity", "Perfect Essence of Electricity"],
    ["Lesser Essence of Ruin", "Essence of Ruin", "Greater Essence of Ruin", "Perfect Essence of Ruin"],
    ["Lesser Essence of Battle", "Essence of Battle", "Greater Essence of Battle", "Perfect Essence of Battle"],
    ["Lesser Essence of Sorcery", "Essence of Sorcery", "Greater Essence of Sorcery", "Perfect Essence of Sorcery"],
  ];
  const slots: StashSlot[] = [];
  rows.forEach((names, row) => {
    names.forEach((name, col) => {
      slots.push(slot(name, "Essences", 52 + col * 108, 28 + row * 122, 102, 116));
    });
  });
  slots.push(slot("Essence", "Essences", 990, 150, 102, 116));
  slots.push(slot("Essence", "Essences", 1110, 516, 102, 116));
  return slots;
}

/**
 * Slot boxes measured on Adam's stash screenshots.
 * Spare slots are omitted because the item in them is not fixed.
 */
export const STASH_LAYOUTS: StashLayout[] = [
  {
    id: "currency",
    label: "Currency",
    width: 1630,
    height: 1314,
    slots: [
      slot("Orb of Transmutation", "Currency", 22, 124, 118, 128),
      slot("Greater Orb of Transmutation", "Currency", 148, 124, 118, 128),
      slot("Perfect Orb of Transmutation", "Currency", 274, 124, 118, 128),
      slot("", "Currency", 427, 124, 118, 128),
      slot("", "Currency", 562, 124, 118, 128),
      slot("", "Currency", 712, 124, 100, 104),
      slot("", "Currency", 22, 259, 118, 128),
      slot("", "Currency", 148, 259, 118, 128),
      slot("", "Currency", 38, 666, 110, 110),
      slot("", "Currency", 851, 440, 100, 100),
      slot("", "Currency", 986, 440, 110, 100),
      slot("", "Currency", 1122, 440, 110, 100),
      slot("", "Currency", 982, 567, 100, 100),
      slot("", "Currency", 1100, 556, 96, 96),
    ],
  },
  {
    id: "fragments",
    label: "Fragments",
    width: 1236,
    height: 1252,
    slots: [
      slot("", "Fragments", 135, 397, 110, 110),
      slot("", "Fragments", 81, 838, 90, 90),
      slot("", "Fragments", 215, 840, 90, 90),
      slot("", "Fragments", 455, 840, 90, 90),
    ],
  },
  {
    id: "abyss",
    label: "Abyss",
    width: 1248,
    height: 1216,
    slots: [
      slot("", "Abyss", 575, 305, 80, 80),
      slot("", "Abyss", 575, 437, 90, 90),
      slot("", "Abyss", 510, 570, 80, 80),
      slot("", "Abyss", 580, 705, 80, 80),
      slot("", "Abyss", 378, 1031, 90, 90),
      slot("", "Abyss", 1040, 1029, 80, 80),
    ],
  },
  {
    id: "expedition",
    label: "Expedition",
    width: 1270,
    height: 1231,
    slots: [
      slot("", "Expedition", 368, 528, 110, 100),
      slot("", "Expedition", 499, 526, 100, 100),
      slot("", "Expedition", 165, 810, 90, 90),
    ],
  },
  {
    id: "essence",
    label: "Essence",
    width: 1278,
    height: 1251,
    slots: essenceLeft(),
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
