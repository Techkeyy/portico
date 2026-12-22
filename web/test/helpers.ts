import { bytesToHex } from "../src/lib/hook";
export const fill = (n: number) => new Uint8Array(32).fill(n);
export function u256(n: bigint) {
  const b = new Uint8Array(32);
  for (let i = 31; i >= 0; i--, n >>= 8n) b[i] = Number(n & 255n);
  return b;
}

/** A CCTP v2 burn message laid out as Circle documents it. */
export function makeMessage(o: {
  src?: number;
  dst?: number;
  nonce?: number;
  mintRecipient?: Uint8Array;
  destCaller?: Uint8Array;
  amount?: bigint;
  fee?: bigint;
  sender?: Uint8Array;
  hook?: Uint8Array;
}): string {
  const parts: Uint8Array[] = [];
  const u32 = (n: number) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
  parts.push(u32(1), u32(o.src ?? 6), u32(o.dst ?? 27)); // version, source domain Base, destination Stellar
  parts.push(fill(o.nonce ?? 0)); // 12..44 nonce
  parts.push(fill(0xa1)); // sender (source TokenMessenger)
  parts.push(fill(0xb2)); // recipient (destination TokenMessenger)
  parts.push(o.destCaller ?? fill(0xc3)); // destination caller
  parts.push(u32(1000), u32(1000)); // min finality, executed
  // body
  parts.push(
    u32(1),
    fill(0xd4),
    o.mintRecipient ?? fill(0xc3),
    u256(o.amount ?? 2_000000n),
    o.sender ?? new Uint8Array([...new Uint8Array(12), ...new Uint8Array(20).fill(0xee)]),
    u256(100n),
    u256(o.fee ?? 26n),
    u256(0n),
  );
  parts.push(o.hook ?? new Uint8Array(0));
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return bytesToHex(out);
}
