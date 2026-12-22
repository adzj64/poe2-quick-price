import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchClient, tradeHeaders } from "../src/http";
import { selectMods } from "../src/mods";
import { parseItem } from "../src/parser";
import { buildTradeQuery } from "../src/query";
import { buildRelaxPlans } from "../src/relax";
import { loadStatCatalog } from "../src/trade";
import { RateLimiter } from "../src/rateLimit";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const league = "Conquerors of Wraeclast";
const http = fetchClient();
const limiter = new RateLimiter();

async function probe(fixture: string) {
  const item = parseItem(readFileSync(join(root, "fixtures/items", fixture), "utf8"));
  if (!item) throw new Error(`Could not parse ${fixture}`);
  const selected = selectMods(item);
  const catalog = await loadStatCatalog(http, limiter);
  const query = buildTradeQuery(item, buildRelaxPlans(selected)[0], selected, catalog);
  const url = `https://www.pathofexile.com/api/trade2/search/poe2/${encodeURIComponent(league)}`;
  await limiter.acquire();
  const response = await http.request(url, {
    method: "POST",
    headers: tradeHeaders({ "Content-Type": "application/json", Referer: "https://www.pathofexile.com/trade2" }),
    body: JSON.stringify(query.body),
  });
  limiter.observe(response.headers);
  const payload = JSON.parse(response.body) as { id?: string; total?: number; result?: string[]; error?: { message?: string } };
  const ids = (payload.result ?? []).slice(0, 10);
  let prices: string[] = [];
  if (payload.id && ids.length) {
    await limiter.acquire();
    const fetched = await http.request(
      `https://www.pathofexile.com/api/trade2/fetch/${ids.join(",")}?query=${encodeURIComponent(payload.id)}&realm=poe2`,
      { headers: tradeHeaders({ Referer: "https://www.pathofexile.com/trade2" }) },
    );
    const data = JSON.parse(fetched.body) as { result?: { listing?: { price?: { amount?: number; currency?: string } } }[] };
    prices = (data.result ?? [])
      .map((row) => row.listing?.price)
      .filter((price) => price?.amount !== undefined && price.currency)
      .map((price) => `${price!.amount} ${price!.currency}`);
  }
  return {
    fixture,
    status: response.status,
    total: payload.total ?? 0,
    error: payload.error?.message ?? null,
    mods: query.mods.map((mod) => `>=${mod.min} ${mod.text}`),
    prices,
    query: query.body,
  };
}

async function main() {
  const gloom = await probe("gloves-gloom-fist-runed.txt");
  const skull = await probe("ring-skull-finger.txt");
  const report = { league, checkedAt: new Date().toISOString(), gloom, skull };
  writeFileSync(join(root, "docs/trade-probe.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (gloom.status !== 200 || gloom.total < 3) {
    throw new Error(`Gloom Fist probe failed: HTTP ${gloom.status}, total ${gloom.total}`);
  }
  if (skull.status !== 200 || skull.total < 3) {
    throw new Error(`Skull Finger probe failed: HTTP ${skull.status}, total ${skull.total}`);
  }
  const divine = skull.prices.some((price) => /divine/i.test(price));
  if (!divine) throw new Error(`Skull Finger comps were not divine-priced: ${skull.prices.join(", ")}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
