// Read-only checks against live testnet services (Soroban RPC, Horizon, Iris, Base). Sends nothing.
import { createServer } from "vite";
import { Keypair } from "@stellar/stellar-sdk";
const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
const L = (m) => vite.ssrLoadModule(`/src/lib/${m}.ts`);
try {
  const [cfg, st, base, iris, msg] = await Promise.all(["config","stellar","base","iris","message"].map(L));
  console.log("USDC decimals", await st.view(cfg.USDC_CONTRACT, "decimals"));
  console.log("USDC balance of messenger", await st.view(cfg.USDC_CONTRACT, "balance", st.addr(cfg.MESSENGER)));
  console.log("status random", await st.addressStatus(Keypair.random().publicKey()));
  console.log("status issuer", await st.addressStatus(st.USDC_ISSUER));
  console.log("status contract", await st.addressStatus(cfg.MESSENGER));
  console.log("status bad", await st.addressStatus("hello"));
  const refunds = await L("refunds");
  console.log("findRefundTx (unknown id, expect null)", await st.findRefundTx("0x" + "34".repeat(32)));
  const real = await st.paymentTxs("0x2f42d8b3c7cf2acf56aff11ad19a6375aeda15b1f088ddb652ec164a7b9a9c75");
  console.log("events of a real payment (kept by the RPC about 7 days after 2026-12-19)", real);
  console.log("usedNonces (unused, expect false)", await refunds.baseMinted("0x" + "56".repeat(32)));
  console.log("fast fee bps", await iris.fastFeeBps());
  console.log("iris unknown hash", await iris.fetchIris("0x" + "12".repeat(32)));
  const c = base.logsClient();
  console.log("transmitter code", (await c.getCode({ address: cfg.BASE_MESSAGE_TRANSMITTER }))?.length, "messenger code", (await c.getCode({ address: cfg.BASE_TOKEN_MESSENGER }))?.length);
  console.log("receipt missing", await base.readBaseReceipt("0x" + "12".repeat(32)));
  const head = await c.getBlockNumber();
  const { parseAbiItem } = await import("viem");
  const ev = parseAbiItem("event DepositForBurn(address indexed burnToken, uint256 amount, address indexed depositor, bytes32 mintRecipient, uint32 destinationDomain, bytes32 destinationTokenMessenger, bytes32 destinationCaller, uint256 maxFee, uint32 indexed minFinalityThreshold, bytes hookData)");
  let found = null;
  for (let i = 0n; i < 6n && !found; i++) {
    const to = head - i * 9000n;
    const logs = await c.getLogs({ address: cfg.BASE_TOKEN_MESSENGER, event: ev, fromBlock: to - 8999n, toBlock: to });
    console.log("burn logs in chunk", i, logs.length);
    found = logs.find((l) => l.args.destinationDomain === 27) ?? logs[logs.length - 1] ?? null;
  }
  if (found) {
    console.log("sample burn", found.transactionHash, "dest domain", found.args.destinationDomain);
    const r = await base.readBaseReceipt(found.transactionHash);
    console.log("receipt", r.kind, r.message ? r.message.length : null);
    const i = await iris.fetchIris(found.transactionHash);
    console.log("iris", i.status, i.nonce ?? "");
    if (r.message) { const m = msg.parseBurnMessage(r.message); console.log("parsed", { src: m.sourceDomain, dst: m.destinationDomain, nonce: m.nonce.slice(0,10), amount: m.amount, hookLen: m.hook.length }); }
    if (i.status === "complete") { const m = msg.parseBurnMessage(i.message); console.log("iris parsed", { nonce: m.nonce.slice(0,10), eventNonce: i.nonce.slice(0,10), amount: m.amount, fee: m.feeExecuted, hookLen: m.hook.length }); }
  }
} finally { await vite.close(); }
