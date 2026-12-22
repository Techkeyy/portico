// The sending side (Base, Ethereum, Arbitrum, Optimism): wallet discovery (EIP-6963), approve + depositForBurnWithHook, receipts.
import {
  createPublicClient,
  decodeEventLog,
  fallback,
  encodeFunctionData,
  http,
  parseAbi,
  toHex,
  type Hex,
} from "viem";
import { arbitrumSepolia, base, baseSepolia, optimismSepolia, sepolia, type Chain } from "viem/chains";
import {
  BASE,
  DOMAIN_STELLAR,
  FAST_THRESHOLD,
  SOURCES,
  PORTICO,
  STANDARD_THRESHOLD,
  portico,
  type Source,
} from "./config.js";
import { fastFeeBps, maxFeeFor } from "./iris.js";
import { addressToRaw, buildHook, bytesToHex } from "./hook.js";

export const abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function depositForBurnWithHook(uint256 amount,uint32 destinationDomain,bytes32 mintRecipient,address burnToken,bytes32 destinationCaller,uint256 maxFee,uint32 minFinalityThreshold,bytes hookData)",
  "event MessageSent(bytes message)",
]);

const CHAINS: Chain[] = [base, baseSepolia, sepolia, arbitrumSepolia, optimismSepolia];
/** The viem chain of a source. */
export const chainOf = (s: Source): Chain => {
  const c = CHAINS.find((x) => x.id === s.chainId);
  if (!c) throw new Error(`No chain definition for ${s.name}.`);
  return c;
};

export const publicClient = (s: Source = BASE) =>
  createPublicClient({ chain: chainOf(s), transport: fallback([http(s.rpc), http(s.rpcLogs)]) });
/** For log scans over thousands of blocks. */
export const logsClient = (s: Source = BASE) => createPublicClient({ chain: chainOf(s), transport: http(s.rpcLogs) });

// ---------- wallets ----------

export type Eip1193 = { request(a: { method: string; params?: unknown }): Promise<unknown> };
export type EvmWallet = { uuid: string; name: string; icon: string; rdns: string; provider: Eip1193 };

/** EIP-6963 discovery. Resolves after `ms` with every wallet that announced itself. */
export function discoverWallets(ms = 300): Promise<EvmWallet[]> {
  return new Promise((resolve) => {
    const found = new Map<string, EvmWallet>();
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ info: Omit<EvmWallet, "provider">; provider: Eip1193 }>).detail;
      if (d?.info?.uuid) found.set(d.info.uuid, { ...d.info, provider: d.provider });
    };
    window.addEventListener("eip6963:announceProvider", on);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    setTimeout(() => {
      window.removeEventListener("eip6963:announceProvider", on);
      resolve([...found.values()]);
    }, ms);
  });
}

export async function connectEvm(w: EvmWallet, s: Source = BASE): Promise<Hex> {
  const accounts = (await w.provider.request({ method: "eth_requestAccounts" })) as string[];
  if (!accounts[0]) throw new Error("The wallet did not share an account.");
  await switchTo(w.provider, s);
  return accounts[0] as Hex;
}

export async function switchTo(p: Eip1193, s: Source = BASE): Promise<void> {
  const chainId = toHex(s.chainId);
  try {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (e) {
    if ((e as { code?: number }).code !== 4902) throw e;
    await p.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId,
          chainName: s.name,
          nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
          rpcUrls: [s.rpc],
          blockExplorerUrls: [s.explorer],
        },
      ],
    });
  }
}

export async function evmBalances(address: Hex, s: Source = BASE): Promise<{ usdc: bigint; eth: bigint }> {
  const c = publicClient(s);
  const [usdc, eth] = await Promise.all([
    c.readContract({ address: s.usdc, abi, functionName: "balanceOf", args: [address] }),
    c.getBalance({ address }),
  ]);
  return { usdc, eth };
}

