// Development builds only: every payment state, drawn from fixtures. Nothing here is a real payment.
import { Header } from "../ui/Header";
import { PayView } from "./Pay";
import type { Track, TrackStateName } from "../lib/track";

const NOW = 1_800_000_000;
const H = (n: number) => "0x" + n.toString(16).padStart(64, "0");
const G = "GBX7K3QDZ5W2NVMQ4TFRLHPOEUA6YJCSIG3XDB5ZMNKWVTRHQAYFLPE2";

const base = (state: TrackStateName, over: Partial<Track> = {}): Track => ({
  state,
  hash: H(1),
  source: "base",
  id: H(2),
  recipient: G,
  sent: 50_000_000n,
  receives: 46_100_000n,
  charge: 3_900_000n,
  deadline: NOW + 5 * 86400,
  refundTo: "0x1111111111111111111111111111111111111111",
  refundTx: null,
  txs: null,
  badHook: false,
  reason: null,
  links: { burn: "https://sepolia.basescan.org/tx/" + H(1) },
  ...over,
});

const none = { recipient: null, receives: null, charge: null, deadline: null, id: null } as const;

const FIXTURES: [string, Track][] = [
  ["sending", base("sending", { ...none, id: null, sent: null })],
  ["circle", base("circle", { ...none, sent: 50_000_000n })],
  ["landing", base("landing", { charge: null, deadline: null })],
  ["waiting, five days left", base("waiting")],
  ["waiting, dusk (9 hours left)", base("waiting", { deadline: NOW + 9 * 3600 })],
  ["delivered", base("delivered")],
  ["refundable (window over)", base("refundable", { deadline: NOW - 3600 })],
  [
    "refundable (no recipient)",
    base("refundable", { recipient: null, charge: 0n, receives: 50_000_000n, deadline: NOW + 86400 }),
  ],
  ["refunding", base("refunding", { deadline: NOW - 7200, refundTx: H(3) })],
  ["refunded", base("refunded", { deadline: NOW - 7200, refundTx: H(3), receives: 46_100_000n })],
  [
    "bad hook data",
    base("refundable", { recipient: null, badHook: true, charge: 0n, receives: 50_000_000n, deadline: null }),
  ],
  ["failed", base("failed", { ...none, reason: "The payment transaction on Base Sepolia failed. No money moved." })],
  ["unknown", base("unknown", { reason: "Could not reach the network just now. Showing the last known details." })],
];

const noop = () => {};

export function DevStates() {
  return (
    <>
      <Header />
      <main className="paymain">
        <div className="wrap">
          <h1 className="apph">Payment states</h1>
          <p className="appsub">Every state from fixtures. Development builds only.</p>
          {FIXTURES.map(([name, t]) => (
            <section key={name} className="devstate" aria-label={name}>
              <h2 className="devname">{name}</h2>
              <PayView
                t={t}
                now={NOW}
                mine={false}
                msg={null}
                busy={false}
                wallets={null}
                onPracticeClaim={noop}
                onOpenWallets={noop}
                onWalletClaim={noop}
                onRefund={noop}
                fixture={name}
              />
            </section>
          ))}
        </div>
      </main>
    </>
  );
}
