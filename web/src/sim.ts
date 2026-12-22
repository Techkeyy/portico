// The price formula from docs/SPEC.md, for the landing page and /app before a quote exists.
// Pure, no network. The live price is read lazily, so the landing page does not load the Stellar SDK up front.
import { REFLECTOR, portico } from "./lib/config";
import type { SetupState } from "./lib/stellar";

export const TARGET_XLM = 20_000_000n; // 2 XLM, 7 decimals
export const TIP_XLM = 2_000_000n; // 0.2 XLM, set when the contract was deployed (stats().tip)
const MARKUP_BPS = 10_500n;
const ORACLE_DECIMALS = 100_000_000_000_000n; // 14

/** A reference price only used when Reflector cannot be reached, and always labelled as such. 0.15 USD per XLM. */
export const REFERENCE_PRICE = 15_000_000_000_000n;

/** USDC (7 decimals) the setup of a never-used account takes, rounded up, as the contract does it. */
export function setupCharge(price: bigint, haveXlm = 0n): bigint {
  const need = TARGET_XLM - haveXlm;
  if (need <= 0n) return 0n;
  const num = (need + TIP_XLM) * price * MARKUP_BPS;
  const den = 10_000n * ORACLE_DECIMALS;
  return (num + den - 1n) / den;
}

export type Sim = { sent: bigint; charge: bigint; receive: bigint; canSetUp: boolean };

/** What the same payment does through Portico, to a brand new address. */
export function simulate(sent: bigint, price: bigint): Sim {
  const charge = setupCharge(price);
  const canSetUp = price > 0n && charge < sent;
  return { sent, charge: canSetUp ? charge : 0n, receive: canSetUp ? sent - charge : 0n, canSetUp };
}

export type Price = { price: bigint; time: number; source: "reflector" | "reference" };

/** Reads Reflector's XLM price. Falls back to the labelled reference price. */
export async function loadPrice(): Promise<Price> {
  try {
    const [{ view }, { xdr }] = await Promise.all([import("./lib/stellar"), import("@stellar/stellar-sdk")]);
    const asset = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol("XLM")]);
    const r = (await view(REFLECTOR, "lastprice", asset)) as { price: bigint; timestamp: bigint } | null;
    if (r && BigInt(r.price) > 0n) return { price: BigInt(r.price), time: Number(r.timestamp), source: "reflector" };
  } catch {
    /* fall through */
  }
  return { price: REFERENCE_PRICE, time: 0, source: "reference" };
}

export type DemoQuote = { charge: bigint; receive: bigint; canSetUp: boolean; state: SetupState };

/** The contract's own quote for a never-used address, once the contract is deployed. */
export async function loadQuote(amount7: bigint): Promise<DemoQuote | null> {
  if (!portico()) return null;
  try {
    const [{ readQuote, setupState }, { Keypair }] = await Promise.all([
      import("./lib/stellar"),
      import("@stellar/stellar-sdk"),
    ]);
    const q = await readQuote(Keypair.random().publicKey(), amount7);
    return { charge: q.charge, receive: q.receive, canSetUp: q.canSetUp, state: setupState(q, amount7) };
  } catch {
    return null;
  }
}

/** Seconds as "3 days 4 hours", "2 hours 10 minutes", "5 minutes". */
export function span(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const p = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  if (d > 0) return h > 0 ? `${p(d, "day")} ${p(h, "hour")}` : p(d, "day");
  if (h > 0) return m > 0 ? `${p(h, "hour")} ${p(m, "minute")}` : p(h, "hour");
  return p(Math.max(1, m), "minute");
}

export function ago(sec: number): string {
  if (sec < 90) return "a moment ago";
  return `${span(sec)} ago`;
}
