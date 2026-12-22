import { afterEach, describe, expect, it, vi } from "vitest";
import { BASE, SOURCES, SOURCE_WORDS, profile, sourceByDomain, sourceByKey } from "../src/lib/config";
import { fetchIrisAny } from "../src/lib/iris";
import { ranges } from "../api/sweep";
import { fromName } from "../src/ui/describe";
import { derive, emptyTrack } from "../src/lib/track";

describe("source chains", () => {
  it("testnet takes Base, Ethereum, Arbitrum and OP, each with its own key, domain and chain id", () => {
    expect(SOURCES.map((s) => [s.key, s.domain])).toEqual([
      ["base", 6],
      ["eth", 0],
      ["arb", 3],
      ["op", 2],
    ]);
    for (const f of ["key", "domain", "chainId", "usdc", "rpc", "explorer"] as const)
      expect(new Set(SOURCES.map((s) => String(s[f]))).size, f).toBe(SOURCES.length);
    for (const s of SOURCES)
      for (const a of [s.usdc, s.tokenMessenger, s.transmitter, s.paymaster]) expect(a).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(SOURCE_WORDS).toBe("Base, Ethereum, Arbitrum or OP");
  });
  it("finds a chain by key or domain, and nothing for one Portico does not take", () => {
    expect(sourceByKey("arb")?.domain).toBe(3);
    expect(sourceByDomain(0)?.key).toBe("eth");
    expect(sourceByKey("sol")).toBeUndefined();
    expect(sourceByKey(null)).toBeUndefined();
    expect(sourceByDomain(5)).toBeUndefined();
    expect(BASE.usdc).toBe(profile("testnet").baseUsdc);
  });
});

describe("daily check block ranges", () => {
  it("covers 33 days in chunks the endpoint accepts, ending at the head", () => {
    for (const s of SOURCES) {
      const head = 50_000_000n;
      const r = ranges(head, s);
      expect(r[r.length - 1][1]).toBe(head);
      expect(head - r[0][0]).toBe(BigInt(Math.ceil((33 * 86400) / s.blockSecs)));
      for (const [a, b] of r) expect(b - a + 1n <= s.logChunk).toBe(true);
      for (let i = 1; i < r.length; i++) expect(r[i][0]).toBe(r[i - 1][1] + 1n);
    }
  });
  it("starts at block 0 on a young chain", () =>
    expect(ranges(500n, { logChunk: 1000n, blockSecs: 2 })).toEqual([[0n, 500n]]));
});

describe("asking Circle about every chain", () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (byDomain: Record<number, unknown>) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: string) => {
        const d = Number(/messages\/(\d+)/.exec(u)?.[1]);
        const v = byDomain[d];
        if (v === "down") throw new Error("Failed to fetch");
        if (v === undefined) return new Response("", { status: 404 });
        return new Response(JSON.stringify({ messages: [v] }), { status: 200 });
      }),
    );
  const hash = "0x" + "ab".repeat(32);
  const msg = "0x" + "00".repeat(200);
  it("returns the chain that knows the burn, even when another chain is down", async () => {
    reply({ 6: "down", 3: { status: "complete", message: msg, attestation: "0x1234" } });
    const r = await fetchIrisAny(hash, [6, 0, 3, 2]);
    expect(r.status).toBe("complete");
    expect(r.domain).toBe(3);
  });
  it("says none when no chain knows it, and throws only when every chain is down", async () => {
    reply({});
    expect((await fetchIrisAny(hash, [6, 0])).status).toBe("none");
    reply({ 6: "down", 0: "down" });
    await expect(fetchIrisAny(hash, [6, 0])).rejects.toThrow();
  });
});

