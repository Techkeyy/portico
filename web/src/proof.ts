// Proof of real testnet payments. Only what was read from the chain and checked by the director.
// Never put a hash, a count or a quote here that was not verified.
export type Proof = {
  title: string;
  /** What this transaction shows, in one plain sentence. */
  shows: string;
  /** The chain the payment came from. Base when left out. */
  chain?: "eth" | "arb" | "op";
  baseTx?: string; // 0x... the payment on the sender's chain
  stellarTx?: string; // landing transaction on Stellar testnet
  claimTx?: string; // claim transaction on Stellar testnet
  refundTx?: string; // refund transaction on Stellar testnet
  mintTx?: string; // 0x... the refund minted on the sender's chain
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
  {
    title: "From Ethereum",
    shows: "A payment from Ethereum Sepolia to a Stellar address that had never been used, landed and claimed with one signature. Test money only.",
    chain: "eth",
    baseTx: "0x687b9735a73cab9904dc2747153eb93a4c4e01c4745ebf07fe9cca7357316186",
    stellarTx: "708cbce256dc1dbaf613d0c776882d37844508825262e835a4fff0238c70c96d",
    claimTx: "08fda2ebe00c47d7cf4630f4e6d66c8e691bfa5221f62ca82b9bc377e0d78d9a",
    sent: "2",
    setup: "0.2561649",
    received: "1.7436351",
    facts: ["Gas was paid in ETH, as a wallet like MetaMask does"],
  },
  {
    title: "From Optimism",
    shows: "A payment from OP Sepolia to a Stellar address that had never been used. Landed and claimed 25 seconds after it was sent. Test money only.",
    chain: "op",
    baseTx: "0x872afb8b09f14c855cd8c98c6a48c48197f975fca28a08d9b998cb5fa806ee70",
    stellarTx: "0f2d1fb0a709fff0a46f413967a89b361be152510f3e1a45f458361ac5a0665f",
    claimTx: "609ba136328a40d44d3d6802862253241f4afbfaba7f9d24dabed026636c28ba",
    sent: "2",
    setup: "0.2559321",
    received: "1.7438079",
  },
  {
    title: "From Arbitrum, never claimed, sent home",
    shows: "A payment from Arbitrum Sepolia with a 10 minute window. Nobody claimed it, so it went back and was minted to the sender on Arbitrum. Test money only.",
    chain: "arb",
    baseTx: "0xb75f31d248a7d04660953ddccf69cf702d346187b542af163eb9eb2601caf937",
    stellarTx: "586cc588e6d0c646766889a8bf56e8398d39a7dbb684e00e81903240b7f20286",
    refundTx: "59c0d4b5717c213115a8d0bf1dd42e06eda831e1b505bd9f9e3bf5eb155cc234",
    mintTx: "0x319986f437bb1a4be9fdf167a4199ebb3ca5cf89c9c9c5c0ad6da0313c88bca8",
    sent: "2",
    setup: "0.2562136",
    returned: "1.743526",
  },
];

export const STILL_TO_PROVE: string[] = [
  "A payment from a wallet that holds no ETH at all",
  "Real money. Everything here ran on test networks",
];
