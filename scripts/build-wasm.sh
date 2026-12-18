#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/.cache/muxpay-target}"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "=== Building all 5 MuxPay Protocol 30 Soroban Wasm contracts ==="
for pkg in oracle-guard muxpay-factory muxpay-treasury-v1 muxpay-treasury-v2 muxpay-cctp-adapter; do
  echo "-> Building $pkg..."
  stellar contract build --package "$pkg"
done

OUT_DIR="$CARGO_TARGET_DIR/wasm32v1-none/release"
echo "=== Optimizing & hashing built Wasm artifacts ==="
for name in oracle_guard muxpay_factory muxpay_treasury_v1 muxpay_treasury_v2 muxpay_cctp_adapter; do
  wasm="$OUT_DIR/${name}.wasm"
  if [ -f "$wasm" ]; then
    stellar contract optimize --wasm "$wasm" || true
    sha256sum "$wasm"
  fi
done
