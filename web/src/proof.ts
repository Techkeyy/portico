// Proof of real testnet payments. Only what was read from the chain and checked by the director.
// Never put a hash, a count or a quote here that was not verified.
export type Proof = {
  title: string;
  /** What this transaction shows, in one plain sentence. */
  shows: string;
  baseTx?: string; // 0x... transaction hash on Base Sepolia
  stellarTx?: string; // landing transaction on Stellar testnet
  claimTx?: string; // claim transaction on Stellar testnet
  refundTx?: string; // refund transaction on Stellar testnet
  mintTx?: string; // 0x... the refund minted on Base Sepolia
  /** Figures as recorded, USDC. */
  sent?: string;
  setup?: string;
  received?: string;
  returned?: string;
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
  {
    title: "A payment nobody claimed",
    shows: "We sent 5 USDC with a 10 minute window and left it alone. When the window closed it went back, and Base minted it to the sender. Test money only.",
    baseTx: "0x4bd5fa93c77ae52b8e2226e096d9f44d1784952c3831097bcf68f63a9838afd2",
    stellarTx: "6ca5b39a86e840fb8aeb949a408a2530f79534c388e3458d3a02cac6f2434279",
    refundTx: "ae742809c71794933bbd08c991518b0ec86f318025ba95df12d26d500bae29bd",
    mintTx: "0xf640819df43aa3a8111aa378fd3fa60861dd0e5cc50c7c285c52bf91e2308f1c",
    sent: "5",
    setup: "0.2802811",
    returned: "4.719068",
    facts: ["The setup cost is not returned: the recipient keeps that XLM"],
  },
];

export const STILL_TO_PROVE: string[] = [
  "The contract's own quote matching what the recipient really received",
  "A payment to an address that can already hold USDC, with no setup charge",
  "A claim made late, after the deadline but before anyone sent it back",
];
