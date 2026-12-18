#!/usr/bin/env bash
# Part 2 of Live Protocol 30 Testnet Proofs:
# 1. Live CAP-84 W... atomic multi-way split settlement (`settle_muxed`)
# 2. Live CAP-87 NIST FIPS 204 ML-DSA-65 on-chain policy update (`enable_pq_guard` + `upsert_split_rule_pq`)
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
source "$ROOT_DIR/live-smoke.env"

IDENTITY="${STELLAR_IDENTITY:-muxpay-deployer}"
NETWORK="testnet"
XLM_SAC="CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
DEPLOYER="$(stellar keys address "$IDENTITY")"

# Helper values passed in from Node (@muxpay/sdk)
W_ADDR="$1"
PQ_PK_HEX="$2"

echo "=== 6. LIVE CAP-84 W... Atomic Split Settlement (10 XLM -> 8.5 / 1.0 / 0.5) ==="
echo "Target W... address: $W_ADDR"
stellar contract invoke --id "$LIVE_TREASURY_ID" --source muxpay-payer --network "$NETWORK" -- \
  settle_muxed --payer "$PAYER_ADDR" --to_muxed "$W_ADDR" --pay_asset "$XLM_SAC" --max_amount_in 100000000

echo "Invoice status after CAP-84 W... settlement (status=2 means Paid):"
stellar contract invoke --id "$LIVE_TREASURY_ID" --source "$IDENTITY" --network "$NETWORK" --send=no -- \
  get_invoice --mux_id "$LIVE_INVOICE_MUX_ID"

echo "=== 7. LIVE CAP-87 Enable NIST FIPS 204 ML-DSA-65 Guard ==="
stellar contract invoke --id "$LIVE_TREASURY_ID" --source "$IDENTITY" --network "$NETWORK" -- \
  enable_pq_guard --pq_public_key "$PQ_PK_HEX" --pq_threshold 1000000000

echo "=== 8. Query exact canonical pq_split_rule_payload (80/15/5 split) ==="
NEW_LEGS="[{\"recipient\":\"$DEPLOYER\",\"bps\":8000},{\"recipient\":\"$TAX_ADDR\",\"bps\":1500},{\"recipient\":\"$FEE_ADDR\",\"bps\":500}]"
PAYLOAD_HEX="$(stellar contract invoke --id "$LIVE_TREASURY_ID" --source "$IDENTITY" --network "$NETWORK" --send=no -- \
  pq_split_rule_payload --rule_id 1 --legs "$NEW_LEGS" --active true --expected_nonce 0 | tr -d '"')"
echo "PQ_PAYLOAD_HEX=$PAYLOAD_HEX"
