// What happens to the same payment without Portico? Sends 0.2 test USDC from Base through Circle's own
// CctpForwarder to a never-used Stellar address, then asks Stellar what delivering it would do (simulation).
//   npm run compare        needs PRACTICE_BASE_KEY in .env.local
import { createServer } from "vite";
import { Keypair, nativeToScVal } from "@stellar/stellar-sdk";

const FORWARDER = "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ"; // Circle, Stellar testnet
const key = process.env.PRACTICE_BASE_KEY;
if (!key) throw new Error("Set PRACTICE_BASE_KEY (see .env.example).");
const vite = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: "custom",
  logLevel: "error",
  optimizeDeps: { noDiscovery: true },
});
try {
  const [cfg, st, base, iris, gasless, hook] = await Promise.all(
    ["config", "stellar", "evm", "iris", "gasless", "hook"].map((m) => vite.ssrLoadModule(`/src/lib/${m}.ts`)),
  );
  if (cfg.IS_MAINNET) throw new Error("This script spends test money only. Unset VITE_NETWORK.");
  const to = Keypair.random().publicKey();
  console.log("never-used address", to, "status:", await st.addressStatus(to));
  // 1. A plain transfer of Circle's USDC, simulated from the issuer, who can always pay.
  await st.view(cfg.USDC_CONTRACT, "transfer", st.addr(st.USDC_ISSUER), st.addr(to), st.i128(1_000000n)).then(
    () => console.log("plain transfer: would succeed"),
    (e) =>
      console.log(
        "plain transfer: fails:",
        /Error\(Contract, #\d+\)/.exec(e.message)?.[0],
        /"([^"]*(?:missing|trustline|account)[^"]*)"/i.exec(e.message)?.[1] ?? "",
      ),
  );
  // 2. Circle's forwarder, with the hook it documents: 24 zero bytes, version 0, length, address text.
  const text = new TextEncoder().encode(to);
  const h = new Uint8Array(32 + text.length);
  new DataView(h.buffer).setUint32(28, text.length);
  h.set(text, 32);
  const fwd = hook.bytesToHex(hook.addressToRaw(FORWARDER).raw);
  const amount6 = 200_000n;
  const burn = await gasless.burnGasless(key, {
    amount6,
    maxFee: iris.maxFeeFor(amount6, await iris.fastFeeBps()),
    threshold: cfg.FAST_THRESHOLD,
    mintRecipient: fwd,
    hook: hook.bytesToHex(h),
  });
  console.log("burn", base.txLink(burn));
  let m;
  for (let i = 0; i < 30 && m?.status !== "complete"; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    m = await iris.fetchIris(burn);
  }
  const bytes = (x) => nativeToScVal(hook.hexToBytes(x));
  await st.view(FORWARDER, "mint_and_forward", bytes(m.message), bytes(m.attestation)).then(
    () => console.log("Circle's forwarder: would succeed"),
    (e) => console.log("Circle's forwarder: fails:", e.message.slice(0, 700)),
  );
} finally {
  await vite.close();
}
