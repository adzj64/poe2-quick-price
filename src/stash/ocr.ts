/** RGB image, row-major, 3 bytes per pixel. */
export interface RgbImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface SlotRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

import digitSamples from "./digit-samples.json";

const GLYPH_W = 10;
const GLYPH_H = 16;

/** Labeled digit glyphs. Nearest sample wins, which tolerates JPEG noise better than one average glyph. */
let samples: { digit: number; glyph: number[] }[] = digitSamples as { digit: number; glyph: number[] }[];

export function setDigitTemplates(next: number[][] | { digit: number; glyph: number[] }[]) {
  if (next.length > 0 && Array.isArray(next[0]) && typeof (next[0] as number[])[0] === "number" && (next as number[][]).length === 10 && ((next as number[][])[0]?.length ?? 0) === GLYPH_W * GLYPH_H) {
    samples = (next as number[][]).map((glyph, digit) => ({ digit, glyph }));
    return;
  }
  samples = next as { digit: number; glyph: number[] }[];
}

export function digitTemplates(): number[][] {
  return Array.from({ length: 10 }, (_, digit) => samples.find((sample) => sample.digit === digit)?.glyph ?? Array(GLYPH_W * GLYPH_H).fill(0));
}

export function setDigitSamples(next: { digit: number; glyph: number[] }[]) {
  samples = next;
}

function pixel(image: RgbImage, x: number, y: number): [number, number, number] {
  const i = (y * image.width + x) * 3;
  return [image.data[i] ?? 0, image.data[i + 1] ?? 0, image.data[i + 2] ?? 0];
}

function isInk(r: number, g: number, b: number): boolean {
  return Math.min(r, g, b) > 185 && Math.max(r, g, b) - Math.min(r, g, b) < 40;
}

/** Stack count in the top-left of a slot. Null when the slot has no readable count. */
export function readStackCount(image: RgbImage, slot: SlotRect): number | null {
  const first = countFromGlyphs(extractGlyphs(image, slot, 0.28));
  if (first !== null) return first;
  return countFromGlyphs(extractGlyphs(image, slot, 0.44));
}

function countFromGlyphs(glyphs: number[][]): number | null {
  if (glyphs.length === 0) return null;
  let text = "";
  for (const glyph of glyphs) {
    const digit = matchDigit(glyph);
    // A trailing blob that is not a digit is the item art, not part of the count.
    if (digit === null) break;
    text += String(digit);
  }
  if (!text) return null;
  const value = Number(text);
  return Number.isInteger(value) && value > 0 && value <= 5000 ? value : null;
}

/** Occupied when a count is readable or the slot centre is brighter than an empty silhouette. */
export function slotOccupied(image: RgbImage, slot: SlotRect): boolean {
  if (readStackCount(image, slot) !== null) return true;
  const x0 = Math.round(slot.x + slot.w * 0.28);
  const y0 = Math.round(slot.y + slot.h * 0.28);
  const x1 = Math.round(slot.x + slot.w * 0.72);
  const y1 = Math.round(slot.y + slot.h * 0.72);
  let sum = 0;
  let n = 0;
  let sat = 0;
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      if (x < 0 || y < 0 || x >= image.width || y >= image.height) continue;
      const [r, g, b] = pixel(image, x, y);
      sum += (r + g + b) / 3;
      sat += Math.max(r, g, b) - Math.min(r, g, b);
      n += 1;
    }
  }
  if (n === 0) return false;
  return sum / n > 28 || sat / n > 18;
}

