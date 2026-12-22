import { describe, expect, it } from "vitest";
import { HOOK_OFFSET, evmFrom32, parseBurnMessage } from "../src/lib/message";
import { bytesToHex, encodeHook } from "../src/lib/hook";
import { makeMessage, fill } from "./helpers";
import { readIrisMessage, pickFastFee, maxFeeFor } from "../src/lib/iris";

describe("burn message", () => {
  it("has the offsets the order states", () => {
    expect(HOOK_OFFSET).toBe(148 + 228);
    const hook = encodeHook({ kind: 0, recipient: fill(5), refund: fill(0), maxCharge: 1n, window: 0 });
    const msg = makeMessage({ nonce: 9, hook });
    expect(msg.length).toBe(2 + 2 * (HOOK_OFFSET + 109));
    const m = parseBurnMessage(msg);
    expect(m.nonce).toBe("0x" + "09".repeat(32));
    expect(m.sourceDomain).toBe(6);
    expect(m.destinationDomain).toBe(27);
    expect(m.mintRecipient).toEqual(fill(0xc3));
    expect(m.destinationCaller).toEqual(fill(0xc3));
    expect(m.amount).toBe(2_000000n);
    expect(m.feeExecuted).toBe(26n);
    expect(m.maxFee).toBe(100n);
    expect(m.hook).toEqual(hook);
    expect(evmFrom32(m.messageSender)).toBe("0x" + "ee".repeat(20));
  });
  it("rejects a short message", () => {
    expect(() => parseBurnMessage("0x" + "00".repeat(300))).toThrow();
  });
  it("evmFrom32 refuses a value with a dirty high half", () => {
    expect(evmFrom32(fill(1))).toBeNull();
  });
});

describe("iris", () => {
  it("reads a complete message", () => {
    const message = makeMessage({ nonce: 3 });
    const r = readIrisMessage({
      status: "complete",
      message,
      attestation: "0xabcd",
      eventNonce: "0x" + "03".repeat(32),
    });
    expect(r).toEqual({ status: "complete", message, attestation: "0xabcd", nonce: "0x" + "03".repeat(32) });
  });
  it("takes the nonce from the message if eventNonce is missing", () => {
    const message = makeMessage({ nonce: 4 });
    const r = readIrisMessage({ status: "complete", message, attestation: "0xabcd" });
    expect(r.status === "complete" && r.nonce).toBe("0x" + "04".repeat(32));
  });
  it("treats pending and half-ready data as pending", () => {
    expect(readIrisMessage({ status: "pending_confirmations", message: "0x", attestation: "PENDING" }).status).toBe(
      "pending",
    );
    expect(readIrisMessage({ status: "complete", message: "0x1234", attestation: "PENDING" }).status).toBe("pending");
    expect(readIrisMessage(null).status).toBe("pending");
  });
  it("picks the fast fee and rounds the max fee up", () => {
    expect(
      pickFastFee([
        { finalityThreshold: 1000, minimumFee: 1.3 },
        { finalityThreshold: 2000, minimumFee: 0 },
      ]),
    ).toBe(1.3);
    expect(pickFastFee([{ finalityThreshold: 2000, minimumFee: 0 }])).toBeNull();
    expect(pickFastFee("x")).toBeNull();
    expect(maxFeeFor(2_000000n, 1.3)).toBe(261n);
  });
});
