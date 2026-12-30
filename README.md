**Judging Portico? [JUDGE.md](JUDGE.md) is a 3 minute path, with no wallet and no install.**

# Portico

**[Live site](https://portico-topaz.vercel.app)** · **[A real payment](https://portico-topaz.vercel.app/pay/0xc03b874225940455c3ca8ca07566472d809c240c55c14cfe816452caf7ab04cc)** · **[Contract](https://stellar.expert/explorer/testnet/contract/CA6LVXJJLABIKXR3LA6QO22ZB4NMGRGCIUIOXCIXI722WIH6KX2ESXVE)** · [Spec](docs/SPEC.md) · [Security review](docs/SECURITY.md)

**Demo video:** [88 seconds on YouTube](https://youtu.be/hVGZ9XooS-s)

**Pay someone's Stellar address, even if they've never used it. If they never claim, the money comes back to you, minus the small setup cost.**

You send USDC from Base, Ethereum, Arbitrum or Optimism. They don't have to do anything first, or be online when it arrives: the payment opens their account and waits. One signature makes it theirs. Unclaimed money returns to the chain it came from.

**Building a payroll or payout app?** Use the [Portico kit](kit/README.md): pay a list of people, and take back what nobody claimed. Testnet only.

> *"Why can't I send USDC to a brand new Stellar address?"*

![Portico's home page: a small portico with three columns, a lit lamp over the door, and what a 5 USDC payment turns into](docs/screenshots/home.png)

Built for Stellar Hacks: Full Orbit, December 2026. It runs on Stellar testnet and on the Sepolia testnets of Base, Ethereum, Arbitrum and Optimism, with test money only.

## Run it

**No install, no wallet:** open [the send page](https://portico-topaz.vercel.app/app), keep "Try it with test money", and press the button. You get a brand new Stellar address, 1 test USDC is sent to it from Base, and you claim it yourself.

**On your machine**, with Node 22.12 or newer. No keys needed:

```bash
git clone https://github.com/Techkeyy/portico
cd portico/web
npm install
cp .env.example .env.local
npm run dev
```

Open the address it prints. Quotes, address checks and payment pages read the live testnet. For example, `/pay/0xc03b874225940455c3ca8ca07566472d809c240c55c14cfe816452caf7ab04cc` shows a real payment. Tests, your own keys and your own contract are [further down](#more-ways-to-run-it).

## Why this exists

A new Stellar address cannot hold USDC. It first needs XLM to exist, then a USDC line (a *trustline*), and somebody has to pay for both before the first payment can arrive. MetaMask, which made Stellar a default network in October 2026, warns that bridged tokens [can be lost](https://support.metamask.io/configure/networks/stellar/) when that line is missing.

| To a Stellar address that has never been used | What happens |
|---|---|
| Plain USDC transfer | Fails: Stellar refuses it because there is no USDC line |
| Circle's own `CctpForwarder` | Fails with the same error |
| **Portico** | The account opens, the USDC waits, the recipient signs once |

I measured the first two on testnet by simulating the delivery, the second with [a real burn on Base](https://sepolia.basescan.org/tx/0xfce1963b3639c807e6fccc416071e3fe422d7b7633421c1e6859c75f9771f6fa). Repeat it with `npm run compare` (it needs a funded test key).

[SEP-61](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0061.md) and [authline](https://github.com/theahaco/authline) use the same new Stellar features to help a holder open a line for an asset that is already on Stellar. Nobody in that flow is being paid from another chain. Portico covers that gap: **the payment itself pays for the setup.**

```text
  Base, Ethereum,            Circle              Portico, on Stellar           Recipient
  Arbitrum, Optimism         (CCTP)              (contract, no owner)
 +------------------+    +-------------+    +---------------------------+    +-----------+
 | sender burns     |--->| signs that  |--->| opens the account: 2 XLM, |--->| signs     |
 | 5 USDC           |    | it happened |    | paid out of the USDC      |    | once,     |
 +------------------+    +-------------+    | holds the rest            |    | gets USDC |
          ^                                 +---------------------------+    +-----------+
          |                                               |
          +------------- nobody claimed in time ----------+
```

## How Portico differs

Portico is built for the person sending. The standard way to bring USDC to Stellar is Circle's [`CctpForwarder`](https://github.com/circlefin/stellar-cctp), which expects the recipient to be ready first.

| | Circle's forwarder | Portico |
|---|---|---|
| **What the recipient must do first** | Have an open account with a USDC line | Nothing. They only need an address |
| **When the money arrives** | It is delivered, or the transaction fails | It is delivered if they are ready. If not, it waits for them |
| **If they never act** | The transfer stays unfinished until the address is ready | After the deadline it goes back to the sender, on the chain it came from, minus the setup cost |
| **Who pays for the new account** | Somebody else, beforehand | The payment itself, up to a limit the sender sets |

Being offline when the money arrives is not special: another way to do it is for the recipient to sign in advance. **What is different here is that the recipient does nothing before you pay, and unclaimed money goes back to the sender's chain.**

**What that costs.** A design where the recipient signs first can deliver in one step and never hold the money. Portico takes two steps, and its contract holds the money in between.

## For apps that send money

[`kit/`](kit/README.md) is for payroll, freelancer pay and payouts. It prices a list of people, builds the payments for your own wallet to send, follows each one, and sends back what nobody claimed:

```ts
const run = await preparePayments("base", [{ to: "GA...", amount: "250" }]); // your wallet sends these
const s = await deliver(hash, "base"); // on Stellar, waiting for one signature
if (s.canRefund) await refund(s.id);   // never claimed: back to your chain
```

It comes with an example payout app that shows both a claim and a refund. Testnet only, and not on npm.

## What it does

1. **Pays.** The sender burns USDC through Circle's CCTP. The message names Portico as the only contract that may receive it, and carries the recipient, the refund address, the most the setup may cost, and how long the recipient has.
2. **Lands.** Anyone submits Circle's signed message to `land`. If the recipient can already hold USDC, they are paid at once and nothing is charged.
3. **Sets up.** If not, Portico sends them 2 XLM, which creates the account, and takes that XLM's price out of the payment, using the Reflector price. The XLM belongs to the recipient.
4. **Waits for one signature.** The recipient signs `claim`. It opens the USDC line and pays them in the same transaction.
5. **Or goes back.** After the deadline, anyone can call `refund`. Portico burns the USDC on Stellar and Circle mints it to the sender's address on the chain it came from. My server checks for unclaimed payments once a day and does this for you.

| | |
|---|---|
| ![Send page: the amount, the setup cost, and the most it may take](docs/screenshots/send.png) | ![Payment page: waiting at the door, with a claim button](docs/screenshots/waiting.png) |
| **Send.** The cost is shown before you pay, and you set the most it may take. | **Waiting.** The account is open, the money is safe, one signature takes it. |
| ![Payment page: delivered, all three columns standing](docs/screenshots/claimed.png) | ![Payment page at night: back with the sender](docs/screenshots/refunded.png) |
| **Claimed.** Every column stands: account, USDC line, money. | **Never claimed.** Night has fallen, and the money is back with the sender. |

The sky in the picture is the claim window. It is morning when money arrives and night when it can go back.

<img src="docs/screenshots/waiting-phone.png" alt="The same waiting payment on a phone" width="260">

The recipient usually opens this link on a phone, so the page is built for one.

## The payment pays for its own setup

**This became possible in 2026.** [CAP-73](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0073.md) lets a contract create an account and open a trustline, and CCTP arrived on Stellar. A Stellar transaction can hold only one contract call, so the older sponsored-account method cannot share a transaction with a CCTP landing. Portico does the landing, the new account and the charge in one call.

- **The sender sets the limit.** The setup never takes more than the maximum in the payment. If it would, nothing is charged and the money waits in full.
- **Trouble never blocks a landing.** No price, an old price or no XLM left: the payment still lands, waits, and can go back in full.
- **Landing pays for itself.** Whoever submits a landing that opens an account gets 0.2 XLM. It costs them about 0.12, so it does not have to be me.
- **Nobody owns it.** No admin, no pause, no upgrade, no withdrawal function. A waiting payment can only go to the recipient, or back to the address the sender chose.

You do trust three things: Circle's signature that the USDC was burned, Reflector's XLM price (capped by the sender's maximum), and somebody to submit the landing and the refund. Refunds, and landings that open no account, pay nothing, so in practice my server or the people involved submit those.

## Proof

The contract on Stellar testnet: [`CA6LVXJJLABIKXR3LA6QO22ZB4NMGRGCIUIOXCIXI722WIH6KX2ESXVE`](https://stellar.expert/explorer/testnet/contract/CA6LVXJJLABIKXR3LA6QO22ZB4NMGRGCIUIOXCIXI722WIH6KX2ESXVE). The source here builds to exactly the code that is deployed, and [you can check that](docs/DEPLOY.md).

**A payment to a never-used address.** I controlled both ends of this test.

| Step | Transaction |
|---|---|
| 5 USDC leaves Base | [`0xc03b8742...`](https://sepolia.basescan.org/tx/0xc03b874225940455c3ca8ca07566472d809c240c55c14cfe816452caf7ab04cc) |
| It lands, and the account is created in the same transaction | [`9e95d302...`](https://stellar.expert/explorer/testnet/tx/9e95d30218d744bdd88c858c7b981f7e7e3c2dea4eaef6f6e3c48be2543dbe2e) |
| The recipient signs once and holds 4.7407897 USDC and 1.998 XLM | [`f131b0b8...`](https://stellar.expert/explorer/testnet/tx/f131b0b8fc70cdee519d3a9b69da02b0571aa4465cb2d961849bdb42179c8692) |

**A payment nobody claimed.** Sent with a 10 minute window, then left alone.

| Step | Transaction |
|---|---|
| 5 USDC leaves Base | [`0x1ebe25a6...`](https://sepolia.basescan.org/tx/0x1ebe25a69eb95d4e4273de30b26963458f5b56f85518d6b2e98aa43f76649cc7) |
| It lands, the account is created, and the USDC waits | [`6f2a46ba...`](https://stellar.expert/explorer/testnet/tx/6f2a46ba82a031e1cc2e7d99c7e4a816af3e46d0e2835eedfc18a4bb342d5da7) |
| The window closes and Portico sends it back | [`d11672c5...`](https://stellar.expert/explorer/testnet/tx/d11672c579bbc6a6dd9badc8f299117b6ec990b436c14e278b1e50e03a431ce9) |
| 4.740789 USDC is minted to the sender on Base | [`0x6a98eea8...`](https://sepolia.basescan.org/tx/0x6a98eea839b53dcedb4db4bcc842063e8887f6a9c4d3d27b96f93dba5dab7a68) |

The missing 0.26 USDC paid for the 2 XLM that opened the account, and for landing the payment.

**From the other chains.** The contract does not care where the USDC was burned, so adding a chain was a change to the site and the server, not to the contract. One run from each, 1 USDC to a never-used address:

| Chain | Paid | Landed on Stellar | Ended |
|---|---|---|---|
| Ethereum Sepolia | [`0x6d34b4a2...`](https://sepolia.etherscan.io/tx/0x6d34b4a24fa470889cd54196a4381e76ca61630741693abd4498e6dd6cb027b2) | [`8cd8b205...`](https://stellar.expert/explorer/testnet/tx/8cd8b205419cefe73bd66f71ab5e070ceba28b0e6709e549468e89ca4871c55c) | [claimed](https://stellar.expert/explorer/testnet/tx/f74103bf3d9adb428c03115c78297358a508de8775863ec85f5d8c47679d129b), 0.737779 USDC received |
| OP Sepolia | [`0xe17b3d2b...`](https://sepolia-optimism.etherscan.io/tx/0xe17b3d2bf6cbe19c96403f968b18a9319d26fa8e11d8f14995a5c2a07908c687) | [`4424d9e2...`](https://stellar.expert/explorer/testnet/tx/4424d9e2fd4d6510237cc5342eb57e302e97dc0d7ca44d92f9e5947c329c0448) | [claimed](https://stellar.expert/explorer/testnet/tx/24bbe545da51b128f3f7d4099b115bd0095e1b9a3069c7cc2808bb0e351aeb11), 0.737749 USDC received |
| Arbitrum Sepolia | [`0x34ce12b7...`](https://sepolia.arbiscan.io/tx/0x34ce12b703008281e0e60f09f9e55d065fa9e5bf3c4e2b31e728c2b3db7043bf) | [`849c9e1d...`](https://stellar.expert/explorer/testnet/tx/849c9e1d8e158c6d8044199bebcd43293e73220da6a70ee5f981a1669d07bf9b) | never claimed: [refunded](https://stellar.expert/explorer/testnet/tx/f9fc0566a5ead967079bf319c46ae7754932b0bedf4ce34b1d096b28be6339ac), [0.737749 USDC minted back on Arbitrum](https://sepolia.arbiscan.io/tx/0x19d82850a7d29304c378b03c7d06e64354eaaa75a92c00db80e99763f7e35d4d) |

## More ways to run it

**Tests**, from the top folder. The contract tests need Rust 1.95 and take a few minutes.

```bash
(cd web && npm test)
(cd kit && npm install && npm test)
(cd contracts/portico && cargo test)
```

**With your own keys.** Fill in the server keys in `web/.env.local` to land, refund and send practice payments from your machine. Then, in `web/`:

| Command | What it does |
|---|---|
| `npm run e2e` | A whole payment from the command line: pay, land, claim, check the balances |
| `npm run e2e -- --refund` | Pays, waits 10 minutes, refunds, and checks the money is back |
| `npm run challenge` | Attacks the live contract and prints each refusal. Needs no keys: [one run](docs/challenge-run.md) |
| `npm run compare` | Shows what happens to the same payment without Portico |

Set `E2E_FROM` to `eth`, `arb` or `op` to pay from another chain.

**Deploy your own contract:** [docs/DEPLOY.md](docs/DEPLOY.md).

## Architecture

| Path | Job |
|---|---|
| `contracts/portico/src/lib.rs` | Entry points and the life of a payment |
| `contracts/portico/src/message.rs` | Reads Circle's message and the sender's instructions |
| `contracts/portico/src/pricing.rs` | Reflector price, freshness check, setup cost |
| `web/src/lib/track.ts` | Works out where a payment stands from its transaction hash alone |
| `web/src/lib/evm.ts` | Pays from the sender's wallet, on any of the four chains |
| `web/src/lib/stellar.ts` | Quotes, address checks, claims and landings on Stellar |
| `web/src/lib/refunds.ts` | Checks a refund is really Portico's before finishing it |
| `web/api/` | Submits landings and refunds, sends practice payments, sweeps once a day |
| `web/api/_limits.ts` | How much of the server's fees each visitor and each day may use |
| `kit/` | The same payments for other apps, with an example payout app |
| `web/src/ui/Machine.tsx` | The portico drawing, one component for every page |

There is no database. A payment page needs only the transaction hash: the sender's chain, Circle and the contract hold everything else.

## How I tried to break it

58 contract tests, 102 web tests and 32 kit tests, run on every push. The contract tests use Stellar's real token contract and mocks for Circle and Reflector. The live transactions above cover the real ones.

Five of these attacks also run against the live contract, with the real Circle: `npm run challenge` in `web/`. [One run's output](docs/challenge-run.md) ends with "5 of 5 attacks refused".

| Attempt | Result | Test |
|---|---|---|
| Somebody else claims | Refused | `claim_by_a_non_recipient_fails` |
| Claim, deliver or refund twice | Refused | `claim_deliver_refund_twice` |
| Land the same message twice | Refused | `landing_the_same_message_twice_fails` |
| Refund one second early | Refused | `refund_one_second_early_fails` |
| The price is missing, zero, negative or broken | It lands and waits, nothing charged | `missing_zero_negative_and_broken_prices_skip_without_failing` |
| The price is old | The same | `row_not_set_up_stale_price` |
| The setup costs one unit more than allowed | No setup, no charge | `charge_equal_to_max_works_one_over_skips` |
| The payment's instructions are damaged | It can go back at once | `every_malformed_shape_becomes_refundable` |
| Circle refuses the refund | Nothing changes, and it works later | `a_refund_that_circle_refuses_changes_nothing_and_works_later` |
| 1,000 random steps, checked after each | It always held what it owed | `balance_always_covers_till_plus_waiting` |
| Open the account after the deadline, at the sender's cost | Refused. **It worked in my first release**, so this contract replaces it | `activate_after_the_deadline_fails_and_the_sender_gets_everything_back` |
| Charge a recipient who no longer needs a setup | They are paid in full, nothing charged | `activate_pays_a_recipient_who_can_now_hold_usdc_and_charges_nothing` |

**The contract always holds at least its own earnings plus every waiting payment.**

The last two are gaps I found in my own review after release. They could cost a sender the setup charge, never the payment. The contract cannot be upgraded, so I deployed a fixed one. Details are in [SECURITY.md](docs/SECURITY.md), which is my own review and not an outside audit.

**What live testing caught:** in the first deployment each landing cost its submitter about 0.8 XLM in storage fees and paid back 0.1, so nobody else would have had a reason to submit one. Later, a claim failed on a computer whose clock was five hours slow, so Portico now takes the time from Stellar and not from the device.

I also paid from MetaMask to a never-used address and claimed in Varial (formerly Freighter), by hand.

## Limits

- **Testnet only so far.** The code also builds for mainnet (`VITE_NETWORK=mainnet` with `VITE_PORTICO` set to a mainnet contract), from Base only. By my estimate a mainnet landing costs its submitter about 0.10 XLM in storage, against a 0.2 XLM tip. The contract has not been audited, so the mainnet site limits a payment to 20 USDC. The contract itself has no such limit.
- **What the setup spent is not refunded.** The recipient keeps that XLM even if they never claim.
- **Somebody has to submit.** If my server stops, payments still work, but someone must send the landing or the refund.
- **Ethereum gas.** Circle's gas service turns down payments on Ethereum Sepolia without giving a reason, so there my server pays gas in ETH. People paying from their own wallet are not affected.
- **MetaMask signs on Stellar mainnet only.** On testnet the recipient uses another Stellar wallet or the practice key. I have not tested a MetaMask claim.
- **Practice payments** are from Base only.

The full list is at the end of [SPEC.md](docs/SPEC.md).

## License

[Apache 2.0](LICENSE)
