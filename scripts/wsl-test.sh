#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH"
export CARGO_TARGET_DIR="$HOME/.cache/muxpay-target"

cd /mnt/c/Users/Ike/.gemini/antigravity/scratch/muxpay

echo "=== 1. cargo test --workspace ==="
cargo test --workspace

echo "=== 2. cargo clippy --workspace --all-targets ==="
cargo clippy --workspace --all-targets -- -D warnings

echo "=== 3. Build all 5 Protocol 30 Wasm contracts (wasm32v1-none) ==="
bash scripts/build-wasm.sh
