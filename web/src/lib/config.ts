// Everything network specific lives here. VITE_NETWORK picks the network: "testnet" (the default) or "mainnet".

const read = (name: string): string | undefined =>
  (typeof import.meta !== "undefined" && (import.meta as { env?: Record<string, string> }).env?.[name]) ||
  (typeof process !== "undefined" ? process.env[name] : undefined) ||
  undefined;

const TESTNET = {
  passphrase: "Test SDF Network ; September 2015",
  sorobanRpc: "https://soroban-testnet.stellar.org",
  horizon: "https://horizon-testnet.stellar.org",
  iris: "https://iris-api-sandbox.circle.com",
  explorerStellar: "https://stellar.expert/explorer/testnet",
  explorerBase: "https://sepolia.basescan.org",
  transmitter: "CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY",
  messenger: "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP",
  usdcContract: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  usdcIssuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  reflector: "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
  baseName: "Base Sepolia",
  baseChainId: 84532,
  baseRpc: "https://sepolia.base.org",
  baseRpcLogs: "https://base-sepolia-rpc.publicnode.com",
  baseUsdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
  baseTokenMessenger: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA",
  baseMessageTransmitter: "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275",
  basePaymaster: "0x3BA9A96eE3eFf3A69E2B18886AcF52027EFF8966",
  baseBundler: "https://public.pimlico.io/v2/84532/rpc",
} as const;

/** Addresses from Circle's docs and Reflector's repository, checked live on both chains 2026-12-21. */
const MAINNET: Net = {
  passphrase: "Public Global Stellar Network ; September 2015",
  sorobanRpc: "https://mainnet.sorobanrpc.com",
  horizon: "https://horizon.stellar.org",
  iris: "https://iris-api.circle.com",
  explorerStellar: "https://stellar.expert/explorer/public",
  explorerBase: "https://basescan.org",
  transmitter: "CACMENFFJPJMSDAJQLX4R7K3SFZIW2LJSE3R2UMLGSWHFHS353FVXAZV",
  messenger: "CAE2G5Z77UP7GYPYGFOWFGW7C7J6I4YP2AFGSADRKQY62SYUFLPNFTXL",
  usdcContract: "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
  usdcIssuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
  reflector: "CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN",
  baseName: "Base",
  baseChainId: 8453,
  baseRpc: "https://mainnet.base.org",
  baseRpcLogs: "https://base-rpc.publicnode.com",
  baseUsdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  baseTokenMessenger: "0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d",
  baseMessageTransmitter: "0x81D40F21F12A8F0E3252Bccb954D722d4c464B64",
  basePaymaster: "0x0578cFB241215b77442a541325d6A4E6dFE700Ec",
  baseBundler: "https://public.pimlico.io/v2/8453/rpc",
};

type Net = { [K in keyof typeof TESTNET]: (typeof TESTNET)[K] extends number ? number : (typeof TESTNET)[K] extends `0x${string}` ? `0x${string}` : string };
export type NetworkName = "testnet" | "mainnet";

/** Pure: a typo must stop the build, never fall back to another network. */
export function pickNetwork(v: string | undefined): NetworkName {
  if (v === undefined || v === "" || v === "testnet") return "testnet";
  if (v === "mainnet") return "mainnet";
  throw new Error(`VITE_NETWORK must be "testnet" or "mainnet", not "${v}".`);
}

export const profile = (n: NetworkName): Net => (n === "mainnet" ? MAINNET : TESTNET);

/** Our testnet contracts. A mainnet build pointing at one is a settings mistake. */
const TESTNET_PORTICOS = ["CCENLIZKYNXOZWMHFTCEJ25KZ6PE63PQB64225T3YF3TRZYEVCIN5IMA", "CBPWACMHNXBROZXFIVVJBMCDRWSTWMXWG4RQTXL6QCI7N55OK6BBLZAU"];

/** Pure: refuse a network and contract that do not belong together. */
export function checkSettings(network: string | undefined, contract: string | undefined): NetworkName {
  const n = pickNetwork(network);
  if (n === "mainnet" && contract && TESTNET_PORTICOS.includes(contract)) throw new Error("VITE_PORTICO is the testnet contract, but VITE_NETWORK is mainnet.");
  return n;
}

export const NETWORK: NetworkName = checkSettings(read("VITE_NETWORK"), read("VITE_PORTICO"));
export const IS_MAINNET = NETWORK === "mainnet";
const N = profile(NETWORK);

export const NETWORK_PASSPHRASE = N.passphrase;
export const SOROBAN_RPC = N.sorobanRpc;
export const HORIZON = N.horizon;
export const IRIS = N.iris;
export const EXPLORER_STELLAR = N.explorerStellar;
export const EXPLORER_BASE = N.explorerBase;

/** The proof cards are testnet payments, whatever network this build runs on. */
export const PROOF_STELLAR = TESTNET.explorerStellar;
export const PROOF_BASE = TESTNET.explorerBase;

/** Stellar side. */
export const TRANSMITTER = N.transmitter;
export const MESSENGER = N.messenger;
export const USDC_CONTRACT = N.usdcContract;
export const USDC_ISSUER = N.usdcIssuer;
export const REFLECTOR = N.reflector;

/** Set VITE_PORTICO after deploy. Until then every contract call refuses to run. */
export const PORTICO_PLACEHOLDER = "UNSET";
export const PORTICO: string = read("VITE_PORTICO") ?? PORTICO_PLACEHOLDER;
export const portico = () => PORTICO !== PORTICO_PLACEHOLDER;

