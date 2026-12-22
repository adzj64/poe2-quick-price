import type { RgbImage } from "./ocr";
import type { StashLayout } from "./layouts";

export interface PanelPlace {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Fixture screenshots are the stash panel. A live capture is the whole game window. */
export function locatePanel(image: RgbImage, layout: StashLayout): PanelPlace {
  if (Math.abs(image.width - layout.width) <= 4 && Math.abs(image.height - layout.height) <= 4) {
    return { x: 0, y: 0, width: image.width, height: image.height };
  }
  const scale = image.height / layout.height;
  const width = Math.round(layout.width * scale);
  const height = Math.round(layout.height * scale);
  if (width <= image.width && height <= image.height && scale > 0.7 && scale < 1.4) {
    const found = bestOffset(image, width, height);
    if (found) return { x: found.x, y: found.y, width, height };
  }
  return { x: 0, y: 0, width: Math.min(image.width, layout.width), height: Math.min(image.height, layout.height) };
}

function bestOffset(image: RgbImage, width: number, height: number): { x: number; y: number } | null {
  let best = -1;
  let at: { x: number; y: number } | null = null;
  const maxX = Math.min(image.width - width, Math.round(image.width * 0.45));
  const maxY = Math.min(40, image.height - height);
  for (let y = 0; y <= maxY; y += 4) {
    for (let x = 0; x <= Math.max(0, maxX); x += 4) {
      const score = panelScore(image, x, y, width, height);
      if (score > best) {
        best = score;
        at = { x, y };
      }
    }
  }
  return best > 0 ? at : null;
}

function panelScore(image: RgbImage, x: number, y: number, width: number, height: number): number {
  let dark = 0;
  let n = 0;
  for (let yy = y + 20; yy < y + height - 20; yy += 16) {
    for (let xx = x + 20; xx < x + width - 20; xx += 16) {
      const i = (yy * image.width + xx) * 3;
      const r = image.data[i] ?? 0;
      const g = image.data[i + 1] ?? 0;
      const b = image.data[i + 2] ?? 0;
      if (r + g + b < 90) dark += 1;
      n += 1;
    }
  }
  return n ? dark / n : 0;
}

export function cropPanel(image: RgbImage, place: PanelPlace): RgbImage {
  const data = new Uint8Array(place.width * place.height * 3);
  for (let y = 0; y < place.height; y += 1) {
    const src = ((place.y + y) * image.width + place.x) * 3;
    data.set(image.data.subarray(src, src + place.width * 3), y * place.width * 3);
  }
  return { width: place.width, height: place.height, data };
}
