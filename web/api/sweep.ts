// GET with CRON_SECRET, once a day: land payments nobody has landed, and send back the ones nobody claimed in time.
// Finds them from the Base burn events that name our contract.
import { Keypair } from "@stellar/stellar-sdk";
import { BASE_TOKEN_MESSENGER, MIN_RELAY, PORTICO, portico } from "../src/lib/config.js";
import { addressToRaw, bytesToHex } from "../src/lib/hook.js";
import { logsClient } from "../src/lib/base.js";
import { fetchIris } from "../src/lib/iris.js";
import { keypairSigner, land, readPayment } from "../src/lib/stellar.js";
import { parseAbiItem } from "viem";
import { refundLeg } from "../src/lib/refunds.js";
import { checkMessage, tooSmall } from "./land.js";
import { refundable, sendBack } from "./refund.js";
import { bad, env, json } from "./_http.js";

const CHUNK = 9_000n; // the logs endpoint caps one getLogs call at 10000 blocks
const BLOCKS = 1_425_600n; // about 33 days of Base blocks (2 s each): the longest claim window is 30 days
const BUDGET_MS = 200_000; // stop starting new work here, under the 300 s limit. The next run continues

/** Pure: is the Authorization header the cron secret? Constant shape check, no secret in logs. */
export function authorized(header: string | null, secret: string | undefined): boolean {
  return !!secret && secret.length >= 16 && header === `Bearer ${secret}`;
}

export async function GET(req: Request): Promise<Response> {
  if (!authorized(req.headers.get("authorization"), process.env.CRON_SECRET)) return bad("Unauthorized.", 401);
  if (!portico()) return json({ landed: [], note: "Portico is not deployed for this build yet." });
  const c = logsClient();
  const head = await c.getBlockNumber();
  const me = bytesToHex(addressToRaw(PORTICO).raw) as `0x${string}`;
  const event = parseAbiItem("event DepositForBurn(address indexed burnToken, uint256 amount, address indexed depositor, bytes32 mintRecipient, uint32 destinationDomain, bytes32 destinationTokenMessenger, bytes32 destinationCaller, uint256 maxFee, uint32 indexed minFinalityThreshold, bytes hookData)");
  const start = head > BLOCKS ? head - BLOCKS : 0n;
  const ranges: bigint[] = [];
  for (let from = start; from <= head; from += CHUNK) ranges.push(from);
  const burns: { hash: string; block: bigint }[] = [];
  const scan = async () => {
    for (let from = ranges.shift(); from !== undefined; from = ranges.shift()) {
      const to = from + CHUNK - 1n > head ? head : from + CHUNK - 1n;
      const logs = await c.getLogs({ address: BASE_TOKEN_MESSENGER, event, fromBlock: from, toBlock: to });
      for (const l of logs) if (l.args.mintRecipient?.toLowerCase() === me) burns.push({ hash: l.transactionHash, block: l.blockNumber });
    }
  };
  await Promise.all(Array.from({ length: 6 }, scan));
  burns.sort((x, y) => (x.block < y.block ? 1 : -1)); // newest first
  const relayer = keypairSigner(Keypair.fromSecret(env("RELAYER_STELLAR_SECRET")));
  const landed: string[] = [];
  const returned: string[] = [];
  const skipped: string[] = [];
  const stopAt = Date.now() + BUDGET_MS;
  let left = 0;
  for (const { hash } of burns) {
    if (Date.now() > stopAt) {
      left++;
      continue;
    }
    try {
      const iris = await fetchIris(hash);
      if (iris.status !== "complete" || checkMessage(iris.message, PORTICO) || tooSmall(iris.message)) continue;
      const p = await readPayment(iris.nonce);
      if (!p) {
        await land(iris.message, iris.attestation, relayer);
        landed.push(hash);
        continue;
      }
      if (p.amount < MIN_RELAY) continue; // too small for the relayer to carry
      const can = refundable(p, Math.floor(Date.now() / 1000));
      // "done" means Stellar released it. Make sure Base minted it too, while the event is still there to find.
      const unfinished = can === "done" && (await refundLeg(iris.nonce, p)).minted === "no";
      if (can !== "yes" && !unfinished) continue;
      const r = await sendBack(iris.nonce, p);
      (r.status === 200 ? returned : skipped).push(hash);
    } catch {
      skipped.push(hash);
    }
  }
  return json({ seen: burns.length, landed, returned, skipped, left });
}
