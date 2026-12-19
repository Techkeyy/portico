// Everything network specific lives here. A mainnet build changes this file only.

export const NETWORK = "testnet" as const;
export const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";

export const SOROBAN_RPC = "https://soroban-testnet.stellar.org";
export const HORIZON = "https://horizon-testnet.stellar.org";
export const IRIS = "https://iris-api-sandbox.circle.com";
export const EXPLORER_STELLAR = "https://stellar.expert/explorer/testnet";
export const EXPLORER_BASE = "https://sepolia.basescan.org";

/** Stellar side (Circle testnet, checked live 2026-12-18). */
export const TRANSMITTER = "CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY";
export const MESSENGER = "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP";
export const USDC_CONTRACT = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const REFLECTOR = "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";

/** Set VITE_PORTICO after deploy. Until then every contract call refuses to run. */
export const PORTICO_PLACEHOLDER = "UNSET";
export const PORTICO: string =
  (typeof import.meta !== "undefined" && (import.meta as { env?: Record<string, string> }).env?.VITE_PORTICO) ||
  (typeof process !== "undefined" ? process.env.VITE_PORTICO : undefined) ||
  PORTICO_PLACEHOLDER;
export const portico = () => PORTICO !== PORTICO_PLACEHOLDER;

/** Base Sepolia (Circle CCTP v2). */
export const BASE_CHAIN_ID = 84532;
export const BASE_RPC = "https://sepolia.base.org";
/** Second endpoint: sepolia.base.org limits eth_getLogs to 200 blocks, this one allows 10000. */
export const BASE_RPC_LOGS = "https://base-sepolia-rpc.publicnode.com";
export const BASE_USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e" as const;
export const BASE_TOKEN_MESSENGER = "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA" as const;
export const BASE_MESSAGE_TRANSMITTER = "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275" as const;
export const BASE_PAYMASTER = "0x3BA9A96eE3eFf3A69E2B18886AcF52027EFF8966" as const;
export const BASE_BUNDLER = "https://public.pimlico.io/v2/84532/rpc";

/** CCTP domains. */
export const DOMAIN_BASE = 6;
export const DOMAIN_STELLAR = 27;

/** Fast transfer. */
export const FAST_THRESHOLD = 1000;
export const STANDARD_THRESHOLD = 2000;

/** Contract constants mirrored from docs/SPEC.md. */
export const MIN_WINDOW = 600;
export const MAX_WINDOW = 30 * 24 * 3600;
export const DEFAULT_WINDOW = 7 * 24 * 3600;

/**
 * Stellar wallets offered for the claim. Names are resolved in wallet.ts.
 * MetaMask's Stellar package signs mainnet only, so it is not listed on testnet.
 * A mainnet build adds its module here and touches nothing else.
 */
export const WALLET_MODULES = ["freighter", "xbull", "lobstr", "hana", "albedo"] as const;
export type WalletModuleName = (typeof WALLET_MODULES)[number];

/**
 * The relayer will not land or refund a payment worth less than this (USDC, 7 decimals = 0.1 USDC).
 * Fees and gas would drain it. Anyone can still submit a small payment themselves.
 */
export const MIN_RELAY = 1_000_000n;
