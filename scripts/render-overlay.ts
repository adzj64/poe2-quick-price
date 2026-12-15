import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PriceQuote, PriceResult } from "../src/price";
import { renderOverlay } from "../src/view";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const report = JSON.parse(readFileSync(join(root, "docs/live-result.json"), "utf8")) as {
  league: string | null;
  rare: PriceResult;
  divine: PriceResult;
  rune: PriceResult;
  soulCore: PriceResult;
};

function quoteOf(result: PriceResult): PriceQuote | null {
  return result.ok ? result : null;
}

// Prefer a gear price. The trade search is refused from some networks, so the
// captured overlay uses a stackable whose poe.ninja price came back.
const quote = quoteOf(report.rare) ?? quoteOf(report.soulCore) ?? quoteOf(report.rune) ?? quoteOf(report.divine);
if (!quote) {
  throw new Error("No successful price to render");
}

const css = readFileSync(join(root, "src/overlay.css"), "utf8");
const card = renderOverlay({ kind: "quote", quote }, quote.league);
const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>QUICK PRICE</title>
  <style>
    ${css}
    html, body { background: #2a2118; }
    body { min-height: 100vh; display: flex; align-items: flex-start; justify-content: center; padding-top: 24px; }
  </style>
</head>
<body>
  ${card}
</body>
</html>
`;
writeFileSync(join(root, "docs/overlay.html"), html);
console.log(`rendered ${quote.source} ${quote.item.name} list at ${quote.listAt.label}`);
