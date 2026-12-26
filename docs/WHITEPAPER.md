# Trellis Whitepaper
### One Treasury. Infinite Accounts.
**Version 1.0 · December 2026 · Built on Stellar Protocol 30 ("Bell")**

---

## Abstract

Digital dollar payments on public blockchains have historically forced businesses into a broken trade-off. On account-based networks like Stellar, attributing payments across thousands of customers meant sharing a single address and hoping buyers remembered to attach a fragile **memo code** — a constant source of lost deposits and support tickets. On EVM chains (Ethereum, BNB Chain, Base), payment processors avoided memos by spinning up **millions of disposable private-key addresses or `CREATE2` forwarder contracts**, forcing them to manage massive hot-wallet key estates, fund every deposit address with gas, sweep funds back to HQ, and then run separate payout transactions to split revenue.

**Trellis** introduces a third model made possible by **Stellar Protocol 30 ("Bell")** and **Protocol 28 ("Adapter")**: **one non-custodial treasury contract (`C…`) capable of issuing up to 281 trillion unique, memo-free virtual deposit addresses (`W…`) at zero creation cost**. Each `W…` address deterministically embeds the payment type, revenue-split rule, and customer/invoice identifier directly inside the address itself. The moment funds arrive — whether natively on Stellar in USDC/XLM or bridged in one step from Ethereum or Base via **Circle CCTP V2 (Domain 27)** — the treasury verifies dual-source market rates, executes atomic multi-way payout splits with built-in escrow protection against frozen recipients, upgrades its entire merchant fleet in one transaction without data migration, and optionally locks critical policy changes behind **NIST FIPS 204 `ML-DSA-65` post-quantum cryptography** verified natively inside Stellar Core.

---

## 1. The Problem: Why Crypto Payment Infrastructure Still Feels Fragile

Imagine running a modern online business — a SaaS platform, freelance marketplace, creator network, B2B invoicing tool, or cross-border payroll app — and trying to collect USDC or XLM from 50,000 customers.

Today you run into **five concrete failures**:

| Failure Mode | What Goes Wrong Today | Real Business Impact |
| :--- | :--- | :--- |
| **1. The Memo Trap (Legacy Stellar)** | Sharing one wallet address and asking buyers to type `Memo: 1042`. | Buyers forget memos or exchanges strip them → stuck funds, angry customers, manual reconciliation. |
| **2. The Sweeping Trap (BEP-20 / EVM)** | Generating a disposable `0x…` keypair or `CREATE2` forwarder per order. | Millions of private keys to secure, extra gas to fund & sweep every mailbox, slow multi-step payouts. |
| **3. Split-Recipient Checkout Failure** | Splitting revenue (`85% Seller / 10% Tax / 5% Platform`) in a naive smart contract. | Real regulated stablecoins like Circle USDC have `auth_revocable: true`. If *one* secondary recipient lacks a trustline or is frozen, **the entire customer checkout reverts**. |
| **4. Single-Oracle Manipulation** | Converting XLM to USD using a single price feed. | A stale or manipulated price quote silently drains merchant treasuries or overcharges payers. |
| **5. Unupgradeable Fleet & Quantum Risk** | Deploying thousands of isolated merchant contracts with classical Ed25519 keys. | Security fixes require begging thousands of merchants to migrate manually; long-lived treasuries have no quantum upgrade path. |

### The Armored Vault Analogy
- **Old EVM/BEP-20 checkout:** Build a disposable mailbox (`0x…`) with its own private key for every buyer, then send an armored truck with gas to unlock and empty each mailbox back to HQ.
- **Trellis on Stellar Protocol 30:** Build **one armored HQ vault (`C…`)** with **millions of uniquely numbered mail slots (`W…`)** machined directly into the wall. Zero extra private keys. Zero sweeping. Zero memos. The second money drops through slot `#1042`, the vault immediately knows who paid and splits the cash across every partner in ~5 seconds.

---

## 2. Architecture Overview