/** EIP-5792: true when the wallet can run a batch atomically on this chain. */
export async function supportsAtomicBatch(p: Eip1193, account: Hex, s: Source = BASE): Promise<boolean> {
  try {
    const caps = (await p.request({
      method: "wallet_getCapabilities",
      params: [account, [toHex(s.chainId)]],
    })) as Record<string, { atomic?: { status?: string } }>;
    const st = caps?.[toHex(s.chainId)]?.atomic?.status;
    return st === "supported" || st === "ready";
  } catch {
    return false;
  }
}

// ---------- burn ----------

export type BurnPlan = { amount6: bigint; maxFee: bigint; threshold: number; mintRecipient: Hex; hook: Hex };

/** Everything needed for depositForBurnWithHook, from user inputs. `maxCharge` has 7 decimals. */
export async function planBurn(
  a: { to: string; amount6: bigint; maxCharge7: bigint; window?: number; refundEvm?: string | null },
  s: Source = BASE,
): Promise<BurnPlan> {
  if (!portico()) throw new Error("The Portico address is not set for this build.");
  if (a.amount6 <= 0n) throw new Error("Enter an amount above zero.");
  const me = bytesToHex(addressToRaw(PORTICO).raw) as Hex;
  let threshold: number = STANDARD_THRESHOLD;
  let maxFee = 0n;
  try {
    const bps = await fastFeeBps(undefined, s.domain);
    if (bps !== null) {
      threshold = FAST_THRESHOLD;
      maxFee = maxFeeFor(a.amount6, bps);
    }
  } catch {
    /* fall back to the standard transfer: slower, no fee */
  }
  const hook = bytesToHex(
    buildHook(a.to, { maxCharge: a.maxCharge7, window: a.window, refundEvm: a.refundEvm }),
  ) as Hex;
  return { amount6: a.amount6, maxFee, threshold, mintRecipient: me, hook };
}

export const approveData = (amount: bigint, s: Source = BASE) =>
  encodeFunctionData({ abi, functionName: "approve", args: [s.tokenMessenger, amount] });
export const burnData = (p: BurnPlan, s: Source = BASE) =>
  encodeFunctionData({
    abi,
    functionName: "depositForBurnWithHook",
    args: [p.amount6, DOMAIN_STELLAR, p.mintRecipient, s.usdc, p.mintRecipient, p.maxFee, p.threshold, p.hook],
  });

/** Pure: did the network turn the transaction down because the fee offered was under the going rate? */
export const feeTooLow = (e: unknown) =>
  /base fee|fee per gas less|underpriced|fee cap less|feecap/i.test(String((e as Error)?.message ?? e));

/**
 * Pure: fees with room for the base fee to rise. Some wallets offer exactly today's base fee,
 * which fails on chains sitting at their floor (Arbitrum) the moment the fee ticks up.
 */
export function feesWithRoom(baseFee: bigint, tip: bigint): { maxFeePerGas: Hex; maxPriorityFeePerGas: Hex } {
  return { maxFeePerGas: toHex(baseFee * 2n + tip), maxPriorityFeePerGas: toHex(tip) };
}

async function fees(s: Source) {
  const c = publicClient(s);
  const [block, tip] = await Promise.all([c.getBlock(), c.estimateMaxPriorityFeePerGas().catch(() => 0n)]);
  return feesWithRoom(block.baseFeePerGas ?? 0n, tip);
}

