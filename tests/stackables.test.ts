import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { lookupExchange } from "../src/exchange";
import { NINJA_TYPES, lookupStackable, typesFor } from "../src/ninja";
import { parseItem } from "../src/parser";
import { RateLimiter } from "../src/rateLimit";
import type { HttpClient } from "../src/types";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../fixtures/items");
const bone = parseItem(readFileSync(join(dir, "currency-collarbone.txt"), "utf8"))!;

describe("poe.ninja categories", () => {
  it("asks for every documented PoE 2 exchange category, Abyss first for a bone", () => {
    const types = typesFor(bone);
    expect(types[0]).toBe("Abyss");
    for (const type of NINJA_TYPES) expect(types).toContain(type);
  });

  it("prices Preserved Collarbone from the Abyss overview", async () => {
    const http: HttpClient = {
      async request(url) {
        if (url.includes("type=Abyss")) {
          return {
            status: 200,
            headers: {},
            body: JSON.stringify({
              core: { rates: { exalted: 145, chaos: 26 } },
              items: [{ id: "preserved-collarbone", name: "Preserved Collarbone", detailsId: "preserved-collarbone" }],
              lines: [{ id: "preserved-collarbone", primaryValue: 0.4 }],
            }),
          };
        }
        return { status: 200, headers: {}, body: JSON.stringify({ core: { rates: { exalted: 145, chaos: 26 } }, items: [], lines: [] }) };
      },
    };
    const hit = await lookupStackable(bone, "Conquerors of Wraeclast", http);
    expect(hit?.type).toBe("Abyss");
    expect(hit?.perUnit.divine).toBeCloseTo(0.4, 5);
  });

  it("falls back to one trade exchange search when ninja has no line", async () => {
    const http: HttpClient = {
      async request(url, init) {
        if (url.includes("/data/static")) {
          return {
            status: 200,
            headers: {},
            body: JSON.stringify({ result: [{ id: "Abyss", entries: [{ id: "preserved-collarbone", text: "Preserved Collarbone" }] }] }),
          };
        }
        expect(url).toContain("/api/trade2/exchange/");
        const body = JSON.parse(init?.body ?? "{}") as { query: { want: string[]; have: string[] } };
        expect(body.query.want).toEqual(["preserved-collarbone"]);
        expect(body.query.have).toEqual(["exalted"]);
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            result: {
              a: { listing: { offers: [{ exchange: { currency: "exalted", amount: 20 }, item: { amount: 1, stock: 2 } }] } },
              b: { listing: { offers: [{ exchange: { currency: "exalted", amount: 58 }, item: { amount: 1, stock: 40 } }] } },
            },
          }),
        };
      },
    };
    const quote = await lookupExchange(bone, "Conquerors of Wraeclast", http, new RateLimiter(), {
      exaltedPerDivine: 145,
      chaosPerDivine: 26,
      divinePerUnit: new Map(),
    });
    expect(quote?.perUnit.exalted).toBe(58);
    expect(quote?.stock).toBe(40);
  });
});
