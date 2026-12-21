// Base side: wallet discovery (EIP-6963), approve + depositForBurnWithHook, receipts.
import { createPublicClient, decodeEventLog, fallback, encodeFunctionData, http, parseAbi, toHex, type Hex } from "viem";
import { base, baseSepolia } from "viem/chains";
import {
  BASE_CHAIN_ID,
  BASE_NAME,
  BASE_MESSAGE_TRANSMITTER,
  BASE_RPC,
  BASE_RPC_LOGS,
  BASE_TOKEN_MESSENGER,
  BASE_USDC,
  DOMAIN_STELLAR,
  EXPLORER_BASE,
  IS_MAINNET,
  FAST_THRESHOLD,
  PORTICO,
  STANDARD_THRESHOLD,
  portico,
} from "./config.js";
import { fastFeeBps, maxFeeFor } from "./iris.js";
import { buildHook, bytesToHex } from "./hook.js";
import { addressToRaw } from "./hook.js";

export const abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function depositForBurnWithHook(uint256 amount,uint32 destinationDomain,bytes32 mintRecipient,address burnToken,bytes32 destinationCaller,uint256 maxFee,uint32 minFinalityThreshold,bytes hookData)",
  "event MessageSent(bytes message)",
]);

export const CHAIN = IS_MAINNET ? base : baseSepolia;

export const publicClient = () => createPublicClient({ chain: CHAIN, transport: fallback([http(BASE_RPC), http(BASE_RPC_LOGS)]) });
/** For log scans over thousands of blocks. */
export const logsClient = () => createPublicClient({ chain: CHAIN, transport: http(BASE_RPC_LOGS) });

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

export async function connectEvm(w: EvmWallet): Promise<Hex> {
  const accounts = (await w.provider.request({ method: "eth_requestAccounts" })) as string[];
  if (!accounts[0]) throw new Error("The wallet did not share an account.");
  await switchToBase(w.provider);
  return accounts[0] as Hex;
}

