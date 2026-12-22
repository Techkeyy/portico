# Portico contract spec

**One sentence:** USDC sent to a Stellar address that cannot hold it yet lands in Portico, which sets the address up out of the payment, holds the money until the recipient signs once, and sends it back if they never do.

Units: USDC and XLM both have 7 decimals on Stellar. CCTP messages carry USDC with 6.

## Constants

| Name | Value | Why |
|---|---|---|
| `TARGET_XLM` | 2 XLM | 1 base reserve + 0.5 trustline reserve + 0.5 for fees |
| `tip` | set at deployment (testnet 0.2 XLM) | repays whoever submits the landing. Storage costs differ between networks, so it is measured on each one |
| `MARKUP_BPS` | 10500 | 5% over the oracle price, the same rate `refill` pays, so the float breaks even at a steady price |
| `MAX_PRICE_AGE` | 1800 s | Reflector updates every 300 s |
| `MIN_WINDOW` / `MAX_WINDOW` / `DEFAULT_WINDOW` | 600 s / 30 days / 7 days | claim window, chosen by the sender |

## Constructor

`__constructor(transmitter, messenger, usdc, xlm, oracle, tip)`: Circle MessageTransmitter, Circle TokenMessengerMinter, USDC token, native XLM token, Reflector. Never changeable. **No admin, no pause, no upgrade, no withdrawal function.**

## Hook data (written by the sender on the origin chain)

Fixed length, 109 bytes, big endian:

