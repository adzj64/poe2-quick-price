import { describe, expect, it } from "vitest";
import { isNewerVersion } from "../src/version";

describe("version comparison", () => {
  it("treats a higher build number as newer", () => {
    expect(isNewerVersion("0.1.1", "0.1.2")).toBe(true);
    expect(isNewerVersion("0.1.9", "0.1.10")).toBe(true);
    expect(isNewerVersion("0.1.2", "0.2.0")).toBe(true);
  });

  it("ignores an equal or older version and a v prefix", () => {
    expect(isNewerVersion("0.1.4", "0.1.4")).toBe(false);
    expect(isNewerVersion("0.1.4", "0.1.3")).toBe(false);
    expect(isNewerVersion("0.1.4", "v0.1.5")).toBe(true);
    expect(isNewerVersion("v0.1.5", "0.1.5")).toBe(false);
  });
});
