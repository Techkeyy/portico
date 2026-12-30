// POST {id, refundTx?}: refund an expired payment on Stellar, then finish on the sender's chain with the relayer.
// The refund transaction is found from the contract event; refundTx is only a fallback for old refunds.
import { encodeFunctionData, parseAbi, type Hex } from "viem";
import { DOMAIN_STELLAR, MIN_RELAY, portico, sourceByDomain } from "../src/lib/config.js";
import { networkNow } from "../src/lib/clock.js";
import { explainError } from "../src/lib/errors.js";
import { sendCalls } from "../src/lib/gasless.js";
import { fetchIris } from "../src/lib/iris.js";
import { checkRefundMessage, refundMinted } from "../src/lib/refunds.js";
import { fmtStellar } from "../src/lib/amounts.js";
import { findRefundTx, readPayment, refund, type Payment } from "../src/lib/stellar.js";
import { open, preflight, refuse } from "./_limits.js";
import { bad, clientIp, env, isPaymentId, json, limiter, readJson, stellarRelayer } from "./_http.js";

const receiveAbi = parseAbi(["function receiveMessage(bytes message, bytes attestation) returns (bool)"]);

// Every refund costs the relayer fees on both chains. Best effort per server instance.
// Looking a payment up is cheap for us but not free for Circle and the public endpoints we ask.
const lookups = limiter(30, 60 * 1000);
const perIp = limiter(20, 60 * 60 * 1000);
const global = limiter(120, 60 * 60 * 1000);

/** Pure: can the contract refund this right now? */
export function refundable(
  p: { status: string; to: string | null; deadline: number },
  now: number,
): "yes" | "done" | "early" | "delivered" {
  if (p.status === "Refunded") return "done";
  if (p.status === "Delivered") return "delivered";
  return p.to === null || now >= p.deadline ? "yes" : "early";
}

/** Other apps may call this from a browser (see _limits.ts). */
export const OPTIONS = preflight;
export const POST = async (req: Request): Promise<Response> => open(await handle(req));

async function handle(req: Request): Promise<Response> {
  const body = await readJson(req);
  if (!body || !isPaymentId(body.id)) return bad('Send {"id": "0x..."} with the payment id.');
  if (
    body.refundTx !== undefined &&
    !(typeof body.refundTx === "string" && /^(0x)?[0-9a-fA-F]{64}$/.test(body.refundTx))
  )
    return bad("refundTx is not a transaction hash.");
  if (!portico()) return bad("Portico is not deployed for this build yet.", 503);
  if (!lookups(clientIp(req))) return bad("Too many requests. Try again in a minute.", 429);
  try {
    const p = await readPayment(body.id);
    if (!p) return bad("No such payment.", 404);
    const can = refundable(p, networkNow());
    if (can === "delivered") return bad("This payment was already delivered, so it cannot be refunded.", 409);
    if (can === "early") return json({ error: "The claim window is still open.", deadline: p.deadline }, 409);
    if (p.amount < MIN_RELAY)
      return bad(
        `This payment is under ${fmtStellar(MIN_RELAY)} USDC, which is too small for Portico to submit for you. Anyone can still submit the refund themselves.`,
        422,
      );
    if (!perIp(clientIp(req)) || !global("all")) return bad("Too many refunds right now. Try again later.", 429);
    const no = await refuse(req, stellarRelayer().publicKey);
    if (no) return bad(no, 429);
    return await sendBack(body.id, p, typeof body.refundTx === "string" ? body.refundTx : null);
  } catch (e) {
    return bad(explainError(e), 502);
  }
}

/** Refund a payment that can go back, or finish the sender's side of one that already left Stellar. Used by the daily sweep too. */
export async function sendBack(id: string, p: Payment, givenTx: string | null = null): Promise<Response> {
  if (p.status === "Waiting") {
    const done = await refund(id, stellarRelayer());
    if (p.origin.kind === "stellar") return json({ status: "refunded", stellarTx: done.hash });
    return finish(p, id, done.hash);
  }
  if (p.origin.kind === "stellar") return json({ status: "refunded" });
  // Already refunded on Stellar: find the transaction ourselves, or use the one the caller pasted.
  const stellarTx = (await findRefundTx(id).catch(() => null)) ?? givenTx;
  if (!stellarTx)
    return json(
      {
        status: "refunded",
        note: "The refund transaction is too old to look up. Pass refundTx to finish on the sender's chain.",
      },
      202,
    );
  return finish(p, id, stellarTx);
}

/** Wait briefly for Circle, check the message is Portico's refund of this payment, then mint on the sender's chain. */
async function finish(p: Payment, id: string, stellarTx: string): Promise<Response> {
  let iris = await fetchIris(stellarTx, undefined, DOMAIN_STELLAR);
  for (let i = 0; i < 8 && iris.status !== "complete"; i++) {
    await new Promise((r) => setTimeout(r, 4000));
    iris = await fetchIris(stellarTx, undefined, DOMAIN_STELLAR);
  }
  if (iris.status !== "complete") return json({ status: "attesting", stellarTx }, 202);
  const why = checkRefundMessage(iris.message, p);
  if (why) return bad(why, 422); // a foreign or altered message never gets our gas
  const home = p.origin.kind === "cctp" ? sourceByDomain(p.origin.domain) : undefined;
  if (!home) return bad("This payment came from a chain Portico does not relay to.", 422); // checkRefundMessage already refuses this
  if (await refundMinted(iris.nonce, home.domain)) return json({ status: "refunded", stellarTx, already: true });
  try {
    const data = encodeFunctionData({
      abi: receiveAbi,
      functionName: "receiveMessage",
      args: [iris.message as Hex, iris.attestation as Hex],
    });
    const mintTx = await sendCalls(env("RELAYER_BASE_KEY") as Hex, [{ to: home.transmitter, data }], home);
    return json({ status: "refunded", stellarTx, mintTx, chain: home.key });
  } catch (e) {
    return json(
      {
        status: "refunding",
        stellarTx,
        note: `Stellar side refunded. ${home.name} side not confirmed: ` + explainError(e),
      },
      202,
    );
  }
}
