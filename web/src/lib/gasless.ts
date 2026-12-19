// SERVER ONLY. A Base Sepolia burn from an EOA that holds USDC and no ETH: gas is paid in USDC
// through Circle's paymaster using EIP-7702 and ERC-4337 (the flow proven in burn7702.mjs).
// Import this from api/ and scripts/ only, never from src/ pages. The key is a parameter.
import { createPublicClient, encodePacked, http, maxUint256, type Hex } from "viem";
import { createBundlerClient, toSimple7702SmartAccount } from "viem/account-abstraction";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { BASE_BUNDLER, BASE_PAYMASTER, BASE_RPC, BASE_TOKEN_MESSENGER, BASE_USDC } from "./config.js";
import { abi, burnData, approveData, publicClient, type BurnPlan } from "./base.js";

const GAS_CAP = 5_000000n; // the most USDC the paymaster may pull for gas

export function evmAddress(key: Hex): Hex {
  return privateKeyToAccount(key).address;
}

export async function usdcBalance(address: Hex): Promise<bigint> {
  return publicClient().readContract({ address: BASE_USDC, abi, functionName: "balanceOf", args: [address] });
}

export type Call = { to: Hex; data: Hex };

/** Approve and burn in one user operation. Returns the Base transaction hash. */
export const burnGasless = (key: Hex, plan: BurnPlan) =>
  sendGasless(key, [
    { to: BASE_USDC, data: approveData(plan.amount6) },
    { to: BASE_TOKEN_MESSENGER, data: burnData(plan) },
  ]);

/** Run calls from an EOA through the USDC paymaster. Returns the Base transaction hash. */
export async function sendGasless(key: Hex, calls: Call[]): Promise<Hex> {
  const owner = privateKeyToAccount(key);
  const client = createPublicClient({ chain: baseSepolia, transport: http(BASE_RPC) });
  const account = await toSimple7702SmartAccount({ client, owner });
  const rd = (functionName: "name" | "version" | "nonces", args: readonly unknown[] = []) =>
    client.readContract({ address: BASE_USDC, abi: permitAbi, functionName, args } as never) as Promise<never>;
  const [name, version, nonce] = (await Promise.all([rd("name"), rd("version"), rd("nonces", [owner.address])])) as [string, string, bigint];
  const signature = await owner.signTypedData({
    domain: { name, version, chainId: baseSepolia.id, verifyingContract: BASE_USDC },
    types: { Permit: [{ name: "owner", type: "address" }, { name: "spender", type: "address" }, { name: "value", type: "uint256" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }] },
    primaryType: "Permit",
    message: { owner: owner.address, spender: BASE_PAYMASTER, value: GAS_CAP, nonce, deadline: maxUint256 },
  });
  const pm = {
    paymaster: BASE_PAYMASTER,
    paymasterData: encodePacked(["uint8", "address", "uint256", "bytes"], [0, BASE_USDC, GAS_CAP, signature]),
    paymasterVerificationGasLimit: 200000n,
    paymasterPostOpGasLimit: 40000n, // 40000 is what works; the default estimate is too low
    isFinal: true,
  } as const;
  const bundler = createBundlerClient({
    account,
    client,
    transport: http(BASE_BUNDLER),
    paymaster: { getPaymasterData: async () => pm, getPaymasterStubData: async () => pm },
    userOperation: {
      estimateFeesPerGas: async ({ bundlerClient }) => {
        const g = (await bundlerClient.request({ method: "pimlico_getUserOperationGasPrice" } as never)) as { standard: { maxFeePerGas: Hex; maxPriorityFeePerGas: Hex } };
        return { maxFeePerGas: BigInt(g.standard.maxFeePerGas), maxPriorityFeePerGas: BigInt(g.standard.maxPriorityFeePerGas) };
      },
    },
  });
  // Delegate the EOA once. If it already points at the implementation, skip the authorization.
  const code = await client.getCode({ address: owner.address });
  const delegated = !!code && code.toLowerCase() === ("0xef0100" + account.authorization!.address.slice(2)).toLowerCase();
  const authorization = delegated
    ? undefined
    : await owner.signAuthorization({ chainId: baseSepolia.id, nonce: await client.getTransactionCount({ address: owner.address }), contractAddress: account.authorization!.address });
  const hash = await bundler.sendUserOperation({
    authorization,
    calls,
  } as never);
  const r = await bundler.waitForUserOperationReceipt({ hash, timeout: 60_000 });
  if (!r.success) throw new Error("The Base payment was rejected.");
  return r.receipt.transactionHash;
}

import { parseAbi } from "viem";
const permitAbi = parseAbi(["function name() view returns (string)", "function version() view returns (string)", "function nonces(address) view returns (uint256)"]);
