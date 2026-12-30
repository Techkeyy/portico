import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeFunctionData, parseAbi } from "viem";
import { bytesToHex, decodeNote, hexToBytes } from "../src/codec.ts";
import { CHAINS, TOKEN_MESSENGER } from "../src/networks.ts";
import { HASH, ME, NONCE, SENDER, TO, burn } from "./helpers.ts";

vi.mock("../src/stellar.ts", async (real) => ({ ...(await real<object>()), readQuote: vi.fn(), readPayment: vi.fn(), sendRefund: vi.fn(), sendLanding: vi.fn() }));
const st = vi.mocked(await import("../src/stellar.ts"));
const kit = await import("../src/index.ts");

const abi = parseAbi([
  "function approve(address,uint256) returns (bool)",
  "function depositForBurnWithHook(uint256,uint32,bytes32,address,bytes32,uint256,uint32,bytes)",
]);
const NEW = { needXlm: 20_000_000n, charge: 2_527_000n, receive: 0n, canSetUp: true };
const signer = { address: TO, sign: async (x: string) => x };
const fetched = vi.fn();
const answer = (body: unknown, status = 200) => fetched.mockResolvedValue(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  vi.stubGlobal("fetch", fetched);
  st.readQuote.mockResolvedValue(NEW);
});
afterEach(() => vi.resetAllMocks());

describe("preparing payments", () => {
  const args = (data: `0x${string}`) => decodeFunctionData({ abi, data }).args as unknown as [bigint, number, string, string, string, bigint, number, `0x${string}`];

  it("approves the exact total once, then one burn for each person", async () => {
    answer([{ finalityThreshold: 1000, minimumFee: 1 }]);
    const p = await kit.preparePayments("base", [
      { to: TO, amount: "25" },
      { to: TO, amount: "12.50", claimWithin: 600, refundTo: SENDER, maxSetupCost: "0.3" },
    ]);
    expect(p).toMatchObject({ chainId: 84532, total: "37.50" });
    expect(p.approve.to).toBe(CHAINS.base.usdc);
    expect(decodeFunctionData({ abi, data: p.approve.data }).args).toEqual([TOKEN_MESSENGER, 37_500000n]);
    expect(p.payments.map((x) => x.call.to)).toEqual([TOKEN_MESSENGER, TOKEN_MESSENGER]);

    const [amount, domain, mint, token, caller, fee, speed, note] = args(p.payments[0].call.data);
    expect([amount, domain, token.toLowerCase(), fee, speed]).toEqual([25_000000n, 27, CHAINS.base.usdc.toLowerCase(), 2501n, 1000]);
    expect([mint, caller]).toEqual([bytesToHex(ME), bytesToHex(ME)]); // only Portico may receive it
    expect(decodeNote(hexToBytes(note))).toEqual({ to: TO, refundTo: null, maxSetup: 5_054_000n, window: 604800 });
    expect(decodeNote(hexToBytes(args(p.payments[1].call.data)[7]))).toEqual({ to: TO, refundTo: SENDER, maxSetup: 3_000_000n, window: 600 });
  });
  it("falls back to Circle's standard transfer when it has no fast one", async () => {
    fetched.mockRejectedValue(new Error("down"));
    const p = await kit.preparePayments("arb", [{ to: TO, amount: "5" }]);
    expect(args(p.payments[0].call.data).slice(5, 7)).toEqual([0n, 2000]);
  });
  it("refuses a list with one bad entry, before building anything", async () => {
    answer([]);
    const ok = { to: TO, amount: "5" };
    await expect(kit.preparePayments("base", [])).rejects.toThrow(/nobody/);
    await expect(kit.preparePayments("base", [ok, { to: "GABC", amount: "5" }])).rejects.toThrow(/not a Stellar address/);
    await expect(kit.preparePayments("base", [ok, { ...ok, claimWithin: 599 }])).rejects.toThrow(/10 minutes/);
    await expect(kit.preparePayments("base", [ok, { ...ok, amount: "0.05" }])).rejects.toMatchObject({ code: "too_small" });
    await expect(kit.preparePayments("solana" as never, [ok])).rejects.toThrow(/does not take payments/);
  });
});

describe("quotes", () => {
  it("shows the cost, or says why there is none", async () => {
    expect(await kit.quote({ to: TO, amount: "5" })).toMatchObject({ setup: "needed", setupCost: "0.2527", receives: "4.7473" });
    st.readQuote.mockResolvedValue({ needXlm: 0n, charge: 0n, receive: 0n, canSetUp: false });
    expect(await kit.quote({ to: TO, amount: "5" })).toMatchObject({ setup: "not_needed", setupCost: "0.00", receives: "5.00" });
    st.readQuote.mockResolvedValue({ ...NEW, charge: 0n, canSetUp: false });
    expect((await kit.quote({ to: TO, amount: "5" })).setup).toBe("unavailable");
  });
  it("refuses an amount the setup would swallow", async () => {
    st.readQuote.mockResolvedValue({ ...NEW, canSetUp: false });
    await expect(kit.quote({ to: TO, amount: "0.2" })).rejects.toMatchObject({ code: "too_small" });
  });
});

