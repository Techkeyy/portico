// Track one payment from its burn hash alone, on whichever chain it was sent. Stateless: that chain, Iris and the contract are the only sources.
import type { Hex } from "viem";
import { baseToStellar } from "./amounts.js";
import { PORTICO, SOURCES, portico, sourceByDomain, sourceByKey, type Source, type SourceKey } from "./config.js";
import { networkNow } from "./clock.js";
import { addressToRaw, decodeHook, hexToBytes, isZero, rawToAddress } from "./hook.js";
import { txLink, findSource, readReceipt, type BurnReceipt } from "./evm.js";
import { fetchIris, fetchIrisAny, type IrisResult } from "./iris.js";
import { eq, evmFrom32, parseBurnMessage, type BurnMessage } from "./message.js";
import { refundLeg } from "./refunds.js";
import { paymentTxs, readPayment, type Payment, type PaymentTxs } from "./stellar.js";
import { recordedRefund } from "../proof.js";

export type TrackStateName =
  | "sending"
  | "circle"
  | "landing"
  | "waiting"
  | "delivered"
  | "refundable"
  | "refunding"
  | "refunded"
  | "failed"
  | "unknown";

/**
 * waiting     the claim window is open
 * refundable  window over (or no recipient) and nobody has sent the money back yet
 * refunding   the contract says Refunded but the sender's chain has not confirmed the mint
 * refunded    USDC minted on the sender's chain (confirmed from Circle's transmitter there)
 */
export type Track = {
  state: TrackStateName;
  hash: string;
  /** The chain the payment was sent from, once known. */
  source: SourceKey | null;
  id: string | null; // payment id on Stellar (the Circle nonce), once Circle has attested
  recipient: string | null;
  sent: bigint | null; // USDC the sender burned, 7 decimals
  receives: bigint | null; // what the recipient gets once landed (after any charge), 7 decimals
  charge: bigint | null;
  deadline: number | null; // unix seconds
  refundTo: string | null; // EVM address
  refundTx: string | null; // the Stellar transaction that sent it back, when known
  txs: PaymentTxs | null; // Stellar transactions, for links; null when not looked up
  badHook: boolean;
  reason: string | null; // plain sentence for failed, unknown
  /** The payment on its own chain; absent while no chain knows the hash. */
  links: { burn?: string };
};

/** Everything the derivation needs. `payment: undefined` means not read (contract unset or unreachable). */
export type Facts = {
  hash: string;
  now: number;
  /** The chain the burn is on; undefined while no chain knows the transaction. */
  source?: Source;
  base: BurnReceipt;
  iris: IrisResult;
  payment: Payment | null | undefined;
  /** The sender's chain confirming the refund mint. Anything but "yes" keeps a refunded payment at `refunding`. */
  refund?: { stellarTx: string | null; minted: "yes" | "no" | "unknown" };
};

export function emptyTrack(hash: string, s?: Source): Track {
  return {
    state: "sending",
    hash,
    source: s?.key ?? null,
    id: null,
    recipient: null,
    sent: null,
    receives: null,
    charge: null,
    deadline: null,
    refundTo: null,
    refundTx: null,
    txs: null,
    badHook: false,
    reason: null,
    links: { burn: s ? txLink(hash, s) : undefined },
  };
}

function isPortico(m: BurnMessage): boolean {
  if (!portico()) return true;
  const me = addressToRaw(PORTICO).raw;
  return eq(m.mintRecipient, me) && eq(m.destinationCaller, me);
}

