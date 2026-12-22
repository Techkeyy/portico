# Security pass before deployment

2026-12-19. My own review, not an outside audit, updated 2026-12-22. Wasm hash `8250e78098e7b50572ae37c7c8521f61e2bb10fe61039163dbfbd393c212ed08`, built with stellar CLI 30.1.0.

**Known way to take a waiting payment: none.** One open finding can cost the sender the setup charge, see below.

| Question | Answer | Evidence |
|---|---|---|
| Can I, or anyone, withdraw waiting money? | No. The contract has ten functions besides its constructor; none is an admin, pause, upgrade or withdrawal function | exported function list, `lib.rs` |
| Can somebody else claim? | No, the recipient must sign, once | `claim_by_a_non_recipient_fails`, `claim_needs_only_the_recipients_one_signature` |
| Can a payment be paid twice? | No. `claim`, `deliver` and `refund` save the new status before money moves, a landed message cannot be used again, and a failure undoes the whole transaction | `claim_deliver_refund_twice`, `landing_the_same_message_twice_fails` |
| Can a refund come early, or go elsewhere? | No. It goes to the address the sender chose | `refund_one_second_early_fails`, `explicit_refund_address_is_used` |
| Can price trouble trap a payment? | No. Setup is skipped, the payment waits, the refund still works | `missing_zero_negative_and_broken_prices_skip_without_failing`, `row_not_set_up_*` |
| Can the setup cost more than the sender agreed? | No | `charge_equal_to_max_works_one_over_skips` |
| Can a submitter hide the recipient's USDC line to force a paid setup? | No. Reading an entry that the transaction did not declare aborts all of it. Checked by reading the source, not by a test | `soroban-env-host` 30.0.1, `host/error.rs` `is_recoverable` |
| Can broken hook data trap money? | No. It becomes refundable at once | `every_malformed_shape_becomes_refundable` |
| Can a failing Circle lose a refund? | No. Nothing changes and it can be tried again | `a_refund_that_circle_refuses_changes_nothing_and_works_later` |
| Could a future Circle minimum fee block refunds? | No for amounts above 0.000002 USDC. Circle quotes the fee on the same rounded amount it later checks | Circle `token-messenger-minter-v2`, `get_min_fee_amount`; `a_minimum_fee_at_circle_is_offered_on_refund` |
| Does the contract always hold what it owes? | Yes in 4 runs of 250 random steps, checked after every step | `balance_always_covers_till_plus_waiting` |

## Open finding: a late `activate`

`activate` does not check the deadline. If a landing could not open the account (the price was stale, say), and the sender's time has run out but nobody has refunded yet, anyone can still call it. The account opens, the caller earns the 0.2 XLM tip, and the sender gets back the amount minus the charge. The loss is never more than the maximum the sender agreed to. It needs a setup that failed first, and my server refunds expired payments every day. The fix is one line, for the next deployment, since this contract cannot be upgraded. `a_late_activate_costs_the_sender_the_charge_and_no_more` records the behaviour.

Accepted limits are listed at the end of [SPEC.md](SPEC.md).

The tests use Stellar's real token contract, and mocks for Circle and Reflector. Live behaviour with the real ones is proven separately, by transactions.

**Found on the first live deployment and fixed:** every landing prepaid 180 days of storage and cost its submitter about 0.78 XLM against a 0.1 XLM tip, so nobody outside the project would have had a reason to submit one. A payment now prepays storage until one day past its deadline, and the tip is set at deployment from the measured cost.
