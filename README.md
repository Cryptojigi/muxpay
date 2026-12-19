# MuxPay — One Treasury. Infinite Accounts.

**Programmable virtual deposit accounts, automatic revenue splits, dual-oracle rate protection, Circle CCTP V2 cross-chain checkout, and post-quantum policy security — built natively on Stellar Protocol 30 ("Bell").**

> Submitted for **Stellar Hacks: Full Orbit (The 2026 Year in Review Hackathon)**  
> Full technical & economic specification: **[docs/WHITEPAPER.md](./docs/WHITEPAPER.md)** (also rendered in-app at `/whitepaper` and `/docs`).

---

## Quick Start (One Command — Zero `.env` or Database Required)

Requires **Node.js `>= 22.12.0`**. All live Stellar Protocol 30 Testnet contract IDs and RPC/Horizon URLs are pre-configured with safe public defaults, and `@muxpay/sdk` builds automatically.

```bash
git clone https://github.com/Cryptojigi/muxpay.git
cd muxpay
npm install
npm run dev:web
```

Open **http://localhost:3000** → click **Open Dashboard** (or jump straight to `/pay`, `/docs`, or `/whitepaper`).

### Verify Live on Stellar Testnet in 60 Seconds
1. On `/dashboard`, click **Connect Wallet** (Varial / Freighter or MetaMask switched to **Testnet**) and click **Claim Free Testnet XLM** (built-in Stellar Friendbot top-up — zero faucet hunting).
2. Click **Open Payable Checkout** → click **Review & Pay Live** (`5.00 XLM`) → approve in your wallet → click **Inspect on Stellar Expert** to see the live `85% / 10% / 5%` split settle in ~5 seconds, then return to Overview to see your live wallet balance and **Live Incoming Payments** feed update.
3. Click **Deploy My Treasury (1 Click)** (sidebar or Overview) → approve in your wallet → you now own an isolated `CAP-85` v2 merchant treasury where you can enable **Accepted Assets**, save custom **Split Rules**, generate zero-gas **Virtual Accounts**, toggle **Emergency Pause**, and lock split-rule edits behind native Stellar Core **NIST `ML-DSA-65` Quantum-Safe Protection**.

---

## Why MuxPay Exists (Plain English)

### Why Memos & `M…` Addresses Aren't Enough
On Stellar, **memos still persist because muxed `M…`-address support is uneven across wallets and exchanges. And even where `M…` addresses are used, they point to a plain classic `G…` account — never a smart contract.** A classic `G…` account cannot execute programmable revenue splits, verify dual-oracle exchange rates, hold failed splits safely in escrow, or enforce post-quantum policy rules.

Meanwhile, on EVM / BEP-20 chains, payment processors avoid memos by spinning up **disposable `0x…` deposit wallets or `CREATE2` forwarders** for every buyer — forcing platforms to secure millions of hot keys, fund every address with gas, sweep deposits back to HQ, and run separate payout transactions afterward.

### How Stellar Protocol 30 `CAP-84` (`W…`) Fixes This
In November 2026, **Protocol 30 ("Bell")** shipped **`CAP-84`**, which puts the 64-bit muxed ID **directly inside a Soroban smart contract address (`W…`)**:

- **Think of it like one armored HQ vault (`C…`) with millions of uniquely numbered mail slots (`W…`) built into the wall** — zero extra private keys, zero sweeping, zero XLM reserves per customer, and zero memos to forget.
- MuxPay bit-packs `[4b Account Type | 12b Split Rule # | 48b Customer/Invoice #]` directly inside the `W…` address (`up to 281 trillion` unique accounts on **one** contract).
- **Dual-Rail Settlement (Works Today AND Future-Proof):** Because `W…` is brand new, merchants don't have to wait for centralized exchanges to add `W…` withdrawal fields. **Rail A** (`/pay/...` Checkout + **Circle CCTP V2** from Base/Ethereum) works **today** with Varial & MetaMask, while **Rail B** (`reconcile_direct_deposit`) is already live with on-chain mathematical solvency protection for direct wallet-to-`W…` transfers.

