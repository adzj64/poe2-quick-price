import { readStackCount, slotOccupied, type RgbImage } from "./ocr";
import { scaleSlot, type StashLayout } from "./layouts";

export interface ScannedSlot {
  name: string;
  ninjaType: string;
  count: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Read occupied fixed slots. A slot with no readable count is treated as a stack of 1. */
export function scanLayout(image: RgbImage, layout: StashLayout): ScannedSlot[] {
  const found: ScannedSlot[] = [];
  for (const slot of layout.slots) {
    const rect = scaleSlot(slot, layout, image.width, image.height);
    if (!slotOccupied(image, rect)) continue;
    const count = readStackCount(image, rect) ?? 1;
    found.push({ name: slot.name, ninjaType: slot.ninjaType, count, ...rect });
  }
  return found;
}

export function countsOf(slots: ScannedSlot[]): number[] {
  return slots.map((slot) => slot.count).sort((a, b) => a - b);
}
