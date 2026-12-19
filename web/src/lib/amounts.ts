// One place for decimals. USDC has 7 on Stellar and 6 in CCTP and on Base. All values are bigint.

export const STELLAR_DECIMALS = 7;
export const BASE_DECIMALS = 6;
const SCALE = 10n; // 10 ** (7 - 6)

/** Stellar (7) to Base (6). Rounds down; the second value is the dust that cannot cross. */
export function stellarToBase(v: bigint): { base: bigint; dust: bigint } {
  return { base: v / SCALE, dust: v % SCALE };
}

/** Base (6) to Stellar (7). Exact. */
export function baseToStellar(v: bigint): bigint {
  return v * SCALE;
}

/** Parse "12.5" into a bigint with the given decimals. Throws on bad input or too many decimals. */
export function parseUnits(text: string, decimals: number): bigint {
  const t = text.trim();
  if (!/^\d+(\.\d+)?$/.test(t)) throw new Error("Enter an amount like 12.50");
  const [whole, frac = ""] = t.split(".");
  if (frac.length > decimals) throw new Error(`At most ${decimals} decimal places`);
  return BigInt(whole + frac.padEnd(decimals, "0"));
}

/** Format with trailing zeros trimmed, at least `min` decimals kept. */
export function formatUnits(v: bigint, decimals: number, min = 2): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const d = 10n ** BigInt(decimals);
  let frac = (a % d).toString().padStart(decimals, "0").replace(/0+$/, "");
  frac = frac.padEnd(min, "0");
  return `${neg ? "-" : ""}${a / d}${frac ? "." + frac : ""}`;
}

export const fmtStellar = (v: bigint, min = 2) => formatUnits(v, STELLAR_DECIMALS, min);
export const fmtBase = (v: bigint, min = 2) => formatUnits(v, BASE_DECIMALS, min);

/** Ceiling of amount * bps / 10_000 where bps may have up to 3 decimals (Circle reports 1.3). */
export function feeFromBps(amount: bigint, bps: number): bigint {
  const milli = BigInt(Math.round(bps * 1000));
  const den = 10_000_000n;
  return (amount * milli + den - 1n) / den;
}
