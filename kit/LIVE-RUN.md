# One live run

The unedited output of `npm run live` on 30 December 2026 (times are UTC), on testnet with test money. I controlled both ends. "Person 1" and "person 2" are new Stellar addresses made for the run. It submitted through a preview copy of Portico's server, which is why the address on the first line is not the public one.

```text
08:33:58 submitting through https://portico-fi0xu7exk-techkeyys-projects.vercel.app
08:34:07 total 2.00 quotes [
  {
    to: 'GC7S3TIH44X2GALHA7D4252XU7IBPEYC6UG3R2HEL6LGVT5CMHI6QY2E',
    amount: '1',
    setup: 'needed',
    setupCost: '0.2538736',
    receives: '0.7461264'
  },
  {
    to: 'GB7MLCXDZN44UM5EKHDUTDW7APECA3WPIYPYNZSPWRXGRCZFE6IJB6FL',
    amount: '1',
    setup: 'needed',
    setupCost: '0.2538736',
    receives: '0.7461264'
  }
]
08:34:13 paid https://sepolia.basescan.org/tx/0x039cc68aaec5dfa8147f3fa90fe187aa894dfa533ff86191d1fc6e6eb45de006
08:34:14 paid https://sepolia.basescan.org/tx/0x0bc3461f646795a06eec7ebeb919042c8e134c3d5e8fbdd8985796439fcff331
08:34:15 person 1: attesting
08:34:17 person 2: attesting
08:34:21 person 1: arrived
08:34:23 person 2: arrived
08:34:29 person 1: waiting
08:34:34 person 2: waiting
08:34:34 person 1 landed https://stellar.expert/explorer/testnet/tx/f3516226fd8d3949e7680cb83363dd2cf522b56f701cb89652d9a59c403cdc91
08:34:34 person 2 landed https://stellar.expert/explorer/testnet/tx/7acf5791bbed3777c7ff3062f7a1ecd4c707bc3e331583e38555a85c8b0cb804 | can go back at 2026-12-30T08:44:32.000Z
08:34:38 person 1 signs once https://stellar.expert/explorer/testnet/tx/1ce84eb8df2289823003a1ddbbed477a1f3864934c664c1794ecb61e59794f2a
08:34:40 person 1 has 0.7459964 USDC
08:34:43 an early refund is refused: The claim window is still open.
08:44:36 person 2 never claimed: canRefund is true
08:44:57 back with the sender: 0.7459964 USDC to 0xcafa83c63ff672f6aef3efd89ecfe8edf50c2c9e https://stellar.expert/explorer/testnet/tx/e6dad7ab64ab270083880dca3132e18f7ef35c69a0310801ee9717e9b410378c
08:44:57 OK: one claimed, one refunded.
```
