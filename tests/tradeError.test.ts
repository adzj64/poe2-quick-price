import { describe, expect, it } from "vitest";
import { TradeError, tradeFailureMessage } from "../src/trade";

describe("trade block message", () => {
  it("says the trade site blocked a 403 and points at the log", () => {
    const message = tradeFailureMessage(
      new TradeError(
        "Trade search 403",
        403,
        '{"error":{"code":6,"message":"Forbidden"}}',
        { server: "cloudflare", "cf-ray": "abc" },
        "C:\\Users\\me\\AppData\\Local\\quick-price\\trade.log",
      ),
    );
    expect(message).toContain("The trade site blocked this request.");
    expect(message).toContain("C:\\Users\\me\\AppData\\Local\\quick-price\\trade.log");
    expect(message).not.toMatch(/forbidden/i);
  });

  it("treats a Cloudflare challenge page as a block", () => {
    const message = tradeFailureMessage(
      new TradeError("Trade search 503", 503, "<title>Just a moment...</title>", {
        "cf-mitigated": "challenge",
      }),
    );
    expect(message).toBe("The trade site blocked this request.");
  });

  it("keeps rate limits distinct from a block", () => {
    const message = tradeFailureMessage(new TradeError("Trade search 429", 429, "slow down", { "retry-after": "5" }));
    expect(message).toContain("slow down");
    expect(message).not.toContain("blocked");
  });
});