export function extractGlyphs(image: RgbImage, slot: SlotRect, band = 0.28): number[][] {
  const x0 = Math.max(0, Math.round(slot.x + 3));
  const y0 = Math.max(0, Math.round(slot.y + 3));
  const x1 = Math.min(image.width, Math.round(slot.x + Math.max(slot.w * 0.62, 36)));
  const y1 = Math.min(image.height, Math.round(slot.y + Math.max(slot.h * band, 28)));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < 6 || h < 8) return [];
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const [r, g, b] = pixel(image, x0 + x, y0 + y);
      if (isInk(r, g, b)) ink[y * w + x] = 1;
    }
  }
  const seen = new Uint8Array(w * h);
  const boxes: { x0: number; x1: number; y0: number; y1: number }[] = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const origin = y * w + x;
      if (!ink[origin] || seen[origin]) continue;
      let x0 = x;
      let y0 = y;
      let x1 = x;
      let y1 = y;
      let n = 0;
      const stack = [origin];
      seen[origin] = 1;
      while (stack.length) {
        const at = stack.pop()!;
        const cx = at % w;
        const cy = (at - cx) / w;
        n += 1;
        if (cx < x0) x0 = cx;
        if (cy < y0) y0 = cy;
        if (cx > x1) x1 = cx;
        if (cy > y1) y1 = cy;
        for (let oy = -1; oy <= 1; oy += 1) {
          for (let ox = -1; ox <= 1; ox += 1) {
            const nx = cx + ox;
            const ny = cy + oy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const ni = ny * w + nx;
            if (!ink[ni] || seen[ni]) continue;
            seen[ni] = 1;
            stack.push(ni);
          }
        }
      }
      if (n >= 10 && y1 - y0 + 1 >= 9) boxes.push({ x0, x1, y0, y1 });
    }
  }
  boxes.sort((a, b) => a.x0 - b.x0);
  const glyphs: number[][] = [];
  let prevRight = -1;
  for (const box of boxes) {
    if (prevRight >= 0 && box.x0 - prevRight > 8) break;
    const glyph = normalizeGlyph(ink, w, h, box.x0, box.x1);
    if (!glyph) continue;
    glyphs.push(glyph);
    prevRight = box.x1;
  }
  return glyphs;
}

function glyphTop(ink: Uint8Array, w: number, h: number, x0: number, x1: number): number {
  for (let y = 0; y < h; y += 1) {
    for (let x = x0; x <= x1; x += 1) if (ink[y * w + x]) return y;
  }
  return h;
}

function normalizeGlyph(ink: Uint8Array, w: number, h: number, x0: number, x1: number): number[] | null {
  let top = h;
  let bot = -1;
  for (let y = 0; y < h; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      if (!ink[y * w + x]) continue;
      if (y < top) top = y;
      if (y > bot) bot = y;
    }
  }
  if (bot - top < 6) return null;
  const gw = x1 - x0 + 1;
  const gh = bot - top + 1;
  const out = new Array<number>(GLYPH_W * GLYPH_H).fill(0);
  for (let y = 0; y < GLYPH_H; y += 1) {
    for (let x = 0; x < GLYPH_W; x += 1) {
      const sx = x0 + Math.min(gw - 1, Math.floor(((x + 0.5) * gw) / GLYPH_W));
      const sy = top + Math.min(gh - 1, Math.floor(((y + 0.5) * gh) / GLYPH_H));
      out[y * GLYPH_W + x] = ink[sy * w + sx];
    }
  }
  return out;
}

function matchDigit(glyph: number[]): number | null {
  let best = -1;
  let bestScore = Infinity;
  let second = Infinity;
  for (const sample of samples) {
    if (sample.glyph.every((bit) => bit === 0)) continue;
    let score = 0;
    for (let i = 0; i < glyph.length; i += 1) if (glyph[i] !== sample.glyph[i]) score += 1;
    if (score < bestScore) {
      second = bestScore;
      bestScore = score;
      best = sample.digit;
    } else if (sample.digit !== best && score < second) {
      second = score;
    }
  }
  if (best < 0 || bestScore > 36) return null;
  if (second - bestScore < 2 && bestScore > 16) return null;
  return best;
}

/** Keep every labeled glyph. Matching uses the nearest sample. */
export function buildTemplates(next: { digit: number; glyph: number[] }[]): { digit: number; glyph: number[] }[] {
  return next.filter((sample) => sample.digit >= 0 && sample.digit <= 9);
}
