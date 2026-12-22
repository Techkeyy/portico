// POST {to}: the server's test wallet sends 1 test USDC from Base to a brand new Stellar address.
import { StrKey } from "@stellar/stellar-sdk";
import type { Hex } from "viem";
import { planBurn } from "../src/lib/evm.js";
import { IS_MAINNET, PORTICO, portico } from "../src/lib/config.js";
import { explainError } from "../src/lib/errors.js";
import { burnGasless, evmAddress, usdcBalance } from "../src/lib/gasless.js";
import { addressStatus } from "../src/lib/stellar.js";
import { bad, clientIp, env, isG, json, limiter, readJson } from "./_http.js";

export const AMOUNT6 = 1_000000n; // 1 test USDC
const FLOOR6 = 3_000000n; // keep the wallet above this: gas is paid in USDC too
const perIp = limiter(2, 60 * 60 * 1000);
const global = limiter(30, 60 * 60 * 1000);

export async function POST(req: Request): Promise<Response> {
  if (IS_MAINNET) return bad("Practice payments are on testnet only.", 404); // never give away real money
  const body = await readJson(req);
  if (!body || !isG(body.to) || !StrKey.isValidEd25519PublicKey(body.to))
    return bad('Send {"to": "G..."} with a Stellar address.');
  if (!portico()) return bad("Portico is not deployed for this build yet.", 503);
  if (!perIp(clientIp(req))) return bad("Practice payments are limited. Try again in an hour.", 429);
  if (!global("all")) return bad("Practice payments are busy right now. Try again later.", 429);
  try {
    if ((await addressStatus(body.to)) !== "missing")
      return bad("Practice payments go to a new address only. This one already exists.", 422);
    const key = env("PRACTICE_BASE_KEY") as Hex;
    if ((await usdcBalance(evmAddress(key))) < FLOOR6 + AMOUNT6)
      return bad("The practice wallet is empty. Try again later.", 503);
    const plan = await planBurn({ to: body.to, amount6: AMOUNT6, maxCharge7: 1_0000000n }); // charge at most 1 USDC (the setup costs far less)
    const burn = await burnGasless(key, plan);
    return json({ burn, to: body.to, portico: PORTICO });
  } catch (e) {
    return bad(explainError(e), 502);
  }
}
