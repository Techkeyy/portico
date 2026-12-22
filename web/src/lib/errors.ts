// Turn contract, host and wallet errors into sentences a person can act on.

/** From contracts/portico/src/types.rs (enum Error). Each says where the money is. */
export const CONTRACT_ERRORS: Record<number, string> = {
  1: "Portico could not read this Circle message, so it accepted nothing. No money moved on Stellar.",
  2: "Circle's mint gave Portico no USDC, so nothing was stored. If this payment was already processed, the money is in its record.",
  3: "That amount is not valid. No money moved.",
  4: "That recipient is not allowed. No money moved.",
  5: "Portico has no payment with that id. No money moved.",
  6: "This payment is no longer waiting: it was already delivered or sent back. Nothing more can be done with it.",
  7: "This payment has no recipient, so it cannot be claimed. The money is held and goes back to the sender.",
  8: "The claim window is still open, so the money cannot go back yet. It is held safely in Portico.",
  9: "Nothing needed doing for this payment, so nothing changed. The money is where it was.",
  10: "Portico has no fresh XLM price right now. No money moved. Try again in a few minutes.",
  11: "Portico does not hold enough earned USDC for that swap. No money moved.",
  12: "The claim window has closed, so no account can be opened from this payment now. The money can still be claimed or sent back.",
};

export function explainError(e: unknown): string {
  // Wallets often throw a plain object like {code, message, data}, not an Error.
  const said = (e as { message?: unknown } | null)?.message;
  const raw =
    typeof said === "string" && said
      ? said
      : typeof e === "string"
        ? e
        : (JSON.stringify(e) ?? "Something went wrong.");
  const m = raw.toLowerCase();
  const code = /error\(contract, #(\d+)\)/i.exec(raw);
  if (code) return CONTRACT_ERRORS[Number(code[1])] ?? `Portico refused this (contract error ${code[1]}).`;
  if (/base fee|fee per gas less|underpriced|fee cap less/.test(m))
    return "The network fee your wallet offered was a little too low, so nothing was sent. Try again.";
  if (m.includes("controller is locked") || m.includes("wallet is locked"))
    return "Your wallet is locked. Open it, unlock it, then try again.";
  if (
    m.includes("user declined") ||
    m.includes("user rejected") ||
    m.includes("rejected the request") ||
    m.includes("denied")
  )
    return "The signature was cancelled. Nothing was sent.";
  if (m.includes("account not found") || m.includes("does not exist") || m.includes("status code 404"))
    return "This Stellar account does not exist yet. It is created when the payment lands.";
  if (m.includes("trustline") && m.includes("missing")) return "This account cannot hold USDC yet. Claiming opens it.";
  if (m.includes("tx_bad_seq")) return "The account changed while signing. Try again.";
  if (m.includes("insufficient") || m.includes("underfunded") || m.includes("balance is not sufficient"))
    return "Not enough balance to cover this.";
  if (m.includes("already landed") || m.includes("already been")) return "This payment has already been processed.";
  if (m.includes("failed to fetch") || m.includes("networkerror") || m.includes("timeout") || m.includes("econn"))
    return "Network problem. Check your connection and try again.";
  if (m.includes("portico address is not set")) return "The Portico contract is not deployed for this build yet.";
  return raw.length > 200 ? raw.slice(0, 200) + "..." : raw;
}
