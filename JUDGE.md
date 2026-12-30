# Check Portico in 3 minutes

No wallet, no install, no test tokens. Everything is on test networks.

**The claim to check:** USDC sent from another chain can land at a Stellar address that has never been used. The payment opens the account, waits for one signature, and goes back to the sender, minus the setup cost, if nobody signs.

## The path

1. **Pay yourself (1 minute).** Open [the send page](https://portico-topaz.vercel.app/app), keep "Try it with test money", and press **Send 1 test USDC to myself**. Your browser makes a new Stellar address, 1 test USDC leaves Base, and it lands. Press the claim button to take it. The page links every transaction.
2. **Look at a finished payment (30 seconds).** Open [this 5 USDC payment](https://portico-topaz.vercel.app/pay/0xc03b874225940455c3ca8ca07566472d809c240c55c14cfe816452caf7ab04cc). The page has no database behind it: it works the state out from the transaction hash, by asking Base, Circle and the contract.
3. **Look at a refund (30 seconds).** Open [this payment that nobody claimed](https://portico-topaz.vercel.app/pay/0x1ebe25a69eb95d4e4273de30b26963458f5b56f85518d6b2e98aa43f76649cc7). Its 10 minute window closed, and 4.740789 USDC was [minted back to the sender on Base](https://sepolia.basescan.org/tx/0x6a98eea839b53dcedb4db4bcc842063e8887f6a9c4d3d27b96f93dba5dab7a68).
4. **See it attacked (1 minute).** Read [one run of the challenge](docs/challenge-run.md): five attacks on the live contract, five refusals. With Node 22.12 or newer you can run it yourself. It takes about half a minute after the install, and needs no keys:

```bash
git clone https://github.com/Techkeyy/portico
cd portico/web
npm install
cp .env.example .env.local
npm run challenge
```

The site sends at most two practice payments an hour to one connection. Step 1 uses one and the challenge uses one.

## The transaction behind each claim

All on the current contract, [`CA6LVXJJ...ESXVE`](https://stellar.expert/explorer/testnet/contract/CA6LVXJJLABIKXR3LA6QO22ZB4NMGRGCIUIOXCIXI722WIH6KX2ESXVE). I controlled both ends of these payments.

| Claim | Transactions |
|---|---|
| Landing creates the account, in the same transaction | [`9e95d302...`](https://stellar.expert/explorer/testnet/tx/9e95d30218d744bdd88c858c7b981f7e7e3c2dea4eaef6f6e3c48be2543dbe2e) |
| One signature opens the USDC line and pays | [`f131b0b8...`](https://stellar.expert/explorer/testnet/tx/f131b0b8fc70cdee519d3a9b69da02b0571aa4465cb2d961849bdb42179c8692) |
| Unclaimed money goes back to the chain it came from | [sent back on Stellar](https://stellar.expert/explorer/testnet/tx/d11672c579bbc6a6dd9badc8f299117b6ec990b436c14e278b1e50e03a431ce9), [minted on Base](https://sepolia.basescan.org/tx/0x6a98eea839b53dcedb4db4bcc842063e8887f6a9c4d3d27b96f93dba5dab7a68) |
| A late claim still works, if nobody has sent the money back | [`fe3c3c08...`](https://stellar.expert/explorer/testnet/tx/fe3c3c088d711547aaeb37cd73faec246bc674597abaef6162070ee6d835a1b4) |
| An address that is already set up is paid on landing, with no charge | [`57206cc9...`](https://stellar.expert/explorer/testnet/tx/57206cc959900e95b9651a8a094b60853087e9116cdde50ffd4b486065c570b9) |
| It works from Ethereum | [paid](https://sepolia.etherscan.io/tx/0x6d34b4a24fa470889cd54196a4381e76ca61630741693abd4498e6dd6cb027b2), [landed](https://stellar.expert/explorer/testnet/tx/8cd8b205419cefe73bd66f71ab5e070ceba28b0e6709e549468e89ca4871c55c), [claimed](https://stellar.expert/explorer/testnet/tx/f74103bf3d9adb428c03115c78297358a508de8775863ec85f5d8c47679d129b) |
| It works from Optimism | [paid](https://sepolia-optimism.etherscan.io/tx/0xe17b3d2bf6cbe19c96403f968b18a9319d26fa8e11d8f14995a5c2a07908c687), [landed](https://stellar.expert/explorer/testnet/tx/4424d9e2fd4d6510237cc5342eb57e302e97dc0d7ca44d92f9e5947c329c0448), [claimed](https://stellar.expert/explorer/testnet/tx/24bbe545da51b128f3f7d4099b115bd0095e1b9a3069c7cc2808bb0e351aeb11) |
| It works from Arbitrum, and back | [paid](https://sepolia.arbiscan.io/tx/0x34ce12b703008281e0e60f09f9e55d065fa9e5bf3c4e2b31e728c2b3db7043bf), [landed](https://stellar.expert/explorer/testnet/tx/849c9e1d8e158c6d8044199bebcd43293e73220da6a70ee5f981a1669d07bf9b), [sent back](https://stellar.expert/explorer/testnet/tx/f9fc0566a5ead967079bf319c46ae7754932b0bedf4ce34b1d096b28be6339ac), [minted on Arbitrum](https://sepolia.arbiscan.io/tx/0x19d82850a7d29304c378b03c7d06e64354eaaa75a92c00db80e99763f7e35d4d) |

The source here builds to exactly the code that is deployed: [how to check](docs/DEPLOY.md).

## What the contract refuses

| Attempt | Answer |
|---|---|
| Claim with somebody else's key | Stellar's signature check refuses it |
| Refund before the deadline | `TooEarly` |
| Land the same Circle message twice | Circle's contract refuses it: `NonceAlreadyUsed` |
| Claim, deliver or refund a payment that is finished | `NotWaiting` |
| Buy more USDC than the contract has earned | `TillTooSmall` |
| Open the account at the sender's cost after the deadline | `TooLate` |
| Charge more for the setup than the sender allowed | The setup is skipped and nothing is charged |

The first five are what the challenge runs live, with "finished" tried as a second claim. The rest are contract tests, listed in [the README](README.md#how-i-tried-to-break-it). There is no admin, pause, upgrade or withdrawal function to attack.

## What is not done

- **Testnet only.** No real money has moved, and nobody outside the project has audited the contract. [SECURITY.md](docs/SECURITY.md) is my own review.
- **Somebody has to submit** landings and refunds. Anyone can, but today it is mostly my server, which looks for unclaimed payments once a day.
- **A MetaMask claim is untested**, because MetaMask signs on Stellar mainnet only.
- **A sender with no ETH at all is unproven** with a real wallet.
- **The setup cost is not refunded.** The recipient keeps that XLM even if they never claim.
- **Practice payments are from Base only.** Paying from the other chains needs your own wallet and test USDC.

More in [Limits](README.md#limits) and at the end of [SPEC.md](docs/SPEC.md).
