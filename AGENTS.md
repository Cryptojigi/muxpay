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
- Interactive Dashboard: `/dashboard` (includes 1-click Friendbot Testnet XLM top-up, Live Balances, Live Incoming Payments feed, and 6-step walkthrough)
- Live Hosted Checkout: `/pay`
- Documentation & Whitepaper: `/docs` and `/whitepaper` (also `docs/WHITEPAPER.md`)

## 3. Full Verification Suite

### A. TypeScript SDK & Live Testnet Backend Tests
```bash
npm run test:sdk
npm run test:api
node scripts/verify-testnet-env.mjs
```

### B. Rust Smart Contracts (`soroban-sdk 30.0.0`)
```bash
# Build & optimize all 5 Protocol 30 Wasm contracts
bash scripts/build-wasm.sh

# Run all 22 unit, proptest, and full-Wasm CAP-85/86/87 integration tests
cargo test --workspace

# Strict lint gate (unsafe_code=deny, unwrap/expect/panic=deny in production paths)
cargo clippy --workspace --all-targets -- -D warnings
```

### C. Optional Local Backend Server (`apps/api`)
```bash
cp apps/api/.env.example apps/api/.env
npm run dev:api
```

### D. Security Fuzzing (`cargo-fuzz` on Linux / Oracle VM)
```bash
bash scripts/oracle-vm-fuzz.sh 60
```

## 4. Environment Variables & Secret Isolation
- Frontend (`apps/web`) needs **no `.env` file** to run against live Testnet (all public Testnet contract IDs & RPC URLs have verified defaults in `apps/web/src/lib/contracts.ts`, overrideable via `apps/web/.env.local`).
- Server-only secrets (`RELAYER_SIGNER_SECRET`, `OZ_RELAYER_API_KEY`) live **strictly** in `apps/api/.env` (never committed, never prefixed with `NEXT_PUBLIC_`).

## 5. Honest Disclosures
- Deployed on **Stellar Testnet** (`Test SDF Network ; September 2015`).
- Zero MuxPay contracts call `Address::executable()` (compliant with Stellar Discussion #2092); `MuxPayCctpAdapter` verifies targets via `MuxPayFactory.is_registered_treasury(...)`.
- `OracleGuard` live money-moving pairs (`XLM_USD`, `USDC_USD`) aggregate independent live Testnet **Reflector CEX/DEX + RedStone Multi-Feed** feeds (`is_chaos_sandbox: false`). Chaos simulation is isolated strictly to `CHAOS_XLM`.
- `queryEvents` is only available on `archive-node-beta` RPC nodes; `apps/api` automatically uses `queryEvents` when `STELLAR_EVENTS_RPC_URL` supports it and seamlessly falls back to `getEvents` while decoding true CAP-88 `closeTimeMs` from `headerXdr`.
