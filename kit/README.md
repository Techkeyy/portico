# Portico kit

For apps that **send** money: payroll, freelancer pay, grants, payouts.

You pay USDC from Base, Ethereum, Arbitrum or Optimism to a Stellar address. The person does nothing before you pay: the address can be one that has never been used, and they need no XLM and no USDC line. If they never claim, the money goes back to your chain, minus the small setup cost.

**Testnet only.** The contract has not had an outside audit. The kit is not on npm.

## Get it

```bash
git clone https://github.com/Techkeyy/portico
cd portico/kit
npm install
npm run build
```

Then, in your own app: `npm install ../portico/kit`. If your app is TypeScript you can also copy `kit/src` into it. It needs `viem` and `@stellar/stellar-sdk`.

## Pay a list of people

```ts
import { preparePayments, deliver } from "portico-kit";

const run = await preparePayments("base", [
  { to: "GA...", amount: "250" },
  { to: "GB...", amount: "1200.50", claimWithin: 14 * 86400 }, // 14 days. 7 if you leave it out
]);

run.total;                       // "1450.50", what your wallet will spend
run.payments[0].quote.setupCost; // what opening a new account takes out of this payment
run.payments[0].quote.receives;  // about what they get

// Your wallet sends these. The kit never sees your key.
await waitFor(await wallet.sendTransaction(run.approve)); // once, for the exact total
for (const [i, p] of run.payments.entries()) {
  const hash = await wallet.sendTransaction(p.call);
  await db.save(people[i], hash); // before anything else: the hash finds the payment again
}
```

Send each payment as its own transaction. Two in one transaction share a hash, and only the first could be followed by it. If your wallet stops half way, continue with the people who have no hash saved. Do not run the whole list again.

```ts
const s = await deliver(hash, "base", { onChange: (s) => db.update(hash, s.state) });
```

`deliver` waits for Circle, puts the payment on Stellar, and returns when it is `claimed`, or `waiting` for the person. You can stop and call it again at any time.

## Let them claim

The person signs once. Send them a page where they can do it:

```ts
claimLink(hash, "base"); // https://portico-topaz.vercel.app/pay/0x...?from=base
```

Or do it in your own app with their Stellar wallet: `claim(s.id, { address, sign })`, where `sign` takes a transaction as XDR and returns it signed.

If they already use USDC on Stellar, there is nothing to claim. It goes straight to them.

## Take back what nobody claimed

```ts
const s = await status(hash, "base");

s.refundableAt; // the date it can go back
s.canRefund;    // true from then on, until somebody claims or refunds it

if (s.canRefund) {
  const r = await refund(s.id);
  await db.saveRefund(hash, r.refundTx);
  r.done; // false: it has left Stellar and Circle is still signing. Call refund again in a minute
}
```

- Anybody can trigger a refund, and it can only go to the sender: the wallet that paid, or the `refundTo` you set.
- Portico's server also looks for unclaimed payments once a day and sends them back.
- Until the refund happens, the person can still claim, even after the date.
- What opening their account cost is not refunded. They keep that XLM.
- Keep `refundTx`. Stellar's public node forgets it after about a week, and `status(hash, from, { refundTx })` uses it to confirm an older refund.

## The states of a payment

| `state` | Meaning | What your app can do |
|---|---|---|
| `sending`, `attesting` | On its way. Circle is signing for it | Wait |
| `arrived` | Ready to be put on Stellar | `land`, or `deliver` does it |
| `waiting` | Theirs with one signature | Show `refundableAt`, send the claim link |
| `claimed` | They have it | Done |
| `refundable` | Nobody claimed in time | `refund` |
| `refunding` | Has left Stellar for your chain | `refund` again if it stays here |
| `refunded` | Back with you | Done |
| `failed` | Not a Portico payment, or it failed on your chain | Read `reason` |
| `unknown` | A network did not answer. Says nothing about the money | Ask again |

## Who submits it

Somebody has to put a payment on Stellar, and send a refund back. By default Portico's server does it and pays the fees, so it has limits: for other apps, 10 an hour and 20 a day for each visitor, and it stops for the day once it has submitted 60 transactions in 24 hours. Above that you get a `PorticoError` with the code `limit`. The money is safe, and lands later.

That is enough to build and test. For a real pay run, submit from your own Stellar account, which has no limit:

```ts
const signer = keySigner(process.env.STELLAR_SECRET); // on your server, never in a browser
await deliver(hash, "base", { signer });
await refund(id, { signer }); // the Stellar half. Then call refund(id) to finish on your chain
```

Portico pays whoever lands a payment that opens an account 0.2 XLM, a little more than it costs. Landings that open no account, and refunds, pay nothing.

## The example app

`example/` is a small payout desk: price a list, pay it, claim as a test person, and take back what was not claimed.

```bash
npm run example   # http://localhost:5210
```

It needs a browser wallet with test USDC and a little test ETH. The two people in the list are made up and their keys stay in your browser, so you can play both sides. Pick "10 minutes" to see a refund.

![The payout desk, with one payment claimed and one returned to the sender](example/screenshot.jpg)

## Tests

`npm test` runs without a network. Some tests compare the kit with the website's code byte for byte, so the two cannot drift apart. They need `npm install` in `../web` too.

`npm run live` makes a real run on testnet: two people paid, one claims, the other never does and the money comes back. [One run's output](LIVE-RUN.md). It needs a test key that holds USDC.