/** Pure. All the state logic lives here. */
export function derive(f: Facts): Track {
  const t = emptyTrack(f.hash, f.source);
  const messageHex =
    f.base.kind === "ok" && f.base.message
      ? f.base.message
      : f.iris.status !== "none" && f.iris.message
        ? f.iris.message
        : null;
  let msg: BurnMessage | null = null;
  if (messageHex) {
    try {
      msg = parseBurnMessage(messageHex);
    } catch {
      msg = null;
    }
  }

  if (msg) {
    const minted6 = msg.amount - msg.feeExecuted;
    t.sent = baseToStellar(msg.amount);
    t.receives = baseToStellar(minted6 > 0n ? minted6 : msg.amount);
    const h = decodeHook(msg.hook);
    t.badHook = h === null;
    if (h) {
      try {
        t.recipient = rawToAddress(h.kind, h.recipient);
      } catch {
        t.badHook = true;
      }
      t.refundTo = evmFrom32(isZero(h.refund) ? msg.messageSender : h.refund);
    } else t.refundTo = evmFrom32(msg.messageSender);
  }
  if (f.iris.status === "complete") {
    t.id = f.iris.nonce;
  }

  // The contract is the final word, even when other sources lag behind it.
  const p = f.payment;
  if (p) {
    t.recipient = p.to ?? t.recipient;
    t.receives = p.amount;
    t.charge = p.charge;
    t.deadline = p.deadline;
    if (p.origin.kind === "cctp") t.refundTo = evmFrom32(hexToBytes(p.origin.refundTo)) ?? t.refundTo;
    if (p.status === "Delivered") return { ...t, state: "delivered" };
    if (p.status === "Refunded") {
      t.refundTx = f.refund?.stellarTx ?? null;
      const home = p.origin.kind === "stellar" || f.refund?.minted === "yes";
      return { ...t, state: home ? "refunded" : "refunding" };
    }
    const refundable = p.to === null || f.now >= p.deadline;
    return { ...t, state: refundable ? "refundable" : "waiting" };
  }

  if (f.base.kind === "reverted")
    return {
      ...t,
      state: "failed",
      reason: `The payment transaction on ${f.source?.name ?? "the sending chain"} failed. No money moved.`,
    };
  if (f.base.kind === "ok" && !msg && f.base.message === null && f.iris.status === "none")
    return { ...t, state: "failed", reason: "This transaction is not a payment to Portico." };
  if (msg && !isPortico(msg)) return { ...t, state: "failed", reason: "This transaction is not a payment to Portico." };
  if (f.iris.status === "complete") return { ...t, state: "landing" };
  if (f.base.kind === "ok" || f.iris.status === "pending") return { ...t, state: "circle" };
  return { ...t, state: "sending" };
}

/**
 * Gather facts and derive. If any source cannot be reached the result is `unknown`,
 * keeping the last good data from `prev`. A network error is never `failed`.
 */
export async function track(hash: string, prev?: Track, from?: string | null): Promise<Track> {
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash))
    return { ...emptyTrack(hash), state: "failed", reason: "That is not a transaction hash." };
  const h = hash.toLowerCase();
  try {
    // The chain: from the link, from the last look, or by asking every chain.
    let source = sourceByKey(prev?.source) ?? sourceByKey(from) ?? (await findSource(h as Hex));
    let base: BurnReceipt = { kind: "missing" };
    let iris: IrisResult = { status: "none" };
    if (source)
      [base, iris] = await Promise.all([readReceipt(h as Hex, source), fetchIris(h, undefined, source.domain)]);
    // The hint is only a first guess: if that chain knows nothing of the hash, ask every chain.
    if (source && base.kind === "missing" && iris.status === "none") {
      const found = await findSource(h as Hex);
      if (found && found.key !== source.key) {
        source = found;
        [base, iris] = await Promise.all([readReceipt(h as Hex, found), fetchIris(h, undefined, found.domain)]);
      } else if (!found) source = undefined;
    }
    if (!source) {
      const any = await fetchIrisAny(
        h,
        SOURCES.map((s) => s.domain),
      );
      iris = any;
      source = any.domain === undefined || any.status === "none" ? undefined : sourceByDomain(any.domain);
    }
    let payment: Payment | null | undefined;
    const id = iris.status === "complete" ? iris.nonce : null;
    if (id && portico()) payment = await readPayment(id);
    // Links only: a failed lookup must not hide the state. Skip it once the story is complete.
    const known = prev?.txs;
    const settled = payment?.status === "Waiting" ? known?.landed : known?.delivered || known?.refunded;
    const txs = !payment || !id ? null : settled ? known : await paymentTxs(id).catch(() => known ?? null);
    const refund =
      payment && payment.status === "Refunded" && id
        ? await refundLeg(id, payment, prev?.refundTx ?? txs?.refunded ?? recordedRefund(h))
        : undefined;
    return {
      ...derive({ hash: h, now: networkNow(), source, base, iris, payment, refund }),
      txs: txs ?? null,
    };
  } catch {
    const last = prev ?? emptyTrack(h);
    return {
      ...last,
      state: "unknown",
      reason: "Could not reach the network just now. Showing the last known details.",
    };
  }
}
