# Portico

**[Live site](https://portico-topaz.vercel.app)** · **[A real payment](https://portico-topaz.vercel.app/pay/0xcc6375885639da9c105309a250e6bfd90919a3aaaeb8c215bee63d6fcdec2d94)** · **[Contract](https://stellar.expert/explorer/testnet/contract/CCENLIZKYNXOZWMHFTCEJ25KZ6PE63PQB64225T3YF3TRZYEVCIN5IMA)** · [Security review](docs/SECURITY.md)

**Pay someone in USDC on Stellar before they have ever used Stellar.** You send from Base, Ethereum, Arbitrum or Optimism. The payment opens their account, waits safely, and is theirs with one signature. If they never claim it, it goes back to you on Base.

> *"Why can't I send USDC to a brand new Stellar address?"*

A new Stellar address cannot hold USDC. It first needs XLM to exist, then a USDC line (a *trustline*), and somebody has to fund both before the first payment can arrive. MetaMask, which made Stellar a default network in October 2026, warns that bridged tokens [can be lost](https://support.metamask.io/configure/networks/stellar/) when that line is missing.

Today someone has to fund the account first. With Portico, the payment does.

Built for Stellar Hacks: Full Orbit, December 2026. It runs on Stellar testnet and on the Sepolia testnets of Base, Ethereum, Arbitrum and Optimism, with test money only.

## The same payment, three ways

| To a Stellar address that has never been used | What happens |
|---|---|
| Plain USDC transfer | Fails: Stellar refuses it because there is no USDC line |
| Circle's own `CctpForwarder` | Fails with the same error |
| **Portico** | The account opens, the USDC waits, the recipient signs once |

We measured the first two on testnet by simulating the delivery, the second with [a real burn on Base](https://sepolia.basescan.org/tx/0xfce1963b3639c807e6fccc416071e3fe422d7b7633421c1e6859c75f9771f6fa). Repeat it with `npm run compare` (it needs a funded test key).

## Proof

The contract on Stellar testnet: [`CCENLIZKYNXOZWMHFTCEJ25KZ6PE63PQB64225T3YF3TRZYEVCIN5IMA`](https://stellar.expert/explorer/testnet/contract/CCENLIZKYNXOZWMHFTCEJ25KZ6PE63PQB64225T3YF3TRZYEVCIN5IMA)

**A payment to a never-used address.** We controlled both ends of this test.

| Step | Transaction |
|---|---|
| 5 USDC leaves Base | [`0xcc637588...`](https://sepolia.basescan.org/tx/0xcc6375885639da9c105309a250e6bfd90919a3aaaeb8c215bee63d6fcdec2d94) |
| It lands, and the account is created in the same transaction | [`470c7497...`](https://stellar.expert/explorer/testnet/tx/470c7497bf864e019520b83c2f9e8e0d994c0a1e1ed626b71c620f9487577600) |
| The recipient signs once and holds 4.7190093 USDC and 1.998 XLM | [`a4da1ddd...`](https://stellar.expert/explorer/testnet/tx/a4da1ddd2487a9e07631a61628335f050f006b91fead6ef35689456fbc22470a) |

**A payment nobody claimed.** Sent with a 10 minute window, then left alone.

| Step | Transaction |
|---|---|
| 5 USDC leaves Base | [`0x4bd5fa93...`](https://sepolia.basescan.org/tx/0x4bd5fa93c77ae52b8e2226e096d9f44d1784952c3831097bcf68f63a9838afd2) |
| It lands, the account is created, and the USDC waits | [`6ca5b39a...`](https://stellar.expert/explorer/testnet/tx/6ca5b39a86e840fb8aeb949a408a2530f79534c388e3458d3a02cac6f2434279) |
| The window closes and Portico sends it back | [`ae742809...`](https://stellar.expert/explorer/testnet/tx/ae742809c71794933bbd08c991518b0ec86f318025ba95df12d26d500bae29bd) |
| 4.719068 USDC is minted to the sender on Base | [`0xf640819d...`](https://sepolia.basescan.org/tx/0xf640819df43aa3a8111aa378fd3fa60861dd0e5cc50c7c285c52bf91e2308f1c) |

The missing 0.28 USDC paid for the 2 XLM that opened the account, and for landing the payment.

**From the other chains.** The contract does not care where the USDC was burned, so adding a chain was a change to the site and the server, not to the contract. One run from each:

| Chain | Paid | Landed on Stellar | Ended |
|---|---|---|---|
| Ethereum Sepolia | [`0x687b9735...`](https://sepolia.etherscan.io/tx/0x687b9735a73cab9904dc2747153eb93a4c4e01c4745ebf07fe9cca7357316186) | [`708cbce2...`](https://stellar.expert/explorer/testnet/tx/708cbce256dc1dbaf613d0c776882d37844508825262e835a4fff0238c70c96d) | [claimed](https://stellar.expert/explorer/testnet/tx/08fda2ebe00c47d7cf4630f4e6d66c8e691bfa5221f62ca82b9bc377e0d78d9a), 1.7436351 USDC received |
| OP Sepolia | [`0x872afb8b...`](https://sepolia-optimism.etherscan.io/tx/0x872afb8b09f14c855cd8c98c6a48c48197f975fca28a08d9b998cb5fa806ee70) | [`0f2d1fb0...`](https://stellar.expert/explorer/testnet/tx/0f2d1fb0a709fff0a46f413967a89b361be152510f3e1a45f458361ac5a0665f) | [claimed](https://stellar.expert/explorer/testnet/tx/609ba136328a40d44d3d6802862253241f4afbfaba7f9d24dabed026636c28ba), 1.7438079 USDC received |
| Arbitrum Sepolia | [`0xb75f31d2...`](https://sepolia.arbiscan.io/tx/0xb75f31d248a7d04660953ddccf69cf702d346187b542af163eb9eb2601caf937) | [`586cc588...`](https://stellar.expert/explorer/testnet/tx/586cc588e6d0c646766889a8bf56e8398d39a7dbb684e00e81903240b7f20286) | never claimed: [refunded](https://stellar.expert/explorer/testnet/tx/59c0d4b5717c213115a8d0bf1dd42e06eda831e1b505bd9f9e3bf5eb155cc234), [1.743526 USDC minted back on Arbitrum](https://sepolia.arbiscan.io/tx/0x319986f437bb1a4be9fdf167a4199ebb3ca5cf89c9c9c5c0ad6da0313c88bca8) |

Each sent 2 USDC.

## How it works

1. **Pay.** The sender burns USDC on Base, Ethereum, Arbitrum or Optimism through Circle's CCTP. The message names Portico as the only contract that may receive it, and carries the recipient, the refund address, the most the setup may cost, and how long the recipient has.
2. **Land.** Anyone submits Circle's signed message to `land`. If the recipient can already hold USDC, they are paid at once.
3. **Set up.** If not, Portico sends them 2 XLM, which creates the account, and takes that XLM's price out of the payment, using the Reflector price. The XLM belongs to the recipient.
4. **Claim.** The recipient signs `claim` once. It opens the USDC line and pays them in the same transaction.
5. **Or go back.** After the deadline, anyone can call `refund`. Our server checks for unclaimed payments once a day and does it for you. Portico burns the USDC on Stellar and Circle mints it to the sender's address on Base.

This became possible in 2026. [CAP-73](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0073.md) lets a contract create an account and open a trustline, and CCTP arrived on Stellar. A Stellar transaction can hold only one contract call, so the older sponsored-account method cannot share a transaction with a CCTP landing.

## Who can touch the money

A waiting payment can only go to the recipient, or back to the address the sender chose. The one thing taken out is the setup cost, never more than the sender allowed. The contract has no admin, no pause, no upgrade and no withdrawal function. Nobody, including us, can change that.

You do trust three things: Circle's signature that the USDC was burned, Reflector's XLM price (capped by the sender's maximum), and somebody to submit the landing and the refund. Anyone can submit them. A landing that sets up an account pays 0.2 XLM to whoever did. Other landings and refunds pay nothing, so in practice our server or the people involved submit those.

## How to run

You need Node 22.12 or newer.

```bash
git clone https://github.com/Techkeyy/portico
cd portico/web
npm install
echo "VITE_PORTICO=CCENLIZKYNXOZWMHFTCEJ25KZ6PE63PQB64225T3YF3TRZYEVCIN5IMA" > .env.local
npm run dev
```

Open the address it prints. Quotes, address checks and payment pages read the live testnet with no keys. For example, `/pay/0xcc6375885639da9c105309a250e6bfd90919a3aaaeb8c215bee63d6fcdec2d94` shows the payment above.

To submit landings, refunds and practice payments from your own machine, add the server keys listed in [`web/.env.example`](web/.env.example). `npm run e2e` then runs a whole payment from the command line, and `npm run e2e -- --refund` runs a refund. Set `E2E_FROM` to `eth`, `arb` or `op` to pay from another chain. From Ethereum the wallet also needs a little ETH for gas.

Tests:

```bash
cd web && npm test
cd contracts/portico && cargo test
```

We used Rust 1.95. Building the contract needs [Stellar CLI](https://github.com/stellar/stellar-cli) 30 or newer: `stellar contract build`.

## How we tried to break it

| Attempt | Result |
|---|---|
| Somebody else claims | Refused. Only the recipient's signature works |
| Claim, deliver or refund twice, or land the same message twice | Refused |
| Refund one second early | Refused |
| The price feed is missing, stale, zero, negative or from the future | The payment still lands and waits. Nothing is charged |
| The setup would cost more than the sender allowed | No setup, no charge. It waits, and can go back |
| The payment's instructions are damaged | Nobody can claim it. It can go back at once |
| A submitter hides the recipient's USDC line to force a paid setup | Stellar aborts the whole transaction |
| 1,000 random operations, checked after each one | The contract always held at least what it owed |

We also paid from MetaMask to a never-used address and claimed in Varial (formerly Freighter), by hand. 53 contract tests and 72 web tests. The contract tests use Stellar's real token contract and mocks for Circle and Reflector; the live transactions above cover the real ones. Our full review is in [SECURITY.md](docs/SECURITY.md). It is our own, not an outside audit.

**What live testing caught:** in the first deployment each landing cost its submitter about 0.8 XLM in storage fees and paid back 0.1, so nobody else would have had a reason to submit one. It now costs about 0.12 and pays back 0.2.

## What is where

| Path | Job |
|---|---|
| `contracts/portico/src/lib.rs` | Entry points and the life of a payment |
| `contracts/portico/src/message.rs` | Reads Circle's message and the sender's instructions |
| `contracts/portico/src/pricing.rs` | Reflector price, freshness check, setup cost |
| `web/src/lib/track.ts` | Works out where a payment stands from its transaction hash alone, on whichever chain it was sent |
| `web/src/lib/refunds.ts` | Checks a refund is really ours before finishing it on the sender's chain |
| `web/api/` | Submits landings and refunds, sends practice payments |
| `docs/SPEC.md` | The contract's rules, the result of every ending, known limits |

## Limits

- Circle's gas service turns down payments on Ethereum Sepolia without giving a reason. Where it does, our server pays gas in ETH instead. People paying from their own wallet are not affected, because the wallet pays gas.
- The practice payment (test money, no wallet) is from Base only.
- Live on testnet only so far. The code also builds for mainnet (`VITE_NETWORK=mainnet` with `VITE_PORTICO` set to a mainnet contract), but we have not deployed there yet. By our estimate a mainnet landing costs its submitter about 0.10 XLM in storage, against a 0.2 XLM tip. The contract has not been audited, so the mainnet site limits a payment to 20 USDC. The contract itself has no such limit.
- MetaMask's Stellar signing works on mainnet only, so on testnet the recipient uses another Stellar wallet or the practice key. We have not tested a MetaMask claim.
- What the setup spent is not refunded: the recipient keeps that XLM even if they never claim.
- If we stop running our server, payments still work, but somebody has to submit the landing or the refund.

## Related work

[SEP-61](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0061.md) and [authline](https://github.com/theahaco/authline) use the same CAP-73 features to help a new holder open a trustline for an asset already on Stellar. Portico is for money arriving from another chain: the payment itself pays for the setup, and it goes back to where it came from if nobody claims it.

## License

[Apache 2.0](LICENSE)