Trellis is composed of **five modular Soroban smart contracts** (`soroban-sdk 30.0.0`, zero `unsafe` code, zero `.unwrap()` / `.expect()` / `panic!` on production paths), a shared pure-Rust library (`crates/muxpay-common`), a strict TypeScript SDK (`@trellis/sdk`), an optional off-chain operations server (`@trellis/api`), a 1-line drop-in embed widget (`/embed.js`), and a mobile-first Merchant Dashboard + Hosted Checkout (`@trellis/web`).

```text
  Payers (Varial / MetaMask / Base / Ethereum)
        │
        ├── Native Stellar Payment (USDC or XLM) ─────────────────────────┐
        │                                                                 ▼
        └── EVM USDC Burn (Circle CCTP V2) ──► Trellis CCTP Adapter ──► Trellis Treasury (v2)
                                               (muxpay-cctp-adapter,      │  ▲  (muxpay-treasury-v2)
                                                Domain 27)                │  │ CAP-85 Shared Beacon
                                                                          │  │ (1-Tx Fleet Upgrade)
                                                                          │  └── Trellis Factory
                                                                          │      (muxpay-factory)
                                                                          ├──► OracleGuard
                                                                          │    (Reflector + RedStone)
                                                                          │
                                                                          └──► Atomic Splits (1..8 legs)
                                                                               ├── Paid directly (SAC transfer)
                                                                               └── Failed leg → ClaimableSplit Escrow
```

### Core Contracts
1. **`crates/muxpay-common`** — Bit-packed 64-bit `MuxId` codec, pure-Rust panic-free `W…` StrKey + CRC16-XMODEM validator, conservation-guaranteed split arithmetic, and TTL maintenance helpers.
2. **`contracts/oracle-guard`** — Composable multi-oracle price aggregator & circuit breaker combining **Reflector SEP-40** and **RedStone Multi-Feed**.
3. **`contracts/muxpay-factory`** — **Protocol 28 CAP-85** Shared Executable Beacon factory that deploys isolated merchant treasuries and upgrades the entire fleet in a single atomic transaction.
4. **`contracts/muxpay-treasury-v1` & `v2`** — **Protocol 30 CAP-84** dual-rail virtual-account settlement engine, push-with-pull-escrow revenue splitter, asset allowlist, **CAP-86** zero-migration sparse-map schema evolution, and **CAP-87 NIST FIPS 204 `ML-DSA-65`** post-quantum policy guard.
5. **`contracts/muxpay-cctp-adapter`** — **Circle CCTP V2 (Domain 27)** single-transaction receiver that parses validated `MUXPAY01` routing hooks at verified `BurnMessageV2` byte offset `376`, mints Stellar USDC, and atomically triggers treasury settlement and splits.

---

## 3. Core Technical Innovations

### 3.1 CAP-84 Programmable Virtual Deposit Addresses (`W…`)
Stellar Protocol 30's **CAP-84** introduces 69-character StrKey addresses starting with `W` (version byte `0xB0`, encoding a 32-byte contract hash + a 64-bit unsigned integer `mux_id` + CRC16-XMODEM checksum).

Trellis treats that 64-bit `mux_id` as a deterministic, self-describing routing header:

```text
Bit:    63 .. 60        59 .. 48            47 .. 0
      ┌──────────┬────────────────────┬─────────────────────────┐
      │   kind   │   split_rule_id    │        entity_id        │
      │ (4 bits) │     (12 bits)      │        (48 bits)        │
      └──────────┴────────────────────┴─────────────────────────┘
```

- **`kind` (4 bits):** Distinguishes payment semantics on-chain:
  - `0 = Invoice` (fixed-amount, one-time payable invoice with optional expiry & accounting memo tag)
  - `1 = VirtualAccount` (zero-gas, reusable customer deposit account — requires zero prior on-chain setup!)
  - `2 = EscrowBucket` (held milestone / dispute bucket)
  - `3 = CctpRoute` (cross-chain Circle CCTP V2 settlement route)
