#!/usr/bin/env bash
set -euo pipefail
export PATH="$HOME/.cargo/bin:$PATH"
export RUSTUP_USE_CURL=1

if ! rustc --version >/dev/null 2>&1; then
  echo "Installing minimal Rust stable toolchain + wasm32v1-none + clippy + rustfmt (skipping rust-docs)..."
  rustup set profile minimal
  rustup toolchain install stable --profile minimal --target wasm32v1-none --component clippy,rustfmt --force
  rustup default stable
else
  echo "rustc already working; ensuring wasm32v1-none + clippy + rustfmt..."
  rustup target add wasm32v1-none
  rustup component add clippy rustfmt
fi

echo "=== VERIFIED WSL2 TOOLCHAIN ==="
rustc --version
cargo --version
rustup target list --installed
stellar --version
