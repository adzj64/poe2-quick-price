/**
 * Honours Path of Exile `X-Rate-Limit-*` and `Retry-After`.
 *
 * A rule `hits:period:penalty` (seconds) is paired with state
 * `used:period:penaltyRemaining`. A request waits only when a bucket has
 * no remaining slot, a penalty is active, or the server sent Retry-After.
 * The wait lasts until the oldest request in that window falls out, not a
 * fresh full period after the latest response.
 */
export class RateLimiter {
  private chain: Promise<void> = Promise.resolve();
  private rules: Rule[] = [];
  private hits: number[] = [];
  private retryAt = 0;
  private penaltyUntil = 0;
  private observedAt = 0;

  constructor(
    private now: () => number = Date.now,
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    private onWait?: (ms: number) => void,
  ) {}

  setWaitListener(onWait: ((ms: number) => void) | undefined) {
    this.onWait = onWait;
  }

  observe(headers: Record<string, string>) {
    const lower = lowerKeys(headers);
    const retry = lower["retry-after"];
    if (retry && /^\d+(\.\d+)?$/.test(retry.trim())) {
      this.retryAt = Math.max(this.retryAt, this.now() + Number(retry) * 1000);
    }
    const next: Rule[] = [];
    let penaltyUntil = this.penaltyUntil;
    for (const scope of ["ip", "account"]) {
      const rules = lower[`x-rate-limit-${scope}`];
      if (!rules) continue;
      const states = (lower[`x-rate-limit-${scope}-state`] ?? "").split(",");
      rules.split(",").forEach((rule, index) => {
        const [hits, period, penalty] = rule.split(":").map(Number);
        const [used, , penaltyLeft] = (states[index] ?? "0:0:0").split(":").map(Number);
        if (!hits || !period) return;
        const now = this.now();
        if (penaltyLeft) penaltyUntil = Math.max(penaltyUntil, now + penaltyLeft * 1000);
        next.push({
          limit: hits,
          periodMs: period * 1000,
          used: used || 0,
          penaltyMs: (penalty || 0) * 1000,
        });
      });
    }
    if (next.length) {
      this.rules = next;
      this.observedAt = this.now();
      this.penaltyUntil = penaltyUntil;
    }
  }

  async acquire(): Promise<void> {
    const run = this.chain.then(() => this.waitTurn());
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    await run;
  }

  private async waitTurn(): Promise<void> {
    const waitMs = this.delayMs(this.now());
    if (waitMs > 0) {
      this.onWait?.(waitMs);
      await this.sleep(waitMs);
    }
    const now = this.now();
    this.prune(now);
    this.hits.push(now);
  }

  private delayMs(now: number): number {
    this.prune(now);
    let waitMs = Math.max(0, this.retryAt - now, this.penaltyUntil - now);
    for (const rule of this.rules) {
      const serverUsed = now - this.observedAt < rule.periodMs ? rule.used : 0;
      const used = Math.max(this.hitsIn(now, rule.periodMs), serverUsed);
      if (used < rule.limit) continue;
      const oldest = this.oldestIn(now, rule.periodMs) ?? this.observedAt;
      waitMs = Math.max(waitMs, oldest + rule.periodMs - now);
    }
    return Math.max(0, waitMs);
  }

  private prune(now: number) {
    const longest = this.rules.reduce((max, rule) => Math.max(max, rule.periodMs), 0);
    if (!longest) return;
    this.hits = this.hits.filter((at) => now - at < longest);
  }

  private hitsIn(now: number, periodMs: number): number {
    return this.hits.filter((at) => now - at < periodMs).length;
  }

  private oldestIn(now: number, periodMs: number): number | undefined {
    return this.hits.find((at) => now - at < periodMs);
  }
}

interface Rule {
  limit: number;
  periodMs: number;
  used: number;
  penaltyMs: number;
}

function lowerKeys(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) out[key.toLowerCase()] = value;
  return out;
}
