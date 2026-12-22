import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import jpeg from "jpeg-js";
import { describe, expect, it } from "vitest";
import { formatBadge } from "../src/money";
import { layoutById } from "../src/stash/layouts";
import { readStackCount, type RgbImage } from "../src/stash/ocr";
import { scanLayout } from "../src/stash/scan";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../fixtures/stash");

function load(name: string): RgbImage {
  const raw = jpeg.decode(readFileSync(join(dir, name)), { formatAsRGBA: false });
  return { width: raw.width, height: raw.height, data: raw.data };
}

function counts(tab: string): number[] {
  const layout = layoutById(tab)!;
  return scanLayout(load(`${tab}.jpg`), layout)
    .map((slot) => slot.count)
    .sort((a, b) => a - b);
}

describe("stash stack counts", () => {
  it("reads the currency stacks Adam marked", () => {
    expect(counts("currency")).toEqual(expect.arrayContaining([56, 145, 12, 66, 9, 13, 26, 230, 204, 36, 139, 97, 30, 39]));
  });

  it("reads fragment stacks", () => {
    expect(counts("fragments")).toEqual(expect.arrayContaining([252, 8, 2, 7]));
  });

  it("reads abyss bone stacks", () => {
    expect(counts("abyss")).toEqual(expect.arrayContaining([1, 16, 4, 25, 13, 6]));
  });

  it("reads expedition stacks, including 3902", () => {
    expect(counts("expedition")).toEqual(expect.arrayContaining([3902, 23, 19]));
  });

  it("reads essence stacks", () => {
    expect(counts("essence")).toEqual(expect.arrayContaining([38, 15, 22, 43, 52, 33]));
  });

  it("reads one currency slot directly", () => {
    const image = load("currency.jpg");
    expect(readStackCount(image, { x: 22, y: 124, w: 118, h: 128 })).toBe(56);
  });

  it("names the currency slots Adam can price", () => {
    const layout = layoutById("currency")!;
    const names = layout.slots.map((slot) => slot.name);
    expect(names).toEqual(expect.arrayContaining(["Divine Orb", "Vaal Orb", "Orb of Annulment", "Chaos Orb"]));
    expect(names.every((name) => name.length > 0)).toBe(true);
  });

  it("formats a slot badge in divines from 0.01 div", () => {
    expect(formatBadge(0.36, 109)).toBe("0.36 div");
    expect(formatBadge(0.004, 1.2)).toBe("1.2 ex");
  });
});
