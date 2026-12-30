// Where one payment stands. Pure: everything it needs is handed in, so every case can be tested.
import { STELLAR, type Chain } from "./networks.ts";
import { decodeNote, evmAddress, fromUnits, parseBurn, same, stellarToRaw, type BurnMessage } from "./codec.ts";
import type { Attested } from "./circle.ts";
import type { RawPayment, Trail } from "./stellar.ts";

/**
 * sending     the sender's chain has not confirmed it yet
 * attesting   confirmed; Circle is signing for it
 * arrived     Circle has signed; somebody has to land it (see `land`)
 * waiting     landed, and the recipient can claim it
 * claimed     the recipient has the money
 * refundable  the claim window is over: `refund` sends it back. The recipient can still claim until somebody does
 * refunding   on its way back to the sender's chain
 * refunded    back with the sender
 * failed      not a Portico payment, or the transaction failed
 * unknown     a network could not be reached. Ask again; it says nothing about the money
 */
export type State =
  | "sending"
  | "attesting"
  | "arrived"
  | "waiting"
  | "claimed"
  | "refundable"
  | "refunding"
  | "refunded"
  | "failed"
  | "unknown";

export type Status = {
  state: State;
  /** The payment's transaction on the sender's chain. Store this: it is all you need to find the payment again. */
  hash: string;
  from: Chain["key"];
  /** Portico's id for the payment, known once Circle has signed. */
  id: string | null;
  to: string | null;
  /** What the sender paid. */
  sent: string | null;
  /** What the setup took out of it, known once it has landed. */
  setupCost: string | null;
  /** What the recipient receives, or what goes back. */
  amount: string | null;
  /** When it can go back to the sender if nobody has claimed it. */
  refundableAt: Date | null;
  /** Where it would go back to, on the sender's chain. */
  refundTo: string | null;
  canClaim: boolean;
  canRefund: boolean;
  links: { paid: string; landed?: string; claimed?: string; refunded?: string };
  /** Why it is `failed` or `unknown`, or why a refund cannot be confirmed. */
  reason: string | null;
};

export type Facts = {
  hash: string;
  chain: Chain;
  receipt: { kind: "missing" } | { kind: "reverted" } | { kind: "ok"; message: string | null };
  circle: Attested;
  payment: RawPayment | null;
  now: number;
  trail?: Trail | null;
  /** True once the sender's chain has minted the refund. */
  home?: boolean;
};

export const blank = (hash: string, chain: Chain): Status => ({
  state: "sending",
  hash,
  from: chain.key,
  id: null,
  to: null,
  sent: null,
  setupCost: null,
  amount: null,
  refundableAt: null,
  refundTo: null,
  canClaim: false,
  canRefund: false,
  links: { paid: `${chain.explorer}/tx/${hash}` },
  reason: null,
});

const ME = stellarToRaw(STELLAR.portico).raw;
export const isForPortico = (m: BurnMessage) =>
  m.to === STELLAR.domain && same(m.mintRecipient, ME) && same(m.caller, ME);

export function derive(f: Facts): Status {
  const s = blank(f.hash, f.chain);
  const fail = (reason: string): Status => ({ ...s, state: "failed", reason });
  if (f.receipt.kind === "reverted") return fail(`The payment failed on ${f.chain.name}. No money moved.`);

  const hex = (f.circle.status !== "none" && f.circle.message) || (f.receipt.kind === "ok" && f.receipt.message) || null;
  let burn: BurnMessage | null = null;
  try {
    burn = hex ? parseBurn(hex) : null;
  } catch {
    /* not a burn, so not a payment: handled below */
  }
  if (f.receipt.kind === "ok" && f.circle.status === "none" && !burn) return fail("This transaction is not a Portico payment.");
  if (burn && !isForPortico(burn)) return fail("This transaction is not a Portico payment.");
  if (burn) {
    const note = decodeNote(burn.note);
    s.to = note?.to ?? null;
    s.sent = fromUnits(burn.amount, 6);
    s.amount = fromUnits(burn.amount - burn.fee, 6);
    s.refundTo = note?.refundTo ?? evmAddress(burn.sender);
  }
  if (f.circle.status === "complete") s.id = f.circle.nonce;

  const p = f.payment;
  if (!p) {
    if (f.circle.status === "complete") return { ...s, state: "arrived" };
    return { ...s, state: f.receipt.kind === "ok" || f.circle.status === "pending" ? "attesting" : "sending" };
  }

  s.to = p.to;
  s.amount = fromUnits(p.amount, 7);
  s.setupCost = fromUnits(p.charge, 7);
  s.refundableAt = new Date(p.deadline * 1000);
  if (p.origin) s.refundTo = evmAddress(p.origin.refundTo) ?? s.refundTo;
  const tx = (h: string | null | undefined) => (h ? `${STELLAR.explorer}/tx/${h}` : undefined);
  s.links = {
    ...s.links,
    landed: tx(f.trail?.landed),
    claimed: tx(f.trail?.delivered),
    refunded: tx(f.trail?.refunded),
  };
  if (p.status === "Delivered") return { ...s, state: "claimed" };
  if (p.status === "Refunded") {
    if (f.home) return { ...s, state: "refunded" };
    const reason = f.trail?.refunded ? null : "It has left Stellar, but the refund's transaction could not be found. Pass refundTx to confirm it.";
    return { ...s, state: "refunding", reason };
  }
  const canRefund = p.to === null || f.now >= p.deadline;
  return { ...s, state: canRefund ? "refundable" : "waiting", canClaim: p.to !== null, canRefund };
}
