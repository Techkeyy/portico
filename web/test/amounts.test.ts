import { describe, expect, it } from "vitest";
import {
  baseToStellar,
  feeFromBps,
  fmtBase,
  fmtStellar,
  formatUnits,
  parseUnits,
  stellarToBase,
} from "../src/lib/amounts";

describe("amounts", () => {
  it("converts 6 to 7 decimals exactly", () => {
    expect(baseToStellar(1_000000n)).toBe(10_000000n * 1n);
    expect(baseToStellar(1n)).toBe(10n);
  });
  it("converts 7 to 6 decimals and reports dust", () => {
    expect(stellarToBase(10_000000n)).toEqual({ base: 1_000000n, dust: 0n });
    expect(stellarToBase(10_000009n)).toEqual({ base: 1_000000n, dust: 9n });
    expect(stellarToBase(9n)).toEqual({ base: 0n, dust: 9n });
  });
  it("round trips base to stellar to base", () => {
    for (const v of [0n, 1n, 999999n, 123456789n])
      expect(stellarToBase(baseToStellar(v))).toEqual({ base: v, dust: 0n });
  });
  it("parses decimal text", () => {
    expect(parseUnits("12.5", 6)).toBe(12_500000n);
    expect(parseUnits("0.000001", 6)).toBe(1n);
    expect(parseUnits("7", 7)).toBe(70_000000n);
    expect(parseUnits(" 3 ", 6)).toBe(3_000000n);
  });
  it("rejects bad text", () => {
    for (const bad of ["", "-1", "1.", ".5", "1e3", "abc", "1.0000001"]) expect(() => parseUnits(bad, 6)).toThrow();
  });
  it("formats", () => {
    expect(fmtBase(12_500000n)).toBe("12.50");
    expect(fmtStellar(2_0000000n)).toBe("2.00");
    expect(fmtStellar(1n)).toBe("0.0000001");
    expect(formatUnits(-1_500000n, 6)).toBe("-1.50");
  });
  it("is bigint all the way for large values", () => {
    const big = 10n ** 20n;
    expect(parseUnits(formatUnits(big, 7, 0), 7)).toBe(big);
  });
  it("rounds the fast fee up", () => {
    expect(feeFromBps(2_000000n, 1.3)).toBe(260n); // 2 USDC * 1.3 bps = 0.000260
    expect(feeFromBps(1n, 1.3)).toBe(1n);
    expect(feeFromBps(1_000000n, 0)).toBe(0n);
  });
});
