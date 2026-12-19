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
  {
    title: "Claimed after the deadline",
    shows: "We let a 10 minute window close, then claimed before anyone sent the money back. It still worked. Test money only.",
    baseTx: "0xd13c31773332c388559065088cd3a5cfafd6c1ce705db4cea13c6b5559eb690b",
    stellarTx: "b01bed86235ded37fd0234955a96a1d2ad6f3d0d48b4172b3be3c936e94d079f",
    claimTx: "11358377e081652e2d9121ad559077517e67c6b3a3ae4d775233cdd883099f08",
    sent: "2",
    setup: "0.2796534",
    received: "1.7200866",
  },
  {
    title: "Paying an address that is already set up",
    shows: "A second payment to an address that could already hold USDC. It was delivered on landing, with no setup charge and nothing to sign. Test money only.",
    baseTx: "0x7a3bf15de6d03f70a523b422e24aa67ed7f71be024f62589874c4e54aca0106b",
    stellarTx: "6a0d556268d7348b29c7acadbfa1cfbb61ecbafc85eac19c85f33a2732ae710a",
    sent: "1",
    setup: "0",
    received: "0.99987",
    facts: ["Circle kept 0.00013 USDC for the fast transfer"],
  },
];

export const STILL_TO_PROVE: string[] = [
  "A payment sent from a browser wallet such as MetaMask",
  "A claim signed in a real Stellar wallet. So far we used test keys",
  "The daily check sending an unclaimed payment back by itself",
];
