import { describe, expect, it, vi } from "vitest";
import { clientIp, isG, isTxHash, limiter, readJson } from "../api/_http";
import { checkMessage, tooSmall, POST as landPost } from "../api/land";
import { POST as refundPost, refundable } from "../api/refund";
import { POST as practicePost, AMOUNT6 } from "../api/practice";
import { GET as sweepGet, authorized } from "../api/sweep";
import { checkRefundMessage } from "../src/lib/refunds";
import type { Payment } from "../src/lib/stellar";
import { MIN_RELAY, PORTICO } from "../src/lib/config";
import { addressToRaw, bytesToHex } from "../src/lib/hook";
import { makeMessage } from "./helpers";

const post = (body: unknown, raw = false) =>
  new Request("http://x/api", { method: "POST", body: raw ? (body as string) : JSON.stringify(body) });
const ME = addressToRaw(PORTICO).raw;

describe("endpoint input checks", () => {
  it("land rejects missing, malformed or non-object bodies", async () => {
    for (const b of [{}, { burn: "0x12" }, { burn: 5 }, { burn: "0x" + "g".repeat(64) }])
      expect((await landPost(post(b))).status).toBe(400);
    expect((await landPost(post("[1]", true))).status).toBe(400);
    expect((await landPost(post("not json", true))).status).toBe(400);
    expect((await landPost(post("x".repeat(5000), true))).status).toBe(400);
  });
  it("refund rejects bad ids and bad refundTx", async () => {
    expect((await refundPost(post({}))).status).toBe(400);
    expect((await refundPost(post({ id: "0x12" }))).status).toBe(400);
    expect((await refundPost(post({ id: "0x" + "ab".repeat(32), refundTx: "zz" }))).status).toBe(400);
  });
  it("practice rejects anything but a G address", async () => {
    for (const b of [{}, { to: "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP" }, { to: "GABC" }, { to: 1 }])
      expect((await practicePost(post(b))).status).toBe(400);
  });
  it("practice sends exactly 1 test USDC", () => expect(AMOUNT6).toBe(1_000000n));
  it("sweep needs the cron secret", async () => {
    expect(authorized(null, "s".repeat(20))).toBe(false);
    expect(authorized("Bearer wrong", "s".repeat(20))).toBe(false);
    expect(authorized("Bearer " + "s".repeat(20), undefined)).toBe(false);
    expect(authorized("Bearer short", "short")).toBe(false); // refuses weak secrets
    expect(authorized("Bearer " + "s".repeat(20), "s".repeat(20))).toBe(true);
    const r = await sweepGet(new Request("http://x/api/sweep"));
    expect(r.status).toBe(401);
  });
  it("land checks the message names Portico as recipient and caller", () => {
    const ok = makeMessage({ mintRecipient: ME, destCaller: ME });
    expect(checkMessage(ok, PORTICO)).toBeNull();
    expect(checkMessage(makeMessage({ mintRecipient: ME }), PORTICO)).toMatch(/only caller/);
    expect(checkMessage(makeMessage({ destCaller: ME }), PORTICO)).toMatch(/does not mint/);
    expect(checkMessage("0x1234", PORTICO)).toMatch(/not a Circle burn/);
  });
  it("refund timing rules", () => {
    const p = { status: "Waiting", to: "G", deadline: 100 };
    expect(refundable(p, 99)).toBe("early");
    expect(refundable(p, 100)).toBe("yes");
    expect(refundable({ ...p, to: null }, 1)).toBe("yes");
    expect(refundable({ ...p, status: "Refunded" }, 1000)).toBe("done");
    expect(refundable({ ...p, status: "Delivered" }, 1000)).toBe("delivered");
  });
});

