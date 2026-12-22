# Check or deploy the contract yourself

You need Rust 1.95 with the `wasm32v1-none` target and [Stellar CLI](https://github.com/stellar/stellar-cli) 30 or newer.

## Check that this source is what runs on testnet

```bash
cd contracts/portico
stellar contract build
stellar contract fetch --network testnet --out-file deployed.wasm \
  --id CCENLIZKYNXOZWMHFTCEJ25KZ6PE63PQB64225T3YF3TRZYEVCIN5IMA
sha256sum target/wasm32v1-none/release/portico.wasm deployed.wasm
```

Both files hash to `8250e78098e7b50572ae37c7c8521f61e2bb10fe61039163dbfbd393c212ed08`.

## Deploy your own on testnet

```bash
stellar keys generate deployer --network testnet --fund
stellar contract deploy --network testnet --source deployer \
  --wasm target/wasm32v1-none/release/portico.wasm -- \
  --transmitter CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY \
  --messenger CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP \
  --usdc CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA \
  --xlm CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC \
  --oracle CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63 \
  --tip 2000000
```

| Argument | What it is |
|---|---|
| `transmitter`, `messenger` | Circle's CCTP contracts on Stellar testnet |
| `usdc`, `xlm` | The token contracts of Circle's test USDC and of XLM |
| `oracle` | Reflector's price feed |
| `tip` | What a landing that opens an account pays its submitter, in units of 0.0000001 XLM |

None of these can be changed later. The contract has no owner.

**Give it XLM.** It opens accounts out of its own XLM, so it needs some first. Until then payments land and wait, and nothing is charged.

```bash
stellar contract invoke --network testnet --source deployer \
  --id CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC -- \
  transfer --from deployer --to YOUR_CONTRACT_ID --amount 5000000000
```

That is 500 XLM. It cannot be withdrawn. It leaves as setups and tips, and anyone can sell XLM to the contract for the USDC it earned with `refill`.

**Point the site at it.** Set `VITE_PORTICO` in `web/.env.local`.
