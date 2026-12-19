// Stellar side: typed contract reads, address status, claim / deliver / land / refund submission.
import {
  Account,
  Address,
  Asset,
  Contract,
  Horizon,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { HORIZON, NETWORK_PASSPHRASE, PORTICO, SOROBAN_RPC, portico } from "./config.js";
import { bytesToHex, hexToBytes } from "./hook.js";

export const server = () => new rpc.Server(SOROBAN_RPC);
export const horizon = () => new Horizon.Server(HORIZON);

/** Anything that can sign a transaction envelope: a wallet, the practice key, the relayer. */
export type Signer = { publicKey: string; sign: (xdr: string) => Promise<string> };

export function keypairSigner(kp: Keypair): Signer {
  return {
    publicKey: kp.publicKey(),
    sign: async (x) => {
      const tx = TransactionBuilder.fromXDR(x, NETWORK_PASSPHRASE);
      tx.sign(kp);
      return tx.toXDR();
    },
  };
}

// ---------- ids and values ----------

export const bytes32 = (hex: string) => xdr.ScVal.scvBytes(hexToBytes(hex) as never);
export const i128 = (v: bigint) => nativeToScVal(v, { type: "i128" });
export const addr = (a: string) => Address.fromString(a).toScVal();

export function assertId(id: string): string {
  if (!/^0x[0-9a-f]{64}$/i.test(id)) throw new Error("That payment id is not valid.");
  return id.toLowerCase();
}

function need(): string {
  if (!portico()) throw new Error("The Portico address is not set for this build.");
  return PORTICO;
}

// ---------- reads ----------

const SIM_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export async function view(contractId: string, fn: string, ...args: xdr.ScVal[]): Promise<unknown> {
  const tx = new TransactionBuilder(new Account(SIM_SOURCE, "0"), { fee: "100", networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(new Contract(contractId).call(fn, ...args))
    .setTimeout(30)
    .build();
  const r = await server().simulateTransaction(tx);
  if (rpc.Api.isSimulationError(r)) throw new Error(r.error.slice(0, 500));
  const ret = (r as rpc.Api.SimulateTransactionSuccessResponse).result?.retval;
  return ret ? scValToNative(ret) : null;
}

export type Status = "Waiting" | "Delivered" | "Refunded";
export type Origin = { kind: "cctp"; domain: number; refundTo: string } | { kind: "stellar"; from: string };
export type Payment = {
  to: string | null;
  amount: bigint;
  charge: bigint;
  maxCharge: bigint;
  origin: Origin;
  deadline: number; // unix seconds
  status: Status;
};

const tag = (v: unknown): string => (Array.isArray(v) ? String(v[0]) : typeof v === "string" ? v : String((v as { tag?: string })?.tag ?? v));

/** Decode the contract's native-decoded Payment struct. Returns null for "no such payment". */
export function parsePayment(n: unknown): Payment | null {
  if (n == null) return null;
  const o = n as Record<string, unknown>;
  const status = tag(o.status) as Status;
  if (status !== "Waiting" && status !== "Delivered" && status !== "Refunded") throw new Error("Unknown payment status");
  const originRaw = o.origin;
  const ot = tag(originRaw);
  let origin: Origin;
  if (ot === "Cctp") {
    const vals = Array.isArray(originRaw) ? originRaw.slice(1) : ((originRaw as { values: unknown[] }).values ?? []);
    const refund = vals[1];
    origin = { kind: "cctp", domain: Number(vals[0]), refundTo: bytesToHex(refund instanceof Uint8Array ? refund : new Uint8Array(refund as ArrayLike<number>)) };
  } else if (ot === "Stellar") {
    const vals = Array.isArray(originRaw) ? originRaw.slice(1) : ((originRaw as { values: unknown[] }).values ?? []);
    origin = { kind: "stellar", from: String(vals[0]) };
  } else throw new Error("Unknown payment origin");
  return {
    to: o.to == null ? null : String(o.to),
    amount: BigInt(o.amount as bigint),
    charge: BigInt(o.charge as bigint),
    maxCharge: BigInt(o.max_charge as bigint),
    origin,
    deadline: Number(o.deadline),
    status,
  };
}

export async function readPayment(id: string): Promise<Payment | null> {
  return parsePayment(await view(need(), "payment", bytes32(assertId(id))));
}

export type Quote = { needXlm: bigint; charge: bigint; receive: bigint; price: bigint; priceTime: number; canSetUp: boolean };

export function parseQuote(n: unknown): Quote {
  const o = n as Record<string, unknown>;
  return {
    needXlm: BigInt(o.need_xlm as bigint),
    charge: BigInt(o.charge as bigint),
    receive: BigInt(o.receive as bigint),
    price: BigInt(o.price as bigint),
    priceTime: Number(o.price_time),
    canSetUp: Boolean(o.can_set_up),
  };
}

export async function readQuote(to: string, amount: bigint): Promise<Quote> {
  return parseQuote(await view(need(), "quote", addr(to), i128(amount)));
}

export async function readStats(): Promise<{ floatXlm: bigint; till: bigint; tip: bigint }> {
  const o = (await view(need(), "stats")) as Record<string, unknown>;
  return { floatXlm: BigInt(o.float_xlm as bigint), till: BigInt(o.till as bigint), tip: BigInt(o.tip as bigint) };
}

// ---------- address status ----------

export type AddressStatus = "invalid" | "missing" | "no_usdc" | "ready" | "contract";

/** Circle's testnet USDC issuer. Its contract id must equal USDC_CONTRACT (checked in tests). */
export const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const usdcAsset = () => new Asset("USDC", USDC_ISSUER);

export function classify(address: string, account: { balances: { asset_type: string; asset_code?: string; asset_issuer?: string }[] } | null): AddressStatus {
  if (account === null) return "missing";
  const ok = account.balances.some((b) => b.asset_code === "USDC" && b.asset_issuer === USDC_ISSUER);
  return ok ? "ready" : "no_usdc";
}

export async function addressStatus(address: string): Promise<AddressStatus> {
  if (address.startsWith("C") && /^C[A-Z2-7]{55}$/.test(address)) return "contract";
  if (!/^G[A-Z2-7]{55}$/.test(address)) return "invalid";
  try {
    return classify(address, await horizon().loadAccount(address));
  } catch (e) {
    if ((e as { response?: { status?: number } }).response?.status === 404) return "missing";
    throw e;
  }
}

// ---------- submission ----------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** True when Stellar refused a send because the sequence number was stale (two requests shared one account). */
export function isBadSeq(errorResult: { toXDR: (f: "base64") => string; result?: () => { switch: () => { name: string } } } | undefined): boolean {
  if (!errorResult) return false;
  try {
    return errorResult.result!().switch().name === "txBadSeq";
  } catch {
    return false;
  }
}

/**
 * Build, simulate, sign, send, wait. Retries once on a stale sequence number and up to three times on
 * TRY_AGAIN_LATER, so two requests using the relayer at once do not fail each other.
 */
async function submit(signer: Signer, op: xdr.Operation): Promise<{ hash: string; ret: xdr.ScVal | null }> {
  const s = server();
  let badSeqRetried = false;
  for (let attempt = 0; attempt < 4; attempt++) {
    const acct = await s.getAccount(signer.publicKey); // fresh sequence on every attempt
    let tx = new TransactionBuilder(acct, { fee: "10000", networkPassphrase: NETWORK_PASSPHRASE }).addOperation(op).setTimeout(120).build();
    tx = await s.prepareTransaction(tx);
    const signed = TransactionBuilder.fromXDR(await signer.sign(tx.toXDR()), NETWORK_PASSPHRASE);
    const sent = await s.sendTransaction(signed);
    if (sent.status === "TRY_AGAIN_LATER") {
      await sleep(1500 * (attempt + 1));
      continue;
    }
    if (sent.status === "ERROR") {
      if (!badSeqRetried && isBadSeq(sent.errorResult as never)) {
        badSeqRetried = true;
        await sleep(500 + Math.floor(Math.random() * 1000)); // spread out two requests that collided
        continue;
      }
      throw new Error("Stellar refused the transaction: " + (sent.errorResult?.toXDR("base64") ?? sent.status));
    }
    const done = await s.pollTransaction(sent.hash, { attempts: 40 });
    if (done.status !== "SUCCESS") throw new Error(`Transaction ${done.status}: ${sent.hash}`);
    return { hash: sent.hash, ret: done.returnValue ?? null };
  }
  throw new Error("Stellar is busy. Try again in a moment.");
}

export type PaymentTxs = { landed: string | null; delivered: string | null; refunded: string | null };

/** One getEvents call scans about 10000 ledgers at most and returns nothing, without an error, beyond that. */
const EVENT_SPAN = 9_000;

/**
 * The Stellar transactions of a payment, read from the contract's events (name, id, ...).
 * Walks back from now in slices until it meets `until`. The RPC keeps about seven days of events,
 * so anything older is null: not found, not "did not happen".
 */
export async function paymentTxs(id: string, until: keyof PaymentTxs = "landed"): Promise<PaymentTxs> {
  const s = server();
  const [health, latest] = await Promise.all([s.getHealth(), s.getLatestLedger()]);
  const oldest = Math.max(health.oldestLedger ?? 1, 1) + 10; // the oldest ledger moves while we read
  const topic = bytes32(assertId(id)).toXDR("base64");
  const out: PaymentTxs = { landed: null, delivered: null, refunded: null };
  for (let end = latest.sequence; end > oldest && !out[until]; end -= EVENT_SPAN) {
    const r = await s.getEvents({
      startLedger: Math.max(oldest, end - EVENT_SPAN),
      filters: [{ type: "contract", contractIds: [need()], topics: [["*", topic, "**"]] }],
      limit: 20,
    });
    for (const e of r.events) {
      const name = String(scValToNative(e.topic[0]));
      if (name === "landed" || name === "delivered" || name === "refunded") out[name] ??= e.txHash;
    }
  }
  return out;
}

export const findRefundTx = async (id: string): Promise<string | null> => (await paymentTxs(id, "refunded")).refunded;

const call = (fn: string, ...args: xdr.ScVal[]) => new Contract(need()).call(fn, ...args);

/** The one signature: the recipient is the source, the contract opens the line and delivers. */
export const claim = (id: string, signer: Signer) => submit(signer, call("claim", bytes32(assertId(id))));

/** No signature from the recipient. Anyone can call it once the recipient can hold USDC. */
export const deliver = (id: string, signer: Signer) => submit(signer, call("deliver", bytes32(assertId(id))));

export const refund = (id: string, signer: Signer) => submit(signer, call("refund", bytes32(assertId(id))));

export async function land(messageHex: string, attestationHex: string, signer: Signer) {
  const r = await submit(signer, call("land", bytes32(messageHex), bytes32(attestationHex), addr(signer.publicKey)));
  return { hash: r.hash, id: r.ret ? bytesToHex(new Uint8Array(scValToNative(r.ret) as Uint8Array)) : null };
}

export const stellarTx = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
