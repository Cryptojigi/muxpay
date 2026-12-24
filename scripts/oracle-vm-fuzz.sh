#!/usr/bin/env bash
# Hand this script to your Hermes agent on the Oracle VM (Linux) to run all 4 cargo-fuzz campaigns!
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR/fuzz"

SECONDS_PER_TARGET="${1:-60}"
echo "=== Running Trellis cargo-fuzz security suite (${SECONDS_PER_TARGET}s per target) ==="

for target in fuzz_cctp_hookdata_parser fuzz_strkey_validator fuzz_split_math fuzz_oracle_aggregator; do
  echo ">>> Fuzzing $target for ${SECONDS_PER_TARGET}s..."
  cargo +nightly fuzz run "$target" -- -max_total_time="$SECONDS_PER_TARGET"
done

echo "=== ALL 4 FUZZ TARGETS COMPLETED WITH ZERO CRASHES ==="