describe("refunds", () => {
  const paid = { status: "Waiting", to: TO, amount: 1n, charge: 0n, deadline: 1000, origin: null } as const;

  it("asks Portico's server, and says when it is not finished", async () => {
    answer({ status: "refunded", stellarTx: "aa" });
    expect(await kit.refund(NONCE)).toEqual({ done: true, refundTx: "aa" });
    expect(fetched.mock.calls[0][0]).toBe("https://portico-topaz.vercel.app/api/refund");
    expect(JSON.parse(fetched.mock.calls[0][1].body)).toEqual({ id: NONCE });
    answer({ status: "attesting", stellarTx: "aa" }, 202);
    expect(await kit.refund(NONCE)).toEqual({ done: false, refundTx: "aa" });
    answer({ status: "refunded", note: "too old to look up" }, 202);
    expect(await kit.refund(NONCE)).toEqual({ done: false, refundTx: null });
  });
  it("tells a full server, an early refund and a refusal apart", async () => {
    answer({ error: "limit" }, 429);
    await expect(kit.refund(NONCE)).rejects.toMatchObject({ code: "limit" });
    answer({ error: "open", deadline: 5 }, 409);
    await expect(kit.refund(NONCE)).rejects.toMatchObject({ code: "too_early" });
    answer({ error: "delivered" }, 409);
    await expect(kit.refund(NONCE)).rejects.toMatchObject({ code: "refused" });
  });
  it("with your own signer, sends nothing before the deadline or after a claim", async () => {
    st.readPayment.mockResolvedValue({ payment: { ...paid }, now: 999 });
    await expect(kit.refund(NONCE, { signer })).rejects.toMatchObject({ code: "too_early" });
    st.readPayment.mockResolvedValue({ payment: { ...paid, status: "Delivered" }, now: 2000 });
    await expect(kit.refund(NONCE, { signer })).rejects.toMatchObject({ code: "refused" });
    expect(st.sendRefund).not.toHaveBeenCalled();
    st.readPayment.mockResolvedValue({ payment: { ...paid }, now: 1000 });
    st.sendRefund.mockResolvedValue("bb");
    expect(await kit.refund(NONCE, { signer })).toEqual({ done: false, refundTx: "bb" });
    expect(st.sendRefund).toHaveBeenCalledOnce();
  });
});

describe("landing", () => {
  const signed = { messages: [{ status: "complete", message: "0x1234", attestation: "0xab", eventNonce: NONCE }] };
  it("does not pay twice for one that has landed", async () => {
    answer(signed);
    st.readPayment.mockResolvedValue({ payment: {} as never, now: 0 });
    expect(await kit.land(HASH, "base", { signer })).toEqual({ landed: true });
    expect(st.sendLanding).not.toHaveBeenCalled();
  });
  it("losing a race to land is a success; any other failure is not", async () => {
    answer(signed);
    st.sendLanding.mockRejectedValue(new Error("nope"));
    st.readPayment.mockResolvedValueOnce({ payment: null, now: 0 }).mockResolvedValueOnce({ payment: {} as never, now: 0 });
    expect(await kit.land(HASH, "base", { signer })).toEqual({ landed: true });
    answer(signed);
    st.readPayment.mockResolvedValue({ payment: null, now: 0 });
    await expect(kit.land(HASH, "base", { signer })).rejects.toThrow("nope");
  });
});

describe("delivering", () => {
  const signed = { messages: [{ status: "complete", message: burn(), attestation: "0xab", eventNonce: NONCE }] };
  const waiting = { status: "Waiting", to: TO, amount: 1n, charge: 0n, deadline: 1000, origin: null } as const;
  /** Circle has signed; the sender's chain is not needed. The server answers landings from this list. */
  const world = (landings: [number, object][]) =>
    fetched.mockImplementation(async (u: string) => {
      if (String(u).includes("iris")) return new Response(JSON.stringify(signed));
      if (!String(u).endsWith("/api/land")) return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: null }));
      const [status, body] = landings.shift()!;
      if (status === 200) st.readPayment.mockResolvedValue({ payment: { ...waiting }, now: 0 });
      return new Response(JSON.stringify(body), { status });
    });
  beforeEach(() => st.readPayment.mockResolvedValue({ payment: null, now: 0 }));

  it("tries again when the server was busy with another payment", async () => {
    const left: [number, object][] = [[502, { error: "txBadSeq" }], [502, { error: "txBadSeq" }], [200, { status: "landed" }]];
    world(left);
    const seen: string[] = [];
    const s = await kit.deliver(HASH, "base", { everyMs: 1, onChange: (x) => seen.push(x.state) });
    expect(s.state).toBe("waiting");
    expect(seen).toEqual(["arrived", "waiting"]);
    expect(left).toHaveLength(0);
  });
  it("does not hammer a server that has reached its limit", async () => {
    const left: [number, object][] = [[429, { error: "limit" }], [200, { status: "landed" }]];
    world(left);
    await expect(kit.deliver(HASH, "base", { everyMs: 1 })).rejects.toMatchObject({ code: "limit" });
    expect(left).toHaveLength(1);
  });
});

it("a network that cannot be reached is unknown, never failed", async () => {
  fetched.mockRejectedValue(new Error("down"));
  expect((await kit.status(HASH, "base")).state).toBe("unknown");
  expect((await kit.status("0x12", "base")).state).toBe("failed");
});

it("gives a claim page to send to the recipient", () =>
  expect(kit.claimLink(HASH, "op")).toBe(`https://portico-topaz.vercel.app/pay/${HASH}?from=op`));
