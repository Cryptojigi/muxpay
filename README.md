# MuxPay — One Treasury. Infinite Accounts.

**Memo-free virtual deposit accounts on Stellar Protocol 30 (`CAP-84` `W…` addresses) with automatic on-chain payout splits, Rail B direct-transfer auto-reconciliation, and HMAC-SHA256 signed webhooks.**

> Submitted for **Stellar Hacks: Full Orbit (The 2026 Year in Review Hackathon)**  
> Live Hosted Backend API: **[`https://muxpay-api.140-238-84-124.sslip.io/health`](https://muxpay-api.140-238-84-124.sslip.io/health)**  
> Full technical & economic specification: **[docs/WHITEPAPER.md](./docs/WHITEPAPER.md)** (also rendered in-app at `/whitepaper` and `/docs`).

![MuxPay Landing Hero](./docs/screenshots/landing-light.png)

---

## Developer Quickstart (Two Steps to Integrate)

Derive dedicated customer deposit addresses locally with zero gas, then verify signed webhooks whenever funds arrive—whether paid via **Hosted Checkout** or sent as a **plain token transfer directly to a `W…` address**:

```ts
// 1. Issue a unique memo-free deposit address for Customer #1042 (zero gas)
import { createVirtualAddress, MuxKind } from "@muxpay/sdk";

const { wAddress } = createVirtualAddress(
  treasuryId,
  MuxKind.VirtualAccount,
  1,      // Split Rule #1 (e.g. 85% Operating · 10% Tax · 5% Fee)
  1042n   // Customer / Invoice ID
);
```

```ts
// 2. Verify signed payment notifications on your backend (Next.js / Express)
import { verifyWebhookSignature } from "@muxpay/sdk";

export async function POST(req: Request) {
  const rawBody = await req.text();
  const sig = req.headers.get("x-muxpay-signature");
  if (!(await verifyWebhookSignature(rawBody, sig, process.env.MUXPAY_WEBHOOK_SECRET!))) {
    return new Response("Invalid signature", { status: 401 });
  }
  const { type, data } = JSON.parse(rawBody); // "deposit.detected" | "payment.settled"
  await creditCustomerBalance(data.entityId, data.amount, data.txHash);
  return Response.json({ ok: true });
}
```

Prefer no code? The **MuxPay Dashboard** (`/dashboard`) is our full no-code control panel and live reference application built on `@muxpay/sdk`—complete with Virtual Account creation, Split Rules, Live Rail A + Rail B Payment Feeds, Webhooks testing, and 1-click accounting CSV export.

![MuxPay 3-Step Virtual Accounts Flow](./docs/screenshots/landing-flow-light.png)

![MuxPay Signed Webhooks & SDK Panel](./docs/screenshots/webhooks-sdk.png)

---

## Live Verified Stellar Protocol 30 Testnet Proofs

Full deployment manifest: [deployments.testnet.json](./deployments.testnet.json) (`Test SDF Network ; September 2015`).

![MuxPay Dashboard — Live Direct W... Transfer, Auto-Split & CSV Export](./docs/screenshots/dashboard-live-railb.png)

### Clickable Live Testnet Transactions

| What Was Proven On-Chain | Live Stellar Expert Transaction |
| :--- | :--- |
| **1. Plain Direct XLM Transfer to `W…` Address (Zero Checkout, Zero Memo)** — Raw Stellar CLI `30.0.1` SAC `transfer` of `3.00 XLM` straight to Virtual Account `#1001` (`WBSUTD5Z…H2OO`), emitting `to_muxed_id: 1153202979583558633` | [`c2751b3f…9dafff`](https://stellar.expert/explorer/testnet/tx/c2751b3fe97ac1a177f85edb81db01be777a7f19016cbb1d3424f44d069dafff) |
| **2. Rail B Auto-Reconcile & 3-Way Split (Non-Owner Server Reconciler)** — Dedicated least-privilege reconciler (`GBUOF…6CN2`) splits that exact `3.00 XLM` direct transfer on-chain (`2.40 / 0.45 / 0.15 XLM`) with solvency + `tx_ref` replay guards | [`57250f59…567e61`](https://stellar.expert/explorer/testnet/tx/57250f59aa4906469a04b7c392d9989ba562557e4d9f0c5bace12281b8567e61) |
| **3. Non-Owner Reconciler Appointed (`set_reconciler`)** — Least-privilege separation between treasury owner and reconciliation worker | [`b838607c…87ef14`](https://stellar.expert/explorer/testnet/tx/b838607c3c19a006e23e7eb1a89cd212ffdaa30f1cfa0bb8ec4249693887ef14) |
| **4. Live Varial Browser Hosted Checkout (`5.00 XLM` CAP-84 3-Way Split)** — End-to-end browser checkout signing on Protocol 30 Testnet | [`91489d96…dfc973`](https://stellar.expert/explorer/testnet/tx/91489d96137a0e257af57d3946636262a5b701e749c29e6aa405759775dfc973) |
| **5. CAP-84 `W…` Invoice #1042 Atomic 3-Way Split (`10 XLM` → `8.5 / 1.0 / 0.5`)** | [`5e172e83…a5e4e0`](https://stellar.expert/explorer/testnet/tx/5e172e838850777a134c4ddb4fe65c25d16b519e19bd51cf7ef3aab494a5e4e0) |
| **6. CAP-85 Atomic Fleet Upgrade (`v1 → v2`) + CAP-86 Legacy Sparse Read** | [`02e25ae7…0412bc`](https://stellar.expert/explorer/testnet/tx/02e25ae78358a1c6f44a3e1afae25022b8fd78232fe967007556d7476f0412bc) |
| **7. CAP-87 NIST FIPS 204 `ML-DSA-65` Verified Policy Update (`MUXPAY_PQ_V2`)** | [`ce0ee027…fd484c`](https://stellar.expert/explorer/testnet/tx/ce0ee0274d5993ce9a58ab2068c8e20b8308968dd712300ddb318ec6c8fd484c) |
| **8. OracleGuard Chaos Lab `CircuitBreakerTripped` (`10,981 bps` deviation blocked)** | [`f304bf18…bf0882`](https://stellar.expert/explorer/testnet/tx/f304bf182a85f7b30383a535e29eb8a4340b69f536cc2fd20ce4afdefbf08820) |
| **9. MuxPayCctpAdapter Deployed (Circle CCTP Domain 27 — Prepared & Unit-Tested)** | [`191255e1…7ae5a0`](https://stellar.expert/explorer/testnet/tx/191255e1f9a9e5e9c60157925056c2848742d4a8ee0b4224dade4b9b157ae5a0) |

### Deployed Protocol 30 Testnet Contracts

| Contract | Live Testnet Contract ID | Role |
| :--- | :--- | :--- |
| **OracleGuard** | `CB5TP4F2U3CPG62ZKXRWZEEETPFGOWWW6SCNBAD2MRGXQMW5V2H5OJS3` | Reflector + RedStone median, bidirectional freshness, Chaos Lab |
| **MuxPayFactory** | `CCYMKTH7RI5CKELOHANWQ5OS5VX6FYFMEO3POQLWQJZNPDOFK524AAKF` | CAP-85 Shared Executable Beacon & merchant fleet registry |
| **MuxPayCctpAdapter** | `CBULRX6DYI42LAHRN2AVCHTZEQ2PZ4547DAFCUKTIZOVZKKU4MSAVBCV` | Circle CCTP Domain 27 receiver & offset-376 `W…` hook parser |
| **Demo Treasury (v2)** | `CBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEFEGJ` | Deployed as v1 via CAP-85, upgraded atomically to v2 |

---

## How to Run & Verify

Requires **Node.js `>= 22.12.0`**. Live Stellar Protocol 30 Testnet contract IDs and RPC/Horizon URLs are pre-configured with public defaults, and `@muxpay/sdk` builds automatically.

```bash
git clone https://github.com/Cryptojigi/muxpay.git
cd muxpay
npm install
npm run dev:web
```

Open **http://localhost:3000** → click **Open Dashboard** (or jump straight to `/dashboard/webhooks`, `/pay`, `/docs`, or `/whitepaper`).

### Try Live on Stellar Testnet in 60 Seconds
1. On `/dashboard`, click **Connect Wallet** (Varial / Freighter or MetaMask on **Testnet**) and click **Claim Free Testnet XLM** (built-in Stellar Friendbot top-up).
2. Inspect **Live Incoming Payments** — see both **Direct transfer** (`Detected → Split` with clickable Transfer Tx + Split Tx links) and **Hosted checkout** rows, and click **Export CSV** for accounting output.
3. Click **Open Payable Checkout** → send `5.00 XLM` live to Virtual Account `#1001` with zero memo, or click **Deploy My Treasury (1 Click)** to own an isolated v2 contract, edit Split Rules, and register owner-signed Webhooks.

### Full Automated Verification Suite

See [AGENTS.md](./AGENTS.md) for the complete judge & developer runbook.

```bash
# 1. TypeScript SDK & Backend API tests (Node >= 22.12.0)
npm run test:sdk       # 5/5 tests (CAP-84, Rail B SAC event decoder, CCTP, ML-DSA-65, HMAC webhooks)
npm run test:api       # 5/5 tests (filter batching, auto-reconciler, SEP-53/SSRF webhooks, Horizon, live Oracles)

# 2. Rust Soroban Smart Contracts (Rust + wasm32v1-none + Stellar CLI 30.0.1 — zero env vars required)
bash scripts/build-wasm.sh
cargo test --workspace                                 # 22/22 unit, proptest & full-Wasm CAP-85/86/87 tests
cargo clippy --workspace --all-targets -- -D warnings  # 0 warnings; unsafe/unwrap/expect/panic denied

# 3. Optional: Run backend Indexer, Auto-Reconciler & Signed Webhooks server locally
cp apps/api/.env.example apps/api/.env
npm run dev:api

# 4. Optional: Run 4 cargo-fuzz targets (Linux / WSL)
bash scripts/oracle-vm-fuzz.sh 60
```

### Verified `cargo-fuzz` Security Results (`8,156,205` Runs · `0` Crashes)

Executed via `bash scripts/oracle-vm-fuzz.sh 60` (`rustc 1.103.0-nightly`, `cargo-fuzz 0.13.2`, `libFuzzer`, `60s` per target):

| Fuzz Target | Executions | Speed | Coverage (`cov` / `ft`) | Invariant Verified | Crashes |
| :--- | :---: | :---: | :---: | :--- | :---: |
| `fuzz_cctp_hookdata_parser` | **2,825,777** | 46,324 /s | 47 / 48 | Arbitrary CCTP `BurnMessageV2` + `MUXPAY01` bytes never panic | **0** |
| `fuzz_strkey_validator` | **4,990,139** | 81,805 /s | 115 / 172 | Arbitrary bytes never panic; all `W…` CAP-84 StrKeys round-trip losslessly | **0** |
| `fuzz_split_math` | **163,694** | 2,683 /s | 1,153 / 2,889 | Exact penny conservation (`sum(payouts) == gross`, non-negative legs) across 1–8 recipients | **0** |
| `fuzz_oracle_aggregator` | **176,595** | 2,895 /s | 987 / 2,446 | Median strictly within `[min, max]` and `deviation_bps` overflow-safe across 1–8 feeds | **0** |
| **Total** | **8,156,205** | — | — | **All 4 parsers & math invariants held** | **0** |

*Cross-machine reproducible Wasm build verified across Oracle Linux VM and WSL (`muxpay_cctp_adapter.wasm` SHA-256 `922c58f7f5d686974f28b739131412bbb82c36dae016c914f7a55f2a135634de`).*

---

## Why MuxPay Exists

### Why Memos & `M…` Addresses Aren't Enough
On Stellar, **memos persist because muxed `M…`-address support is uneven across wallets and exchanges. And even where `M…` addresses are used, they point at a plain classic `G…` account — never a smart contract.** A `G…` account cannot execute programmable payout splits, enforce dual-oracle exchange-rate circuit breakers, park failed splits in claimable escrow, or require post-quantum approvals.

On EVM chains, payment processors avoid memos by generating disposable `0x…` wallets or `CREATE2` forwarders per buyer — forcing teams to secure millions of keys, fund gas per address, sweep deposits back to HQ, and run separate payout transactions afterward.

### How Stellar Protocol 30 `CAP-84` (`W…`) Solves This
**Protocol 30 ("Bell")** puts the 64-bit muxed ID **directly inside a Soroban smart contract address (`W…`)**:
- **One merchant contract (`C…`) issues up to 281 trillion zero-gas, memo-free virtual deposit addresses (`W…`)** bit-packed as `[4b Account Type | 12b Split Rule # | 48b Customer/Invoice #]`.
- **Dual-Rail Settlement:**
  - **Rail A (Hosted Checkout):** Payers settle atomically via `settle_muxed` from Varial or MetaMask.
  - **Rail B (Any Compatible Wallet / CLI Direct Transfer):** Payers send a plain token transfer directly to `W…` with zero MuxPay UI (verified live with Stellar CLI `30.0.1` and `@stellar/stellar-sdk` `17.4.0`). MuxPay's topic-filtered indexer detects `to_muxed_id`, fires signed webhooks, and a dedicated least-privilege reconciler splits the deposit on-chain via `reconcile_direct_deposit`.
- **Unstoppable Escrow Splits:** Because Circle USDC supports `auth_revocable: true`, if a secondary split recipient is frozen or lacks a trustline, MuxPay parks *only their leg* in `ClaimableSplit` escrow so the customer's payment still completes.

---

## Who Uses MuxPay

1. **Exchanges, Neobanks & On/Off-Ramps:** Derive one permanent `W…` deposit address per user via `@muxpay/sdk` on signup, eliminate *"forgot my memo"* support tickets, and credit balances automatically from HMAC-signed webhooks.
2. **Marketplaces & Multi-Vendor Platforms:** Split every order (`85% Seller / 10% Tax / 5% Platform`) in 5 seconds with escrow fallback for unready seller wallets.
3. **Global Agencies & SaaS Billing Teams:** Start no-code in the Dashboard, share hosted checkout links per client invoice, and export CSV settlement ledgers.

---

## Under the Hood: 2026 Stellar Protocol Architecture

Beyond core virtual accounts and splits, MuxPay builds natively on Stellar's 2026 protocol stack:

| 2026 Stellar Upgrade | Role Inside MuxPay |
| :--- | :--- |
| **Protocol 30 `CAP-84` (`W…`)** | Bit-packed `[4b kind \| 12b split_rule_id \| 48b entity_id]` virtual deposit addresses on 1 contract |
| **Protocol 28 `CAP-85` (Shared Executables)** | `MuxPayFactory` deploys isolated treasuries and upgrades the entire fleet `v1 → v2` in 1 transaction |
| **Protocol 28 `CAP-86` (Sparse Maps)** | Legacy `v1` invoices unpack cleanly on `v2` (`memo_tag: None`) with zero data migration |
| **Protocol 30 `CAP-87` (`ML-DSA-65`)** | Optional NIST FIPS 204 post-quantum guard (`env.crypto().ml_dsa_65_verify`, context `MUXPAY_PQ_V2`) on split-rule updates |
| **Protocol 30 `CAP-88` (Millisecond Clock)** | `apps/api` decodes exact `closeTimeMs` timestamps directly from ledger `headerXdr` |
| **2026 Oracles (Reflector + RedStone)** | Live `2/2` quorum median + bidirectional freshness + `500 bps` circuit breaker + isolated `CHAOS_XLM` lab |
| **Circle CCTP V2 (Domain 27)** | `MuxPayCctpAdapter` deployed on Testnet & unit-tested against `BurnMessageV2` offset `376` (prepared for EVM burns) |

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
├── packages/sdk/                 # Strict TypeScript SDK (@muxpay/sdk): CAP-84, SAC decoder, HMAC webhooks, ML-DSA-65
├── apps/api/                     # Node 22+ Topic-Filtered Indexer, Rail B Auto-Reconciler, Signed Webhooks, Relayer
├── apps/web/                     # Next.js 15 Landing, Dashboard, Webhooks UI, Checkout, /docs & /whitepaper
├── docs/
│   ├── WHITEPAPER.md             # Complete technical & economic whitepaper
│   └── screenshots/              # High-resolution UI screenshots
├── deployments.testnet.json      # Live verified Protocol 30 Testnet contract & transaction manifest
└── AGENTS.md                     # Exact judge & developer build/test runbook
```

---

## Honest Disclosures & Security Notes
- **Network:** Deployed on **Stellar Protocol 30 Testnet** (`Test SDF Network ; September 2015`).
- **Rail B Direct-Transfer Support & Trust Model:** Direct plain token transfers to `W…` addresses are verified live using **Stellar CLI `30.0.1`** and **`@stellar/stellar-sdk` `17.4.0`** (GUI wallet send-screen support for `W…` varies by wallet release). Because a Soroban contract cannot read unrelated transactions, Rail B attribution trusts the appointed reconciler's reported `tx_ref`/`to_muxed`; on-chain solvency (`amount <= live_balance - accounted`) and replay guards (`DirectDepositClaimed(tx_ref)`) ensure a faulty reconciler can never split more than the treasury received or split any deposit twice. Merchants can appoint their own reconciler or reconcile manually.
- **Cross-Chain Circle CCTP V2 (Prepared & Unit-Tested):** `MuxPayCctpAdapter` is deployed on Stellar Testnet (Domain 27) and unit-tested against `BurnMessageV2` offset `376`, and `/pay` derives live `bytes32` receiver + 79-byte `MUXPAY01` hookData for Base Sepolia & Ethereum Sepolia. No live EVM-to-Stellar burn has been executed in this Testnet demo.
- **Webhook Security:** Each registered webhook endpoint receives a unique `whsec_…` secret (returned once at registration), requires an on-chain treasury owner SEP-53 wallet signature, and enforces resolved-IP SSRF checks (blocking private, loopback, and cloud metadata IP ranges before every outbound request).
- **Stellar Security Notice Compliance (`Address::executable`, Discussion #2092):** Zero MuxPay contracts call `Address::executable()`. `MuxPayCctpAdapter` verifies target treasuries strictly via `MuxPayFactory.is_registered_treasury(...)`.
- **Oracles:** Live money-moving pairs (`XLM_USD`, `USDC_USD`) aggregate independent live Testnet **Reflector CEX/DEX + RedStone Multi-Feed** feeds (`is_chaos_sandbox: false`). Chaos testing is isolated strictly to `CHAOS_XLM`.
- **RPC `queryEvents` (Beta):** Only `archive-node-beta` RPC nodes enable `queryEvents`; `apps/api` automatically uses `queryEvents` when `STELLAR_EVENTS_RPC_URL` supports it and seamlessly falls back to `getEvents` while decoding true CAP-88 `closeTimeMs` from `headerXdr`.
- **Secret Hygiene:** Zero private keys or secret API keys exist in `apps/web` or `NEXT_PUBLIC_*`. `RECONCILER_SECRET`, `RELAYER_SIGNER_SECRET`, and per-endpoint webhook secrets stay strictly server-side in `apps/api`.

---

## License
MIT © 2026 MuxPay
