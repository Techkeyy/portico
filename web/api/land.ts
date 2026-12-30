// POST {burn}: fetch the attested message from Iris, check it names Portico, then submit `land`.
import { MIN_RELAY, PORTICO, SOURCES, portico, sourceByKey } from "../src/lib/config.js";
import { baseToStellar, fmtStellar } from "../src/lib/amounts.js";
import { addressToRaw } from "../src/lib/hook.js";
import { fetchIris, fetchIrisAny } from "../src/lib/iris.js";
import { eq, parseBurnMessage } from "../src/lib/message.js";
import { land, readPayment } from "../src/lib/stellar.js";
import { explainError } from "../src/lib/errors.js";
import { open, preflight, refuse } from "./_limits.js";
import { bad, clientIp, isTxHash, json, limiter, readJson, stellarRelayer } from "./_http.js";

// Every landing costs the relayer a fee. Best effort per server instance; anyone can still land a payment themselves.
// Looking a payment up is cheap for us but not free for Circle and the public endpoints we ask.
const lookups = limiter(30, 60 * 1000);
const perIp = limiter(20, 60 * 60 * 1000);
const global = limiter(120, 60 * 60 * 1000);

/** Pure: does this message belong to us? Returns a refusal sentence, or null if fine. */
export function checkMessage(messageHex: string, porticoId: string): string | null {
  let m;
  try {
    m = parseBurnMessage(messageHex);
  } catch {
    return "That is not a Circle burn message.";
  }
  const me = addressToRaw(porticoId).raw;
  if (!eq(m.mintRecipient, me)) return "This burn does not mint to Portico.";
  if (!eq(m.destinationCaller, me)) return "This burn does not name Portico as the only caller.";
  return null;
}

/** Pure: is the minted amount below the relayer's minimum? */
export function tooSmall(messageHex: string): boolean {
  const m = parseBurnMessage(messageHex);
  return baseToStellar(m.amount - m.feeExecuted) < MIN_RELAY;
}

/** Other apps may call this from a browser (see _limits.ts). */
export const OPTIONS = preflight;
export const POST = async (req: Request): Promise<Response> => open(await handle(req));

async function handle(req: Request): Promise<Response> {
  const body = await readJson(req);
  if (!body || !isTxHash(body.burn))
    return bad(
      'Send {"burn": "0x..."} with the payment\'s transaction hash, and optionally {"from": "base"} for its chain.',
    );
  if (!portico()) return bad("Portico is not deployed for this build yet.", 503);
  if (!lookups(clientIp(req))) return bad("Too many requests. Try again in a minute.", 429);
  try {
    // Circle's message names the source chain itself, so a wrong "from" only costs a lookup on every chain.
    const from = sourceByKey(typeof body.from === "string" ? body.from : null);
    const hinted = from ? await fetchIris(body.burn, undefined, from.domain).catch(() => null) : null;
    const iris =
      hinted && hinted.status !== "none"
        ? hinted
        : await fetchIrisAny(
            body.burn,
            SOURCES.map((s) => s.domain),
          );
    if (iris.status === "none") return bad("Circle has not seen this transaction yet.", 404);
    if (iris.status !== "complete") return json({ status: "pending" }, 202);
    const why = checkMessage(iris.message, PORTICO);
    if (why) return bad(why, 422);
    if (tooSmall(iris.message))
      return bad(
        `This payment is under ${fmtStellar(MIN_RELAY)} USDC, which is too small for Portico to submit for you. Anyone can still submit it themselves.`,
        422,
      );
    const id = iris.nonce;
    const existing = await readPayment(id);
    if (existing) return json({ status: "landed", id, already: true });
    if (!perIp(clientIp(req)) || !global("all")) return bad("Too many landings right now. Try again later.", 429);
    const relayer = stellarRelayer();
    const no = await refuse(req, relayer.publicKey);
    if (no) return bad(no, 429);
    try {
      const r = await land(iris.message, iris.attestation, relayer);
      return json({ status: "landed", id: r.id ?? id, tx: r.hash, already: false });
    } catch (e) {
      // A concurrent request may have landed it first. That is success.
      if (await readPayment(id).catch(() => null)) return json({ status: "landed", id, already: true });
      throw e;
    }
  } catch (e) {
    return bad(explainError(e), 502);
  }
}
