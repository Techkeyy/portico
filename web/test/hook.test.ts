import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { HOOK_LEN, buildHook, bytesToHex, decodeHook, encodeHook, hexToBytes, rawToAddress, addressToRaw } from "../src/lib/hook";

const fill = (n: number) => new Uint8Array(32).fill(n);

// Written out by hand from docs/SPEC.md: 24 zero bytes, version 1, inner length 77 (0x4d), kind 0,
// recipient 32 x 0x11, refund 32 x 0x00, max_charge 10_000_000 (0x989680), window 600 (0x258).
const VECTOR =
  "0x" +
  "00".repeat(24) +
  "00000001" +
  "0000004d" +
  "00" +
  "11".repeat(32) +
  "00".repeat(32) +
  "0000000000989680" +
  "00000258";

describe("hook", () => {
  it("encodes to the written-out vector", () => {
    const b = encodeHook({ kind: 0, recipient: fill(0x11), refund: fill(0), maxCharge: 10_000_000n, window: 600 });
    expect(b.length).toBe(HOOK_LEN);
    expect(bytesToHex(b)).toBe(VECTOR);
  });
  it("decodes the vector", () => {
    const h = decodeHook(hexToBytes(VECTOR))!;
    expect(h.kind).toBe(0);
    expect(h.recipient).toEqual(fill(0x11));
    expect(h.refund).toEqual(fill(0));
    expect(h.maxCharge).toBe(10_000_000n);
    expect(h.window).toBe(600);
  });
  it("encodes a contract recipient and a refund address", () => {
    const b = encodeHook({ kind: 1, recipient: fill(0xab), refund: fill(0xcd), maxCharge: 0n, window: 0 });
    expect(b[32]).toBe(1);
    expect(b.slice(33, 65)).toEqual(fill(0xab));
    expect(b.slice(65, 97)).toEqual(fill(0xcd));
    expect(decodeHook(b)!.kind).toBe(1);
  });
  it("round trips extremes", () => {
    const h = { kind: 0 as const, recipient: fill(255), refund: fill(7), maxCharge: (1n << 64n) - 1n, window: 0xffffffff };
    expect(decodeHook(encodeHook(h))).toEqual(h);
  });
  it("rejects hook data the contract would call bad", () => {
    const ok = hexToBytes(VECTOR);
    expect(decodeHook(ok.slice(0, 108))).toBeNull();
    expect(decodeHook(new Uint8Array([...ok, 0]))).toBeNull();
    const mut = (i: number, v: number) => {
      const c = ok.slice();
      c[i] = v;
      return decodeHook(c);
    };
    expect(mut(0, 1)).not.toBeNull(); // bytes 0..24 are ignored, like the contract
    expect(mut(27, 2)).toBeNull(); // version 2
    expect(mut(31, 76)).toBeNull(); // wrong inner length
    expect(mut(32, 2)).toBeNull(); // bad kind
    expect(decodeHook(new Uint8Array(0))).toBeNull();
  });
  it("ignores any value in bytes 0..24 and still reads the fields", () => {
    const ok = hexToBytes(VECTOR);
    ok.fill(0xff, 0, 24);
    const h = decodeHook(ok)!;
    expect(h.kind).toBe(0);
    expect(h.recipient).toEqual(fill(0x11));
    expect(h.maxCharge).toBe(10_000_000n);
    expect(h.window).toBe(600);
  });
  it("refuses to encode bad input", () => {
    expect(() => encodeHook({ kind: 0, recipient: new Uint8Array(31), refund: fill(0), maxCharge: 0n, window: 0 })).toThrow();
    expect(() => encodeHook({ kind: 0, recipient: fill(0), refund: fill(0), maxCharge: -1n, window: 0 })).toThrow();
    expect(() => encodeHook({ kind: 0, recipient: fill(0), refund: fill(0), maxCharge: 1n << 64n, window: 0 })).toThrow();
    expect(() => encodeHook({ kind: 0, recipient: fill(0), refund: fill(0), maxCharge: 0n, window: -1 })).toThrow();
  });
  it("maps G and C addresses to raw bytes and back", () => {
    const g = Keypair.random().publicKey();
    const { kind, raw } = addressToRaw(g);
    expect(kind).toBe(0);
    expect(rawToAddress(kind, raw)).toBe(g);
    const c = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
    const r = addressToRaw(c);
    expect(r.kind).toBe(1);
    expect(rawToAddress(1, r.raw)).toBe(c);
    expect(() => addressToRaw("nope")).toThrow(/Stellar address/);
  });
  it("builds a hook for a sender, with and without a refund address", () => {
    const g = Keypair.random().publicKey();
    const a = decodeHook(buildHook(g, { maxCharge: 5n }))!;
    expect(a.refund.every((x) => x === 0)).toBe(true);
    const evm = "0xCaFa83C63ff672F6Aef3efD89EcFE8EDf50C2c9E";
    const b = decodeHook(buildHook(g, { maxCharge: 5n, window: 600, refundEvm: evm }))!;
    expect(bytesToHex(b.refund.slice(12)).toLowerCase()).toBe(evm.toLowerCase());
    expect(b.refund.slice(0, 12).every((x) => x === 0)).toBe(true);
    expect(() => buildHook(g, { maxCharge: 0n, refundEvm: "0x12" })).toThrow();
  });
});