describe("naming the sender's chain", () => {
  it("uses the chain's name, or plain words when it is not known yet", () => {
    expect(fromName({ source: "arb" })).toBe("Arbitrum Sepolia");
    expect(fromName({ source: null })).toBe("the sending chain");
  });
  it("a failed burn names its chain, and links to that chain's explorer", () => {
    const t = derive({
      hash: "0x" + "12".repeat(32),
      now: 0,
      source: sourceByKey("op"),
      base: { kind: "reverted" },
      iris: { status: "none" },
      payment: null,
    });
    expect(t.state).toBe("failed");
    expect(t.reason).toMatch(/OP Sepolia failed/);
    expect(t.links.burn).toMatch(/^https:\/\/sepolia-optimism\.etherscan\.io\/tx\//);
    expect(emptyTrack("0x1").links.burn).toBeUndefined(); // no chain known yet, so no explorer link
  });
});

describe("paying gas another way", () => {
  it("only when the paymaster refused the operation while checking it, so nothing was sent", async () => {
    const { paymasterRefused } = await import("../src/lib/gasless");
    expect(paymasterRefused({ details: "UserOperation reverted with reason: AA33 reverted 0x" })).toBe(true);
    expect(paymasterRefused(new Error("AA31 paymaster deposit too low"))).toBe(true);
    expect(paymasterRefused(new Error("Timed out while waiting for User Operation"))).toBe(false);
    expect(paymasterRefused(new Error("AA21 didn't pay prefund"))).toBe(false);
    expect(paymasterRefused(undefined)).toBe(false);
  });
});

describe("proof cards", () => {
  it("link each payment to its own chain's explorer, and every hash has the right shape", async () => {
    const { PROOFS } = await import("../src/proof");
    const { proofChain } = await import("../src/lib/config");
    expect(proofChain("arb").explorer).toBe("https://sepolia.arbiscan.io");
    expect(proofChain(undefined).name).toBe("Base");
    for (const p of PROOFS) {
      for (const h of [p.burnTx, p.mintTx]) if (h) expect(h).toMatch(/^0x[0-9a-f]{64}$/);
      for (const h of [p.stellarTx, p.claimTx, p.refundTx]) if (h) expect(h).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(new Set(PROOFS.map((p) => p.chain ?? "base"))).toEqual(new Set(["base", "eth", "op", "arb"]));
  });
});

describe("network fees", () => {
  it("recognises a fee under the base fee, and says so in plain words", async () => {
    const { feeTooLow } = await import("../src/lib/evm");
    const { explainError } = await import("../src/lib/errors");
    const raw = new Error(
      "RPC 0x66eee Custom eth_sendRawTransaction: max fee per gas less than block base fee: address 0x50, maxFeePerGas: 20000000 baseFee: 20004000",
    );
    expect(feeTooLow(raw)).toBe(true);
    expect(feeTooLow(new Error("replacement transaction underpriced"))).toBe(true);
    expect(feeTooLow(new Error("User rejected the request."))).toBe(false);
    expect(explainError(raw)).toMatch(/too low, so nothing was sent/);
  });
  it("offers twice the base fee plus the tip", async () => {
    const { feesWithRoom } = await import("../src/lib/evm");
    expect(feesWithRoom(20_004_000n, 0n)).toEqual({ maxFeePerGas: "0x2627940", maxPriorityFeePerGas: "0x0" });
    expect(BigInt(feesWithRoom(20_004_000n, 1n).maxFeePerGas)).toBe(40_008_001n);
  });
});

describe("pages after a new release", () => {
  const mem = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    };
  };
  it("reloads once when a page's code is gone, and not again", async () => {
    const { freshImport } = await import("../src/App");
    const store = mem();
    let reloads = 0;
    void freshImport(
      () => Promise.reject(new Error("Failed to fetch dynamically imported module")),
      store,
      () => reloads++,
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(reloads).toBe(1);
    await expect(
      freshImport(
        () => Promise.reject(new Error("still gone")),
        store,
        () => reloads++,
      ),
    ).rejects.toThrow("still gone");
    expect(reloads).toBe(1);
    expect(await freshImport(() => Promise.resolve(7), store)).toBe(7);
    expect(store.getItem("portico:reloaded")).toBeNull();
  });
});
