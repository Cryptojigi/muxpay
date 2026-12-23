# AGENTS.md — MuxPay Judge & Developer Runbook

Exact, zero-friction commands for judges and AI agents to clone, build, test, and run **MuxPay** on **Stellar Protocol 30 ("Bell") Testnet**.

## 1. Pinned Protocol 30 Versions
- **Node.js:** `>= 22.12.0` (verified on `v24.20.0`)
- **Stellar JavaScript SDK:** `17.4.0`
- **Stellar CLI:** `30.0.1` · **Soroban Rust SDK:** `30.0.0` (target `wasm32v1-none`) *(only required if compiling/testing Rust contracts)*

## 2. One-Command Web App Start (Zero `.env`, Zero Database, Zero Rust Required)
```bash
git clone https://github.com/Cryptojigi/muxpay.git
cd muxpay
npm install
npm run dev:web
```
`npm run dev:web` automatically builds `@muxpay/sdk` first and launches Next.js at **http://localhost:3000**, pre-wired to our live Stellar Protocol 30 Testnet contracts:
- Landing page: `/`
- Interactive Dashboard (no-code control panel built on `@muxpay/sdk`): `/dashboard` (1-click Friendbot XLM top-up, Live Balances, Live Rail A + Rail B Incoming Payments, 1-click CSV export)
- Signed Webhooks & SDK testing panel: `/dashboard/webhooks`
- Live Hosted Checkout: `/pay`
- Documentation & Whitepaper: `/docs` and `/whitepaper` (also `docs/WHITEPAPER.md`)

## 3. Full Verification Suite

### A. TypeScript SDK & Backend API Tests (Indexer, Auto-Reconciler, Signed Webhooks, Live Oracles & Horizon)
```bash
npm run test:sdk       # 5/5 tests: CAP-84 W..., Rail B SAC decoder, CCTP, ML-DSA-65, HMAC webhooks
npm run test:api       # 5/5 tests: filter batcher, auto-reconciler, SEP-53/SSRF webhooks, Horizon, live Reflector+RedStone
node scripts/verify-testnet-env.mjs
```

### B. Rust Smart Contracts (`soroban-sdk 30.0.0` — Zero Env Vars Required)
```bash
# Build & optimize all 5 Protocol 30 Wasm contracts into ./target/wasm32v1-none/release/
bash scripts/build-wasm.sh

# Run all 22 unit, proptest, and full-Wasm CAP-85/86/87 integration tests
cargo test --workspace

# Strict lint gate (unsafe_code=deny, unwrap/expect/panic=deny in production paths)
cargo clippy --workspace --all-targets -- -D warnings
```

### C. Optional Local Backend Server (`apps/api`)
```bash
cp apps/api/.env.example apps/api/.env
npm run dev:api        # Node 22 auto-loads .env via --env-file-if-exists=.env
```

### D. Security Fuzzing (`cargo-fuzz` on Linux / Oracle VM)
```bash
bash scripts/oracle-vm-fuzz.sh 60
```

## 4. Environment Variables & Secret Isolation
- Frontend (`apps/web`) needs **no `.env` file** to run against live Testnet (all public Testnet contract IDs & RPC URLs have verified defaults in `apps/web/src/lib/contracts.ts`, overrideable via `apps/web/.env.local`).
- Server-only secrets (`RECONCILER_SECRET`, `RELAYER_SIGNER_SECRET`, `OZ_RELAYER_API_KEY`) and per-endpoint webhook secrets (`whsec_...`) live **strictly** server-side in `apps/api` (never committed, never exposed in `apps/web` or `NEXT_PUBLIC_*`).

## 5. Honest Disclosures
- Deployed on **Stellar Testnet** (`Test SDF Network ; September 2015`).
- **Any-Wallet Rail B Direct Transfers:** Verified live on Protocol 30 Testnet via plain Stellar CLI `30.0.1` XLM SAC `transfer` directly to `W…` (`c2751b3fe97ac1a177f85edb81db01be777a7f19016cbb1d3424f44d069dafff`), auto-reconciled & split on-chain by a dedicated non-owner reconciler (`57250f59aa4906469a04b7c392d9989ba562557e4d9f0c5bace12281b8567e61`). Attribution trusts the appointed reconciler's reported `tx_ref`/`to_muxed`, while on-chain solvency (`amount <= live_balance - accounted`) and replay guards (`DirectDepositClaimed(tx_ref)`) cap worst-case risk.
- **Circle CCTP V2 Cross-Chain:** `MuxPayCctpAdapter` is deployed on Stellar Testnet (Domain 27) and unit-tested against `BurnMessageV2` offset `376`, labeled as prepared & unit-tested (no live EVM Sepolia burn executed in this demo).
- **Stellar Security Notice (`Address::executable`, Discussion #2092):** Zero MuxPay contracts call `Address::executable()`. `MuxPayCctpAdapter` verifies targets via `MuxPayFactory.is_registered_treasury(...)`.
- **Oracles:** Live money-moving pairs (`XLM_USD`, `USDC_USD`) aggregate independent live Testnet **Reflector CEX/DEX + RedStone Multi-Feed** feeds (`is_chaos_sandbox: false`). Chaos simulation is isolated strictly to `CHAOS_XLM`.
- **RPC `queryEvents` (Beta):** Only `archive-node-beta` RPC nodes enable `queryEvents`; `apps/api` automatically uses `queryEvents` when supported and seamlessly falls back to `getEvents` while decoding true CAP-88 `closeTimeMs` from `headerXdr`.
