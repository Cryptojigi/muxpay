#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH"
export CARGO_TARGET_DIR="$HOME/.cache/muxpay-target"
cd /mnt/c/Users/Ike/.gemini/antigravity/scratch/muxpay

cargo test -p muxpay-factory -- --nocapture
cargo clippy -p muxpay-factory --all-targets -- -D warnings