---

## Who Uses MuxPay (Real Market Fit on Stellar's $18.5B/mo Payment Rail)

Stellar moved **$18.5B/month in payment volume** in late 2026. MuxPay is built directly for the three businesses driving that volume:

1. **Neobanks, Exchanges & On/Off-Ramps** *(eliminating memo support tickets)*: Issue every user a permanent, zero-cost `W…` deposit address on one contract — no more *"I forgot my memo!"* stuck deposits, and automatic fee/treasury routing on arrival.
2. **Multi-Vendor Marketplaces & Freelance Platforms** *(Stripe Connect for stablecoins)*: A buyer pays `$1,000 USDC` from Stellar, Base, or Ethereum → automatically splits **85% Seller / 10% Tax Reserve / 5% Platform** in 5 seconds. Because Circle USDC has `auth_revocable: true`, if one secondary recipient is frozen or lacks a trustline, MuxPay's **Push-with-Pull-Escrow** parks *only their slice* in `ClaimableSplit` so the buyer's checkout never reverts.
3. **Global B2B Agencies & SaaS Billing Teams**: Share clean hosted checkout links (`/pay/...`) per client or invoice with ~`0.002 XLM` network cost instead of `2.9% + $0.30` card fees, protected by dual-oracle FX guards and optional quantum-safe policy locks.

### Sustainable Business Model
- **0% protocol fee on core Stellar smart contracts** (maximizes non-custodial adoption and developer trust).
- **Managed Cross-Chain & Gasless Relaying (`$0.25 + 0.10%`):** Guaranteed 1-click Base/Ethereum USDC arrival via Circle CCTP and fee-sponsored checkouts for payers with zero XLM (>95% cheaper than cards).
- **MuxPay Cloud B2B SaaS (`$0` Starter → `$49–$149/mo` Pro):** 24/7 Rail B direct-deposit auto-reconciliation, guaranteed webhooks, custom checkout branding, team roles, and CSV/QuickBooks accounting exports.

---

## How MuxPay Connects 2026's Stellar Upgrades ("Full Orbit")

| 2026 Stellar Upgrade | Role Inside MuxPay (Live on Testnet) |
| :--- | :--- |
| **Protocol 30 `CAP-84` (`W…` Muxed Contracts)** | 1 merchant contract issues up to 281 trillion zero-gas, memo-free virtual deposit addresses. |
| **Protocol 28 `CAP-85` (Shared Executables)** | `MuxPayFactory` deploys isolated merchant treasuries and upgrades the whole fleet `v1 → v2` in 1 tx. |
| **Protocol 28 `CAP-86` (Sparse Maps)** | Legacy `v1` invoices unpack cleanly on `v2` (`memo_tag: None`) with zero data migration. |
| **Protocol 30 `CAP-87` (`ML-DSA-65` Post-Quantum)** | Native 4-arg `env.crypto().ml_dsa_65_verify(pk, payload, sig, b"MUXPAY_PQ_V2")` guards policy edits. |
| **Protocol 30 `CAP-88` (Millisecond Ledger Clock)** | `apps/api` decodes exact `closeTimeMs` timestamps directly from ledger `headerXdr`. |
| **2026 Oracles (Reflector + RedStone)** | Live `2/2` quorum median + bidirectional freshness + `500 bps` circuit breaker + isolated Chaos Lab. |
| **2026 Cross-Chain (Circle CCTP V2 Domain 27)** | `MuxPayCctpAdapter` validates 79-byte `MUXPAY01` hook at verified `BurnMessageV2` offset `376`. |
| **Varial (formerly Freighter) & MetaMask** | End-to-end browser signing via `@creit.tech/stellar-wallets-kit@2.8.0` + 1-click Friendbot top-up. |

---

## Live Verified Stellar Protocol 30 Testnet Contracts & Proofs

Full deployment manifest: [deployments.testnet.json](./deployments.testnet.json) (`Test SDF Network ; September 2015`).

