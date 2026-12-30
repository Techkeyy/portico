// The Stellar side: read Portico's contract, and send it a claim, a landing or a refund.
import { Account, Address, Contract, Keypair, nativeToScVal, rpc, scValToNative, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { STELLAR } from "./networks.ts";
import { bytesToHex, hexToBytes } from "./codec.ts";

/** Anything that can sign a Stellar transaction: a wallet, a key service, or `keySigner`. */
export type Signer = { address: string; sign: (transactionXdr: string) => Promise<string> };

/** Sign with a secret key held by your server. Never use this in a browser with a real key. */
export function keySigner(secret: string): Signer {
  const kp = Keypair.fromSecret(secret);
  return {
    address: kp.publicKey(),
    sign: async (x) => {
      const tx = TransactionBuilder.fromXDR(x, STELLAR.passphrase);
      tx.sign(kp);
      return tx.toXDR();
    },
  };
}

const node = () => new rpc.Server(STELLAR.rpc);
const contract = new Contract(STELLAR.portico);
const bytes = (hex: string) => xdr.ScVal.scvBytes(hexToBytes(hex) as never);
const NOBODY = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF"; // reads need a source, and it need not exist

async function read(fn: string, ...args: xdr.ScVal[]): Promise<unknown> {
  const tx = new TransactionBuilder(new Account(NOBODY, "0"), { fee: "100", networkPassphrase: STELLAR.passphrase })
    .addOperation(contract.call(fn, ...args))
    .setTimeout(30)
    .build();
  const r = await node().simulateTransaction(tx);
  if (rpc.Api.isSimulationError(r)) throw new Error(r.error.slice(0, 500));
  const v = (r as rpc.Api.SimulateTransactionSuccessResponse).result?.retval;
  return v ? scValToNative(v) : null;
}

/** Unix seconds as Stellar sees them. A device clock can be hours wrong. */
async function stellarNow(): Promise<number> {
  return Number((await node().getLatestLedger()).closeTime);
}

export type RawQuote = { needXlm: bigint; charge: bigint; receive: bigint; canSetUp: boolean };

export async function readQuote(to: string, amount7: bigint): Promise<RawQuote> {
  const o = (await read("quote", Address.fromString(to).toScVal(), nativeToScVal(amount7, { type: "i128" }))) as Record<
    string,
    bigint | boolean
  >;
  return {
    needXlm: BigInt(o.need_xlm),
    charge: BigInt(o.charge),
    receive: BigInt(o.receive),
    canSetUp: Boolean(o.can_set_up),
  };
}

export type RawPayment = {
  status: "Waiting" | "Delivered" | "Refunded";
  to: string | null;
  amount: bigint;
  charge: bigint;
  deadline: number;
  /** Circle's number for the sender's chain, and the 32 byte address the money returns to. null if it was paid on Stellar. */
  origin: { domain: number; refundTo: Uint8Array } | null;
};

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [v]);

export function parsePayment(n: unknown): RawPayment | null {
  if (n == null) return null;
  const o = n as Record<string, unknown>;
  const status = String(list(o.status)[0]);
  if (status !== "Waiting" && status !== "Delivered" && status !== "Refunded") throw new Error("Unknown payment status.");
  const [kind, domain, refundTo] = list(o.origin);
  return {
    status,
    to: o.to == null ? null : String(o.to),
    amount: BigInt(o.amount as bigint),
    charge: BigInt(o.charge as bigint),
    deadline: Number(o.deadline),
    origin: kind === "Cctp" ? { domain: Number(domain), refundTo: Uint8Array.from(refundTo as Uint8Array) } : null,
  };
}

export async function readPayment(id: string): Promise<{ payment: RawPayment | null; now: number }> {
  const [raw, now] = await Promise.all([read("payment", bytes(id)), stellarNow()]);
  return { payment: parsePayment(raw), now };
}

export type Trail = { landed: string | null; delivered: string | null; refunded: string | null };

/** The payment's own transactions, from the contract's events. The node keeps about a week; older ones stay null. */
export async function readTrail(id: string, until: keyof Trail): Promise<Trail> {
  const s = node();
  const [health, latest] = await Promise.all([s.getHealth(), s.getLatestLedger()]);
  const oldest = Math.max(health.oldestLedger ?? 1, 1) + 10; // it moves while we read
  const topic = bytes(id).toXDR("base64");
  const out: Trail = { landed: null, delivered: null, refunded: null };
  const SPAN = 9_000; // one call scans about 10,000 ledgers, and says nothing when it stops early
  for (let end = latest.sequence; end > oldest && !out[until]; end -= SPAN) {
    const r = await s.getEvents({
      startLedger: Math.max(oldest, end - SPAN),
      filters: [{ type: "contract", contractIds: [STELLAR.portico], topics: [["*", topic, "**"]] }],
      limit: 20,
    });
    for (const e of r.events) {
      const name = String(scValToNative(e.topic[0]));
      if (name === "landed" || name === "delivered" || name === "refunded") out[name] ??= e.txHash;
    }
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const queues = new Map<string, Promise<unknown>>();

/** One transaction at a time for each account: Stellar numbers them, so two at once would refuse each other. */
function submit(signer: Signer, op: xdr.Operation) {
  const mine = (queues.get(signer.address) ?? Promise.resolve()).then(() => submitNow(signer, op));
  queues.set(signer.address, mine.catch(() => {}));
  return mine;
}

async function submitNow(signer: Signer, op: xdr.Operation): Promise<{ hash: string; value: unknown }> {
  const s = node();
  for (let attempt = 0; attempt < 4; attempt++) {
    const [account, now] = await Promise.all([s.getAccount(signer.address), stellarNow()]);
    const draft = new TransactionBuilder(account, { fee: "10000", networkPassphrase: STELLAR.passphrase })
      .addOperation(op)
      .setTimebounds(0, now + 120)
      .build();
    const ready = await s.prepareTransaction(draft);
    const sent = await s.sendTransaction(TransactionBuilder.fromXDR(await signer.sign(ready.toXDR()), STELLAR.passphrase));
    if (sent.status === "TRY_AGAIN_LATER") {
      await sleep(1500 * (attempt + 1));
      continue;
    }
    if (sent.status === "ERROR") throw new Error(`Stellar refused the transaction: ${sent.errorResult?.toXDR("base64")}`);
    const done = await s.pollTransaction(sent.hash, { attempts: 40 });
    if (done.status !== "SUCCESS") throw new Error(`Stellar transaction ${sent.hash} ended as ${done.status}.`);
    return { hash: sent.hash, value: done.returnValue ? scValToNative(done.returnValue) : null };
  }
  throw new Error("Stellar is busy. Try again in a moment.");
}

export const sendClaim = async (id: string, s: Signer) => (await submit(s, contract.call("claim", bytes(id)))).hash;
export const sendRefund = async (id: string, s: Signer) => (await submit(s, contract.call("refund", bytes(id)))).hash;

/** Whoever lands a payment that opens an account earns a small tip in XLM, paid to `s.address`. */
export async function sendLanding(message: string, attestation: string, s: Signer): Promise<{ hash: string; id: string }> {
  const r = await submit(s, contract.call("land", bytes(message), bytes(attestation), Address.fromString(s.address).toScVal()));
  return { hash: r.hash, id: bytesToHex(new Uint8Array(r.value as Uint8Array)) };
}
