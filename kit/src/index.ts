// Portico for apps that send money. Quote, pay, follow, land, claim, refund. Testnet only.
import { createPublicClient, decodeEventLog, encodeFunctionData, fallback, http, parseAbi, type Hex } from "viem";
import { CHAINS, HOSTED, MESSAGE_TRANSMITTER, STELLAR, TOKEN_MESSENGER, type Chain, type ChainKey } from "./networks.ts";
import { bytesToHex, encodeNote, fromUnits, parseBurn, same, stellarToRaw, toUnits } from "./codec.ts";
import { attestation, fastFeeBps, maxFastFee, type Attested } from "./circle.ts";
import { readPayment, readQuote, readTrail, sendClaim, sendLanding, sendRefund, type RawPayment, type Signer } from "./stellar.ts";
import { blank, derive, type Facts, type Status } from "./status.ts";

export { CHAINS, STELLAR, type Chain, type ChainKey } from "./networks.ts";
export { keySigner, type Signer } from "./stellar.ts";
export type { State, Status } from "./status.ts";

const abi = parseAbi([
  "function approve(address,uint256) returns (bool)",
  "function depositForBurnWithHook(uint256 amount,uint32 destinationDomain,bytes32 mintRecipient,address burnToken,bytes32 destinationCaller,uint256 maxFee,uint32 minFinalityThreshold,bytes hookData)",
  "function usedNonces(bytes32) view returns (uint256)",
  "event MessageSent(bytes message)",
]);

const WINDOW = { min: 600, max: 30 * 86400, default: 7 * 86400 };
/** Portico's server does not submit anything smaller, in USDC. */
const SMALLEST = "0.1";

/**
 * Something Portico or its server refused.
 * `limit`: try later, or pass your own signer. `busy`: nothing is wrong with the payment, try again in a moment.
 */
export class PorticoError extends Error {
  readonly code: "limit" | "busy" | "too_early" | "too_small" | "refused";
  constructor(code: PorticoError["code"], message: string) {
    super(message);
    this.name = "PorticoError";
    this.code = code;
  }
}

export type Quote = {
  to: string;
  amount: string;
  /**
   * needed       a new address: its setup is paid out of this payment
   * not_needed   no XLM has to be bought. Ready to be paid, or only the claim is missing
   * unavailable  Portico has no fresh price or no XLM left right now. The money still lands, waits and can go back
   */
  setup: "needed" | "not_needed" | "unavailable";
  /** Today's cost of the setup, in USDC. */
  setupCost: string;
  /** Roughly what the recipient gets. Circle's own fee, a small fraction of a cent per dollar or less, comes off too. */
  receives: string;
};

export type Payment = {
  /** A Stellar address, used before or not. */
  to: string;
  /** USDC, like "250" or "12.50". */
  amount: string;
  /** The most the setup may take, in USDC. Above it, nothing is taken. Twice today's cost if you leave it out, or 1 USDC when there is no price. */
  maxSetupCost?: string;
  /** Seconds the recipient has before the money can go back: 10 minutes to 30 days. 7 days if you leave it out. */
  claimWithin?: number;
  /** Where unclaimed money goes on the sender's chain. The paying wallet if you leave it out. */
  refundTo?: string;
};

/** A transaction for the paying wallet. Works with viem, ethers, a Safe or any wallet that takes to and data. */
export type Call = { to: Hex; data: Hex };

export type PreparedPayments = {
  chainId: number;
  /** Everything the paying wallet will spend, in USDC. */
  total: string;
  /** Send this first, once. It lets Circle take exactly `total`. */
  approve: Call;
  /** Then send each of these as its own transaction, and store its hash. */
  payments: { quote: Quote; call: Call }[];
};

const client = (c: Chain) => createPublicClient({ transport: fallback(c.rpcs.map((u) => http(u))) });
const isHash = (v: string) => /^0x[0-9a-fA-F]{64}$/.test(v);
function chainFor(key: ChainKey): Chain {
  const c = Object.hasOwn(CHAINS, key) ? CHAINS[key] : undefined;
  if (!c) throw new Error(`Portico does not take payments from "${key}". Use one of: ${Object.keys(CHAINS).join(", ")}.`);
  return c;
}