- **`split_rule_id` (12 bits):** Selects from up to **4,096** distinct split profiles per merchant treasury (`0..=4095`).
- **`entity_id` (48 bits):** Identifies up to **281,474,976,710,655 (~281 trillion)** unique customers or invoices per contract.

**Panic-Free Validation:** Because Soroban's `MuxedAddress::from_string_bytes` traps on malformed strings, `muxpay-common` implements a pure-Rust `validate_muxed_contract_strkey` validator (length 69, `'W'` prefix, RFC 4648 Base32 alphabet, `0xB0` version byte, CRC16-XMODEM verification) before ever invoking host deserialization.

---

### 3.2 Dual-Rail Settlement & Unstoppable Push-with-Pull-Escrow Splits

Trellis supports **both** ways users pay in the real world:
- **Rail A (`settle_muxed` & `settle_from_cctp`):** Atomic checkout where the customer (or the Trellis CCTP Adapter, `muxpay-cctp-adapter`) invokes the treasury directly, triggering live multi-oracle FX conversion (if needed) and instant payout distribution in one ledger close (~5 seconds).
- **Rail B (`reconcile_direct_deposit`):** Handles customers who simply copy a `W…` address and send raw USDC/XLM from any Stellar wallet with zero memo. To prevent double-counting or draining escrowed funds, Rail B enforces a strict **mathematical solvency invariant** on-chain:
  $$\text{reconcile\_amount} \le \text{token.balance}(\text{treasury}) - \text{AccountedBalance}(\text{asset})$$
  paired with per-transaction replay protection (`DirectDepositClaimed(tx_ref)`).

**Conservation-Guaranteed Split Math & Escrow Fallback:**
- Split rules accept `1..=8` recipients whose weights sum to exactly `10,000` basis points (`100.00%`). All arithmetic uses checked integer division (`checked_mul` / `checked_div`), routing any sub-stroop dust remainder deterministically to recipient index `0` so $\sum \text{payouts} \equiv \text{gross\_amount}$ always holds (verified via `proptest` and `cargo-fuzz`).
- When distributing funds, Trellis calls `token.try_transfer(...)` for each leg. If a secondary recipient lacks a trustline or has been frozen by a regulated issuer (`auth_revocable: true`, such as Circle USDC), **the customer's payment does not revert**. Instead, only that recipient's slice is credited to `ClaimableSplit(recipient, asset)` and `AccountedBalance(asset)`, emitting `SplitEscrowed` so the recipient can call `claim_escrowed_split` once their wallet is ready.

---

### 3.3 Composable Multi-Oracle `OracleGuard` (Reflector + RedStone)

Following Stellar's DeFi security mandate (*"Never trust a single price feed for anything that moves money"*), `OracleGuard` normalizes heterogeneous live oracle networks into 18-decimal (`1e18`) fixed-point USD quotes:

- **Reflector CEX/DEX (SEP-40):** Returns `i128` at `14` decimals with timestamps in **seconds** (`300s` heartbeat).
- **RedStone Multi-Feed:** Returns `U256` at `8` decimals with `package_timestamp` in **milliseconds**.

**Critical Safety Guarantees:**
1. **Timestamp Normalization & Bidirectional Freshness:** RedStone millisecond timestamps are divided by `1,000` before comparison against Stellar ledger seconds. Comparing raw milliseconds with `saturating_sub` would silently evaluate to `0` and disable staleness protection! `OracleGuard` rejects **both** stale feeds (`now - ts > max_age_secs`) **and** future-dated feeds (`ts > now + max_future_drift_secs`).
2. **Minimum Quorum (`min_quorum = 2`):** Live money-moving pairs (`XLM_USD`, `USDC_USD`) require agreement across both independent oracle networks.
3. **Deviation Circuit Breaker:** Computes the median price and checks pairwise spread against `max_deviation_bps` (`500 bps` = `5.00%` default). If breached, `OracleGuard` emits `CircuitBreakerTripped` and returns `OracleError::DeviationCircuitBreaker (#108)`, halting settlement before funds move.
4. **Isolated Chaos Sandbox (`CHAOS_XLM`):** Simulated price shocks are structurally flagged `is_chaos_sandbox: true` and strictly isolated from real money-moving pairs.