/** A chain USDC can come from. Circle's CCTP v2 contracts and USDC there, plus endpoints for reading it. */
export type SourceKey = "base" | "eth" | "arb" | "op";
export type Source = {
  key: SourceKey;
  name: string;
  domain: number;
  chainId: number;
  rpc: string;
  /** For long log scans: this endpoint keeps about a month of history. */
  rpcLogs: string;
  /** The most blocks one eth_getLogs call may cover on rpcLogs. */
  logChunk: bigint;
  /** Seconds per block, to turn 33 days into a block count. */
  blockSecs: number;
  /** Parallel log requests the free endpoint tolerates. */
  logWorkers: number;
  usdc: `0x${string}`;
  tokenMessenger: `0x${string}`;
  transmitter: `0x${string}`;
  paymaster: `0x${string}`;
  bundler: string;
  explorer: string;
};

const BASE_SOURCE: Source = { key: "base", name: N.baseName, domain: 6, chainId: N.baseChainId, rpc: N.baseRpc, rpcLogs: N.baseRpcLogs, logChunk: 9_000n, blockSecs: 2, logWorkers: 6, usdc: N.baseUsdc, tokenMessenger: N.baseTokenMessenger, transmitter: N.baseMessageTransmitter, paymaster: N.basePaymaster, bundler: N.baseBundler, explorer: N.explorerBase };

/** Circle's testnet CCTP v2 contracts have the same address on every EVM testnet (Circle docs, checked live 2026-12-21). */
const TESTNET_CCTP = { tokenMessenger: TESTNET.baseTokenMessenger, transmitter: TESTNET.baseMessageTransmitter, paymaster: TESTNET.basePaymaster } as const;
const TESTNET_EXTRA: Source[] = [
  { key: "eth", name: "Ethereum Sepolia", domain: 0, chainId: 11155111, rpc: "https://ethereum-sepolia-rpc.publicnode.com", rpcLogs: "https://sepolia.gateway.tenderly.co", logChunk: 1_000n, blockSecs: 12, logWorkers: 2, usdc: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238", ...TESTNET_CCTP, bundler: "https://public.pimlico.io/v2/11155111/rpc", explorer: "https://sepolia.etherscan.io" },
  { key: "arb", name: "Arbitrum Sepolia", domain: 3, chainId: 421614, rpc: "https://arbitrum-sepolia-rpc.publicnode.com", rpcLogs: "https://sepolia-rollup.arbitrum.io/rpc", logChunk: 1_000_000n, blockSecs: 0.25, logWorkers: 1, usdc: "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d", ...TESTNET_CCTP, bundler: "https://public.pimlico.io/v2/421614/rpc", explorer: "https://sepolia.arbiscan.io" },
  { key: "op", name: "OP Sepolia", domain: 2, chainId: 11155420, rpc: "https://optimism-sepolia-rpc.publicnode.com", rpcLogs: "https://sepolia.optimism.io", logChunk: 10_000n, blockSecs: 2, logWorkers: 4, usdc: "0x5fd84259d66Cd46123540766Be93DFE6D43130D7", ...TESTNET_CCTP, bundler: "https://public.pimlico.io/v2/11155420/rpc", explorer: "https://sepolia-optimism.etherscan.io" },
];

/** Where USDC can come from. Mainnet has Base only until the others are checked there. */
/** Where a proof on a testnet source chain can be seen, whichever network this build is for. */
export const proofChain = (key: SourceKey | undefined): { name: string; explorer: string } => {
  const s = TESTNET_EXTRA.find((x) => x.key === key);
  return s ? { name: s.name.replace(/ Sepolia$/, ""), explorer: s.explorer } : { name: "Base", explorer: PROOF_BASE };
};

export const SOURCES: readonly Source[] = IS_MAINNET ? [BASE_SOURCE] : [BASE_SOURCE, ...TESTNET_EXTRA];
export const BASE: Source = BASE_SOURCE;
/** "Base, Ethereum, Arbitrum or OP": the chains in words, without "Sepolia". */
export const SOURCE_WORDS = ((n: string[]) => (n.length < 2 ? n.join("") : `${n.slice(0, -1).join(", ")} or ${n[n.length - 1]}`))(SOURCES.map((s) => s.name.replace(/ Sepolia$/, "")));
export const sourceByKey = (k: string | null | undefined): Source | undefined => SOURCES.find((s) => s.key === k);
export const sourceByDomain = (d: number): Source | undefined => SOURCES.find((s) => s.domain === d);

/** Base, kept under the old names for the practice wallet and scripts. */
export const BASE_NAME = BASE.name;
export const BASE_CHAIN_ID = BASE.chainId;
export const BASE_RPC = BASE.rpc;
export const BASE_RPC_LOGS = BASE.rpcLogs;
export const BASE_USDC = BASE.usdc;
export const BASE_TOKEN_MESSENGER = BASE.tokenMessenger;
export const BASE_MESSAGE_TRANSMITTER = BASE.transmitter;
export const BASE_PAYMASTER = BASE.paymaster;
export const BASE_BUNDLER = BASE.bundler;

/** Largest payment the site offers (USDC, 6 decimals). The contract has not been audited, so real money starts small. */
export const MAX_SEND6: bigint | null = IS_MAINNET ? 20_000000n : null;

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
