// The refund leg: check a Circle message really is Portico's refund, and ask the sender's chain whether it was minted.
import { parseAbi, type Hex } from "viem";
import { stellarToBase } from "./amounts.js";
import { DOMAIN_STELLAR, PORTICO, sourceByDomain } from "./config.js";
import { publicClient } from "./evm.js";
import { addressToRaw, hexToBytes } from "./hook.js";
import { fetchIris } from "./iris.js";
import { eq, parseBurnMessage } from "./message.js";
import { findRefundTx, type Payment } from "./stellar.js";

const transmitterAbi = parseAbi(["function usedNonces(bytes32) view returns (uint256)"]);

/**
 * Pure. Is this Circle message the refund of exactly this payment? Returns a refusal sentence or null.
 * Checks: it left Stellar (domain 27) for the payment's origin domain, the burner was Portico,
 * the money goes to the payment's refund address, and the amount matches (CCTP has 6 decimals).
 */
export function checkRefundMessage(messageHex: string, p: Payment, porticoId: string = PORTICO): string | null {
  if (p.origin.kind !== "cctp") return "This payment came from Stellar, so there is nothing to mint on another chain.";
  if (!sourceByDomain(p.origin.domain)) return "This payment came from a chain Portico does not relay to.";
  let m;
  try {
    m = parseBurnMessage(messageHex);
  } catch {
    return "That is not a Circle burn message.";
  }
  if (m.sourceDomain !== DOMAIN_STELLAR) return "That message did not start on Stellar.";
  if (m.destinationDomain !== p.origin.domain) return "That message is not going to the sender's chain.";
  if (!eq(m.messageSender, addressToRaw(porticoId).raw)) return "That message was not sent by Portico.";
  if (!eq(m.mintRecipient, hexToBytes(p.origin.refundTo)))
    return "That message does not pay this payment's refund address.";
  if (m.amount !== stellarToBase(p.amount).base) return "That message does not carry this payment's amount.";
  return null;
}

/** Has the sender chain's transmitter already used this nonce, i.e. was the refund minted? */
export async function refundMinted(nonce: string, domain: number): Promise<boolean> {
  const s = sourceByDomain(domain);
  if (!s) throw new Error(`Portico does not relay to domain ${domain}.`);
  const used = await publicClient(s).readContract({
    address: s.transmitter,
    abi: transmitterAbi,
    functionName: "usedNonces",
    args: [nonce as Hex],
  });
  return used !== 0n;
}

export type RefundLeg = {
  stellarTx: string | null;
  minted: "yes" | "no" | "unknown";
  message?: string;
  attestation?: string;
};

/**
 * Where the refund of a payment stands. `unknown` whenever any read fails or the event is out of retention.
 * Pass a pasted refund hash as the fallback for old refunds.
 */
export async function refundLeg(id: string, p: Payment, fallbackTx?: string | null): Promise<RefundLeg> {
  if (p.origin.kind !== "cctp") return { stellarTx: null, minted: "yes" };
  try {
    const stellarTx = fallbackTx ?? (await findRefundTx(id));
    if (!stellarTx) return { stellarTx: null, minted: "unknown" };
    const iris = await fetchIris(stellarTx, undefined, DOMAIN_STELLAR);
    if (iris.status !== "complete") return { stellarTx, minted: "no" };
    if (checkRefundMessage(iris.message, p)) return { stellarTx, minted: "unknown" };
    const minted = await refundMinted(iris.nonce, p.origin.domain);
    return { stellarTx, minted: minted ? "yes" : "no", message: iris.message, attestation: iris.attestation };
  } catch {
    return { stellarTx: fallbackTx ?? null, minted: "unknown" };
  }
}