export async function switchToBase(p: Eip1193): Promise<void> {
  const chainId = toHex(BASE_CHAIN_ID);
  try {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (e) {
    if ((e as { code?: number }).code !== 4902) throw e;
    await p.request({
      method: "wallet_addEthereumChain",
      params: [{ chainId, chainName: BASE_NAME, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: [BASE_RPC], blockExplorerUrls: [EXPLORER_BASE] }],
    });
  }
}

export async function evmBalances(address: Hex): Promise<{ usdc: bigint; eth: bigint }> {
  const c = publicClient();
  const [usdc, eth] = await Promise.all([c.readContract({ address: BASE_USDC, abi, functionName: "balanceOf", args: [address] }), c.getBalance({ address })]);
  return { usdc, eth };
}

/** EIP-5792: true when the wallet can run a batch atomically on Base. */
export async function supportsAtomicBatch(p: Eip1193, account: Hex): Promise<boolean> {
  try {
    const caps = (await p.request({ method: "wallet_getCapabilities", params: [account, [toHex(BASE_CHAIN_ID)]] })) as Record<string, { atomic?: { status?: string } }>;
    const s = caps?.[toHex(BASE_CHAIN_ID)]?.atomic?.status;
    return s === "supported" || s === "ready";
  } catch {
    return false;
  }
}

// ---------- burn ----------

export type BurnPlan = { amount6: bigint; maxFee: bigint; threshold: number; mintRecipient: Hex; hook: Hex };

/** Everything needed for depositForBurnWithHook, from user inputs. `maxCharge` has 7 decimals. */
export async function planBurn(a: { to: string; amount6: bigint; maxCharge7: bigint; window?: number; refundEvm?: string | null }): Promise<BurnPlan> {
  if (!portico()) throw new Error("The Portico address is not set for this build.");
  if (a.amount6 <= 0n) throw new Error("Enter an amount above zero.");
  const me = bytesToHex(addressToRaw(PORTICO).raw) as Hex;
  let threshold: number = STANDARD_THRESHOLD;
  let maxFee = 0n;
  try {
    const bps = await fastFeeBps();
    if (bps !== null) {
      threshold = FAST_THRESHOLD;
      maxFee = maxFeeFor(a.amount6, bps);
    }
  } catch {
    /* fall back to the standard transfer: slower, no fee */
  }
  const hook = bytesToHex(buildHook(a.to, { maxCharge: a.maxCharge7, window: a.window, refundEvm: a.refundEvm })) as Hex;
  return { amount6: a.amount6, maxFee, threshold, mintRecipient: me, hook };
}

export const approveData = (amount: bigint) => encodeFunctionData({ abi, functionName: "approve", args: [BASE_TOKEN_MESSENGER, amount] });
export const burnData = (p: BurnPlan) =>
  encodeFunctionData({
    abi,
    functionName: "depositForBurnWithHook",
    args: [p.amount6, DOMAIN_STELLAR, p.mintRecipient, BASE_USDC, p.mintRecipient, p.maxFee, p.threshold, p.hook],
  });

/** Send approve then burn. One confirmation if the wallet batches atomically, two otherwise. Returns the burn tx hash. */
export async function sendBurn(w: EvmWallet, from: Hex, plan: BurnPlan): Promise<Hex> {
  const p = w.provider;
  const c = publicClient();
  if (await supportsAtomicBatch(p, from)) {
    const res = (await p.request({
      method: "wallet_sendCalls",
      params: [{ version: "2.0.0", from, chainId: toHex(BASE_CHAIN_ID), atomicRequired: true, calls: [{ to: BASE_USDC, data: approveData(plan.amount6) }, { to: BASE_TOKEN_MESSENGER, data: burnData(plan) }] }],
    })) as string | { id: string };
    const id = typeof res === "string" ? res : res.id;
    for (let i = 0; i < 60; i++) {
      // The payment is already with the wallet. A failed status read (say, the wallet locked) must not look like a failed payment.
      const s = ((await p.request({ method: "wallet_getCallsStatus", params: [id] }).catch(() => null)) ?? {}) as { status?: number | string; receipts?: { transactionHash: Hex; status?: string }[] };
      const rcpts = s.receipts ?? [];
      const done = s.status === 200 || s.status === "CONFIRMED";
      if (done && rcpts.length) return rcpts[rcpts.length - 1].transactionHash;
      if (typeof s.status === "number" && s.status >= 400) throw new Error("The wallet could not complete the payment.");
      await new Promise((r) => setTimeout(r, 2000));
    }
    throw new Error("Your wallet has the payment but has not confirmed it. Check its activity before you pay again.");
  }
  const ap = (await p.request({ method: "eth_sendTransaction", params: [{ from, to: BASE_USDC, data: approveData(plan.amount6) }] })) as Hex;
  await c.waitForTransactionReceipt({ hash: ap });
  const burn = (await p.request({ method: "eth_sendTransaction", params: [{ from, to: BASE_TOKEN_MESSENGER, data: burnData(plan) }] })) as Hex;
  return burn;
}

// ---------- receipts ----------

export type BaseReceipt = { kind: "missing" } | { kind: "reverted" } | { kind: "ok"; message: string | null; blockTime: number };

/** Find the CCTP message the burn emitted. Works for plain transactions and for smart account user operations. */
export function messageFromLogs(logs: readonly { address: string; data: Hex; topics: readonly Hex[] }[]): string | null {
  for (const l of logs) {
    if (l.address.toLowerCase() !== BASE_MESSAGE_TRANSMITTER.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi, data: l.data, topics: l.topics as [Hex, ...Hex[]] });
      if (ev.eventName === "MessageSent") return ev.args.message;
    } catch {
      /* not our event */
    }
  }
  return null;
}

export async function readBaseReceipt(hash: Hex): Promise<BaseReceipt> {
  const c = publicClient();
  let r;
  try {
    r = await c.getTransactionReceipt({ hash });
  } catch (e) {
    if ((e as { name?: string }).name === "TransactionReceiptNotFoundError") return { kind: "missing" };
    throw e;
  }
  if (r.status !== "success") return { kind: "reverted" };
  const block = await c.getBlock({ blockNumber: r.blockNumber });
  return { kind: "ok", message: messageFromLogs(r.logs as never), blockTime: Number(block.timestamp) };
}

export const baseTx = (hash: string) => `${EXPLORER_BASE}/tx/${hash}`;

