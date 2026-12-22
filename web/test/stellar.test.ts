import { describe, expect, it } from "vitest";
import { Asset, Networks } from "@stellar/stellar-sdk";
import { USDC_CONTRACT, checkSettings, pickNetwork, profile } from "../src/lib/config";
import {
  USDC_ISSUER,
  addressStatus,
  assertId,
  classify,
  isBadSeq,
  parsePayment,
  parseQuote,
  setupState,
} from "../src/lib/stellar";
import { CONTRACT_ERRORS, explainError } from "../src/lib/errors";
import { clockOffset, networkNow, setNetworkTime } from "../src/lib/clock";
import { messageFromLogs } from "../src/lib/evm";
import { parsePath } from "../src/router";
import { practiceKey } from "../src/lib/practice";

describe("stellar helpers", () => {
  it("the USDC issuer matches the contract id in the config", () => {
    expect(new Asset("USDC", USDC_ISSUER).contractId(Networks.TESTNET)).toBe(USDC_CONTRACT);
  });
  it("classifies addresses by Horizon account", () => {
    expect(classify("G", null)).toBe("missing");
    expect(classify("G", { balances: [{ asset_type: "native" }] })).toBe("no_usdc");
    expect(
      classify("G", {
        balances: [
          { asset_type: "native" },
          { asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: USDC_ISSUER },
        ],
      }),
    ).toBe("ready");
    expect(
      classify("G", { balances: [{ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: "GOTHER" }] }),
    ).toBe("no_usdc");
  });
  it("validates payment ids", () => {
    expect(assertId("0x" + "AB".repeat(32))).toBe("0x" + "ab".repeat(32));
    expect(() => assertId("0x12")).toThrow();
  });
  const raw = (status: unknown, origin: unknown, to: unknown = "GABC") => ({
    to,
    amount: 5n,
    charge: 1n,
    max_charge: 3n,
    origin,
    deadline: 1000n,
    status,
  });
  it("parses payments as the SDK decodes them", () => {
    const refund = new Uint8Array(32).fill(1);
    const p = parsePayment(raw(["Waiting"], ["Cctp", 6, refund]))!;
    expect(p).toMatchObject({ to: "GABC", amount: 5n, charge: 1n, maxCharge: 3n, deadline: 1000, status: "Waiting" });
    expect(p.origin).toMatchObject({ kind: "cctp", domain: 6 });
    expect(parsePayment(raw("Delivered", ["Stellar", "GSENDER"]))!.origin).toEqual({
      kind: "stellar",
      from: "GSENDER",
    });
    expect(parsePayment(raw({ tag: "Refunded" }, { tag: "Cctp", values: [6, refund] }, null))!.to).toBeNull();
    expect(parsePayment(null)).toBeNull();
    expect(() => parsePayment(raw("Weird", ["Stellar", "G"]))).toThrow();
  });
  it("parses quotes", () => {
    expect(
      parseQuote({ need_xlm: 20000000n, charge: 5n, receive: 9n, price: 1n, price_time: 7, can_set_up: true }),
    ).toEqual({ needXlm: 20000000n, charge: 5n, receive: 9n, price: 1n, priceTime: 7, canSetUp: true });
  });
  it("explains errors in plain sentences", () => {
    expect(explainError(new Error("User declined access"))).toMatch(/cancelled/);
    expect(explainError(new Error("HostError: Error(Contract, #7)"))).toMatch(/no recipient/);
    expect(explainError(new Error("Error(Contract, #8)"))).toMatch(/window is still open/);
    expect(explainError(new Error("Error(Contract, #99)"))).toMatch(/contract error 99/);
    expect(
      explainError({
        code: -32603,
        message: "KeyringController - The operation cannot be completed while the controller is locked.",
        data: {},
      }),
    ).toMatch(/wallet is locked/);
    expect(explainError({ code: 4001, message: "User rejected the request." })).toMatch(/cancelled/);
    expect(explainError(new Error("Failed to fetch"))).toMatch(/Network/);
    expect(explainError(new Error("Account not found: G..."))).toMatch(/does not exist yet/);
  });
  it("has a sentence for every contract error 1 to 12", () => {
    for (let i = 1; i <= 12; i++) expect(CONTRACT_ERRORS[i]).toMatch(/\.$/);
    expect(Object.keys(CONTRACT_ERRORS).length).toBe(12);
    for (const v of Object.values(CONTRACT_ERRORS)) expect(v).not.toMatch(/\u2014/);
  });
  it("detects a stale sequence number", () => {
    const mk = (name: string) => ({ toXDR: () => "", result: () => ({ switch: () => ({ name }) }) });
    expect(isBadSeq(mk("txBadSeq"))).toBe(true);
    expect(isBadSeq(mk("txFailed"))).toBe(false);
    expect(isBadSeq(undefined)).toBe(false);
  });
  it("finds the CCTP message in Base logs and ignores other logs", () => {
    expect(messageFromLogs([])).toBeNull();
    expect(
      messageFromLogs([{ address: "0x0000000000000000000000000000000000000001", data: "0x", topics: [] }]),
    ).toBeNull();
  });
  it("routes", () => {
    expect(parsePath("/")).toEqual({ path: "/", hash: null });
    expect(parsePath("/app/")).toEqual({ path: "/app", hash: null });
    expect(parsePath("/pay/0x" + "AB".repeat(32))).toEqual({ path: "/pay", hash: "0x" + "ab".repeat(32) });
    expect(parsePath("/pay/nope")).toEqual({ path: "/", hash: null });
  });
  it("keeps the practice key stable and survives a corrupt value", () => {
    const m = new Map<string, string>();
    const store = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    };
    const a = practiceKey(store).publicKey();
    expect(practiceKey(store).publicKey()).toBe(a);
    m.set("portico:practice-key", "garbage");
    expect(practiceKey(store).publicKey()).not.toBe(a);
  });
});