---

### 3.4 Circle CCTP V2 Domain 27 — Cross-Chain Adapter (Prepared & Unit-Tested)

The **Trellis CCTP Adapter** (`muxpay-cctp-adapter`) is deployed on Stellar Testnet (Domain `27`), unit-tested against verified `BurnMessageV2` offset `376`, and fuzz-tested (`2,825,777` runs, `0` crashes) so EVM USDC burns can settle directly into Stellar virtual accounts (note: no live EVM Sepolia burn is executed in this Testnet demo):

1. On Base Sepolia (Domain `6`) or Ethereum Sepolia (Domain `0`), the payer calls Circle's `TokenMessengerV2.depositForBurnWithHook` targeting Stellar **Domain `27`**, setting `mintRecipient` and `destinationCaller` to the Trellis CCTP Adapter's (`muxpay-cctp-adapter`) 32-byte contract ID, and passing a canonical **79-byte `hookData`** payload:
   ```text
   magic: "MUXPAY01" (8 bytes) || w_len: 0x0045 (2 bytes) || w_strkey (69 ASCII bytes)
   ```
2. Once Circle Iris attests the burn, Trellis CCTP Adapter (`muxpay-cctp-adapter`) executes `receive_and_settle(message, attestation)` atomically:
   - Verifies `MessageV2` header (`version == 1`, `destDomain == 27`, `recipient == TokenMessengerMinter`) and `BurnMessageV2` (`mintRecipient == self`).
   - Reads `hookData` at verified global byte offset **`376`** and runs the panic-free pure-Rust `W…` validator.
   - Verifies `factory.is_registered_treasury(target_treasury)` to prevent unauthorized routing.
   - Measures exact minted USDC delta via `MessageTransmitter.receive_message(self, message, attestation)`.
   - Authorizes a least-privilege sub-invocation (`env.authorize_as_current_contract`) so `target_treasury.settle_from_cctp` pulls the freshly minted USDC and executes the merchant's split rule **in the same transaction**.

---

### 3.5 Protocol 28 Atomic Fleet Upgrades (CAP-85) & Zero-Migration Schema Evolution (CAP-86)

Every merchant treasury deployed via **Trellis Factory** (`muxpay-factory`) `create_treasury` points to a **CAP-85 Shared Executable Reference** (`ContractExecutable::ExternalRef { owner: factory, tag: "treasury_v1" }`).

- **1-Transaction Fleet Upgrade:** When a security improvement or new feature ships, calling Trellis Factory's `upgrade_fleet(v2_wasm_hash, 2)` atomically upgrades **every** merchant treasury on Stellar simultaneously.
- **Zero-Migration Backward Compatibility (CAP-86):** Because all persistent structs (`TreasuryConfig`, `InvoiceRecord`) are named `#[contracttype]` maps, upgrading from `v1` to `v2` appends new `Option<T>` fields (`pq_public_key`, `pq_threshold`, `pq_nonce`, `memo_tag`). Protocol 28's `sparse_map_unpack_to_slice` reads pre-upgrade `v1` records directly on `v2` with new fields defaulted to `None`, avoiding migration scripts, downtime, or broken payment links.

---

### 3.6 Protocol 30 Native Post-Quantum Custody (CAP-87 `ML-DSA-65`)

Standard Ed25519 keys are vulnerable to future cryptographically relevant quantum computers ("harvest now, forge later"). Under **Trellis Treasury v2** (`muxpay-treasury-v2`), merchants can opt into **NIST FIPS 204 `ML-DSA-65`** policy protection:

1. `enable_pq_guard(pq_public_key: BytesN<1952>, threshold: i128)` locks the treasury so standard `upsert_split_rule` calls automatically reject with `PostQuantumAuthRequired (#223)`.
2. Any subsequent split-rule update must call `upsert_split_rule_pq(...)` with a 3,309-byte `ML-DSA-65` signature over the contract's canonical domain-bound payload:
   ```text
   "SPLIT_RULE_V2:" || contract_id_xdr || pq_nonce_be || rule_id_be || active_u8 || legs_xdr
   ```
