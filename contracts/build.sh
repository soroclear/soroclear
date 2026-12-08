#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "=== Building test-token ==="
cd "$SCRIPT_DIR/test-token"
cargo build --target wasm32-unknown-unknown --release

echo "=== Building test-swap ==="
cd "$SCRIPT_DIR/test-swap"
cargo build --target wasm32-unknown-unknown --release

echo "=== Building test-malicious-token ==="
cd "$SCRIPT_DIR/test-malicious-token"
cargo build --target wasm32-unknown-unknown --release

echo "=== Done ==="
echo "WASMs:"
ls -lh "$SCRIPT_DIR"/test-token/target/wasm32-unknown-unknown/release/*.wasm 2>/dev/null || echo "  test-token: not found"
ls -lh "$SCRIPT_DIR"/test-swap/target/wasm32-unknown-unknown/release/*.wasm 2>/dev/null || echo "  test-swap: not found"
ls -lh "$SCRIPT_DIR"/test-malicious-token/target/wasm32-unknown-unknown/release/*.wasm 2>/dev/null || echo "  test-malicious-token: not found"
