import { describe, expect, it } from "vitest";
import { BASE, PORTICO } from "../src/lib/config";
import { addressToRaw, encodeHook } from "../src/lib/hook";
import { derive, track, type Facts } from "../src/lib/track";
import { PROOFS, recordedRefund } from "../src/proof";
import { wordsFor } from "../src/ui/describe";
import type { Payment } from "../src/lib/stellar";
import type { IrisResult } from "../src/lib/iris";
import { makeMessage } from "./helpers";

const ME = addressToRaw(PORTICO).raw;
const G = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const hook = encodeHook({
  kind: 0,
  recipient: addressToRaw(G).raw,
  refund: new Uint8Array(32),
  maxCharge: 5_0000000n,
  window: 0,
});
const goodMsg = makeMessage({ mintRecipient: ME, destCaller: ME, hook, nonce: 7, amount: 2_000000n, fee: 260n });
const hash = "0x" + "11".repeat(32);
const NOW = 1_000_000;
const nonce = "0x" + "07".repeat(32);

const complete: IrisResult = { status: "complete", message: goodMsg, attestation: "0xaa", nonce };
const pending: IrisResult = { status: "pending" };
const none: IrisResult = { status: "none" };
const okBase = { kind: "ok" as const, message: goodMsg, blockTime: NOW - 100 };

const pay = (over: Partial<Payment> = {}): Payment => ({
  to: G,
  amount: 1_9000000n,
  charge: 500000n,
  maxCharge: 5_0000000n,
  origin: { kind: "cctp", domain: 6, refundTo: "0x" + "00".repeat(12) + "ee".repeat(20) },
  deadline: NOW + 5000,
  status: "Waiting",
  ...over,
});
const f = (o: Partial<Facts>): Facts => ({ hash, now: NOW, base: okBase, iris: complete, payment: null, ...o });