/** Send approve then burn. One confirmation if the wallet batches atomically, two otherwise. Returns the burn tx hash. */
export async function sendBurn(w: EvmWallet, from: Hex, plan: BurnPlan, s: Source = BASE): Promise<Hex> {
  const p = w.provider;
  const c = publicClient(s);
  await switchTo(p, s); // the wallet may have moved to another chain since connecting
  if (await supportsAtomicBatch(p, from, s)) {
    // A batch cannot carry our fees. If the network refuses the wallet's own fee, nothing was sent,
    // so the two-step route with fees we set is safe to take.
    const res = (await p
      .request({
        method: "wallet_sendCalls",
        params: [
          {
            version: "2.0.0",
            from,
            chainId: toHex(s.chainId),
            atomicRequired: true,
            calls: [
              { to: s.usdc, data: approveData(plan.amount6, s) },
              { to: s.tokenMessenger, data: burnData(plan, s) },
            ],
          },
        ],
      })
      .catch((e: unknown) => {
        if (feeTooLow(e)) return null;
        throw e;
      })) as string | { id: string } | null;
    if (res !== null) return waitForBatch(p, res);
  }
  const ap = (await p.request({
    method: "eth_sendTransaction",
    params: [{ from, to: s.usdc, data: approveData(plan.amount6, s), ...(await fees(s)) }],
  })) as Hex;
  await c.waitForTransactionReceipt({ hash: ap });
  const burn = (await p.request({
    method: "eth_sendTransaction",
    params: [{ from, to: s.tokenMessenger, data: burnData(plan, s), ...(await fees(s)) }],
  })) as Hex;
  return burn;
}

async function waitForBatch(p: Eip1193, res: string | { id: string }): Promise<Hex> {
  const id = typeof res === "string" ? res : res.id;
  for (let i = 0; i < 60; i++) {
    // The payment is already with the wallet. A failed status read (say, the wallet locked) must not look like a failed payment.
    const s = ((await p.request({ method: "wallet_getCallsStatus", params: [id] }).catch(() => null)) ?? {}) as {
      status?: number | string;
      receipts?: { transactionHash: Hex; status?: string }[];
    };
    const rcpts = s.receipts ?? [];
    const done = s.status === 200 || s.status === "CONFIRMED";
    if (done && rcpts.length) return rcpts[rcpts.length - 1].transactionHash;
    if (typeof s.status === "number" && s.status >= 400) throw new Error("The wallet could not complete the payment.");
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("Your wallet has the payment but has not confirmed it. Check its activity before you pay again.");
}

// ---------- receipts ----------

export type BurnReceipt =
  { kind: "missing" } | { kind: "reverted" } | { kind: "ok"; message: string | null; blockTime: number };

/** Find the CCTP message the burn emitted. Works for plain transactions and for smart account user operations. */
export function messageFromLogs(
  logs: readonly { address: string; data: Hex; topics: readonly Hex[] }[],
  s: Source = BASE,
): string | null {
  for (const l of logs) {
    if (l.address.toLowerCase() !== s.transmitter.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi, data: l.data, topics: l.topics as [Hex, ...Hex[]] });
      if (ev.eventName === "MessageSent") return ev.args.message;
    } catch {
      /* not our event */
    }
  }
  return null;
}

export async function readReceipt(hash: Hex, s: Source = BASE): Promise<BurnReceipt> {
  const c = publicClient(s);
  let r;
  try {
    r = await c.getTransactionReceipt({ hash });
  } catch (e) {
    if ((e as { name?: string }).name === "TransactionReceiptNotFoundError") return { kind: "missing" };
    throw e;
  }
  if (r.status !== "success") return { kind: "reverted" };
  const block = await c.getBlock({ blockNumber: r.blockNumber });
  return { kind: "ok", message: messageFromLogs(r.logs as never, s), blockTime: Number(block.timestamp) };
}

export const txLink = (hash: string, s: Source = BASE) => `${s.explorer}/tx/${hash}`;

/**
 * Which source chain holds this transaction. Asks every chain at once; a chain that cannot be reached counts as no.
 * Returns undefined while no chain knows it yet (still in a wallet or mempool).
 */
export async function findSource(hash: Hex): Promise<Source | undefined> {
  const found = await Promise.all(
    SOURCES.map((s) =>
      publicClient(s)
        .getTransactionReceipt({ hash })
        .then(
          () => s,
          () => undefined,
        ),
    ),
  );
  return found.find((s) => s !== undefined);
}
