// Small helpers shared by the endpoints. Web standard Request/Response, as Vercel's Node runtime supports.
import { Keypair } from "@stellar/stellar-sdk";
import { keypairSigner } from "../src/lib/stellar.js";

export const json = (body: unknown, status = 200) =>
  new Response(
    JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v)),
    {
      status,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    },
  );

export const bad = (message: string, status = 400) => json({ error: message }, status);

/** Read a small JSON object body. Returns null if it is not one. */
export async function readJson(req: Request, maxBytes = 4096): Promise<Record<string, unknown> | null> {
  const text = await req.text();
  if (text.length > maxBytes) return null;
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export const clientIp = (req: Request) => (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";

export const isTxHash = (v: unknown): v is string => typeof v === "string" && /^0x[0-9a-fA-F]{64}$/.test(v);
export const isPaymentId = isTxHash;
export const isG = (v: unknown): v is string => typeof v === "string" && /^G[A-Z2-7]{55}$/.test(v);

export function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not configured`);
  return v;
}

/** The key that submits landings and refunds on Stellar. */
export const stellarRelayer = () => keypairSigner(Keypair.fromSecret(env("RELAYER_STELLAR_SECRET")));

/** Best effort, in memory: per-key hits inside a rolling window. Resets on a cold start. */
export function limiter(max: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (key: string, now = Date.now()): boolean => {
    const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.set(key, recent);
    return true;
  };
}
