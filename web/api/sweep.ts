// GET with CRON_SECRET: land any recent burns to Portico that nobody has landed yet.
// Finds them from Iris by listing the Base burn transactions to our contract in recent blocks.
import { Keypair } from "@stellar/stellar-sdk";
import { BASE_TOKEN_MESSENGER, MIN_RELAY, PORTICO, portico } from "../src/lib/config.js";
import { addressToRaw, bytesToHex } from "../src/lib/hook.js";
import { logsClient } from "../src/lib/base.js";
import { fetchIris } from "../src/lib/iris.js";
import { keypairSigner, land, readPayment } from "../src/lib/stellar.js";
import { parseAbiItem } from "viem";
import { baseToStellar } from "../src/lib/amounts.js";
import { parseBurnMessage } from "../src/lib/message.js";
import { checkMessage } from "./land.js";
import { bad, env, json } from "./_http.js";

const CHUNK = 9_000n; // the logs endpoint caps one getLogs call at 10000 blocks
const BLOCKS = 43_200n; // about one day of Base blocks (2 s each)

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
  const logs = [];
  const start = head > BLOCKS ? head - BLOCKS : 0n;
  for (let from = start; from <= head; from += CHUNK) {
    const to = from + CHUNK - 1n > head ? head : from + CHUNK - 1n;
    logs.push(...(await c.getLogs({ address: BASE_TOKEN_MESSENGER, event, fromBlock: from, toBlock: to })));
  }
  const relayer = keypairSigner(Keypair.fromSecret(env("RELAYER_STELLAR_SECRET")));
  const landed: string[] = [];
  const skipped: string[] = [];
  for (const l of logs) {
    if (l.args.mintRecipient?.toLowerCase() !== me) continue;
    try {
      const iris = await fetchIris(l.transactionHash);
      if (iris.status !== "complete" || checkMessage(iris.message, PORTICO)) continue;
      const m = parseBurnMessage(iris.message);
      if (baseToStellar(m.amount - m.feeExecuted) < MIN_RELAY) continue; // too small for the relayer to carry
      if (await readPayment(iris.nonce)) continue;
      await land(iris.message, iris.attestation, relayer);
      landed.push(l.transactionHash);
    } catch {
      skipped.push(l.transactionHash);
    }
  }
  return json({ landed, skipped });
}
