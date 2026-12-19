// Stellar wallets for the recipient, through @creit.tech/stellar-wallets-kit 2.8.0 (static API).
// Modules are imported lazily so the landing page does not pay for them.
import { NETWORK_PASSPHRASE, WALLET_MODULES, type WalletModuleName } from "./config.js";
import type { Signer } from "./stellar.js";

type Kit = typeof import("@creit.tech/stellar-wallets-kit").StellarWalletsKit;
let kit: Promise<Kit> | null = null;

const loaders: Record<WalletModuleName, () => Promise<unknown>> = {
  freighter: async () => new (await import("@creit.tech/stellar-wallets-kit/modules/freighter")).FreighterModule(),
  xbull: async () => new (await import("@creit.tech/stellar-wallets-kit/modules/xbull")).xBullModule(),
  lobstr: async () => new (await import("@creit.tech/stellar-wallets-kit/modules/lobstr")).LobstrModule(),
  hana: async () => new (await import("@creit.tech/stellar-wallets-kit/modules/hana")).HanaModule(),
  albedo: async () => new (await import("@creit.tech/stellar-wallets-kit/modules/albedo")).AlbedoModule(),
};

function getKit(): Promise<Kit> {
  kit ??= (async () => {
    const { StellarWalletsKit } = await import("@creit.tech/stellar-wallets-kit");
    const modules = await Promise.all(WALLET_MODULES.map((n) => loaders[n]()));
    StellarWalletsKit.init({ modules: modules as never, network: NETWORK_PASSPHRASE as never });
    return StellarWalletsKit;
  })();
  return kit;
}

export type WalletInfo = { id: string; name: string; icon: string; available: boolean; url: string };

export async function listWallets(): Promise<WalletInfo[]> {
  const k = await getKit();
  const all = await k.refreshSupportedWallets();
  return all.map((w) => ({ id: w.id, name: w.name, icon: w.icon, available: w.isAvailable, url: w.url }));
}

/** Pick a wallet by id, ask it for its address, and return a Signer for it. */
export async function connectWallet(id: string): Promise<Signer> {
  const k = await getKit();
  k.setWallet(id);
  const { address } = await k.fetchAddress();
  return {
    publicKey: address,
    sign: async (xdr) => (await k.signTransaction(xdr, { networkPassphrase: NETWORK_PASSPHRASE, address })).signedTxXdr,
  };
}

/** The kit's own picker, for pages that want it. */
export async function connectWithModal(): Promise<Signer> {
  const k = await getKit();
  const { address } = await k.authModal();
  return {
    publicKey: address,
    sign: async (xdr) => (await k.signTransaction(xdr, { networkPassphrase: NETWORK_PASSPHRASE, address })).signedTxXdr,
  };
}

export async function disconnectWallet(): Promise<void> {
  if (kit) await (await kit).disconnect();
}
