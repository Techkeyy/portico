// Parse a Circle CCTP v2 message carrying a burn. Nonce at 12..44, body at 148, hook at 148 + 228.
import { bytesToHex, hexToBytes } from "./hook.js";

export const HEADER_LEN = 148;
export const BURN_BODY_LEN = 228;
export const HOOK_OFFSET = HEADER_LEN + BURN_BODY_LEN; // 376

export type BurnMessage = {
  sourceDomain: number;
  destinationDomain: number;
  nonce: string; // 0x + 32 bytes; all zero until Circle attests
  messenger: Uint8Array; // message recipient: the destination TokenMessenger (32 raw bytes)
  destinationCaller: Uint8Array;
  burnToken: Uint8Array;
  mintRecipient: Uint8Array;
  amount: bigint; // 6 decimals, before the fee
  messageSender: Uint8Array;
  maxFee: bigint;
  feeExecuted: bigint;
  hook: Uint8Array;
};

const u32 = (v: DataView, o: number) => v.getUint32(o);
const u256 = (b: Uint8Array, o: number): bigint => BigInt(bytesToHex(b.slice(o, o + 32)));

export function parseBurnMessage(input: string | Uint8Array): BurnMessage {
  const b = typeof input === "string" ? hexToBytes(input) : input;
  if (b.length < HOOK_OFFSET) throw new Error("Message is too short to be a Circle burn.");
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return {
    sourceDomain: u32(v, 4),
    destinationDomain: u32(v, 8),
    nonce: bytesToHex(b.slice(12, 44)),
    messenger: b.slice(76, 108),
    destinationCaller: b.slice(108, 140),
    burnToken: b.slice(HEADER_LEN + 4, HEADER_LEN + 36),
    mintRecipient: b.slice(HEADER_LEN + 36, HEADER_LEN + 68),
    amount: u256(b, HEADER_LEN + 68),
    messageSender: b.slice(HEADER_LEN + 100, HEADER_LEN + 132),
    maxFee: u256(b, HEADER_LEN + 132),
    feeExecuted: u256(b, HEADER_LEN + 164),
    hook: b.slice(HOOK_OFFSET),
  };
}

export const eq = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The EVM address in the last 20 bytes of a 32 byte field, or null if the high 12 bytes are not zero. */
export function evmFrom32(b: Uint8Array): string | null {
  if (b.slice(0, 12).some((x) => x !== 0)) return null;
  return bytesToHex(b.slice(12));
}
