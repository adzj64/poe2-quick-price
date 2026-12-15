/**
 * Honours Path of Exile `X-Rate-Limit-*` and `Retry-After`.
 *
 * A rule `hits:period:penalty` (seconds) is paired with state
 * `used:period:penaltyRemaining`. Requests wait on this object so they
 * cannot run in parallel.
 */
export class RateLimiter {
  private chain: Promise<void> = Promise.resolve();
  private buckets: Bucket[] = [];
  private retryAt = 0;

  constructor(
    private now: () => number = Date.now,
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  observe(headers: Record<string, string>) {
    const lower = lowerKeys(headers);
    const retry = lower["retry-after"];
    if (retry && /^\d+(\.\d+)?$/.test(retry.trim())) {
      this.retryAt = Math.max(this.retryAt, this.now() + Number(retry) * 1000);
    }
    const next: Bucket[] = [];
    for (const scope of ["ip", "account"]) {
      const rules = lower[`x-rate-limit-${scope}`];
      if (!rules) continue;
      const states = (lower[`x-rate-limit-${scope}-state`] ?? "").split(",");
      rules.split(",").forEach((rule, index) => {
        const [hits, period, penalty] = rule.split(":").map(Number);
        const [used, , penaltyLeft] = (states[index] ?? "0:0:0").split(":").map(Number);
        if (!hits || !period) return;
        const now = this.now();
        next.push({
          limit: hits,
          periodMs: period * 1000,
          used: used || 0,
          resetAt: now + period * 1000,
          penaltyUntil: penaltyLeft ? now + penaltyLeft * 1000 : 0,
          penaltyMs: (penalty || 0) * 1000,
        });
      });
    }
    if (next.length) this.buckets = next;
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
    if (waitMs > 0) await this.sleep(waitMs);
    const now = this.now();
    for (const bucket of this.buckets) {
      if (now >= bucket.resetAt) {
        bucket.used = 0;
        bucket.resetAt = now + bucket.periodMs;
      }
      bucket.used += 1;
    }
  }

  private delayMs(now: number): number {
    let waitMs = Math.max(0, this.retryAt - now);
    for (const bucket of this.buckets) {
      if (bucket.penaltyUntil > now) waitMs = Math.max(waitMs, bucket.penaltyUntil - now);
      if (bucket.used >= bucket.limit) waitMs = Math.max(waitMs, bucket.resetAt - now);
    }
    return waitMs;
  }
}

interface Bucket {
  limit: number;
  periodMs: number;
  penaltyMs: number;
  used: number;
  resetAt: number;
  penaltyUntil: number;
}

function lowerKeys(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) out[key.toLowerCase()] = value;
  return out;
}