describe("derive", () => {
  it("sending: nothing seen anywhere", () => {
    expect(derive(f({ base: { kind: "missing" }, iris: none })).state).toBe("sending");
  });
  it("circle: burned, not yet attested (pending or unknown to Iris)", () => {
    expect(derive(f({ iris: pending })).state).toBe("circle");
    expect(derive(f({ iris: none })).state).toBe("circle");
  });
  it("landing: attested, contract has no record", () => {
    const t = derive(f({}));
    expect(t.state).toBe("landing");
    expect(t.id).toBe(nonce);
    expect(t.recipient).toBe(G);
    expect(t.sent).toBe(20_000000n);
    expect(t.receives).toBe(19_997400n); // 2 USDC minus the 0.00026 fee, 7 decimals
    expect(t.refundTo).toBe("0x" + "ee".repeat(20));
  });
  it("failed: a Base transaction that is not a Circle burn never sits at circle", () => {
    expect(derive(f({ base: { ...okBase, message: null }, iris: none })).state).toBe("failed");
    expect(derive(f({ base: { ...okBase, message: null }, iris: pending })).state).toBe("circle");
  });
  it("waiting: payment stored, window open", () => {
    const t = derive(f({ payment: pay() }));
    expect(t.state).toBe("waiting");
    expect(t.receives).toBe(1_9000000n);
    expect(t.charge).toBe(500000n);
    expect(t.deadline).toBe(NOW + 5000);
  });
  it("refundable: window over, or bad hook data with no recipient, nobody has sent it back", () => {
    expect(derive(f({ payment: pay({ deadline: NOW }) })).state).toBe("refundable");
    expect(derive(f({ payment: pay({ to: null }) })).state).toBe("refundable");
  });
  it("delivered comes from the contract", () => {
    expect(derive(f({ payment: pay({ status: "Delivered" }) })).state).toBe("delivered");
  });
  it("refunding until Base confirms the mint, never refunded on a guess", () => {
    const refunded = pay({ status: "Refunded" });
    expect(derive(f({ payment: refunded })).state).toBe("refunding"); // Base not read
    expect(derive(f({ payment: refunded, refund: { stellarTx: "ab", minted: "unknown" } })).state).toBe("refunding");
    expect(derive(f({ payment: refunded, refund: { stellarTx: "ab", minted: "no" } })).state).toBe("refunding");
    const t = derive(f({ payment: refunded, refund: { stellarTx: "ab", minted: "yes" } }));
    expect(t.state).toBe("refunded");
    expect(t.refundTx).toBe("ab");
  });
  it("an old refund it cannot look up is not described as still on its way", () => {
    const t = derive(f({ payment: pay({ status: "Refunded" }) }));
    expect(wordsFor(t, t.deadline! + 60).head).toBe("Going back to the sender");
    expect(wordsFor(t, t.deadline! + 8 * 86400).head).toBe("Sent back to the sender");
    expect(wordsFor({ ...t, refundTx: "ab" }, t.deadline! + 8 * 86400).head).toBe("Going back to the sender");
  });
  it("remembers the refunds this project links to", () => {
    const linked = PROOFS.filter((p) => p.refundTx);
    expect(linked.length).toBeGreaterThan(1);
    for (const p of linked) expect(recordedRefund(p.burnTx!.toUpperCase().replace("0X", "0x"))).toBe(p.refundTx);
    expect(recordedRefund("0x" + "00".repeat(32))).toBeNull();
  });
  it("a refund to a Stellar sender needs no Base mint", () => {
    expect(derive(f({ payment: pay({ status: "Refunded", origin: { kind: "stellar", from: G } }) })).state).toBe(
      "refunded",
    );
  });
  it("failed: Base transaction reverted", () => {
    const t = derive(f({ source: BASE, base: { kind: "reverted" }, iris: none }));
    expect(t.state).toBe("failed");
    expect(t.reason).toMatch(/on Base Sepolia failed/);
  });
  it("failed: a burn that is not for Portico", () => {
    const other = makeMessage({ hook, nonce: 7 }); // default mint recipient differs
    const t = derive(f({ base: { kind: "ok", message: other, blockTime: 1 }, iris: pending }));
    expect(t.state).toBe("failed");
    expect(t.reason).toMatch(/not a payment to Portico/);
  });
  it("bad hook data is flagged and has no recipient", () => {
    const bad = makeMessage({ mintRecipient: ME, destCaller: ME, hook: new Uint8Array(10), nonce: 7 });
    const t = derive(f({ base: { kind: "ok", message: bad, blockTime: 1 }, iris: { ...complete, message: bad } }));
    expect(t.badHook).toBe(true);
    expect(t.recipient).toBeNull();
    expect(t.state).toBe("landing");
  });
  it("out of order: the contract wins over a lagging Iris or Base", () => {
    expect(derive(f({ iris: pending, payment: pay({ status: "Delivered" }) })).state).toBe("delivered");
    expect(derive(f({ base: { kind: "missing" }, iris: none, payment: pay() })).state).toBe("waiting");
  });
  it("out of order: Iris is ahead of the Base RPC", () => {
    const t = derive(f({ base: { kind: "missing" } }));
    expect(t.state).toBe("landing");
    expect(t.recipient).toBe(G);
  });
  it("a payment record beats a revert flag", () => {
    expect(derive(f({ base: { kind: "reverted" }, payment: pay() })).state).toBe("waiting");
  });
  it("amount from a contract record replaces the estimate", () => {
    expect(derive(f({ payment: pay({ amount: 123n }) })).receives).toBe(123n);
  });
});

describe("track", () => {
  it("rejects a non hash without touching the network", async () => {
    const t = await track("nope");
    expect(t.state).toBe("failed");
  });
  it("a network error is unknown and keeps the last good data", async () => {
    const prev = derive(f({ payment: pay() }));
    const realFetch = globalThis.fetch;
    globalThis.fetch = (() => Promise.reject(new Error("offline"))) as typeof fetch;
    try {
      const t = await track(hash, prev);
      expect(t.state).toBe("unknown");
      expect(t.recipient).toBe(G);
      expect(t.receives).toBe(1_9000000n);
      expect(t.reason).toMatch(/last known/);
    } finally {
      globalThis.fetch = realFetch;
    }
  }, 30000);
});
