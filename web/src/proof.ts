// Proof of real testnet payments. Every hash and figure here was read back from the chain.
export type Proof = {
  title: string;
  /** What this transaction shows, in one plain sentence. */
  shows: string;
  /** The chain the payment came from. Base when left out. */
  chain?: "eth" | "arb" | "op";
  burnTx?: string; // 0x... the payment on the sender's chain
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
    shows:
      "A payment sent by us from Base to a Stellar address that had never been used, landed in Portico and was claimed with one signature. Test money only.",
    burnTx: "0xc03b874225940455c3ca8ca07566472d809c240c55c14cfe816452caf7ab04cc",
    stellarTx: "9e95d30218d744bdd88c858c7b981f7e7e3c2dea4eaef6f6e3c48be2543dbe2e",
    claimTx: "f131b0b8fc70cdee519d3a9b69da02b0571aa4465cb2d961849bdb42179c8692",
    sent: "5",
    setup: "0.2585603",
    received: "4.7407897",
    facts: ["The recipient address had never been used before"],
  },
  {
    title: "A payment nobody claimed",
    shows:
      "We sent 5 USDC with a 10 minute window and left it alone. When the window closed it went back, and Base minted it to the sender. Test money only.",
    burnTx: "0x1ebe25a69eb95d4e4273de30b26963458f5b56f85518d6b2e98aa43f76649cc7",
    stellarTx: "6f2a46ba82a031e1cc2e7d99c7e4a816af3e46d0e2835eedfc18a4bb342d5da7",
    refundTx: "d11672c579bbc6a6dd9badc8f299117b6ec990b436c14e278b1e50e03a431ce9",
    mintTx: "0x6a98eea839b53dcedb4db4bcc842063e8887f6a9c4d3d27b96f93dba5dab7a68",
    sent: "5",
    setup: "0.2585603",
    returned: "4.740789",
    facts: ["The setup cost is not returned: the recipient keeps that XLM"],
  },
  {
    title: "Claimed after the deadline",
    shows:
      "We let a 10 minute window close, then claimed before anyone sent the money back. It still worked. Test money only.",
    burnTx: "0xce8138177795c506520b7c6f776695a76c8174ffa43f333e6e7786f5e1dac7b1",
    stellarTx: "441f583a97f9f51ed009dd0108c3203e2f64bdda6e41ce5000f734da59a0f3da",
    claimTx: "fe3c3c088d711547aaeb37cd73faec246bc674597abaef6162070ee6d835a1b4",
    sent: "2",
    setup: "0.2585603",
    received: "1.7411797",
  },
  {
    title: "Paying an address that is already set up",
    shows:
      "A second payment to an address that could already hold USDC. It was delivered on landing, with no setup charge and nothing to sign. Test money only.",
    burnTx: "0xb5f3af4bcdaa63a9da81229baac64e18bab75fd94e02a8eb6f1e1e9e0ac60759",
    stellarTx: "57206cc959900e95b9651a8a094b60853087e9116cdde50ffd4b486065c570b9",
    sent: "1",
    setup: "0",
    received: "0.99987",
    facts: ["Circle kept 0.00013 USDC for the fast transfer"],
  },
  {
    title: "From Ethereum",
    shows:
      "A payment from Ethereum Sepolia to a Stellar address that had never been used, landed and claimed with one signature. Test money only.",
    chain: "eth",
    burnTx: "0x687b9735a73cab9904dc2747153eb93a4c4e01c4745ebf07fe9cca7357316186",
    stellarTx: "708cbce256dc1dbaf613d0c776882d37844508825262e835a4fff0238c70c96d",
    claimTx: "08fda2ebe00c47d7cf4630f4e6d66c8e691bfa5221f62ca82b9bc377e0d78d9a",
    sent: "2",
    setup: "0.2561649",
    received: "1.7436351",
    facts: [
      "Ran on the contract before the last fix, which did not change landing, claiming or refunding",
      "Gas was paid in ETH, as a wallet like MetaMask does",
    ],
  },
  {
    title: "From Optimism",
    shows:
      "A payment from OP Sepolia to a Stellar address that had never been used. Landed and claimed 25 seconds after it was sent. Test money only.",
    chain: "op",
    burnTx: "0x872afb8b09f14c855cd8c98c6a48c48197f975fca28a08d9b998cb5fa806ee70",
    stellarTx: "0f2d1fb0a709fff0a46f413967a89b361be152510f3e1a45f458361ac5a0665f",
    claimTx: "609ba136328a40d44d3d6802862253241f4afbfaba7f9d24dabed026636c28ba",
    sent: "2",
    setup: "0.2559321",
    received: "1.7438079",
    facts: ["Ran on the contract before the last fix, which did not change landing, claiming or refunding"],
  },
  {
    title: "From Arbitrum, never claimed, sent home",
    shows:
      "A payment from Arbitrum Sepolia with a 10 minute window. Nobody claimed it, so it went back and was minted to the sender on Arbitrum. Test money only.",
    chain: "arb",
    burnTx: "0xb75f31d248a7d04660953ddccf69cf702d346187b542af163eb9eb2601caf937",
    stellarTx: "586cc588e6d0c646766889a8bf56e8398d39a7dbb684e00e81903240b7f20286",
    refundTx: "59c0d4b5717c213115a8d0bf1dd42e06eda831e1b505bd9f9e3bf5eb155cc234",
    mintTx: "0x319986f437bb1a4be9fdf167a4199ebb3ca5cf89c9c9c5c0ad6da0313c88bca8",
    sent: "2",
    setup: "0.2562136",
    returned: "1.743526",
    facts: ["Ran on the contract before the last fix, which did not change landing, claiming or refunding"],
  },
];

export const STILL_TO_PROVE: string[] = [
  "A payment from a wallet that holds no ETH at all",
  "Real money. Everything here ran on test networks",
];
