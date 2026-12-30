// Circle's attestation service: signed proof that USDC was burned.
import { IRIS, STELLAR } from "./networks.ts";

export type Attested =
  | { status: "none" }
  | { status: "pending"; message?: string }
  | { status: "complete"; message: string; attestation: string; nonce: string };

const hex = (v: unknown): v is string => typeof v === "string" && /^0x[0-9a-fA-F]{2,}$/.test(v);

export function readAttestation(m: { status?: unknown; message?: unknown; attestation?: unknown; eventNonce?: unknown }): Attested {
  const message = hex(m.message) ? m.message : undefined;
  if (m.status !== "complete" || !message || !hex(m.attestation)) return { status: "pending", message };
  const nonce = hex(m.eventNonce) && m.eventNonce.length === 66 ? m.eventNonce : `0x${message.slice(26, 90)}`;
  return { status: "complete", message, attestation: m.attestation, nonce: nonce.toLowerCase() };
}

/** What Circle says about a transaction that burned USDC on the chain with this domain number. */
export async function attestation(txHash: string, domain: number): Promise<Attested> {
  const r = await fetch(`${IRIS}/v2/messages/${domain}?transactionHash=${txHash}`);
  if (r.status === 404) return { status: "none" };
  if (!r.ok) throw new Error(`Circle's attestation service answered ${r.status}.`);
  const j = (await r.json()) as { messages?: object[] };
  return j.messages?.[0] ? readAttestation(j.messages[0]) : { status: "none" };
}

/** Circle's fee for a fast transfer to Stellar, in basis points, or null when it does not offer one. */
export async function fastFeeBps(domain: number): Promise<number | null> {
  const r = await fetch(`${IRIS}/v2/burn/USDC/fees/${domain}/${STELLAR.domain}`);
  if (!r.ok) return null;
  const rows = (await r.json()) as { finalityThreshold?: number; minimumFee?: number }[];
  const fee = Array.isArray(rows) ? rows.find((x) => x.finalityThreshold === 1000)?.minimumFee : undefined;
  return typeof fee === "number" ? fee : null;
}

/** The most Circle may take, in USDC's smallest unit: rounded up, plus one. */
export function maxFastFee(amount6: bigint, bps: number): bigint {
  const milli = BigInt(Math.round(bps * 1000)); // Circle quotes fractions, such as 1.3
  return (amount6 * milli + 9_999_999n) / 10_000_000n + 1n;
}
