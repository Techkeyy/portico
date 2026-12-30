import { describe, expect, it } from "vitest";
import * as kit from "../src/codec.ts";
import { maxFastFee, readAttestation } from "../src/circle.ts";
import * as net from "../src/networks.ts";
import { TO, SENDER, burn } from "./helpers.ts";
// The website's own code. The kit has its own copy, so these tests stop the two from drifting apart.
import { buildHook, decodeHook } from "../../web/src/lib/hook.ts";
import { parseBurnMessage } from "../../web/src/lib/message.ts";
import { maxFeeFor } from "../../web/src/lib/iris.ts";
import * as site from "../../web/src/lib/config.ts";

describe("amounts", () => {
  it("round trips", () => {
    expect(kit.toUnits("12.5", 6)).toBe(12_500000n);
    expect(kit.fromUnits(12_500000n, 6)).toBe("12.50");
    expect(kit.fromUnits(1n, 7)).toBe("0.0000001");
    expect(kit.fromUnits(0n, 7)).toBe("0.00");
  });
  it("refuses what is not an amount", () => {
    for (const bad of ["", "-1", "1e3", "1,000", ".5", "abc", "1.0000001"])
      expect(() => kit.toUnits(bad, 6), bad).toThrow();
  });
});

describe("the same bytes as the website", () => {
  it("writes the same note, for every option", () => {
    for (const refundTo of [null, SENDER])
      for (const window of [0, 600, 2_592_000])
        for (const maxSetup of [0n, 5_054_000n])
          for (const to of [TO, net.STELLAR.portico]) {
            const mine = kit.encodeNote({ to, refundTo, maxSetup, window });
            expect(mine).toEqual(buildHook(to, { maxCharge: maxSetup, window, refundEvm: refundTo }));
            expect(kit.decodeNote(mine)).toEqual({ to, refundTo, maxSetup, window });
          }
  });
  it("refuses the notes the website refuses", () => {
    const good = kit.encodeNote({ to: TO, refundTo: null, maxSetup: 1n, window: 600 });
    const broken = [good.slice(1), ...[24, 27, 31, 32].map((i) => Uint8Array.from(good, (x, n) => (n === i ? 9 : x)))];
    for (const b of broken) {
      expect(kit.decodeNote(b)).toBeNull();
      expect(decodeHook(b)).toBeNull();
    }
  });
  it("reads Circle's message the same way", () => {
    const hex = burn({ amount: 25_000000n, fee: 3250n });
    const a = kit.parseBurn(hex);
    const b = parseBurnMessage(hex);
    expect([a.from, a.to, a.amount, a.fee]).toEqual([b.sourceDomain, b.destinationDomain, b.amount, b.feeExecuted]);
    expect([a.caller, a.mintRecipient, a.sender, a.note]).toEqual([b.destinationCaller, b.mintRecipient, b.messageSender, b.hook]);
  });
  it("offers Circle the same fee", () => {
    for (const bps of [0, 1, 1.3, 14]) expect(maxFastFee(12_345_678n, bps)).toBe(maxFeeFor(12_345_678n, bps));
  });
  it("uses the same networks and contracts", () => {
    expect(net.STELLAR.passphrase).toBe(site.NETWORK_PASSPHRASE);
    expect(net.STELLAR.rpc).toBe(site.SOROBAN_RPC);
    expect(net.IRIS).toBe(site.IRIS);
    expect(Object.keys(net.CHAINS).sort()).toEqual(site.SOURCES.map((s) => s.key).sort());
    for (const s of site.SOURCES) {
      const { chainId, domain, usdc, explorer } = net.CHAINS[s.key];
      expect({ chainId, domain, usdc, explorer }).toEqual({ chainId: s.chainId, domain: s.domain, usdc: s.usdc, explorer: s.explorer });
      expect(net.TOKEN_MESSENGER).toBe(s.tokenMessenger);
      expect(net.MESSAGE_TRANSMITTER).toBe(s.transmitter);
    }
  });
});

describe("bad input", () => {
  it("says what is wrong with an address", () => {
    expect(() => kit.stellarToRaw(TO.slice(0, -1) + "A")).toThrow(/not a Stellar address/);
    expect(() => kit.encodeNote({ to: TO, refundTo: "0x12", maxSetup: 0n, window: 0 })).toThrow(/refund address/);
  });
  it("does not call an attestation complete without its signature", () => {
    expect(readAttestation({ status: "complete", message: "0x1234" }).status).toBe("pending");
    expect(readAttestation({ status: "pending_confirmations", attestation: "PENDING" }).status).toBe("pending");
  });
});
