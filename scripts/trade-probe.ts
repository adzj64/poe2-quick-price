import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchClient } from "../src/http";
import { selectMods } from "../src/mods";
import { parseItem } from "../src/parser";
import { RateLimiter } from "../src/rateLimit";
import { loadStatCatalog, searchItem } from "../src/trade";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const league = "Conquerors of Wraeclast";
const http = fetchClient();
const limiter = new RateLimiter();
const rates = { exaltedPerDivine: 300, chaosPerDivine: 20, divinePerUnit: new Map<string, number>() };

async function probe(fixture: string) {
  const item = parseItem(readFileSync(join(root, "fixtures/items", fixture), "utf8"));
  if (!item) throw new Error(`Could not parse ${fixture}`);
  const selected = selectMods(item);
  const catalog = await loadStatCatalog(http, limiter);
  const found = await searchItem({ item, selected, league, http, limiter, rates, catalog });
  const prices = found.listings.map((listing) => `${listing.amount} ${listing.currency}`);
  const amounts = found.listings.map((listing) => listing.exalted).sort((a, b) => a - b);
  const low = amounts[0];
  const median = amounts.length ? amounts[Math.floor(amounts.length / 2)] : undefined;
  return {
    fixture,
    total: found.total,
    countMin: found.countMin,
    pool: found.pool,
    searches: found.plansTried,
    mods: found.mods.map((mod) => `>=${mod.min} ${mod.text}`),
    prices,
    lowExalted: low ?? null,
    medianExalted: median ?? null,
    url: found.url,
  };
}

async function main() {
  const gloom = await probe("gloves-gloom-fist-runed.txt");
  const skull = await probe("ring-skull-finger.txt");
  const report = { league, checkedAt: new Date().toISOString(), gloom, skull };
  writeFileSync(join(root, "docs/trade-probe.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  console.log(
    `Gloom Fist: ${gloom.total} listings, match >= ${gloom.countMin} of ${gloom.pool}, low ${gloom.lowExalted} ex, median ${gloom.medianExalted} ex`,
  );
  console.log(
    `Skull Finger: ${skull.total} listings, match >= ${skull.countMin} of ${skull.pool}, low ${skull.lowExalted} ex, median ${skull.medianExalted} ex`,
  );
  if (gloom.total < 3) throw new Error(`Gloom Fist probe failed: total ${gloom.total}`);
  if (skull.total < 3) throw new Error(`Skull Finger probe failed: total ${skull.total}`);
  const divine = skull.prices.some((price) => /divine/i.test(price));
  if (!divine) throw new Error(`Skull Finger comps were not divine-priced: ${skull.prices.join(", ")}`);
  if ((skull.lowExalted ?? 0) < rates.exaltedPerDivine) {
    throw new Error(`Skull Finger low price was under 1 divine: ${skull.lowExalted} ex`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
