// Who may spend the relayer's fees, and how much. Used by land and refund, the two endpoints other apps can call.
import { HORIZON } from "../src/lib/config.js";
import { clientIp, limiter } from "./_http.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Everything together, in any 24 hours. Counted on Stellar, so a server restart does not reset it. */
export const DAY_TOTAL = 150;
/** Other apps stop here, so they can never use up what the site itself needs. */
export const DAY_OTHERS = 60;

// Per visitor, for landings and refunds together. In memory, so per server instance.
export const OTHERS_HOUR = 10;
export const OTHERS_DAY = 20;
const othersHour = limiter(OTHERS_HOUR, HOUR);
const othersDay = limiter(OTHERS_DAY, DAY);
const siteDay = limiter(40, DAY);

/** Any site may call, without cookies. The limits below are the protection, not the caller's name. */
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
};

export const preflight = () => new Response(null, { status: 204, headers: CORS });

export function open(r: Response): Response {
  for (const [k, v] of Object.entries(CORS)) r.headers.set(k, v);
  return r;
}

/** Pure: did our own page send this? A script can fake it, and then still meets the limits for our own page. */
export function fromOwnSite(req: Request): boolean {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Pure: how many of these transactions are less than 24 hours old. */
export function countRecent(records: { created_at: string }[], now: number): number {
  return records.filter((r) => now - Date.parse(r.created_at) < DAY).length;
}

async function relayedToday(relayer: string): Promise<number> {
  const r = await fetch(`${HORIZON}/accounts/${relayer}/transactions?order=desc&limit=200&include_failed=true`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`Horizon answered ${r.status}`);
  const j = (await r.json()) as { _embedded: { records: { created_at: string }[] } };
  return countRecent(j._embedded.records, Date.now());
}

/** A sentence saying why the relayer will not pay for this request, or null if it will. */
export async function refuse(
  req: Request,
  relayer: string,
  count: (relayer: string) => Promise<number> = relayedToday,
): Promise<string | null> {
  const own = fromOwnSite(req);
  const ip = clientIp(req);
  if (own ? !siteDay(ip) : !othersHour(ip) || !othersDay(ip))
    return "You have reached the limit for this server. Try again later, or submit it from your own Stellar account.";
  let used: number;
  try {
    used = await count(relayer);
  } catch {
    // The count is unknown. Our own page still has its hourly limits; everybody else waits.
    return own ? null : "This server cannot check its daily limit right now. Try again in a minute.";
  }
  return used >= (own ? DAY_TOTAL : DAY_OTHERS)
    ? "This server has reached its limit for today. Try again tomorrow, or submit it from your own Stellar account."
    : null;
}