3. Stellar Core verifies the signature natively via Protocol 30's 4-argument host function:
   ```rust
   env.crypto().ml_dsa_65_verify(&pq_pk, &payload, &pq_signature, &Bytes::from_slice(&env, b"MUXPAY_PQ_V2"));
   ```
   and increments `pq_nonce` to block replay attacks.

---

## 4. Security Engineering & Verification Standards

Trellis is built to institutional smart-contract standards:
- **Compiler & Lint Discipline:** `#![deny(unsafe_code)]`, `clippy::all`, `clippy::unwrap_used`, `clippy::expect_used`, and `clippy::panic` denied across production contract paths (`0` warnings).
- **Unit, Property & Full-Wasm Integration Tests:** `22/22` Rust tests passing, including `proptest` invariants on split conservation and `MuxId` round-trips, cross-language `W…` test vectors matching `@stellar/stellar-sdk@17.4.0`, and real compiled `v1.wasm → v2.wasm` CAP-85/86/87 integration tests.
- **4 Dedicated `cargo-fuzz` Targets (`8,156,205` Runs · `0` Crashes):** `fuzz_strkey_validator` (`4,990,139` runs), `fuzz_cctp_hookdata_parser` (`2,825,777` runs), `fuzz_oracle_aggregator` (`176,595` runs), and `fuzz_split_math` (`163,694` runs) all completed with `0` crashes (`60s` per target, `libFuzzer`). Cross-machine reproducible Wasm build confirmed across Oracle Linux and WSL (`muxpay_cctp_adapter.wasm` SHA-256 `922c58f7f5d686974f28b739131412bbb82c36dae016c914f7a55f2a135634de`).
- **Signed Webhook & SSRF Security:** Each webhook endpoint requires an on-chain treasury owner SEP-53 wallet signature, receives a unique per-endpoint `whsec_…` HMAC-SHA256 secret (returned once), and validates resolved DNS IPs before every outbound request to block private, loopback, and cloud metadata ranges.
- **Zero Client Secret Exposure:** All frontend bundles contain strictly public contract IDs and RPC URLs (`NEXT_PUBLIC_*`). `RECONCILER_SECRET`, `RELAYER_SIGNER_SECRET`, and per-endpoint webhook secrets exist exclusively server-side in `apps/api`.
- **Asset Flag Hygiene:** Before merchants enable any Stellar asset, Trellis inspects live Horizon issuer flags (`auth_required`, `auth_revocable`, `auth_clawback_enabled`) and flags regulated/freeze-capable assets clearly.

---

## 5. Business Model & Real-World Sustainability

Trellis follows the proven **Open-Core Non-Custodial Rail** model (comparable to Squads Pro and Relay.link):

1. **Core Smart Contracts — 0% Protocol Fee:** Merchants pay only Stellar's microscopic network fee (~`0.002 XLM`), maximizing trust, open-source adoption, and developer composability.
2. **Managed Cross-Chain & Gasless Relaying (`$0.25 + 0.10%` per relayed checkout):** Payers arriving with USDC from Base or Ethereum (or paying gasless without holding XLM) get guaranteed 1-click Circle CCTP attestation & fee-sponsored settlement — still >95% cheaper than card processing (`2.9% + $0.30`).
3. **Trellis Cloud B2B SaaS (`$0` Starter → `$49–$149/mo` Pro):** Non-custodial merchant operations suite providing 24/7 Rail B direct-deposit auto-reconciliation, guaranteed webhook delivery, custom-branded `/pay` checkout pages, team roles, and QuickBooks/CSV accounting exports.

---

## 6. Live Protocol 30 Testnet Verification Manifest

Every claim in this whitepaper is verifiable today on **Stellar Protocol 30 ("Bell") Testnet**:

