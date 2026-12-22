// SERVER ONLY. Calls from an EOA that holds USDC and maybe no ETH: gas is paid in USDC
// through Circle's paymaster using EIP-7702 and ERC-4337.
// Import this from api/ and scripts/ only, never from src/ pages. The key is a parameter.
import { createPublicClient, createWalletClient, encodePacked, http, maxUint256, parseAbi, type Hex } from "viem";
import { createBundlerClient, toSimple7702SmartAccount } from "viem/account-abstraction";
import { privateKeyToAccount } from "viem/accounts";
import { BASE, type Source } from "./config.js";
import { chainOf, abi, burnData, approveData, publicClient, type BurnPlan } from "./evm.js";

const GAS_CAP = 5_000000n; // the most USDC the paymaster may pull for gas

const permitAbi = parseAbi([
  "function name() view returns (string)",
  "function version() view returns (string)",
  "function nonces(address) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
]);

export function evmAddress(key: Hex): Hex {
  return privateKeyToAccount(key).address;
}

export async function usdcBalance(address: Hex, s: Source = BASE): Promise<bigint> {
  return publicClient(s).readContract({ address: s.usdc, abi, functionName: "balanceOf", args: [address] });
}

export type Call = { to: Hex; data: Hex };

/** Approve and burn, gas paid in USDC where the paymaster takes it. Returns the burn's transaction hash. */
export const burnGasless = (key: Hex, plan: BurnPlan, s: Source = BASE) =>
  sendCalls(
    key,
    [
      { to: s.usdc, data: approveData(plan.amount6, s) },
      { to: s.tokenMessenger, data: burnData(plan, s) },
    ],
    s,
  );

/** Run calls from an EOA through the USDC paymaster on chain `s`. Returns the transaction hash. */
export async function sendGasless(key: Hex, calls: Call[], s: Source = BASE): Promise<Hex> {
  const chain = chainOf(s);
  const owner = privateKeyToAccount(key);
  const client = createPublicClient({ chain, transport: http(s.rpc) });
  const account = await toSimple7702SmartAccount({ client, owner });
  const usdc = { address: s.usdc, abi: permitAbi } as const;
  const [name, version, nonce, held] = await Promise.all([
    client.readContract({ ...usdc, functionName: "name" }),
    client.readContract({ ...usdc, functionName: "version" }),
    client.readContract({ ...usdc, functionName: "nonces", args: [owner.address] }),
    client.readContract({ ...usdc, functionName: "balanceOf", args: [owner.address] }),
  ]);
  // Never permit more than the wallet holds: some versions of the paymaster refuse that.
  const cap = held < GAS_CAP ? held : GAS_CAP;
  const signature = await owner.signTypedData({
    domain: { name, version, chainId: chain.id, verifyingContract: s.usdc },
    types: {
      Permit: [
        { name: "owner", type: "address" },
        { name: "spender", type: "address" },
        { name: "value", type: "uint256" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
      ],
    },
    primaryType: "Permit",
    message: { owner: owner.address, spender: s.paymaster, value: cap, nonce, deadline: maxUint256 },
  });
  const pm = {
    paymaster: s.paymaster,
    paymasterData: encodePacked(["uint8", "address", "uint256", "bytes"], [0, s.usdc, cap, signature]),
    paymasterVerificationGasLimit: 200000n,
    paymasterPostOpGasLimit: 40000n, // 40000 is what works; the default estimate is too low
    isFinal: true,
  } as const;
  const bundler = createBundlerClient({
    account,
    client,
    transport: http(s.bundler),
    paymaster: { getPaymasterData: async () => pm, getPaymasterStubData: async () => pm },
    userOperation: {
      estimateFeesPerGas: async ({ bundlerClient }) => {
        const g = (await bundlerClient.request({ method: "pimlico_getUserOperationGasPrice" } as never)) as {
          standard: { maxFeePerGas: Hex; maxPriorityFeePerGas: Hex };
        };
        return {
          maxFeePerGas: BigInt(g.standard.maxFeePerGas),
          maxPriorityFeePerGas: BigInt(g.standard.maxPriorityFeePerGas),
        };
      },
    },
  });
  // Delegate the EOA once. If it already points at the implementation, skip the authorization.
  const code = await client.getCode({ address: owner.address });
  const delegated =
    !!code && code.toLowerCase() === ("0xef0100" + account.authorization!.address.slice(2)).toLowerCase();
  const authorization = delegated
    ? undefined
    : await owner.signAuthorization({
        chainId: chain.id,
        nonce: await client.getTransactionCount({ address: owner.address }),
        contractAddress: account.authorization!.address,
      });
  const hash = await bundler.sendUserOperation({
    authorization,
    calls,
  } as never);
  const r = await bundler.waitForUserOperationReceipt({ hash, timeout: 60_000 });
  if (!r.success) throw new Error(`The payment on ${s.name} was rejected.`);
  return r.receipt.transactionHash;
}

/** Pure: did the paymaster refuse the operation while validating it? Then nothing was submitted, and paying gas another way is safe. */
export const paymasterRefused = (e: unknown) =>
  /\bAA3\d\b/.test(String((e as { details?: string })?.details ?? (e as Error)?.message ?? e));

/** The calls as plain transactions, one after another, with gas paid in the chain's own coin. Returns the last hash. */
export async function sendNative(key: Hex, calls: Call[], s: Source = BASE): Promise<Hex> {
  const chain = chainOf(s);
  const wallet = createWalletClient({ account: privateKeyToAccount(key), chain, transport: http(s.rpc) });
  const client = publicClient(s);
  let last: Hex | undefined;
  for (const c of calls) {
    last = await wallet.sendTransaction({ to: c.to, data: c.data });
    const r = await client.waitForTransactionReceipt({ hash: last, timeout: 60_000 });
    if (r.status !== "success") throw new Error(`The transaction on ${s.name} failed.`);
  }
  if (!last) throw new Error("Nothing to send.");
  return last;
}

/**
 * Gas in USDC first. If Circle's paymaster refuses the operation outright (it does on Ethereum Sepolia,
 * without a reason), pay gas in ETH instead, when the wallet holds some. Any other failure is thrown,
 * because the operation may already be on its way and sending it twice would move the money twice.
 */
export async function sendCalls(key: Hex, calls: Call[], s: Source = BASE): Promise<Hex> {
  try {
    return await sendGasless(key, calls, s);
  } catch (e) {
    if (!paymasterRefused(e)) throw e;
    const eth = await publicClient(s).getBalance({ address: evmAddress(key) });
    if (eth === 0n) throw e;
    return sendNative(key, calls, s);
  }
}
