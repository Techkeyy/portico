// Full loop on testnet from the command line, using the same lib code as the site.
//   node scripts/e2e.mjs            burn on Base, land, claim, verify balances
//   node scripts/e2e.mjs --refund   600 second window, never claim, refund, verify money is back on Base
//   node scripts/e2e.mjs --late     600 second window, claim after it has closed
//   node scripts/e2e.mjs --ready    claim, then pay the same address again: no setup, no second signature
//   node scripts/e2e.mjs --check    read-only: check env names, the contract and Iris. Sends nothing.
// E2E_FROM picks the chain to pay from: base (default), eth, arb or op.
// E2E_AMOUNT sets the whole USDC to send (default 5). Reads keys from env names only (see .env.example). Never prints a key.
import { createServer } from "vite";
import { Keypair } from "@stellar/stellar-sdk";

const args = new Set(process.argv.slice(2));
const need = (n) => {
  const v = process.env[n];
  if (!v) throw new Error(`Set ${n} in the environment (see .env.example).`);
  return v;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const vite = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
  optimizeDeps: { noDiscovery: true },
});
const load = (p) => vite.ssrLoadModule(p);
try {
  const [cfg, amt, st, base, iris, gasless, trk, hook, clock] = await Promise.all(
    ["config", "amounts", "stellar", "evm", "iris", "gasless", "track", "hook", "clock"].map((m) =>
      load(`/src/lib/${m}.ts`),
    ),
  );
  if (!cfg.portico()) throw new Error("Set VITE_PORTICO to the deployed contract id.");
  if (cfg.IS_MAINNET) throw new Error("This script spends test money only. Unset VITE_NETWORK.");
  const src = cfg.sourceByKey(process.env.E2E_FROM ?? "base");
  if (!src) throw new Error(`E2E_FROM must be one of ${cfg.SOURCES.map((s) => s.key).join(", ")}.`);
  const senderKey = process.env.E2E_SENDER_KEY || need("PRACTICE_BASE_KEY");
  const relayerSecret = need("RELAYER_STELLAR_SECRET");
  const relayer = st.keypairSigner(Keypair.fromSecret(relayerSecret));
  const sender = gasless.evmAddress(senderKey);
  log("contract", cfg.PORTICO, "| sender", sender, "| from", src.name);
  log("stats", await st.readStats());
  log("fast fee bps", await iris.fastFeeBps(undefined, src.domain));
  if (args.has("--check")) {
    log(src.name, "USDC", amt.fmtBase(await gasless.usdcBalance(sender, src)));
    process.exit(0);
  }

  const refundMode = args.has("--refund");
  const lateMode = args.has("--late");
  const recipientKp = process.env.E2E_RECIPIENT_SECRET
    ? Keypair.fromSecret(process.env.E2E_RECIPIENT_SECRET)
    : Keypair.random();
  const to = recipientKp.publicKey();
  log("recipient", to, "status", await st.addressStatus(to));
  const amount6 = BigInt(process.env.E2E_AMOUNT ?? 5) * 1_000000n;
  const quote = await st.readQuote(to, amt.baseToStellar(amount6));
  log("quote", quote);
  const before = await gasless.usdcBalance(sender, src);

  // Burn on the source chain, wait for Circle, land on Stellar.
  const pay = async (q, window) => {
    const plan = await base.planBurn(
      { to, amount6, maxCharge7: q.charge * 2n || 1_0000000n, window, refundEvm: sender },
      src,
    );
    const burn = await gasless.burnGasless(senderKey, plan, src);
    log("burn", base.txLink(burn, src));

    let t;
    for (let i = 0; i < 120; i++) {
      t = await trk.track(burn, t, src.key);
      log("state", t.state);
      if (t.state === "landing") break;
      if (t.state === "failed") throw new Error(t.reason);
      await sleep(5000);
    }
    if (t.state !== "landing") throw new Error("Circle did not attest in time.");
    const m = await iris.fetchIris(burn, undefined, src.domain);
    const landed = await st.land(m.message, m.attestation, relayer);
    log("landed", st.stellarTx(landed.hash), "id", landed.id);
    const id = landed.id ?? m.nonce;
    const p = await st.readPayment(id);
    log("payment", p);
    const circleFee = amt.baseToStellar(amount6) - p.amount - p.charge;
    log("setup charge quoted", q.charge, "taken", p.charge, "| Circle fee", circleFee);
    lastBurn = burn;
    return { id, p };
  };
  let lastBurn;
  const { id, p } = await pay(quote, refundMode || lateMode ? 600 : 0);
  const t0Burn = lastBurn;
  const waitForClose = async () => {
    const wait = Math.max(0, p.deadline - clock.networkNow()) + 5;
    log(`waiting ${wait}s for the claim window to close`);
    await sleep(wait * 1000);
  };
  const usdcOf = async () =>
    BigInt((await st.horizon().loadAccount(to)).balances.find((b) => b.asset_code === "USDC").balance.replace(".", ""));

  if (!refundMode) {
    if (lateMode) await waitForClose();
    const claimed = await st.claim(id, st.keypairSigner(recipientKp));
    log("claimed", st.stellarTx(claimed.hash));
    const acct = await st.horizon().loadAccount(to);
    const usdc = acct.balances.find((b) => b.asset_code === "USDC");
    const xlm = acct.balances.find((b) => b.asset_type === "native");
    log("recipient balances", { usdc: usdc?.balance, xlm: xlm?.balance });
    const got = BigInt(usdc.balance.replace(".", ""));
    if (got !== p.amount) throw new Error(`Recipient USDC ${got} is not the payment amount ${p.amount}`);
    log("OK: recipient holds exactly the payment amount and a funded account.");
    if (args.has("--ready")) {
      const q2 = await st.readQuote(to, amt.baseToStellar(amount6));
      log("second payment, address now", await st.addressStatus(to), "quote", q2);
      const { p: p2 } = await pay(q2, 0);
      if (p2.status !== "Delivered" || p2.charge !== 0n) throw new Error("Expected delivery at once with no charge.");
      if ((await usdcOf()) !== got + p2.amount) throw new Error("The balance does not match the two payments.");
      log("OK: the second payment was delivered on landing, with no setup charge.");
    }
  } else {
    await waitForClose();
    const r = await st.refund(id, relayer);
    log("refunded on Stellar", st.stellarTx(r.hash));
    let m2;
    for (let i = 0; i < 90; i++) {
      m2 = await iris.fetchIris(r.hash, undefined, cfg.DOMAIN_STELLAR);
      if (m2.status === "complete") break;
      await sleep(5000);
    }
    if (m2.status !== "complete")
      throw new Error("Circle did not attest the refund in time. Re-run the Base step with api/refund.");
    const { encodeFunctionData, parseAbi } = await import("viem");
    const data = encodeFunctionData({
      abi: parseAbi(["function receiveMessage(bytes message, bytes attestation) returns (bool)"]),
      functionName: "receiveMessage",
      args: [m2.message, m2.attestation],
    });
    const txLink = await gasless.sendCalls(need("RELAYER_BASE_KEY"), [{ to: src.transmitter, data }], src);
    log("refund minted on", src.name, base.txLink(txLink, src));
    const t2 = await trk.track(t0Burn, undefined, src.key);
    log("tracker says", t2.state);
    if (t2.state !== "refunded") throw new Error("The tracker does not see the refund as home.");
    const after = await gasless.usdcBalance(sender, src);
    log(
      "sender USDC before",
      amt.fmtBase(before),
      "after",
      amt.fmtBase(after),
      "(gas is paid in USDC, so expect a small difference plus any charge)",
    );
  }
} finally {
  await vite.close();
}
