import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchClient, tradeHeaders } from "../src/http";
import { priceCheck } from "../src/price";
import { RateLimiter } from "../src/rateLimit";
import { USER_AGENT } from "../src/types";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixture = (name: string) => readFileSync(join(root, "fixtures/items", name), "utf8");
const outDir = join(root, "docs");
mkdirSync(outDir, { recursive: true });

const http = fetchClient();
const limiter = new RateLimiter();

async function rawSearch(league: string) {
  const url = `https://www.pathofexile.com/api/trade2/search/poe2/${encodeURIComponent(league)}`;
  const body = JSON.stringify({
    query: {
      status: { option: "available" },
      type: "Expert Hexer's Robe",
      stats: [{ type: "and", filters: [] }],
      filters: { type_filters: { filters: { rarity: { option: "rare" } } } },
    },
    sort: { price: "asc" },
  });
  const response = await http.request(url, {
    method: "POST",
    headers: tradeHeaders({ "Content-Type": "application/json", Referer: "https://www.pathofexile.com/trade2" }),
    body,
  });
  return {
    url,
    status: response.status,
    rateLimit: {
      policy: response.headers["x-rate-limit-policy"] ?? null,
      rules: response.headers["x-rate-limit-rules"] ?? null,
      ip: response.headers["x-rate-limit-ip"] ?? null,
      state: response.headers["x-rate-limit-ip-state"] ?? null,
      retryAfter: response.headers["retry-after"] ?? null,
    },
    body: response.body.slice(0, 800),
  };
}

async function main() {
  const rareText = fixture("armour-rare.txt");
  const divineText = fixture("currency-divine.txt");
  const runeText = fixture("rune.txt");
  const coreText = fixture("soul-core.txt");

  const rare = await priceCheck(rareText, undefined, http, limiter);
  const league = rare.ok ? rare.league : rare.league;
  const divine = await priceCheck(divineText, league, http, limiter);
  const rune = await priceCheck(runeText, league, http, limiter);
  const core = await priceCheck(coreText, league, http, limiter);
  const search = await rawSearch(league || "Standard");

  const report = {
    userAgent: USER_AGENT,
    checkedAt: new Date().toISOString(),
    league: league ?? null,
    tradeSearch: search,
    rare,
    divine,
    rune,
    soulCore: core,
  };
  writeFileSync(join(outDir, "live-result.json"), JSON.stringify(report, null, 2));

  const lines = [
    `User-Agent: ${USER_AGENT}`,
    `League: ${league ?? "(unknown)"}`,
    "",
    `Trade search ${search.status} ${search.url}`,
    `Rate-limit headers: ${JSON.stringify(search.rateLimit)}`,
    search.body,
    "",
    "Rare armour:",
    summarise(rare),
    "",
    "Divine Orb stack:",
    summarise(divine),
    "",
    "Iron Rune:",
    summarise(rune),
    "",
    "Soul Core of Jiquani:",
    summarise(core),
  ];
  const text = lines.join("\n");
  writeFileSync(join(outDir, "live-output.txt"), text + "\n");
  console.log(text);
}

function summarise(result: Awaited<ReturnType<typeof priceCheck>>): string {
  if (!result.ok) return `  failed: ${result.error}`;
  const mods = result.mods.map((mod) => `    ≥${mod.min} ${mod.text} [${mod.statId ?? "no stat id"}]`).join("\n");
  return [
    `  source: ${result.source}`,
    `  list at: ${result.listAt.label} (${result.listAt.exalted.toFixed(2)} ex)`,
    result.low ? `  low / median / high: ${result.low.label} / ${result.median?.label} / ${result.high?.label}` : "",
    result.unit ? `  each: ${result.unit.label}  stack ${result.stackSize}` : "",
    `  listings priced: ${result.listings} of ${result.total}, relaxed steps: ${result.relaxedSteps}`,
    `  open: ${result.tradeUrl}`,
    result.note ? `  note: ${result.note}` : "",
    mods,
  ]
    .filter(Boolean)
    .join("\n");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
