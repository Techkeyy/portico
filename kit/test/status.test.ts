import { describe, expect, it } from "vitest";
import { derive, type Facts } from "../src/status.ts";
import { CHAINS } from "../src/networks.ts";
import type { RawPayment } from "../src/stellar.ts";
import { isRefundOf } from "../src/index.ts";
import { HASH, ME, NONCE, SENDER, TO, burn, evm32 } from "./helpers.ts";

const complete = { status: "complete", message: burn(), attestation: "0xaa", nonce: NONCE } as const;
const paid: RawPayment = {
  status: "Waiting",
  to: TO,
  amount: 7_377_490n,
  charge: 2_621_210n,
  deadline: 1000,
  origin: { domain: 6, refundTo: evm32(SENDER) },
};
const at = (f: Partial<Facts>) =>
  derive({ hash: HASH, chain: CHAINS.base, receipt: { kind: "ok", message: burn() }, circle: complete, payment: paid, now: 0, ...f });

describe("where a payment stands", () => {
  it("before it lands", () => {
    const none = { payment: null, circle: { status: "none" } } as const;
    expect(at({ ...none, receipt: { kind: "missing" } }).state).toBe("sending");
    expect(at(none).state).toBe("attesting");
    const s = at({ payment: null });
    expect(s).toMatchObject({ state: "arrived", id: NONCE, to: TO, sent: "1.00", refundTo: SENDER, canClaim: false, canRefund: false });
  });
  it("waiting, up to the last second of the window", () => {
    expect(at({ now: 999 })).toMatchObject({ state: "waiting", canClaim: true, canRefund: false, amount: "0.737749", setupCost: "0.262121" });
    expect(at({ now: 999 }).refundableAt).toEqual(new Date(1000 * 1000));
  });
  it("refundable from the deadline, and still claimable until somebody acts", () => {
    expect(at({ now: 1000 })).toMatchObject({ state: "refundable", canClaim: true, canRefund: true });
  });
  it("a payment nobody can claim can go back at once", () => {
    expect(at({ payment: { ...paid, to: null } })).toMatchObject({ state: "refundable", canClaim: false, canRefund: true });
  });
  it("is refunded only once the sender's chain has the money", () => {
    const back = { payment: { ...paid, status: "Refunded" } as RawPayment, now: 2000 };
    expect(at(back)).toMatchObject({ state: "refunding", canClaim: false, canRefund: false });
    expect(at(back).reason).toMatch(/Pass refundTx/);
    expect(at({ ...back, trail: { landed: null, delivered: null, refunded: "aa" } }).reason).toBeNull();
    expect(at({ ...back, home: true }).state).toBe("refunded");
  });
  it("claimed is final, whatever the clock says", () => {
    expect(at({ payment: { ...paid, status: "Delivered" }, now: 9999 })).toMatchObject({ state: "claimed", canClaim: false, canRefund: false });
  });
  it("refuses somebody else's transaction", () => {
    const other = { payment: null, circle: { status: "none" } } as const;
    expect(at({ ...other, receipt: { kind: "reverted" } }).reason).toMatch(/No money moved/);
    expect(at({ ...other, receipt: { kind: "ok", message: null } }).state).toBe("failed");
    expect(at({ ...other, receipt: { kind: "ok", message: burn({ mint: evm32(SENDER) }) } }).state).toBe("failed");
    expect(at({ ...other, receipt: { kind: "ok", message: burn({ caller: new Uint8Array(32) }) } }).state).toBe("failed");
  });
});

describe("recognising a refund", () => {
  const good = { from: 27, to: 6, sender: ME, mint: evm32(SENDER), amount: 737_749n };
  it("takes Portico's own", () => expect(isRefundOf(burn(good), paid)).toBe(true));
  it("takes nothing else", () => {
    for (const o of [{ from: 6 }, { to: 3 }, { sender: evm32(SENDER) }, { mint: ME }, { amount: 737_748n }])
      expect(isRefundOf(burn({ ...good, ...o }), paid), Object.keys(o)[0]).toBe(false);
  });
});
