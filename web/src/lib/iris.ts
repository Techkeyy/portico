// Circle's Iris attestation service: signed proof that a burn happened.
import { DOMAIN_BASE, DOMAIN_STELLAR, FAST_THRESHOLD, IRIS } from "./config.js";
import { feeFromBps } from "./amounts.js";

export type IrisResult =
  | { status: "none" }
  | { status: "pending"; message?: string }
  | { status: "complete"; message: string; attestation: string; nonce: string };

const HEX = /^0x[0-9a-fA-F]+$/;

/** Pure: shape of one Iris message object to our result. */
export function readIrisMessage(m: unknown): IrisResult {
  const o = (m ?? {}) as Record<string, unknown>;
  const message = typeof o.message === "string" && HEX.test(o.message) && o.message.length > 2 ? o.message : undefined;
  const attestation =
    typeof o.attestation === "string" && HEX.test(o.attestation) && o.attestation.length > 2
      ? o.attestation
      : undefined;
  if (o.status === "complete" && message && attestation) {
    const nonce =
      typeof o.eventNonce === "string" && /^0x[0-9a-fA-F]{64}$/.test(o.eventNonce)
        ? o.eventNonce
        : "0x" + message.slice(2 + 24, 2 + 88);
    return { status: "complete", message, attestation, nonce: nonce.toLowerCase() };
  }
  return { status: "pending", message };
}

/**
 * Ask Circle about a burn on any of these chains at once. A complete answer wins, then a pending one.
 * Throws only if every chain failed to answer, so one slow chain cannot hide a payment.
 */
export async function fetchIrisAny(
  burnHash: string,
  domains: readonly number[],
  signal?: AbortSignal,
): Promise<IrisResult & { domain?: number }> {
  const rs = await Promise.allSettled(
    domains.map((d) => fetchIris(burnHash, signal, d).then((r) => ({ ...r, domain: d }))),
  );
  const ok = rs.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  if (!ok.length) throw (rs[0] as PromiseRejectedResult).reason;
  return ok.find((r) => r.status === "complete") ?? ok.find((r) => r.status === "pending") ?? { status: "none" };
}

/** Messages sent from `domain` (Base by default; pass 27 for a Stellar refund burn) by origin transaction hash. */
export async function fetchIris(
  burnHash: string,
  signal?: AbortSignal,
  domain: number = DOMAIN_BASE,
): Promise<IrisResult> {
  if (!/^(0x)?[0-9a-fA-F]{64}$/.test(burnHash)) throw new Error("That is not a transaction hash.");
  const r = await fetch(`${IRIS}/v2/messages/${domain}?transactionHash=${burnHash}`, { signal });
  if (r.status === 404) return { status: "none" };
  if (!r.ok) throw new Error(`Circle attestation service answered ${r.status}`);
  const j = (await r.json()) as { messages?: unknown[] };
  const m = j.messages?.[0];
  return m ? readIrisMessage(m) : { status: "none" };
}

/** Fast transfer fee in basis points from `domain` to Stellar, or null if Circle does not offer it. */
export async function fastFeeBps(signal?: AbortSignal, domain: number = DOMAIN_BASE): Promise<number | null> {
  const r = await fetch(`${IRIS}/v2/burn/USDC/fees/${domain}/${DOMAIN_STELLAR}`, { signal });
  if (!r.ok) throw new Error(`Circle fee service answered ${r.status}`);
  return pickFastFee((await r.json()) as unknown);
}

export function pickFastFee(rows: unknown): number | null {
  if (!Array.isArray(rows)) return null;
  const row = rows.find((x) => x && (x as { finalityThreshold?: number }).finalityThreshold === FAST_THRESHOLD) as
    { minimumFee?: number } | undefined;
  return typeof row?.minimumFee === "number" ? row.minimumFee : null;
}

/** Max fee in USDC units (6 decimals), rounded up, with one unit of slack. */
export const maxFeeFor = (amount6: bigint, bps: number): bigint => feeFromBps(amount6, bps) + 1n;