/** What this payment will cost to set up, before anybody pays. */
export async function quote(p: { to: string; amount: string }): Promise<Quote> {
  stellarToRaw(p.to); // a clear sentence for a mistyped address
  const amount = toUnits(p.amount, 6) * 10n;
  if (amount < toUnits(SMALLEST, 7)) throw new PorticoError("too_small", `Send at least ${SMALLEST} USDC.`);
  const q = await readQuote(p.to, amount);
  if (!q.canSetUp && q.needXlm > 0n && q.charge > 0n && q.charge >= amount)
    throw new PorticoError(
      "too_small",
      `${p.amount} USDC does not cover opening this new account, which costs about ${fromUnits(q.charge, 7)} USDC.`,
    );
  const setup = q.canSetUp ? "needed" : q.needXlm === 0n ? "not_needed" : "unavailable";
  const cost = setup === "needed" ? q.charge : 0n;
  return { to: p.to, amount: p.amount, setup, setupCost: fromUnits(cost, 7), receives: fromUnits(amount - cost, 7) };
}

/** 7 decimals. Room for the XLM price to move before the payment lands. */
const defaultLimit = (q: Quote) => (q.setup === "unavailable" ? toUnits("1", 7) : toUnits(q.setupCost, 7) * 2n);

/** Check and price a list of payments, and build the transactions your wallet sends. Sends nothing itself. */
export async function preparePayments(from: ChainKey, list: Payment[]): Promise<PreparedPayments> {
  const chain = chainFor(from);
  if (!list.length) throw new Error("There is nobody to pay.");
  for (const p of list) {
    const w = p.claimWithin ?? WINDOW.default;
    if (!Number.isInteger(w) || w < WINDOW.min || w > WINDOW.max)
      throw new Error("claimWithin is in whole seconds, from 600 (10 minutes) to 2592000 (30 days).");
  }
  const me = bytesToHex(stellarToRaw(STELLAR.portico).raw);
  const bps = await fastFeeBps(chain.domain).catch(() => null);
  const payments: PreparedPayments["payments"] = [];
  let total = 0n;
  for (const p of list) {
    const q = await quote(p);
    const amount = toUnits(p.amount, 6);
    const max = p.maxSetupCost !== undefined ? toUnits(p.maxSetupCost, 7) : defaultLimit(q);
    const note = encodeNote({
      to: p.to,
      refundTo: p.refundTo ?? null,
      maxSetup: max,
      window: p.claimWithin ?? WINDOW.default,
    });
    total += amount;
    payments.push({
      quote: q,
      call: {
        to: TOKEN_MESSENGER,
        data: encodeFunctionData({
          abi,
          functionName: "depositForBurnWithHook",
          // Portico is the only contract that may receive this message.
          args: [
            amount,
            STELLAR.domain,
            me,
            chain.usdc,
            me,
            bps === null ? 0n : maxFastFee(amount, bps),
            bps === null ? 2000 : 1000, // Circle's standard or fast transfer
            bytesToHex(note),
          ],
        }),
      },
    });
  }
  return {
    chainId: chain.chainId,
    total: fromUnits(total, 6),
    approve: { to: chain.usdc, data: encodeFunctionData({ abi, functionName: "approve", args: [TOKEN_MESSENGER, total] }) },
    payments,
  };
}

async function readReceipt(hash: string, chain: Chain): Promise<Facts["receipt"]> {
  let r;
  try {
    r = await client(chain).getTransactionReceipt({ hash: hash as Hex });
  } catch (e) {
    if ((e as Error).name === "TransactionReceiptNotFoundError") return { kind: "missing" };
    throw e;
  }
  if (r.status !== "success") return { kind: "reverted" };
  for (const l of r.logs) {
    if (l.address.toLowerCase() !== MESSAGE_TRANSMITTER.toLowerCase()) continue;
    try {
      const e = decodeEventLog({ abi, data: l.data, topics: l.topics });
      if (e.eventName === "MessageSent") return { kind: "ok", message: e.args.message };
    } catch {
      /* another event of the same contract */
    }
  }
  return { kind: "ok", message: null };
}