| Component / Proof | Address / Transaction Hash |
| :--- | :--- |
| **OracleGuard Contract** | `CB5TP4F2U3CPG62ZKXRWZEEETPFGOWWW6SCNBAD2MRGXQMW5V2H5OJS3` |
| **Trellis Factory (`muxpay-factory`, CAP-85 Beacon)** | `CCYMKTH7RI5CKELOHANWQ5OS5VX6FYFMEO3POQLWQJZNPDOFK524AAKF` |
| **Trellis CCTP Adapter (`muxpay-cctp-adapter`, Domain 27)** | `CBULRX6DYI42LAHRN2AVCHTZEQ2PZ4547DAFCUKTIZOVZKKU4MSAVBCV` |
| **Demo Treasury (v1 → v2)** | `CBSUTD5ZJGGE6QIBYB7QMLMK6YDULUB4GEQSSQFA7TDIUBRM43ZEFEGJ` |
| **Live Web App & 1-Line Embed Store (Vercel)** | `https://trellispay.vercel.app` (`/demo-store`, `/embed.js`, `/dashboard`) |
| **Live Hosted Backend API (Oracle VM HTTPS)** | `https://trellis-api.140-238-84-124.sslip.io/health` |
| **Plain Direct CLI XLM Transfer to `W…` (#1001, Zero Memo)** | `c2751b3fe97ac1a177f85edb81db01be777a7f19016cbb1d3424f44d069dafff` |
| **Non-Owner Reconciler Appointed (`set_reconciler`)** | `b838607c3c19a006e23e7eb1a89cd212ffdaa30f1cfa0bb8ec4249693887ef14` |
| **Rail B Auto-Reconcile & Split (`3.00 XLM` → `2.40 / 0.45 / 0.15`)** | `57250f59aa4906469a04b7c392d9989ba562557e4d9f0c5bace12281b8567e61` |
| **Live Browser Varial 5 XLM 3-Way Split** | `91489d96137a0e257af57d3946636262a5b701e749c29e6aa405759775dfc973` |
| **CAP-84 10 XLM Atomic 3-Way Split** | `5e172e838850777a134c4ddb4fe65c25d16b519e19bd51cf7ef3aab494a5e4e0` |
| **CAP-85 Fleet Upgrade (v1 → v2) + CAP-86 Read** | `02e25ae78358a1c6f44a3e1afae25022b8fd78232fe967007556d7476f0412bc` |
| **CAP-87 NIST ML-DSA-65 Policy Update** | `ce0ee0274d5993ce9a58ab2068c8e20b8308968dd712300ddb318ec6c8fd484c` |
| **OracleGuard Circuit Breaker Trip (`10,981 bps`)** | `f304bf182a85f7b30383a535e29eb8a4340b69f536cc2fd20ce4afdefbf08820` |

---

## 7. Roadmap

- **Phase 1 (Complete — Dec 2026):** All 6 Protocol 30 Soroban contracts live on Testnet (`22/22` tests, `8,156,205` fuzz runs with `0` crashes), TypeScript SDK (`@trellis/sdk`), 1-line drop-in embed widget (`/embed.js`) + interactive demo storefront (`/demo-store`), 1-command `npm run demo` proof runner, Topic-Filtered CAP-88 Event Indexer, Rail B Auto-Reconciler, SEP-53/SSRF Signed Webhook Dispatcher hosted on Oracle VM HTTPS, full Varial/MetaMask Dashboard + Hosted Checkout (`?amount=&asset=&return_url=`), 1-click CSV export, interactive walkthrough, documentation & whitepaper.
- **Phase 2 (Q1 2027):** External smart-contract security audit, live Base/Ethereum Mainnet Circle CCTP relayer SLA, Stellar Registry verified reproducible releases, public `npmjs.com` release of `@trellis/sdk`, and Stellar Community Fund (SCF) Mainnet launch.
- **Phase 3 (Q2 2027):** Branded merchant checkout domains, QuickBooks/Xero ERP accounting sync, team RBAC controls, and opt-in DeFi yield routing for idle reserves.