| Bytes | Field |
|---|---|
| 0..24 | zero (opts out of Circle's own forwarding) |
| 24..28 | u32 version = 1 |
| 28..32 | u32 length of what follows = 77 |
| 32 | kind: 0 = account (G), 1 = contract (C) |
| 33..65 | recipient, 32 raw bytes |
| 65..97 | refund address on the origin chain, 32 bytes; all zero means the CCTP `messageSender` |
| 97..105 | u64 `max_charge`, 7 decimals, the most USDC the setup may take. 0 means never charge |
| 105..109 | u32 claim window in seconds; 0 means default; otherwise clamped to MIN..MAX |

Recipient and refund bytes are raw so a bad string can never trap the landing. Hook data that does not match exactly (length, version, inner length, kind), or that names Portico itself or the USDC contract as recipient, is **not** an error: the payment is stored with no recipient and can be refunded at once to `messageSender`.

## State

`Payment { to: Option<Address>, amount: i128 (what the recipient gets, after any charge), charge: i128, max_charge: i128, origin: Origin, deadline: u64, status: Status }`
`Origin = Cctp(u32 domain, BytesN<32> refund_to) | Stellar(Address)`
`Status = Waiting | Delivered | Refunded`

Persistent storage by `id: BytesN<32>`. CCTP payments use the message nonce; `send` uses `sha256("portico" || counter as u64 big endian)`. Records are kept after completion as a receipt. Instance storage: the five addresses, `tip`, `counter`, and `till` (USDC earned from charges; never includes waiting money). Storage: a new payment prepays rent until one day past its deadline, paid by the submitter. The contract itself is prepaid to the network maximum at deployment and anyone can extend it. Entries that expire are archived by Stellar, not deleted, and the next call restores them.

**Invariant: USDC balance of the contract >= till + sum of every Waiting payment's amount.**

## Functions

All are callable by anyone; only `send`, `claim` and `refill` need a signature.

1. `land(message, attestation, relayer) -> BytesN<32>`: check message and burn message lengths, message recipient == messenger, mint recipient == Portico. Call `transmitter.receive_message(self, message, attestation)`. `minted` = USDC balance difference; must be > 0. Create the payment, then `settle`.
2. `send(from, to, amount, max_charge, window, relayer) -> BytesN<32>`: `from` signs. Same thing for a sender already on Stellar. `to` must not be Portico or the USDC contract.
3. `settle` (internal): `try_transfer` the USDC to the recipient. Success: Delivered. Failure: stays Waiting, then `set_up`. A failed delivery or setup never reverts a landing.
4. `set_up` (internal, at most once per payment, only for G recipients): `have` = 0 if the account does not exist, else its XLM balance. `need = TARGET_XLM - have`; nothing to do if `need <= 0`. `charge = ceil((need + tip) * price * 1.05)`. Skip, without failing, when: the price is missing, not positive, in the future or older than MAX_PRICE_AGE; the contract's XLM balance is below `need + tip`; `charge > max_charge`; `charge >= amount`. Otherwise send `need` XLM to the recipient (this creates the account), `tip` to `relayer` with `try_transfer` (if it fails the tip stays in the float), move `charge` from the payment to `till`.
5. `activate(id, relayer)`: retry `set_up` for a Waiting payment that has not been set up, and pay `relayer` the tip. Errors if nothing was done. It has no deadline check, see the known limits.
6. `claim(id) -> i128`: the recipient signs. Calls `usdc.trust(to)` then delivers. This is the single signature.
7. `deliver(id) -> i128`: no signature. Works once the recipient can hold USDC. Only ever pays `to`.
8. `refund(id)`: only Waiting, and only when `now >= deadline` (or no recipient). `Stellar(from)`: transfer back. `Cctp(domain, refund_to)`: `messenger.deposit_for_burn(self, amount, domain, refund_to, usdc, zero destination caller, max_fee, 2000)`, with `max_fee` 0 unless the messenger has a minimum fee. CCTP has 6 decimals, so up to 0.0000009 USDC of dust moves to `till`.
9. `refill(from, xlm_amount) -> i128`: `from` signs. Anyone sells XLM to Portico for USDC out of `till` at oracle price x 1.05, rounded down. Errors if the price is stale or `till` is too small.
10. Views: `payment(id) -> Option<Payment>`, `quote(to, amount) -> Quote { need_xlm, charge, receive, price, price_time, can_set_up }` (it assumes the recipient cannot hold USDC yet; a ready address is paid in full, whatever the quote says), `stats() -> { float_xlm, till, tip }`.

A claim after the deadline still works until somebody refunds.

Donations: XLM sent to the contract joins the float for good.

## Errors

| Code | Name | Meaning |
|---|---|---|
| 1 | `BadMessage` | Not a Circle burn message that mints to Portico |
| 2 | `NothingMinted` | Circle accepted the message but no USDC arrived |
| 3 | `BadAmount` | An amount is zero or negative |
| 4 | `BadRecipient` | `send` to Portico itself or to the USDC contract |
| 5 | `NoPayment` | No payment has this id |
| 6 | `NotWaiting` | Already delivered or refunded |
| 7 | `NoRecipient` | The hook data was damaged, so the payment can only go back |
| 8 | `TooEarly` | The claim window is still open |
| 9 | `NothingDone` | `activate` had nothing to do |
| 10 | `BadPrice` | No fresh price for `refill` |
| 11 | `TillTooSmall` | `refill` asks for more USDC than the contract has earned |

## Payoff table

Every row has a test, named `row_...` in [`src/test/payoff.rs`](../contracts/portico/src/test/payoff.rs).

| Ending | Recipient | Sender | Landing submitter |
|---|---|---|---|
| Recipient can already hold USDC | full amount | done | nothing |
| C recipient | full amount | done | nothing |
| New account, claimed | amount - charge, plus 2 XLM | done | the tip |
| New account, trustline opened elsewhere, then `deliver` | same | done | the tip |
| Existing account, low XLM, no trustline | amount - smaller charge, topped up to 2 XLM | done | the tip |
| Existing account with 2 XLM or more, no trustline | full amount after claim | done | nothing |
| Set up, never claimed | keeps the XLM | amount - charge back | the tip |
| Not set up (stale price, empty float, charge over max, payment too small), never claimed | nothing | full amount back | nothing |
| Same, later `activate`d | as a new account | done | the tip |
| Bad hook data | nothing | full amount back, at once | nothing |
| Late claim before anyone refunds | paid | done | as above |

## Known limits

- The sender trusts Circle's attestation and Reflector's price. USDC is treated as 1 USD.
- Nobody is forced to submit a landing or refund. Anyone can.
- If XLM rises between charge and refill, the float shrinks.
- A recipient can keep the XLM and never claim.
- An account holding 2 XLM or more that is fully tied up in reserves cannot open a trustline; it is refunded.
- The burn on the origin chain must name Portico as destination caller. If it does not, anyone can mint it around `land`, and that USDC is stranded in the contract. The site always sets it.
- Refunds go to the 32-byte address the sender gave. On chains where USDC needs a token account, the sender must give that account.
- `activate` works after the deadline too, as long as nobody has refunded. So on a payment that was never set up, a stranger can still open the account late and take the tip, and the sender gets back the amount minus the charge. The loss is never more than the `max_charge` the sender chose, and a payment that was already set up is not affected. The fix is one deadline check, for the next deployment. Test: `a_late_activate_costs_the_sender_the_charge_and_no_more`.
- A recipient that is a contract is paid at once. If that contract cannot move tokens, the money stays in it.
- The float buys and sells at a price up to 30 minutes old. A move of more than 5% inside that time can be traded against the float or the till. The loss is limited to those two balances and never touches waiting money.
