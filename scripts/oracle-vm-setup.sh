#!/usr/bin/env bash
# Hand this script to your Hermes agent on the Oracle VM (Ubuntu/Debian Linux)
# to install Rust, wasm32v1-none, nightly + cargo-fuzz, stellar-cli 30.0.1, and Node 22+.
set -euo pipefail

echo "=== 1. System build deps ==="
sudo apt-get update -y
sudo apt-get install -y build-essential pkg-config libssl-dev clang curl git

echo "=== 2. Rust stable + nightly + wasm32v1-none + cargo-fuzz ==="
if ! command -v rustup >/dev/null 2>&1; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal
fi
export PATH="$HOME/.cargo/bin:$PATH"
rustup target add wasm32v1-none
rustup component add clippy rustfmt
rustup toolchain install nightly --profile minimal
cargo install cargo-fuzz --locked || true

echo "=== 3. Stellar CLI 30.0.1 (x86_64 or aarch64) ==="
ARCH="$(uname -m)"
if [ "$ARCH" = "x86_64" ]; then
  TARGET_TRIPLE="x86_64-unknown-linux-gnu"
elif [ "$ARCH" = "aarch64" ]; then
  TARGET_TRIPLE="aarch64-unknown-linux-gnu"
else
  echo "Unsupported architecture: $ARCH" >&2
  exit 1
fi

curl -4 -fsSL "https://github.com/stellar/stellar-cli/releases/download/v30.0.1/stellar-cli-30.0.1-${TARGET_TRIPLE}.tar.gz" -o /tmp/stellar-cli.tar.gz
tar -xzf /tmp/stellar-cli.tar.gz -C "$HOME/.cargo/bin" stellar
chmod +x "$HOME/.cargo/bin/stellar"
rm -f /tmp/stellar-cli.tar.gz

echo "=== 4. Verify versions ==="
rustc --version
stellar --version
node --version || echo "Install Node 22.12+ via nvm or NodeSource before running apps/api"
echo "=== ORACLE VM READY ==="