/** Pure: is this Circle message Portico sending exactly this payment back to its sender? */
export function isRefundOf(message: string, p: RawPayment): boolean {
  if (!p.origin) return false;
  const m = parseBurn(message);
  return (
    m.from === STELLAR.domain &&
    m.to === p.origin.domain &&
    same(m.sender, stellarToRaw(STELLAR.portico).raw) &&
    same(m.mintRecipient, p.origin.refundTo) &&
    m.amount === p.amount / 10n
  );
}

/** Has the sender's chain minted this payment's refund? */
async function isHome(p: RawPayment, refundTx: string | null, chain: Chain): Promise<boolean> {
  if (!refundTx || !p.origin) return false;
  const a: Attested = await attestation(refundTx, STELLAR.domain);
  if (a.status !== "complete" || !isRefundOf(a.message, p)) return false;
  const used = await client(chain).readContract({
    address: MESSAGE_TRANSMITTER,
    abi,
    functionName: "usedNonces",
    args: [a.nonce as Hex],
  });
  return used !== 0n;
}

/**
 * Where a payment stands, from its transaction hash. Never throws for a network problem: see `unknown`.
 * Stellar's public node forgets a refund's transaction after about a week. Pass the `refundTx` that `refund`
 * gave you, and an old refund can still be confirmed. Without it, one stays `refunding`, with the reason.
 */
export async function status(hash: string, from: ChainKey, o: { refundTx?: string | null } = {}): Promise<Status> {
  const chain = chainFor(from);
  if (!isHash(hash)) return { ...blank(hash, chain), state: "failed", reason: "That is not a transaction hash." };
  try {
    const [receipt, circle] = await Promise.all([readReceipt(hash, chain), attestation(hash, chain.domain)]);
    const { payment, now } =
      circle.status === "complete" ? await readPayment(circle.nonce) : { payment: null, now: 0 };
    let trail: Facts["trail"] = null;
    if (payment && circle.status === "complete") {
      const last = payment.status === "Waiting" ? "landed" : payment.status === "Delivered" ? "delivered" : "refunded";
      trail = await readTrail(circle.nonce, last).catch(() => null); // links only
    }
    if (payment?.status === "Refunded" && !trail?.refunded && o.refundTx)
      trail = { landed: null, delivered: null, ...trail, refunded: o.refundTx.replace(/^0x/, "") };
    const home = payment?.status === "Refunded" && (await isHome(payment, trail?.refunded ?? null, chain));
    return derive({ hash, chain, receipt, circle, payment, now, trail, home });
  } catch {
    return { ...blank(hash, chain), state: "unknown", reason: "A network could not be reached. Try again." };
  }
}

export type HostedOptions = {
  /** Another copy of Portico's server. Leave it out for the public one. */
  server?: string;
};