describe("refund message check (the relayer's gas is not for sale)", () => {
  const REFUND = new Uint8Array(32);
  REFUND.set(new Uint8Array(20).fill(0xee), 12);
  const p: Payment = {
    to: "G",
    amount: 19_000_000n,
    charge: 0n,
    maxCharge: 0n,
    origin: { kind: "cctp", domain: 6, refundTo: bytesToHex(REFUND) },
    deadline: 1,
    status: "Refunded",
  };
  const good = (o: Record<string, unknown> = {}) =>
    makeMessage({ src: 27, dst: 6, sender: ME, mintRecipient: REFUND, amount: 1_900_000n, ...o });
  it("accepts Portico's own refund of this payment", () => expect(checkRefundMessage(good(), p, PORTICO)).toBeNull());
  it("refuses a foreign sender", () =>
    expect(checkRefundMessage(good({ sender: new Uint8Array(32).fill(9) }), p, PORTICO)).toMatch(
      /not sent by Portico/,
    ));
  it("refuses a message from the wrong chain or to the wrong chain", () => {
    expect(checkRefundMessage(good({ src: 6 }), p, PORTICO)).toMatch(/start on Stellar/);
    expect(checkRefundMessage(good({ dst: 26 }), p, PORTICO)).toMatch(/sender's chain/);
  });
  it("refuses another recipient or another amount", () => {
    expect(checkRefundMessage(good({ mintRecipient: new Uint8Array(32).fill(1) }), p, PORTICO)).toMatch(
      /refund address/,
    );
    expect(checkRefundMessage(good({ amount: 1_900_001n }), p, PORTICO)).toMatch(/amount/);
  });
  it("refuses garbage and non-Base payments", () => {
    expect(checkRefundMessage("0x1234", p, PORTICO)).toMatch(/not a Circle burn/);
    expect(checkRefundMessage(good(), { ...p, origin: { kind: "stellar", from: "G" } }, PORTICO)).toMatch(
      /came from Stellar/,
    );
  });
});

describe("dust", () => {
  it("the relayer minimum is 0.1 USDC at 7 decimals", () => expect(MIN_RELAY).toBe(1_000_000n));
  it("land refuses below 0.1 USDC minted and accepts exactly 0.1", () => {
    expect(tooSmall(makeMessage({ mintRecipient: ME, destCaller: ME, amount: 100_000n, fee: 1n }))).toBe(true);
    expect(tooSmall(makeMessage({ mintRecipient: ME, destCaller: ME, amount: 100_001n, fee: 1n }))).toBe(false);
    expect(tooSmall(makeMessage({ mintRecipient: ME, destCaller: ME, amount: 5_000n }))).toBe(true);
  });
});

describe("http helpers", () => {
  it("validates shapes", () => {
    expect(isTxHash("0x" + "a".repeat(64))).toBe(true);
    expect(isTxHash("a".repeat(64))).toBe(false);
    expect(isG("G" + "A".repeat(55))).toBe(true);
    expect(isG("g" + "A".repeat(55))).toBe(false);
  });
  it("reads json bodies safely", async () => {
    expect(await readJson(post({ a: 1 }))).toEqual({ a: 1 });
    expect(await readJson(post("null", true))).toBeNull();
  });
  it("takes the first forwarded ip", () => {
    expect(clientIp(new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" } }))).toBe("1.2.3.4");
    expect(clientIp(new Request("http://x"))).toBe("unknown");
  });
  it("limits per key inside a window", () => {
    const l = limiter(2, 1000);
    expect(l("a", 0)).toBe(true);
    expect(l("a", 10)).toBe(true);
    expect(l("a", 20)).toBe(false);
    expect(l("b", 20)).toBe(true);
    expect(l("a", 1100)).toBe(true);
  });
});

describe("with the contract unset", () => {
  it("land and practice answer 503 after validating input", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_PORTICO", "");
    const land = await import("../api/land");
    const practice = await import("../api/practice");
    expect((await land.POST(post({ burn: "0x" + "11".repeat(32) }))).status).toBe(503);
    expect((await practice.POST(post({ to: "G" + "A".repeat(55) }))).status).toBeGreaterThanOrEqual(400);
    vi.unstubAllEnvs();
  });
});

describe("refunds to other chains", () => {
  it("refuses a payment from a chain Portico does not relay to", () => {
    const p: Payment = {
      to: null,
      amount: 19_000_000n,
      charge: 0n,
      maxCharge: 0n,
      origin: { kind: "cctp", domain: 5, refundTo: "0x" + "11".repeat(32) },
      deadline: 0,
      status: "Waiting",
    };
    expect(checkRefundMessage(makeMessage({ src: 27, dst: 5 }), p, PORTICO)).toMatch(/does not relay/);
  });
});
