#!/usr/bin/env bash
# Executes live end-to-end hero flows on Stellar Protocol 30 Testnet and records verifiable tx hashes.
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

IDENTITY="${STELLAR_IDENTITY:-muxpay-deployer}"
NETWORK="testnet"

ORACLE_ID="CB5TP4F2U3CPG62ZKXRWZEEETPFGOWWW6SCNBAD2MRGXQMW5V2H5OJS3"
FACTORY_ID="CCYMKTH7RI5CKELOHANWQ5OS5VX6FYFMEO3POQLWQJZNPDOFK524AAKF"
XLM_SAC="CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
V2_HASH="533ab3dee3a24ad17c16471a1788ce95b1e20a59b77a787b0183ee0e2708767c"

DEPLOYER="$(stellar keys address "$IDENTITY")"
echo "Deployer: $DEPLOYER"

echo "=== 1. LIVE Multi-Oracle Guard Quote (Reflector CEX/DEX + RedStone Multi-Feed) ==="
stellar contract invoke --id "$ORACLE_ID" --source "$IDENTITY" --network "$NETWORK" --send=no -- \
  get_guarded_price --pair_id XLM_USD
stellar contract invoke --id "$ORACLE_ID" --source "$IDENTITY" --network "$NETWORK" --send=no -- \
  get_guarded_price --pair_id USDC_USD

echo "=== 2. LIVE Chaos Lab Circuit Breaker Trip on CHAOS_XLM ==="
NOW_SECS="$(date +%s)"
# Inject poisoned $0.25 XLM (~+110% vs ~$0.118 live)
stellar contract invoke --id "$ORACLE_ID" --source "$IDENTITY" --network "$NETWORK" -- \
  set_chaos_feed --caller "$DEPLOYER" --pair_id CHAOS_XLM --slot_id 0 --price_1e18 250000000000000000 --timestamp_secs "$NOW_SECS" --enabled true
stellar contract invoke --id "$ORACLE_ID" --source "$IDENTITY" --network "$NETWORK" -- \
  record_circuit_breaker --pair_id CHAOS_XLM
# Reset Chaos slot back to disabled cleanly after recording proof
stellar contract invoke --id "$ORACLE_ID" --source "$IDENTITY" --network "$NETWORK" -- \
  set_chaos_feed --caller "$DEPLOYER" --pair_id CHAOS_XLM --slot_id 0 --price_1e18 118000000000000000 --timestamp_secs "$NOW_SECS" --enabled false

echo "=== 3. LIVE CAP-85 Merchant Treasury Deployment (v1) ==="
SALT="$(openssl rand -hex 32)"
TREASURY_ID="$(stellar contract invoke --id "$FACTORY_ID" --source "$IDENTITY" --network "$NETWORK" -- \
  create_treasury --owner "$DEPLOYER" --salt "$SALT" | tr -d '"')"
echo "LIVE_TREASURY_ID=$TREASURY_ID"
echo "Version before fleet upgrade:"
stellar contract invoke --id "$TREASURY_ID" --source "$IDENTITY" --network "$NETWORK" --send=no -- impl_version

echo "=== 4. Configure XLM Asset + 85/10/5 Split Rule + Create Invoice #1042 ==="
for alias in muxpay-tax muxpay-fee muxpay-payer; do
  if ! stellar keys address "$alias" >/dev/null 2>&1; then
    stellar keys generate "$alias" --network "$NETWORK" --fund
  fi
done
TAX_ADDR="$(stellar keys address muxpay-tax)"
FEE_ADDR="$(stellar keys address muxpay-fee)"
PAYER_ADDR="$(stellar keys address muxpay-payer)"

stellar contract invoke --id "$TREASURY_ID" --source "$IDENTITY" --network "$NETWORK" -- \
  set_allowed_asset --asset_cfg "{\"asset\":\"$XLM_SAC\",\"code\":\"XLM\",\"issuer_hash\":\"0000000000000000000000000000000000000000000000000000000000000000\",\"decimals\":7,\"oracle_pair_id\":\"XLM_USD\",\"allow_clawback\":false,\"enabled\":true}"

stellar contract invoke --id "$TREASURY_ID" --source "$IDENTITY" --network "$NETWORK" -- \
  upsert_split_rule --rule_id 1 --legs "[{\"recipient\":\"$DEPLOYER\",\"bps\":8500},{\"recipient\":\"$TAX_ADDR\",\"bps\":1000},{\"recipient\":\"$FEE_ADDR\",\"bps\":500}]" --active true

MUX_ID="$(stellar contract invoke --id "$TREASURY_ID" --source "$IDENTITY" --network "$NETWORK" -- \
  create_invoice --split_rule_id 1 --entity_id 1042 --expected_asset "$XLM_SAC" --expected_amount 100000000 --allow_oracle_fx false --expires_at_secs 0 | tr -d '"')"
echo "LIVE_INVOICE_MUX_ID=$MUX_ID"

echo "=== 5. LIVE CAP-85 Atomic Fleet Upgrade (v1 -> v2) + CAP-86 Legacy Invoice Read ==="
stellar contract invoke --id "$FACTORY_ID" --source "$IDENTITY" --network "$NETWORK" -- \
  upgrade_fleet --new_wasm_hash "$V2_HASH" --new_version 2
echo "Version after 1-tx atomic fleet upgrade:"
stellar contract invoke --id "$TREASURY_ID" --source "$IDENTITY" --network "$NETWORK" --send=no -- impl_version
echo "Legacy v1 invoice unpacked under v2 via CAP-86 sparse maps:"
stellar contract invoke --id "$TREASURY_ID" --source "$IDENTITY" --network "$NETWORK" --send=no -- \
  get_invoice --mux_id "$MUX_ID"

echo "LIVE_TREASURY_ID=$TREASURY_ID" > "$ROOT_DIR/live-smoke.env"
echo "LIVE_INVOICE_MUX_ID=$MUX_ID" >> "$ROOT_DIR/live-smoke.env"
echo "TAX_ADDR=$TAX_ADDR" >> "$ROOT_DIR/live-smoke.env"
echo "FEE_ADDR=$FEE_ADDR" >> "$ROOT_DIR/live-smoke.env"
echo "PAYER_ADDR=$PAYER_ADDR" >> "$ROOT_DIR/live-smoke.env"
echo "=== LIVE TESTNET SMOKE PART 1 COMPLETE ==="
