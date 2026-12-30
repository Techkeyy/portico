import { bytesToHex, encodeNote, stellarToRaw } from "../src/codec.ts";
import { STELLAR } from "../src/networks.ts";

export const ME = stellarToRaw(STELLAR.portico).raw;
export const TO = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const SENDER = "0x" + "aa".repeat(20);
export const NONCE = "0x" + "07".repeat(32);
export const HASH = "0x" + "ab".repeat(32);

const word = (v: bigint) => {
  const b = new Uint8Array(32);
  new DataView(b.buffer).setBigUint64(24, v);
  return b;
};
export const evm32 = (a: string) => {
  const b = new Uint8Array(32);
  b.set(Uint8Array.from(a.slice(2).match(/../g)!, (x) => parseInt(x, 16)), 12);
  return b;
};

/** A Circle burn message, laid out by hand so the parser is checked against something it did not write. */
export function burn(o: Partial<{ from: number; to: number; mint: Uint8Array; caller: Uint8Array; sender: Uint8Array; amount: bigint; fee: bigint; note: Uint8Array }> = {}) {
  const note = o.note ?? encodeNote({ to: TO, refundTo: null, maxSetup: 5_000_000n, window: 600 });
  const b = new Uint8Array(376 + note.length);
  const v = new DataView(b.buffer);
  v.setUint32(4, o.from ?? 6);
  v.setUint32(8, o.to ?? 27);
  b.fill(7, 12, 44);
  b.set(o.caller ?? ME, 108);
  b.set(o.mint ?? ME, 184);
  b.set(word(o.amount ?? 1_000_000n), 216);
  b.set(o.sender ?? evm32(SENDER), 248);
  b.set(word(o.fee ?? 130n), 312);
  b.set(note, 376);
  return bytesToHex(b);
}
