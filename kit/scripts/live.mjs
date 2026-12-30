// A real pay run on testnet through the kit: two people paid, one claims, the other never does and the money comes back.
//   npm run live            pay two new addresses, claim one, wait 10 minutes, refund the other
//   npm run live -- --own   the same, but land and refund from your own Stellar account instead of Portico's server
//   npm run live -- G... G...   only pay these two addresses (the second gets a 10 minute window), then stop
// Needs PRACTICE_BASE_KEY (Base Sepolia, holds test USDC), and RELAYER_STELLAR_SECRET for --own. Never prints a key.
import { createServer } from "vite";
import { Keypair } from "@stellar/stellar-sdk";
import * as portico from "../src/index.ts";

const env = (n) => process.env[n] || (() => { throw new Error(`Set ${n}.`); })();
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const own = process.argv.includes("--own");
const given = process.argv.slice(2).filter((a) => a.startsWith("G"));
const server = process.env.PORTICO_SERVER || undefined;
const amount = process.env.LIVE_AMOUNT || "1"; // USDC for each person
if (process.env.PORTICO_COOKIE) {
  // A preview deployment behind a login: send its cookie to that server and nowhere else.
  const real = fetch;
  globalThis.fetch = (u, o = {}) =>
    String(u).startsWith(server) ? real(u, { ...o, headers: { ...o.headers, cookie: process.env.PORTICO_COOKIE } }) : real(u, o);
}
const opts = own ? { signer: portico.keySigner(env("RELAYER_STELLAR_SECRET")) } : { server };
log(own ? "submitting from our own Stellar account" : `submitting through ${server ?? "Portico's server"}`);

// The test wallet holds no ETH, so it pays gas in USDC with the website's own server code. Your app just sends the calls.
const vite = await createServer({ root: "../web", server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
try {
  const { sendGasless } = await vite.ssrLoadModule("/src/lib/gasless.ts");
  const send = (call) => sendGasless(env("PRACTICE_BASE_KEY"), [call]);

  const people = given.length ? null : [Keypair.random(), Keypair.random()];
  const [first, second] = given.length ? given : people.map((k) => k.publicKey());
  const run = await portico.preparePayments("base", [
    { to: first, amount },
    { to: second, amount, claimWithin: 600 },
  ]);
  log("total", run.total, "quotes", run.payments.map((p) => p.quote));
  await send(run.approve);
  const hashes = [];
  for (const p of run.payments) {
    hashes.push(await send(p.call));
    log("paid", `${portico.CHAINS.base.explorer}/tx/${hashes.at(-1)}`);
  }
  if (given.length) process.exit(0);

  const landed = await Promise.all(hashes.map((h, i) => sleep(i * 3000).then(() => portico.deliver(h, "base", { ...opts, onChange: (s) => log(`person ${i + 1}:`, s.state) }))));
  const [a, b] = landed;
  if (a.state !== "waiting" || b.state !== "waiting") throw new Error("Both payments should be waiting.");
  log("person 1 landed", a.links.landed);
  log("person 2 landed", b.links.landed, "| can go back at", b.refundableAt.toISOString());

  log("person 1 signs once", `${portico.STELLAR.explorer}/tx/${await portico.claim(a.id, portico.keySigner(people[0].secret()))}`);
  const claimed = await portico.status(hashes[0], "base");
  if (claimed.state !== "claimed") throw new Error(`Expected claimed, got ${claimed.state}.`);
  log("person 1 has", claimed.amount, "USDC");

  await portico.refund(b.id, opts).then(
    () => { throw new Error("An early refund went through."); },
    (e) => { if (e.code !== "too_early") throw e; log("an early refund is refused:", e.message); },
  );
  let s = b;
  while (!s.canRefund) {
    await sleep(Math.min(60_000, Math.max(3000, s.refundableAt - Date.now() + 3000)));
    s = await portico.status(hashes[1], "base");
  }
  log("person 2 never claimed: canRefund is true");
  let r = await portico.refund(b.id, opts);
  for (let i = 0; i < 20 && !r.done; i++) {
    log("on its way back, Circle is signing");
    await sleep(15_000);
    r = await portico.refund(b.id, { server, refundTx: r.refundTx });
  }
  for (let i = 0; i < 10 && s.state !== "refunded"; i++, await sleep(3000)) s = await portico.status(hashes[1], "base");
  if (s.state !== "refunded") throw new Error(`Expected refunded, got ${s.state}.`);
  log("back with the sender:", s.amount, "USDC to", s.refundTo, s.links.refunded);
  log("OK: one claimed, one refunded.");
} finally {
  await vite.close();
}
