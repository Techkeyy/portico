// GET with CRON_SECRET, once a day: land payments nobody has landed, and send back the ones nobody claimed in time.
// Finds them from the burn events that name our contract, on every chain Portico takes payments from.
import { MIN_RELAY, PORTICO, SOURCES, portico, type Source } from "../src/lib/config.js";
import { networkNow } from "../src/lib/clock.js";
import { addressToRaw, bytesToHex } from "../src/lib/hook.js";
import { logsClient } from "../src/lib/evm.js";
import { fetchIris } from "../src/lib/iris.js";
import { land, readPayment } from "../src/lib/stellar.js";
import { parseAbiItem } from "viem";
import { refundLeg } from "../src/lib/refunds.js";
import { checkMessage, tooSmall } from "./land.js";
import { refundable, sendBack } from "./refund.js";
import { bad, json, stellarRelayer } from "./_http.js";

const DAYS = 33; // the longest claim window is 30 days
// From the start of the run, scans included. One refund can take about 150 s more, so this stays under
// Vercel's 300 s limit. The next run continues where this one stopped.
const BUDGET_MS = 140_000;

/** Pure: is the Authorization header the cron secret? Constant shape check, no secret in logs. */
export function authorized(header: string | null, secret: string | undefined): boolean {
  return !!secret && secret.length >= 16 && header === `Bearer ${secret}`;
}

/** Pure: the block ranges covering `days` back from `head`, in chunks the endpoint accepts. */
export function ranges(head: bigint, s: Pick<Source, "logChunk" | "blockSecs">, days = DAYS): [bigint, bigint][] {
  const blocks = BigInt(Math.ceil((days * 86400) / s.blockSecs));
  const out: [bigint, bigint][] = [];
  for (let from = head > blocks ? head - blocks : 0n; from <= head; from += s.logChunk)
    out.push([from, from + s.logChunk - 1n > head ? head : from + s.logChunk - 1n]);
  return out;
}

const event = parseAbiItem(
  "event DepositForBurn(address indexed burnToken, uint256 amount, address indexed depositor, bytes32 mintRecipient, uint32 destinationDomain, bytes32 destinationTokenMessenger, bytes32 destinationCaller, uint256 maxFee, uint32 indexed minFinalityThreshold, bytes hookData)",
);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Free endpoints refuse bursts. Try again with a growing pause before giving up on a range. */
export async function withRetry<T>(f: () => Promise<T>, tries = 4, pauseMs = 1500): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await f();
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(pauseMs * i);
    }
  }
}

type Found = { hash: string; block: bigint; at: number; source: Source };

/** Every burn on chain `s` in the last 33 days that mints to Portico, and how many ranges could not be read. */
async function scanChain(s: Source, me: string): Promise<{ found: Found[]; failed: number }> {
  const c = logsClient(s);
  const head = await c.getBlockNumber();
  const todo = ranges(head, s);
  const found: Found[] = [];
  let failed = 0;
  const work = async () => {
    for (let r = todo.shift(); r !== undefined; r = todo.shift()) {
      const [from, to] = r;
      // A range that still fails is counted and skipped: what the other ranges found is kept.
      const logs = await withRetry(() =>
        c.getLogs({ address: s.tokenMessenger, event, fromBlock: from, toBlock: to }),
      ).catch(() => (failed++, []));
      // Newest first across chains: estimate the age from the block distance.
      for (const l of logs)
        if (l.args.mintRecipient?.toLowerCase() === me)
          found.push({
            hash: l.transactionHash,
            block: l.blockNumber,
            at: Number(head - l.blockNumber) * s.blockSecs,
            source: s,
          });
    }
  };
  await Promise.all(Array.from({ length: s.logWorkers }, work));
  return { found, failed };
}

export async function GET(req: Request): Promise<Response> {
  const stopAt = Date.now() + BUDGET_MS;
  if (!authorized(req.headers.get("authorization"), process.env.CRON_SECRET)) return bad("Unauthorized.", 401);
  if (!portico()) return json({ landed: [], note: "Portico is not deployed for this build yet." });
  const me = bytesToHex(addressToRaw(PORTICO).raw).toLowerCase();
  // One chain that cannot be read must not stop the others. It is named in the answer instead.
  const scans = await Promise.allSettled(SOURCES.map((s) => scanChain(s, me)));
  // Chains not fully read are named in the answer, with how many ranges were missed ("all" if the chain did not answer).
  const unscanned: Record<string, number | "all"> = {};
  scans.forEach((r, i) => {
    if (r.status === "rejected") unscanned[SOURCES[i].key] = "all";
    else if (r.value.failed) unscanned[SOURCES[i].key] = r.value.failed;
  });
  const burns = scans.flatMap((r) => (r.status === "fulfilled" ? r.value.found : []));
  burns.sort((x, y) => x.at - y.at); // newest first
  const relayer = stellarRelayer();
  const landed: string[] = [];
  const returned: string[] = [];
  const skipped: string[] = [];
  let left = 0;
  for (const { hash, source } of burns) {
    if (Date.now() > stopAt) {
      left++;
      continue;
    }
    try {
      const iris = await fetchIris(hash, undefined, source.domain);
      if (iris.status !== "complete" || checkMessage(iris.message, PORTICO) || tooSmall(iris.message)) continue;
      const p = await readPayment(iris.nonce);
      if (!p) {
        await land(iris.message, iris.attestation, relayer);
        landed.push(hash);
        continue;
      }
      if (p.amount < MIN_RELAY) continue; // too small for the relayer to carry
      const can = refundable(p, networkNow());
      // "done" means Stellar released it. Make sure the sender's chain minted it too, while the event is still there to find.
      const unfinished = can === "done" && (await refundLeg(iris.nonce, p)).minted === "no";
      if (can !== "yes" && !unfinished) continue;
      const r = await sendBack(iris.nonce, p);
      (r.status === 200 ? returned : skipped).push(hash);
    } catch {
      skipped.push(hash);
    }
  }
  return json({ seen: burns.length, landed, returned, skipped, left, unscanned });
}
