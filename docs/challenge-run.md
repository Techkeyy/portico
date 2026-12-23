# One run of `npm run challenge`

The script plays an attacker against the live testnet contract. It gets one real practice payment, then tries to steal it, rush it, repeat it and drain the contract. Every attack is simulated by a Stellar testnet node against the contract's real state, and none is submitted. Only the payment, its landing and the rightful claim are real transactions, linked below.

Run it yourself from `web/`, with no keys and no wallet. It takes about half a minute:

```bash
npm install
cp .env.example .env.local
npm run challenge
```

It uses one practice payment, and the site sends at most two per hour to one connection.

An attack counts as refused only when it fails with the exact error expected, so a network fault is never counted. After attack 1 the script repeats the same call with the recipient's own key, to show that the signature is what made the difference.

Output, unedited:

```text
Portico challenge, Stellar testnet
contract   CA6LVXJJLABIKXR3LA6QO22ZB4NMGRGCIUIOXCIXI722WIH6KX2ESXVE
started    2026-12-23T08:09:40.668Z

A real payment to attack
recipient  GCLOYPQ2SRSX5A5FU443D2L34OAKT5KOGODWY4VF5RLEG2CRP2324PVQ (new)
paid       https://sepolia.basescan.org/tx/0x401ec7f4deec6edb49f1a19b39e55a2ed284b9199815e57784089938c1b0d662
landed     https://stellar.expert/explorer/testnet/tx/14bf61d51c2dced25a7d4e2cf3ce2913e951d1ab6337cfd0c9253593731512df
waiting    0.737749 USDC, claimable until 2026-12-30T08:09:53.000Z

1. Claim it with a stranger's key
   refused  Error(Auth, InvalidAction): the approval is not signed by the recipient
   control  the same call signed with the recipient's key is accepted

2. Refund it before the deadline
   refused  Error(Contract, #8): TooEarly

3. Land the same Circle message again
   refused  Error(Contract, #6908): NonceAlreadyUsed, from Circle's contract, which Portico has to call to land anything

The recipient claims it, for real: https://stellar.expert/explorer/testnet/tx/9ba5bb10ec2a9b087e9ea6a5b60afd327db848ac73142bfb76e8bf5bcdc990c1

4. Claim the same payment twice
   refused  Error(Contract, #6): NotWaiting

5. Refill for more than the till: sell it 52.309273 XLM, worth twice the 3.1162177 USDC it has earned
   refused  Error(Contract, #11): TillTooSmall

5 of 5 attacks refused
```

| # | Who refused | Where in the code |
|---|---|---|
| 1 | Stellar's signature check, which `claim` asks for with `to.require_auth()` | [`lib.rs`](../contracts/portico/src/lib.rs), `claim` |
| 2 | Portico, error 8 `TooEarly` | `refund` |
| 3 | Circle's message contract, error 6908 `NonceAlreadyUsed`. Portico stores no payment unless that call succeeds | `land` |
| 4 | Portico, error 6 `NotWaiting` | `waiting`, used by `claim`, `deliver`, `refund` and `activate` |
| 5 | Portico, error 11 `TillTooSmall` | `refill` |