async function hosted(path: "land" | "refund", body: object, o: HostedOptions): Promise<Record<string, unknown>> {
  const r = await fetch(`${(o.server ?? HOSTED).replace(/\/$/, "")}/api/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (r.ok) return j;
  const code = r.status === 429 ? "limit" : r.status >= 500 ? "busy" : "deadline" in j ? "too_early" : "refused";
  throw new PorticoError(code, typeof j.error === "string" ? j.error : `Portico's server answered ${r.status}.`);
}

/**
 * Land a payment that has `arrived`. Safe to call twice.
 * Pass your own `signer` to submit it yourself: no limits, and you earn the tip. Otherwise Portico's server does it.
 */
export async function land(hash: string, from: ChainKey, o: HostedOptions & { signer?: Signer } = {}): Promise<{ landed: boolean }> {
  const chain = chainFor(from);
  if (!o.signer) return { landed: (await hosted("land", { burn: hash, from }, o)).status === "landed" };
  const a = await attestation(hash, chain.domain);
  if (a.status !== "complete") return { landed: false };
  if ((await readPayment(a.nonce)).payment) return { landed: true };
  try {
    await sendLanding(a.message, a.attestation, o.signer);
  } catch (e) {
    // Somebody else may have landed it first. That is fine.
    if (!(await readPayment(a.nonce)).payment) throw e;
  }
  return { landed: true };
}

/**
 * Send an unclaimed payment back to the sender's chain, once `canRefund` is true. Safe to call twice.
 * `done: false` means it has left Stellar and Circle is still signing: call it again in a minute.
 * With your own `signer` you submit the Stellar half; call it again without one to finish on the sender's chain.
 * Store `refundTx` with the payment: `status` needs it for refunds more than a week old.
 */
export async function refund(
  id: string,
  o: HostedOptions & { signer?: Signer; refundTx?: string } = {},
): Promise<{ done: boolean; refundTx: string | null }> {
  if (!isHash(id)) throw new Error("That is not a payment id. Use the `id` from `status`.");
  if (!o.signer) {
    const r = await hosted("refund", { id, refundTx: o.refundTx }, o);
    const refundTx = typeof r.stellarTx === "string" ? r.stellarTx : (o.refundTx ?? null);
    // An answer with a note means the server could not check the sender's chain, so it is not finished as far as we know.
    return { done: r.status === "refunded" && !r.note, refundTx };
  }
  const { payment, now } = await readPayment(id);
  if (!payment) throw new PorticoError("refused", "Portico has no payment with that id.");
  if (payment.status === "Delivered") throw new PorticoError("refused", "The recipient has already claimed this payment.");
  if (payment.status === "Waiting") {
    if (payment.to !== null && now < payment.deadline)
      throw new PorticoError("too_early", "The recipient still has time to claim this payment.");
    return { done: false, refundTx: await sendRefund(id, o.signer) };
  }
  return { done: false, refundTx: o.refundTx ?? null };
}

/** The recipient's one signature: opens their USDC line and pays them. Returns the Stellar transaction hash. */
export const claim = (id: string, recipient: Signer): Promise<string> => sendClaim(id, recipient);

/** A page where the recipient can claim. Send it to them if your app has no Stellar wallet of its own. */
export const claimLink = (hash: string, from: ChainKey, o: HostedOptions = {}) =>
  `${(o.server ?? HOSTED).replace(/\/$/, "")}/pay/${hash}?from=${chainFor(from).key}`;

/**
 * Watch a payment until it is with the recipient, waiting for them, or needs a refund. Lands it when it arrives.
 * Your app can close at any time and call this again with the same hash.
 * A landing that fails is tried again, because many payments landing at once can get in each other's way.
 */
export async function deliver(
  hash: string,
  from: ChainKey,
  o: HostedOptions & { signer?: Signer; onChange?: (s: Status) => void; everyMs?: number; giveUpAfterMs?: number } = {},
): Promise<Status> {
  const end = Date.now() + (o.giveUpAfterMs ?? 30 * 60_000);
  let last: string | null = null;
  let failures = 0;
  for (;;) {
    const s = await status(hash, from);
    if (s.state !== last) o.onChange?.(s);
    last = s.state;
    if (!["sending", "attesting", "arrived", "unknown"].includes(s.state) || Date.now() > end) return s;
    if (s.state === "arrived") {
      try {
        if ((await land(hash, from, o)).landed) continue;
      } catch (e) {
        const hopeless = e instanceof PorticoError && e.code !== "busy";
        if (hopeless || ++failures >= 8) throw e;
      }
    }
    // Spread out, so payments sent together do not keep asking together.
    await new Promise((r) => setTimeout(r, (o.everyMs ?? 5000) * (1 + Math.random() * (failures + 0.2))));
  }
}
