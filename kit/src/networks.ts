// Every address the kit uses. Testnet only: the contract has not been audited, so there is no mainnet entry.

export const STELLAR = {
  passphrase: "Test SDF Network ; September 2015",
  rpc: "https://soroban-testnet.stellar.org",
  explorer: "https://stellar.expert/explorer/testnet",
  domain: 27,
  portico: "CA6LVXJJLABIKXR3LA6QO22ZB4NMGRGCIUIOXCIXI722WIH6KX2ESXVE",
} as const;

/** Circle's attestation service. */
export const IRIS = "https://iris-api-sandbox.circle.com";

/** Portico's own site. It submits landings and refunds for you, within limits, and shows a page for each payment. */
export const HOSTED = "https://portico-topaz.vercel.app";

export type ChainKey = "base" | "eth" | "arb" | "op";
export type Chain = {
  key: ChainKey;
  name: string;
  chainId: number;
  /** Circle's number for this chain. */
  domain: number;
  rpcs: readonly string[];
  usdc: `0x${string}`;
  explorer: string;
};

export const CHAINS: Record<ChainKey, Chain> = {
  base: {
    key: "base",
    name: "Base Sepolia",
    chainId: 84532,
    domain: 6,
    rpcs: ["https://sepolia.base.org", "https://base-sepolia-rpc.publicnode.com"],
    usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    explorer: "https://sepolia.basescan.org",
  },
  eth: {
    key: "eth",
    name: "Ethereum Sepolia",
    chainId: 11155111,
    domain: 0,
    rpcs: ["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.gateway.tenderly.co"],
    usdc: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
    explorer: "https://sepolia.etherscan.io",
  },
  arb: {
    key: "arb",
    name: "Arbitrum Sepolia",
    chainId: 421614,
    domain: 3,
    rpcs: ["https://arbitrum-sepolia-rpc.publicnode.com", "https://sepolia-rollup.arbitrum.io/rpc"],
    usdc: "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d",
    explorer: "https://sepolia.arbiscan.io",
  },
  op: {
    key: "op",
    name: "OP Sepolia",
    chainId: 11155420,
    domain: 2,
    rpcs: ["https://optimism-sepolia-rpc.publicnode.com", "https://sepolia.optimism.io"],
    usdc: "0x5fd84259d66Cd46123540766Be93DFE6D43130D7",
    explorer: "https://sepolia-optimism.etherscan.io",
  },
};

/** Circle's testnet CCTP v2 contracts have one address on every EVM testnet. */
export const TOKEN_MESSENGER = "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA" as const;
export const MESSAGE_TRANSMITTER = "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275" as const;
