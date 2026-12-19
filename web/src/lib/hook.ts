// The 109 byte hook data from docs/SPEC.md. Big endian, fixed length.
import { StrKey } from "@stellar/stellar-sdk";

export const HOOK_LEN = 109;
export const HOOK_VERSION = 1;
export const HOOK_INNER = 77;

export type Hook = {
  kind: 0 | 1; // 0 account (G), 1 contract (C)
  recipient: Uint8Array; // 32 raw bytes
  refund: Uint8Array; // 32 bytes, all zero = the CCTP messageSender
  maxCharge: bigint; // 7 decimals, 0 = never charge
  window: number; // seconds, 0 = default
};

const ZERO32 = new Uint8Array(32);
const MAX_U64 = (1n << 64n) - 1n;

export function encodeHook(h: Hook): Uint8Array {
  if (h.recipient.length !== 32) throw new Error("recipient must be 32 bytes");
  if (h.refund.length !== 32) throw new Error("refund must be 32 bytes");
  if (h.kind !== 0 && h.kind !== 1) throw new Error("bad kind");
  if (h.maxCharge < 0n || h.maxCharge > MAX_U64) throw new Error("maxCharge out of range");
  if (!Number.isInteger(h.window) || h.window < 0 || h.window > 0xffffffff) throw new Error("window out of range");
  const out = new Uint8Array(HOOK_LEN);
  const v = new DataView(out.buffer);
  v.setUint32(24, HOOK_VERSION);
  v.setUint32(28, HOOK_INNER);
  out[32] = h.kind;
  out.set(h.recipient, 33);
  out.set(h.refund, 65);
  v.setBigUint64(97, h.maxCharge);
  v.setUint32(105, h.window);
  return out;
}

/** Returns null when the bytes are bad hook data by the contract's own rules: length, version, inner length, kind. */
export function decodeHook(b: Uint8Array): Hook | null {
  if (b.length !== HOOK_LEN) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // Bytes 0..24 are ignored, exactly like the contract (they only opt out of Circle's own forwarding).
  if (v.getUint32(24) !== HOOK_VERSION || v.getUint32(28) !== HOOK_INNER) return null;
  const kind = b[32];
  if (kind !== 0 && kind !== 1) return null;
  return {
    kind,
    recipient: b.slice(33, 65),
    refund: b.slice(65, 97),
    maxCharge: v.getBigUint64(97),
    window: v.getUint32(105),
  };
}

/** G... or C... string to kind and raw bytes. Throws a plain sentence on anything else. */
export function addressToRaw(addr: string): { kind: 0 | 1; raw: Uint8Array } {
  if (StrKey.isValidEd25519PublicKey(addr)) return { kind: 0, raw: StrKey.decodeEd25519PublicKey(addr) };
  if (StrKey.isValidContract(addr)) return { kind: 1, raw: StrKey.decodeContract(addr) };
  throw new Error("That is not a Stellar address. It should start with G or C and be 56 characters.");
}

export function rawToAddress(kind: 0 | 1, raw: Uint8Array): string {
  const b = Buffer.from(raw);
  return kind === 0 ? StrKey.encodeEd25519PublicKey(b) : StrKey.encodeContract(b);
}

/** Hook for a sender paying `to`. `refund` is a 20 byte EVM address, or null for the burner itself. */
export function buildHook(to: string, opts: { maxCharge: bigint; window?: number; refundEvm?: string | null }): Uint8Array {
  const { kind, raw } = addressToRaw(to);
  const refund = new Uint8Array(32);
  if (opts.refundEvm) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(opts.refundEvm)) throw new Error("Refund address is not a Base address.");
    refund.set(hexToBytes(opts.refundEvm), 12);
  }
  return encodeHook({ kind, recipient: raw, refund, maxCharge: opts.maxCharge, window: opts.window ?? 0 });
}

export function isZero(b: Uint8Array): boolean {
  return b.every((x, i) => x === ZERO32[i]);
}

export function hexToBytes(hex: string): Uint8Array {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (h.length % 2 || /[^0-9a-fA-F]/.test(h)) throw new Error("bad hex");
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToHex(b: Uint8Array): string {
  return "0x" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
