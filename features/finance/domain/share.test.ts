import { describe, expect, it } from "vitest";

import { formatShare, shareOf } from "@/features/finance/domain/share";

describe("shareOf", () => {
  it("is the part's fraction of the total", () => {
    expect(shareOf(25, 100)).toBe(0.25);
  });

  it("is 0 when there is no positive total (empty period)", () => {
    expect(shareOf(0, 0)).toBe(0);
    expect(shareOf(10, 0)).toBe(0);
    expect(shareOf(10, -5)).toBe(0);
  });

  it("is 0 for a zero or negative part", () => {
    expect(shareOf(0, 100)).toBe(0);
    expect(shareOf(-3, 100)).toBe(0);
  });

  it("never exceeds the whole", () => {
    expect(shareOf(150, 100)).toBe(1);
  });
});

describe("formatShare", () => {
  it("writes a Turkish percent with the sign in front", () => {
    expect(formatShare(234, 1000)).toBe("%23");
    expect(formatShare(100, 100)).toBe("%100");
  });

  it("reads a real but tiny amount as <%1, not %0", () => {
    expect(formatShare(4, 1000)).toBe("<%1");
  });

  it("reads nothing as %0", () => {
    expect(formatShare(0, 1000)).toBe("%0");
    expect(formatShare(0, 0)).toBe("%0");
  });
});
