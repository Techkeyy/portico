// Proof of real testnet payments. Only what was read from the chain and checked by the director.
// Never put a hash, a count or a quote here that was not verified.
export type Proof = {
  title: string;
  /** What this transaction shows, in one plain sentence. */
  shows: string;
  baseTx?: string; // 0x... transaction hash on Base Sepolia
  stellarTx?: string; // landing transaction on Stellar testnet
  claimTx?: string; // claim transaction on Stellar testnet
  /** Figures as recorded, USDC. */
  sent?: string;
  setup?: string;
  received?: string;
  /** Plain extra facts, each one verified. */
  facts?: string[];
};

export const PROOFS: Proof[] = [
  {
    title: "Our own test payment, on testnet",
    shows: "A payment sent by us from Base to a Stellar address that had never been used, landed in Portico and was claimed with one signature. Test money only.",
    baseTx: "0xcc6375885639da9c105309a250e6bfd90919a3aaaeb8c215bee63d6fcdec2d94",
    stellarTx: "470c7497bf864e019520b83c2f9e8e0d994c0a1e1ed626b71c620f9487577600",
    claimTx: "a4da1ddd2487a9e07631a61628335f050f006b91fead6ef35689456fbc22470a",
    sent: "5",
    setup: "0.2803407",
    received: "4.7190093",
    facts: ["The recipient address had never been used before"],
  },
];

export const STILL_TO_PROVE: string[] = [
  "An unclaimed payment sent back and minted again on Base",
  "The contract's own quote matching what the recipient really received",
  "A payment to an address that can already hold USDC, with no setup charge",
  "A claim made late, after the deadline but before anyone sent it back",
];
