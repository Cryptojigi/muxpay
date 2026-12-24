#!/usr/bin/env bash
# Deterministic Stellar Protocol 30 Testnet deployment script for Trellis.
# Deploys OracleGuard -> Trellis CCTP Adapter (muxpay-cctp-adapter) -> Trellis Factory (muxpay-factory, CAP-85 beacon with v1 Wasm),
# uploads v2 Wasm ready for live CAP-85 fleet upgrade, and configures live Reflector + RedStone pairs.
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$ROOT_DIR/target}"

IDENTITY="${STELLAR_IDENTITY:-muxpay-deployer}"
NETWORK="testnet"

# Verified live Protocol 30 Testnet addresses
USDC_SAC="CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA"
XLM_SAC="CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
REFLECTOR_CEX_DEX="CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63"
REDSTONE_MULTI="CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3"
CCTP_TMM="CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP"
CCTP_MT="CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY"

if ! stellar keys address "$IDENTITY" >/dev/null 2>&1; then
  echo "Generating and funding Testnet deployer identity: $IDENTITY..."
  stellar keys generate "$IDENTITY" --network "$NETWORK" --fund
fi

DEPLOYER_ADDR="$(stellar keys address "$IDENTITY")"
echo "Deployer: $DEPLOYER_ADDR"

OUT_DIR="$CARGO_TARGET_DIR/wasm32v1-none/release"
ORACLE_WASM="$OUT_DIR/oracle_guard.wasm"
FACTORY_WASM="$OUT_DIR/muxpay_factory.wasm"
TREASURY_V1_WASM="$OUT_DIR/muxpay_treasury_v1.wasm"
TREASURY_V2_WASM="$OUT_DIR/muxpay_treasury_v2.wasm"
CCTP_WASM="$OUT_DIR/muxpay_cctp_adapter.wasm"

echo "1. Deploying OracleGuard..."
ORACLE_ID="$(stellar contract deploy --wasm "$ORACLE_WASM" --source "$IDENTITY" --network "$NETWORK" -- --admin "$DEPLOYER_ADDR")"
echo "ORACLE_GUARD_CONTRACT_ID=$ORACLE_ID"

echo "2. Installing Trellis Treasury (muxpay-treasury) v1 and v2 Wasm hashes..."
V1_HASH="$(stellar contract upload --wasm "$TREASURY_V1_WASM" --source "$IDENTITY" --network "$NETWORK")"
V2_HASH="$(stellar contract upload --wasm "$TREASURY_V2_WASM" --source "$IDENTITY" --network "$NETWORK")"
echo "TREASURY_V1_WASM_HASH=$V1_HASH"
echo "TREASURY_V2_WASM_HASH=$V2_HASH"

echo "3. Deploying Trellis Factory (muxpay-factory, CAP-85 beacon initialized to v1)..."
# Temporary placeholder for cctp_adapter, updated immediately in Step 5
FACTORY_ID="$(stellar contract deploy --wasm "$FACTORY_WASM" --source "$IDENTITY" --network "$NETWORK" -- \
  --admin "$DEPLOYER_ADDR" \
  --oracle_guard "$ORACLE_ID" \
  --cctp_adapter "$DEPLOYER_ADDR" \
  --beacon_tag "treasury_v1" \
  --initial_wasm_hash "$V1_HASH")"
echo "FACTORY_CONTRACT_ID=$FACTORY_ID"

echo "4. Deploying Trellis CCTP Adapter (muxpay-cctp-adapter, Circle CCTP Domain 27)..."
CCTP_ID="$(stellar contract deploy --wasm "$CCTP_WASM" --source "$IDENTITY" --network "$NETWORK" -- \
  --admin "$DEPLOYER_ADDR" \
  --message_transmitter "$CCTP_MT" \
  --token_messenger_minter "$CCTP_TMM" \
  --usdc_sac "$USDC_SAC" \
  --factory "$FACTORY_ID")"
echo "CCTP_ADAPTER_CONTRACT_ID=$CCTP_ID"

echo "5. Linking Trellis Factory -> Trellis CCTP Adapter..."
stellar contract invoke --id "$FACTORY_ID" --source "$IDENTITY" --network "$NETWORK" -- \
  set_dependencies --oracle_guard "$ORACLE_ID" --cctp_adapter "$CCTP_ID"

echo "6. Configuring live Reflector + RedStone pairs on OracleGuard (XLM_USD, USDC_USD, CHAOS_XLM)..."
stellar contract invoke --id "$ORACLE_ID" --source "$IDENTITY" --network "$NETWORK" -- \
  configure_pair --config "{\"pair_id\":\"XLM_USD\",\"feeds\":[{\"ReflectorSep40\":[\"$REFLECTOR_CEX_DEX\",\"XLM\",14]},{\"RedStoneMultiFeed\":[\"$REDSTONE_MULTI\",\"XLM\",8]}],\"min_quorum\":2,\"max_age_secs\":4200,\"max_future_drift_secs\":60,\"max_deviation_bps\":500,\"is_chaos_sandbox\":false,\"enabled\":true}"

stellar contract invoke --id "$ORACLE_ID" --source "$IDENTITY" --network "$NETWORK" -- \
  configure_pair --config "{\"pair_id\":\"USDC_USD\",\"feeds\":[{\"ReflectorSep40\":[\"$REFLECTOR_CEX_DEX\",\"USDC\",14]},{\"RedStoneMultiFeed\":[\"$REDSTONE_MULTI\",\"USDC\",8]}],\"min_quorum\":2,\"max_age_secs\":4200,\"max_future_drift_secs\":60,\"max_deviation_bps\":500,\"is_chaos_sandbox\":false,\"enabled\":true}"

stellar contract invoke --id "$ORACLE_ID" --source "$IDENTITY" --network "$NETWORK" -- \
  configure_pair --config "{\"pair_id\":\"CHAOS_XLM\",\"feeds\":[{\"ReflectorSep40\":[\"$REFLECTOR_CEX_DEX\",\"XLM\",14]},{\"RedStoneMultiFeed\":[\"$REDSTONE_MULTI\",\"XLM\",8]},{\"ChaosSandbox\":0}],\"min_quorum\":2,\"max_age_secs\":4200,\"max_future_drift_secs\":60,\"max_deviation_bps\":500,\"is_chaos_sandbox\":true,\"enabled\":true}"

cat <<EOF > "$ROOT_DIR/deployments.testnet.json"
{
  "network": "testnet",
  "protocol": 30,
  "deployer": "$DEPLOYER_ADDR",
  "contracts": {
    "oracleGuard": "$ORACLE_ID",
    "factory": "$FACTORY_ID",
    "cctpAdapter": "$CCTP_ID",
    "usdcSac": "$USDC_SAC",
    "xlmSac": "$XLM_SAC"
  },
  "wasmHashes": {
    "treasuryV1": "$V1_HASH",
    "treasuryV2": "$V2_HASH"
  }
}
EOF

echo "=== DEPLOYMENT COMPLETE -> saved to deployments.testnet.json ==="
cat "$ROOT_DIR/deployments.testnet.json"