describe("network choice", () => {
  it("defaults to testnet and refuses anything it does not know", () => {
    expect(pickNetwork(undefined)).toBe("testnet");
    expect(pickNetwork("mainnet")).toBe("mainnet");
    for (const v of ["Mainnet", "public", "main", " mainnet"]) expect(() => pickNetwork(v)).toThrow(/VITE_NETWORK/);
  });
  it("refuses the testnet contract on mainnet", () => {
    const c = "CA6LVXJJLABIKXR3LA6QO22ZB4NMGRGCIUIOXCIXI722WIH6KX2ESXVE";
    expect(() => checkSettings("mainnet", c)).toThrow(/testnet contract/);
    expect(checkSettings("testnet", c)).toBe("testnet");
    expect(checkSettings("mainnet", undefined)).toBe("mainnet");
  });
  it("shares no address between the two networks, and each USDC contract belongs to its issuer", () => {
    const [t, m] = [profile("testnet"), profile("mainnet")];
    for (const k of Object.keys(t) as (keyof typeof t)[]) expect(m[k], k).not.toBe(t[k]);
    expect(new Asset("USDC", m.usdcIssuer).contractId(Networks.PUBLIC)).toBe(m.usdcContract);
    expect(m.passphrase).toBe(Networks.PUBLIC);
  });
});

describe("what a quote means", () => {
  const q = (needXlm: bigint, charge: bigint, canSetUp: boolean) => ({ needXlm, charge, canSetUp });
  it("tells a small payment from trouble on Portico's side", () => {
    expect(setupState(q(20_000_000n, 2_800_000n, true), 50_000_000n)).toBe("ok");
    expect(setupState(q(0n, 0n, false), 50_000_000n)).toBe("not_needed"); // has its XLM, only lacks the USDC line
    expect(setupState(q(20_000_000n, 2_800_000n, false), 1_000_000n)).toBe("too_small");
    expect(setupState(q(20_000_000n, 2_800_000n, false), 2_800_000n)).toBe("too_small"); // nothing would be left
    expect(setupState(q(20_000_000n, 2_800_000n, false), 50_000_000n)).toBe("unavailable"); // out of XLM
    expect(setupState(q(20_000_000n, 0n, false), 50_000_000n)).toBe("unavailable"); // no fresh price
  });
  it("catches a mistyped address before asking the network", async () => {
    const g = USDC_ISSUER;
    expect(await addressStatus(g.slice(0, -1) + (g.endsWith("A") ? "B" : "A"))).toBe("invalid");
    expect(await addressStatus(USDC_CONTRACT)).toBe("contract");
    expect(await addressStatus("hello")).toBe("invalid");
  });
});

describe("the network's clock", () => {
  it("corrects a device clock that is hours wrong and ignores a few seconds", () => {
    expect(clockOffset(20_000, 1_000)).toBe(19_000);
    expect(clockOffset(1_000, 20_000)).toBe(-19_000);
    expect(clockOffset(1_000, 1_006)).toBe(0);
    const real = Math.floor(Date.now() / 1000) + 5 * 3600;
    setNetworkTime(real);
    expect(Math.abs(networkNow() - real)).toBeLessThanOrEqual(1);
    setNetworkTime(0); // an unreadable time changes nothing
    expect(networkNow()).toBeGreaterThan(real - 5);
    setNetworkTime(Math.floor(Date.now() / 1000));
    expect(Math.abs(networkNow() - Date.now() / 1000)).toBeLessThanOrEqual(1);
  });
});
