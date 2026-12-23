// Attack the live testnet contract and print how each attempt is refused.
//   npm run challenge        no keys and no wallet, only VITE_PORTICO (cp .env.example .env.local)
//
// It asks the live site for one practice payment (1 test USDC, a 7 day window) to a new address whose key exists
// only in this run, then tries to steal it, rush it, repeat it and drain the contract. The attacks are simulated by
// a Stellar testnet node against the live contract and its real state. None is submitted, so they cost nothing.
// Only the rightful claim is submitted, because "claim it twice" needs a first claim.
//
// An attack counts as refused only when it fails with the exact error expected. A network fault is not a refusal.
import { createServer } from "vite";
import { Account, authorizeEntry, Contract, Keypair, Operation, rpc, TransactionBuilder } from "@stellar/stellar-sdk";

const SITE = (process.env.CHALLENGE_SITE || "https://portico-topaz.vercel.app").replace(/\/$/, "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (line = "") => console.log(line);

const vite = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
  logLevel: "error",
  optimizeDeps: { noDiscovery: true },
});
try {
  const [cfg, amt, st, iris] = await Promise.all(
    ["config", "amounts", "stellar", "iris"].map((m) => vite.ssrLoadModule(`/src/lib/${m}.ts`)),
  );
  if (!cfg.portico()) throw new Error("Set VITE_PORTICO first: cp .env.example .env.local");
  if (cfg.IS_MAINNET) throw new Error("This script is for testnet only. Unset VITE_NETWORK.");
  const node = st.server();
  const stranger = Keypair.random();
  const recipient = Keypair.random();
  const to = recipient.publicKey();

  // ---------- simulation ----------

  const sentByStranger = (op) =>
    new TransactionBuilder(new Account(stranger.publicKey(), "0"), {
      fee: "100",
      networkPassphrase: cfg.NETWORK_PASSPHRASE,
    })
      .addOperation(op)
      .setTimeout(0)
      .build();
  /** What would this call do, sent by the stranger? The node lists whose approval is missing, but does not insist on it. */
  const simulate = (op) => node.simulateTransaction(sentByStranger(op));
  const call = (fn, ...args) => new Contract(cfg.PORTICO).call(fn, ...args);

  /** The recipient's claim, with the recipient's approval signed by `key`. The node checks that signature. */
  async function claimSignedBy(key, id) {
    const op = call("claim", st.bytes32(id));
    const draft = await simulate(op);
    if (rpc.Api.isSimulationError(draft)) return draft;
    const auth = await Promise.all(
      draft.result.auth.map((e) => authorizeEntry(e, key, draft.latestLedger + 100, cfg.NETWORK_PASSPHRASE)),
    );
    const { func } = sentByStranger(op).operations[0];
    return node.simulateTransaction(sentByStranger(Operation.invokeHostFunction({ func, auth })), undefined, "enforce");
  }

  // ---------- one real payment ----------

  const post = async (path, body) => {
    const r = await fetch(`${SITE}/api/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) };
  };

  say("Portico challenge, Stellar testnet");
  say(`contract   ${cfg.PORTICO}`);
  say(`started    ${new Date().toISOString()}`);
  say();
  say("A real payment to attack");
  const paid = await post("practice", { to });
  if (!paid.ok) throw new Error(`The site sent no practice payment: ${paid.body.error ?? paid.status}`);
  if (paid.body.portico !== cfg.PORTICO)
    throw new Error(`The site pays into ${paid.body.portico}, which is not your VITE_PORTICO.`);
  const { burn } = paid.body;
  say(`recipient  ${to} (new)`);
  say(`paid       ${cfg.BASE.explorer}/tx/${burn}`);

  let circle;
  for (let i = 0; i < 60 && circle?.status !== "complete"; i++) {
    await sleep(2000);
    circle = await iris.fetchIris(burn).catch(() => circle);
  }
  if (circle?.status !== "complete") throw new Error("Circle did not sign the payment in time. Try again.");
  const id = circle.nonce;
  let p = null;
  let answer;
  for (let i = 0; i < 10 && !p; i++) {
    if (i) await sleep(3000);
    answer = await post("land", { burn, from: "base" });
    p = await st.readPayment(id);
  }
  if (!p) throw new Error(`The payment did not land: ${answer.body.error ?? answer.status}`);
  if (p.status !== "Waiting" || p.to !== to) throw new Error("The payment is not waiting for the new address.");
  const landed = answer.body.tx ?? (await st.paymentTxs(id)).landed;
  say(`landed     ${landed ? st.stellarTx(landed) : "yes"}`);
  say(`waiting    ${amt.fmtStellar(p.amount)} USDC, claimable until ${new Date(p.deadline * 1000).toISOString()}`);

  // ---------- the attacks ----------

  let tried = 0;
  let refused = 0;
  async function attack(title, run, want, meaning) {
    say();
    say(`${++tried}. ${title}`);
    const r = await run();
    if (!rpc.Api.isSimulationError(r)) return say("   NOT REFUSED: Stellar would accept this.");
    const code = /Error\(\w+, [#\w]+\)/.exec(r.error)?.[0];
    if (!want.test(r.error)) return say(`   NOT COUNTED: it failed for another reason.\n   ${r.error.slice(0, 1500)}`);
    refused++;
    say(`   refused  ${code}: ${meaning}`);
  }
  /** The call itself ended with this error of Portico's own (contracts/portico/src/types.rs). */
  const portico = (n) => new RegExp(`^HostError: Error\\(Contract, #${n}\\)`);

  await attack(
    "Claim it with a stranger's key",
    () => claimSignedBy(stranger, id),
    /^HostError: Error\(Auth, InvalidAction\)/,
    "the approval is not signed by the recipient",
  );
  // The same call, built the same way. If this failed too, attack 1 would prove nothing.
  const control = await claimSignedBy(recipient, id);
  if (rpc.Api.isSimulationError(control)) throw new Error(`The recipient's own claim fails: ${control.error}`);
  say("   control  the same call signed with the recipient's key is accepted");

  await attack("Refund it before the deadline", () => simulate(call("refund", st.bytes32(id))), portico(8), "TooEarly");

  await attack(
    "Land the same Circle message again",
    () =>
      simulate(call("land", st.bytes32(circle.message), st.bytes32(circle.attestation), st.addr(stranger.publicKey()))),
    /^HostError: Error\(Contract, #6908\)/,
    "NonceAlreadyUsed, from Circle's contract, which Portico has to call to land anything",
  );

  say();
  const claimed = await st.claim(id, st.keypairSigner(recipient));
  say(`The recipient claims it, for real: ${st.stellarTx(claimed.hash)}`);

  await attack("Claim the same payment twice", () => claimSignedBy(recipient, id), portico(6), "NotWaiting");

  const { till } = await st.readStats();
  const { price } = await st.readQuote(to, p.amount);
  // Portico buys XLM at the oracle price (14 decimals) plus 5%, paid from the USDC it has earned: its till.
  const xlm = (till * 2n * 10n ** 18n) / (price * 10500n) + 1n;
  await attack(
    `Refill for more than the till: sell it ${amt.fmtStellar(xlm)} XLM, worth twice the ${amt.fmtStellar(till)} USDC it has earned`,
    () => simulate(call("refill", st.addr(stranger.publicKey()), st.i128(xlm))),
    portico(11),
    "TillTooSmall",
  );

  say();
  say(`${refused} of ${tried} attacks refused`);
  if (refused !== tried) process.exitCode = 1;
} finally {
  await vite.close();
}
