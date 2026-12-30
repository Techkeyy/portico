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
    burnTx: "0x6d34b4a24fa470889cd54196a4381e76ca61630741693abd4498e6dd6cb027b2",
    stellarTx: "8cd8b205419cefe73bd66f71ab5e070ceba28b0e6709e549468e89ca4871c55c",
    claimTx: "f74103bf3d9adb428c03115c78297358a508de8775863ec85f5d8c47679d129b",
    sent: "1",
    setup: "0.262121",
    received: "0.737779",
    facts: ["Gas was paid in ETH, as a wallet like MetaMask does"],
  },
  {
    title: "From Optimism",
    shows:
      "A payment from OP Sepolia to a Stellar address that had never been used. Landed and claimed 18 seconds after it was sent. Test money only.",
    chain: "op",
    burnTx: "0xe17b3d2bf6cbe19c96403f968b18a9319d26fa8e11d8f14995a5c2a07908c687",
    stellarTx: "4424d9e2fd4d6510237cc5342eb57e302e97dc0d7ca44d92f9e5947c329c0448",
    claimTx: "24bbe545da51b128f3f7d4099b115bd0095e1b9a3069c7cc2808bb0e351aeb11",
    sent: "1",
    setup: "0.262121",
    received: "0.737749",
  },
  {
    title: "From Arbitrum, never claimed, sent home",
    shows:
      "A payment from Arbitrum Sepolia with a 10 minute window. Nobody claimed it, so it went back and was minted to the sender on Arbitrum. Test money only.",
    chain: "arb",
    burnTx: "0x34ce12b703008281e0e60f09f9e55d065fa9e5bf3c4e2b31e728c2b3db7043bf",
    stellarTx: "849c9e1d8e158c6d8044199bebcd43293e73220da6a70ee5f981a1669d07bf9b",
    refundTx: "f9fc0566a5ead967079bf319c46ae7754932b0bedf4ce34b1d096b28be6339ac",
    mintTx: "0x19d82850a7d29304c378b03c7d06e64354eaaa75a92c00db80e99763f7e35d4d",
    sent: "1",
    setup: "0.262121",
    returned: "0.737749",
  },
];

/** The refund of a payment listed here. Stellar's public node forgets it after about a week; the payment's page still needs it. */
export const recordedRefund = (burnTx: string): string | null =>
  PROOFS.find((p) => p.burnTx === burnTx.toLowerCase())?.refundTx ?? null;

export const STILL_TO_PROVE: string[] = [
  "A payment from a wallet that holds no ETH at all",
  "Real money. Everything here ran on test networks",
];