| Contract | Live Testnet Contract ID | Role |
| :--- | :--- | :--- |
| **OracleGuard** | `CB5TP4F2U3CPG62ZKXRWZEEETPFGOWWW6SCNBAD2MRGXQMW5V2H5OJS3` | Reflector + RedStone median, bidirectional freshness, Chaos Lab |
| **MuxPayFactory** | `CCYMKTH7RI5CKELOHANWQ5OS5VX6FYFMEO3POQLWQJZNPDOFK524AAKF` | CAP-85 Shared Executable Beacon & merchant fleet registry |
| **MuxPayCctpAdapter** | `CBULRX6DYI42LAHRN2AVCHTZEQ2PZ4547DAFCUKTIZOVZKKU4MSAVBCV` | Circle CCTP Domain 27 1-tx receiver & offset-376 `W…` parser |
| **Demo Treasury (v2)** | `CBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEFEGJ` | Deployed as v1 via CAP-85, upgraded atomically to v2 |

### Clickable Live Testnet Transaction Proofs
- **Live Browser Varial Checkout (`5.00 XLM` CAP-84 Virtual Account 3-Way Split):** [`91489d96137a0e257af57d3946636262a5b701e749c29e6aa405759775dfc973`](https://stellar.expert/explorer/testnet/tx/91489d96137a0e257af57d3946636262a5b701e749c29e6aa405759775dfc973)
- **CAP-84 `W…` Invoice #1042 Atomic 3-Way Split (`10 XLM` → `8.5 / 1.0 / 0.5`):** [`5e172e838850777a134c4ddb4fe65c25d16b519e19bd51cf7ef3aab494a5e4e0`](https://stellar.expert/explorer/testnet/tx/5e172e838850777a134c4ddb4fe65c25d16b519e19bd51cf7ef3aab494a5e4e0)
- **CAP-85 Atomic Fleet Upgrade (`v1 → v2`) + CAP-86 Legacy Sparse Read:** [`02e25ae78358a1c6f44a3e1afae25022b8fd78232fe967007556d7476f0412bc`](https://stellar.expert/explorer/testnet/tx/02e25ae78358a1c6f44a3e1afae25022b8fd78232fe967007556d7476f0412bc)
- **CAP-87 NIST FIPS 204 `ML-DSA-65` Verified Policy Update (`MUXPAY_PQ_V2`):** [`ce0ee0274d5993ce9a58ab2068c8e20b8308968dd712300ddb318ec6c8fd484c`](https://stellar.expert/explorer/testnet/tx/ce0ee0274d5993ce9a58ab2068c8e20b8308968dd712300ddb318ec6c8fd484c)
- **OracleGuard Chaos Lab `CircuitBreakerTripped` (`10,981 bps` deviation blocked):** [`f304bf182a85f7b30383a535e29eb8a4340b69f536cc2fd20ce4afdefbf08820`](https://stellar.expert/explorer/testnet/tx/f304bf182a85f7b30383a535e29eb8a4340b69f536cc2fd20ce4afdefbf08820)
- **MuxPayCctpAdapter Deployed (Circle CCTP Domain 27):** [`191255e1f9a9e5e9c60157925056c2848742d4a8ee0b4224dade4b9b157ae5a0`](https://stellar.expert/explorer/testnet/tx/191255e1f9a9e5e9c60157925056c2848742d4a8ee0b4224dade4b9b157ae5a0)

---

## Full Verification Suite (Contracts, SDK, API & Fuzzing)

See [AGENTS.md](./AGENTS.md) for the step-by-step judge & AI agent runbook.

```bash
# 1. TypeScript SDK & Live Testnet Backend API tests (Node >= 22.12.0)
npm run test:sdk
npm run test:api

# 2. Rust Soroban Smart Contracts (requires Rust + wasm32v1-none + Stellar CLI 30.0.1)
bash scripts/build-wasm.sh
cargo test --workspace                                 # 22/22 unit, proptest & full-Wasm CAP-85/86/87 tests
cargo clippy --workspace --all-targets -- -D warnings  # 0 warnings; unsafe/unwrap/expect/panic denied

# 3. Optional: Run backend Hybrid Event Indexer & Relayer proxy locally
cp apps/api/.env.example apps/api/.env
npm run dev:api

# 4. Optional: Run 4 cargo-fuzz targets (Linux / Oracle VM)
bash scripts/oracle-vm-fuzz.sh 60
```

---

## Repository Structure

```text
muxpay/
├── crates/muxpay-common/         # Bit-packed MuxId, pure-Rust W… StrKey/CRC16 validator, split math
├── contracts/
│   ├── oracle-guard/             # Reflector + RedStone multi-oracle median & circuit breaker
│   ├── muxpay-factory/           # CAP-85 Shared Executable Beacon + merchant treasury registry
│   ├── muxpay-treasury-v1/       # CAP-84 W… dual-rail settlement & push-with-pull-escrow splits
│   ├── muxpay-treasury-v2/       # CAP-86 sparse-map upgrade + CAP-87 NIST ML-DSA-65 policy guard
│   └── muxpay-cctp-adapter/      # Circle CCTP V2 Domain 27 receiver & offset-376 W… hook parser
├── fuzz/                         # 4 cargo-fuzz targets (CCTP parser, StrKey, split math, oracle)
├── packages/sdk/                 # Strict TypeScript SDK (@muxpay/sdk)
├── apps/api/                     # Node 22+ Hybrid Event Indexer (CAP-88 ms), Iris poller, Relayer proxy
├── apps/web/                     # Next.js 15 Landing, Sidebar Dashboard, Checkout, /docs & /whitepaper
├── docs/WHITEPAPER.md            # Complete technical & economic whitepaper
├── deployments.testnet.json      # Live verified Protocol 30 Testnet contract manifest
└── AGENTS.md                     # Exact judge & AI agent build/test runbook
```

---

## Honest Disclosures & Security Notes
- **Network:** Deployed on **Stellar Protocol 30 Testnet** (`Test SDF Network ; September 2015`).
- **Stellar Security Notice Compliance (`Address::executable`, Discussion #2092):** Zero MuxPay contracts call `Address::executable()` to trust counterparties by Wasm hash. `MuxPayCctpAdapter` verifies target treasuries strictly against `MuxPayFactory.is_registered_treasury(...)`.
- **Oracles:** Live money-moving pairs (`XLM_USD`, `USDC_USD`) aggregate independent live Testnet **Reflector CEX/DEX + RedStone Multi-Feed** feeds (`is_chaos_sandbox: false`). Chaos testing is isolated strictly to `CHAOS_XLM`.
- **Cross-Chain Circle CCTP V2:** `MuxPayCctpAdapter` is deployed on Stellar Testnet and unit-tested against verified `BurnMessageV2` offset `376`, and the UI derives live `bytes32` receiver + 79-byte `MUXPAY01` hookData for Base Sepolia & Ethereum Sepolia. Triggering an end-to-end EVM burn requires Testnet USDC + ETH on Base/Ethereum Sepolia.
- **Rail B Direct Deposits:** Solvency (`amount <= live_balance - accounted_reserve`) and replay protection (`DirectDepositClaimed(tx_ref)`) are enforced on-chain; raw wallet-to-`W…` attribution relies on the merchant or authorized reconciler reading the SAC `to_muxed_id` event.
- **RPC `queryEvents` (Beta):** Only `archive-node-beta` RPC nodes enable `queryEvents`; standard public Testnet RPCs return `-32601`. `apps/api` automatically uses `queryEvents` when `STELLAR_EVENTS_RPC_URL` points to an archive-beta provider and seamlessly falls back to `getEvents` otherwise, while decoding true CAP-88 `closeTimeMs` from `headerXdr`.
- **Secret Hygiene:** Zero private keys or secret API keys exist in `apps/web` or `NEXT_PUBLIC_*`. Relayer credentials stay strictly inside server-side `apps/api/.env`.

---

## License
MIT © 2026 MuxPay
