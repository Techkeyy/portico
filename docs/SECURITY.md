# Security pass before deployment

2026-12-19. My own review, not an outside audit, updated 2026-12-22. Wasm hash `f2dc3efe209a05b02cbda126476828a8223e54246e7f2bddcac77652368e4cc5`, built with stellar CLI 30.1.0.

**Open findings that could lose a user's waiting money: none known.**

| Question | Answer | Evidence |
|---|---|---|
| Can I, or anyone, withdraw waiting money? | No. The contract has ten functions besides its constructor; none is an admin, pause, upgrade or withdrawal function | exported function list, `lib.rs` |
| Can somebody else claim? | No, the recipient must sign, once | `claim_by_a_non_recipient_fails`, `claim_needs_only_the_recipients_one_signature` |
| Can a payment be paid twice? | No. `claim`, `deliver` and `refund` save the new status before money moves, a landed message cannot be used again, and a failure undoes the whole transaction | `claim_deliver_refund_twice`, `landing_the_same_message_twice_fails` |
| Can a refund come early, or go elsewhere? | No. It goes to the address the sender chose | `refund_one_second_early_fails`, `explicit_refund_address_is_used` |
| Can the sender be charged after the deadline? | No | `activate_after_the_deadline_fails_and_the_sender_gets_everything_back` |
| Can price trouble trap a payment? | No. Setup is skipped, the payment waits, the refund still works | `missing_zero_negative_and_broken_prices_skip_without_failing`, `row_not_set_up_*` |
| Can the setup cost more than the sender agreed? | No | `charge_equal_to_max_works_one_over_skips` |
| Can a submitter hide the recipient's USDC line to force a paid setup? | No. Reading an entry that the transaction did not declare aborts all of it. Checked by reading the source, not by a test | `soroban-env-host` 30.0.1, `host/error.rs` `is_recoverable` |
| Can broken hook data trap money? | No. It becomes refundable at once | `every_malformed_shape_becomes_refundable` |
| Can a failing Circle lose a refund? | No. Nothing changes and it can be tried again | `a_refund_that_circle_refuses_changes_nothing_and_works_later` |
| Could a future Circle minimum fee block refunds? | No for amounts above 0.000002 USDC. Circle quotes the fee on the same rounded amount it later checks | Circle `token-messenger-minter-v2`, `get_min_fee_amount`; `a_minimum_fee_at_circle_is_offered_on_refund` |
| Does the contract always hold what it owes? | Yes in 4 runs of 250 random steps, checked after every step | `balance_always_covers_till_plus_waiting` |

## Found after the first release, and fixed

`activate` had two gaps in the contract before this one. It did not check the deadline, so on a payment whose setup had failed, a stranger could still open the account late, take the 0.2 XLM tip, and leave the sender with the setup cost. And it did not try to pay first, so a recipient who had opened a USDC line in the meantime could be charged for a top-up they did not need. The loss was never more than the maximum the sender agreed to, and nobody could take the payment itself.

`activate` now fails after the deadline and pays before it charges. Both tests failed on the old code: `activate_after_the_deadline_fails_and_the_sender_gets_everything_back` and `activate_pays_a_recipient_who_can_now_hold_usdc_and_charges_nothing`. The contract cannot be upgraded, so the fix is a new contract. The old one is `CCENLIZKYNXOZWMHFTCEJ25KZ6PE63PQB64225T3YF3TRZYEVCIN5IMA`.

**Can the old contract still cost somebody?** Not through this site: the site and its server send only to the new one. The old one cannot be switched off, so its gaps would still apply to a payment somebody sent to it directly. On 2026-12-22 it held one waiting payment, a practice payment of mine. Its account is already set up, so neither gap can touch it, and it can go back from 2026-12-26.

Accepted limits are listed at the end of [SPEC.md](SPEC.md).

The tests use Stellar's real token contract, and mocks for Circle and Reflector. Live behaviour with the real ones is proven separately, by transactions.

**Found on the first live deployment and fixed:** every landing prepaid 180 days of storage and cost its submitter about 0.78 XLM against a 0.1 XLM tip, so nobody outside the project would have had a reason to submit one. A payment now prepays storage until one day past its deadline, and the tip is set at deployment from the measured cost.
