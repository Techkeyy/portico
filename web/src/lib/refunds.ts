// The refund leg: check a Circle message really is Portico's refund, and ask Base whether it was minted.
import { parseAbi, type Hex } from "viem";
import { stellarToBase } from "./amounts.js";
import { BASE_MESSAGE_TRANSMITTER, DOMAIN_STELLAR, PORTICO } from "./config.js";
import { publicClient } from "./base.js";
import { addressToRaw, hexToBytes } from "./hook.js";
import { fetchIris } from "./iris.js";
import { eq, parseBurnMessage } from "./message.js";
import { findRefundTx, type Payment } from "./stellar.js";

const transmitterAbi = parseAbi(["function usedNonces(bytes32) view returns (uint256)"]);

/**
 * Pure. Is this Circle message the refund of exactly this payment? Returns a refusal sentence or null.
 * Checks: it left Stellar (domain 27) for Base (the payment's origin domain), the burner was Portico,
 * the money goes to the payment's refund address, and the amount matches (CCTP has 6 decimals).
 */
export function checkRefundMessage(messageHex: string, p: Payment, porticoId: string = PORTICO): string | null {
  if (p.origin.kind !== "cctp") return "This payment did not come from Base, so there is nothing to mint there.";
  let m;
  try {
    m = parseBurnMessage(messageHex);
  } catch {
    return "That is not a Circle burn message.";
  }
  if (m.sourceDomain !== DOMAIN_STELLAR) return "That message did not start on Stellar.";
  if (m.destinationDomain !== p.origin.domain) return "That message is not going to the sender's chain.";
  if (!eq(m.messageSender, addressToRaw(porticoId).raw)) return "That message was not sent by Portico.";
  if (!eq(m.mintRecipient, hexToBytes(p.origin.refundTo))) return "That message does not pay this payment's refund address.";
  if (m.amount !== stellarToBase(p.amount).base) return "That message does not carry this payment's amount.";
  return null;
}

/** Has Base's transmitter already used this nonce, i.e. was the refund minted? */
export async function baseMinted(nonce: string): Promise<boolean> {
  const used = await publicClient().readContract({ address: BASE_MESSAGE_TRANSMITTER, abi: transmitterAbi, functionName: "usedNonces", args: [nonce as Hex] });
  return used !== 0n;
}

export type RefundLeg = { stellarTx: string | null; minted: "yes" | "no" | "unknown"; message?: string; attestation?: string };

/**
 * Where the refund of a payment stands. `unknown` whenever any read fails or the event is out of retention.
 * Pass a pasted refund hash as the fallback for old refunds.
 */
export async function refundLeg(id: string, p: Payment, fallbackTx?: string | null): Promise<RefundLeg> {
  if (p.origin.kind !== "cctp") return { stellarTx: null, minted: "yes" };
  try {
    const stellarTx = (await findRefundTx(id)) ?? fallbackTx ?? null;
    if (!stellarTx) return { stellarTx: null, minted: "unknown" };
    const iris = await fetchIris(stellarTx, undefined, DOMAIN_STELLAR);
    if (iris.status !== "complete") return { stellarTx, minted: "no" };
    if (checkRefundMessage(iris.message, p)) return { stellarTx, minted: "unknown" };
    const minted = await baseMinted(iris.nonce);
    return { stellarTx, minted: minted ? "yes" : "no", message: iris.message, attestation: iris.attestation };
  } catch {
    return { stellarTx: fallbackTx ?? null, minted: "unknown" };
  }
}

