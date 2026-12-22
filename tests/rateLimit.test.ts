import { describe, expect, it } from "vitest";
import { RateLimiter } from "../src/rateLimit";

function fakeClock() {
  let now = 1_000_000;
  const slept: number[] = [];
  const limiter = new RateLimiter(
    () => now,
    async (ms) => {
      slept.push(ms);
      now += ms;
    },
  );
  return {
    limiter,
    slept,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe("rate limiter", () => {
  it("waits when the current window is already full", async () => {
    const clock = fakeClock();
    clock.limiter.observe({
      "x-rate-limit-ip": "1:10:60",
      "x-rate-limit-ip-state": "1:10:0",
    });
    await clock.limiter.acquire();
    expect(clock.slept).toEqual([10_000]);
  });

  it("honours Retry-After before sending again", async () => {
    const clock = fakeClock();
    clock.limiter.observe({ "retry-after": "5" });
    await clock.limiter.acquire();
    expect(clock.slept).toEqual([5_000]);
  });

  it("waits out an active penalty", async () => {
    const clock = fakeClock();
    clock.limiter.observe({
      "x-rate-limit-account": "5:10:60",
      "x-rate-limit-account-state": "2:10:12",
    });
    await clock.limiter.acquire();
    expect(clock.slept[0]).toBe(12_000);
  });

  it("does not sleep while the bucket still has a free slot", async () => {
    const clock = fakeClock();
    clock.limiter.observe({
      "x-rate-limit-ip": "5:10:60",
      "x-rate-limit-ip-state": "2:10:0",
    });
    await clock.limiter.acquire();
    expect(clock.slept).toEqual([]);
  });

  it("waits only until the oldest request leaves the window", async () => {
    const clock = fakeClock();
    clock.limiter.observe({
      "x-rate-limit-ip": "1:10:60",
      "x-rate-limit-ip-state": "0:10:0",
    });
    await clock.limiter.acquire();
    clock.advance(7_000);
    clock.limiter.observe({
      "x-rate-limit-ip": "1:10:60",
      "x-rate-limit-ip-state": "1:10:0",
    });
    await clock.limiter.acquire();
    expect(clock.slept).toEqual([3_000]);
  });

  it("lets a request through when the budget has room", async () => {
    const clock = fakeClock();
    clock.limiter.observe({
      "x-rate-limit-ip": "3:10:60",
      "x-rate-limit-ip-state": "1:10:0",
    });
    await clock.limiter.acquire();
    await clock.limiter.acquire();
    expect(clock.slept).toEqual([]);
  });

  it("serialises callers so two full windows do not overlap", async () => {
    const clock = fakeClock();
    clock.limiter.observe({
      "x-rate-limit-ip": "1:10:60",
      "x-rate-limit-ip-state": "0:10:0",
    });
    await Promise.all([clock.limiter.acquire(), clock.limiter.acquire()]);
    expect(clock.slept).toEqual([10_000]);
  });
});
