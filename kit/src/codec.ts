// Amounts, addresses, and the bytes Portico and Circle use. Pure functions only.
import { StrKey } from "@stellar/stellar-sdk";

// ---------- amounts: "12.5" outside, bigint inside. USDC has 7 decimals on Stellar and 6 everywhere else ----------

export function toUnits(text: string, decimals: number): bigint {
  const t = text.trim();
  if (!/^\d+(\.\d+)?$/.test(t)) throw new Error(`"${text}" is not an amount. Write it like "12.50".`);
  const [whole, frac = ""] = t.split(".");
  if (frac.length > decimals) throw new Error(`"${text}" has more than ${decimals} decimal places.`);
  return BigInt(whole + frac.padEnd(decimals, "0"));
}

export function fromUnits(v: bigint, decimals: number): string {
  const s = v.toString().padStart(decimals + 1, "0");
  const frac = s.slice(-decimals).replace(/0+$/, "").padEnd(2, "0");
  return `${s.slice(0, -decimals)}.${frac}`;
}

// ---------- bytes ----------

export function hexToBytes(hex: string): Uint8Array {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (h.length % 2 || /[^0-9a-fA-F]/.test(h)) throw new Error("bad hex");
  return Uint8Array.from({ length: h.length / 2 }, (_, i) => parseInt(h.slice(i * 2, i * 2 + 2), 16));
}
export const bytesToHex = (b: Uint8Array): `0x${string}` =>
  `0x${Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")}`;
export const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const isZero = (b: Uint8Array) => b.every((x) => x === 0);

/** The EVM address in a 32 byte field, or null if it does not hold one. */
export const evmAddress = (b: Uint8Array) => (isZero(b.slice(0, 12)) ? bytesToHex(b.slice(12)) : null);

export function stellarToRaw(address: string): { kind: 0 | 1; raw: Uint8Array } {
  if (StrKey.isValidEd25519PublicKey(address)) return { kind: 0, raw: StrKey.decodeEd25519PublicKey(address) };
  if (StrKey.isValidContract(address)) return { kind: 1, raw: StrKey.decodeContract(address) };
  throw new Error(`"${address}" is not a Stellar address. It should start with G or C and have 56 characters.`);
}

// ---------- the note that travels with a payment (docs/SPEC.md, 109 bytes, big endian) ----------

const NOTE_LEN = 109;
const NOTE_INNER = 77;

export type Note = { to: string; refundTo: string | null; maxSetup: bigint; window: number };

/** `refundTo` null means the wallet that pays. `maxSetup` has 7 decimals. `window` is seconds, 0 for the default 7 days. */
export function encodeNote(n: Note): Uint8Array {
  const { kind, raw } = stellarToRaw(n.to);
  if (n.refundTo !== null && !/^0x[0-9a-fA-F]{40}$/.test(n.refundTo))
    throw new Error("The refund address must be a wallet address starting with 0x.");
  if (n.maxSetup < 0n || n.maxSetup >= 1n << 64n) throw new Error("The setup limit is out of range.");
  if (!Number.isInteger(n.window) || n.window < 0 || n.window > 0xffffffff)
    throw new Error("The claim window must be a whole number of seconds.");
  const out = new Uint8Array(NOTE_LEN);
  const v = new DataView(out.buffer);
  v.setUint32(24, 1);
  v.setUint32(28, NOTE_INNER);
  out[32] = kind;
  out.set(raw, 33);
  if (n.refundTo) out.set(hexToBytes(n.refundTo), 65 + 12);
  v.setBigUint64(97, n.maxSetup);
  v.setUint32(105, n.window);
  return out;
}

/** null when the contract itself would not accept the note. */
export function decodeNote(b: Uint8Array): Note | null {
  if (b.length !== NOTE_LEN) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (v.getUint32(24) !== 1 || v.getUint32(28) !== NOTE_INNER || b[32] > 1) return null;
  const raw = b.slice(33, 65);
  const refund = b.slice(65, 97);
  return {
    to: b[32] === 0 ? StrKey.encodeEd25519PublicKey(raw) : StrKey.encodeContract(raw),
    refundTo: isZero(refund) ? null : evmAddress(refund),
    maxSetup: v.getBigUint64(97),
    window: v.getUint32(105),
  };
}

// ---------- Circle's burn message: a 148 byte header, a 228 byte body, then our note ----------

export type BurnMessage = {
  from: number;
  to: number;
  caller: Uint8Array;
  mintRecipient: Uint8Array;
  amount: bigint; // 6 decimals, before Circle's fee
  sender: Uint8Array;
  fee: bigint;
  note: Uint8Array;
};

export function parseBurn(hex: string): BurnMessage {
  const b = hexToBytes(hex);
  if (b.length < 376) throw new Error("Too short to be a Circle burn message.");
  const v = new DataView(b.buffer);
  const u256 = (o: number) => BigInt(bytesToHex(b.slice(o, o + 32)));
  return {
    from: v.getUint32(4),
    to: v.getUint32(8),
    caller: b.slice(108, 140),
    mintRecipient: b.slice(184, 216),
    amount: u256(216),
    sender: b.slice(248, 280),
    fee: u256(312),
    note: b.slice(376),
  };
}
