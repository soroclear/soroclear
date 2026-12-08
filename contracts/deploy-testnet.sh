#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
JSON_FILE="$SCRIPT_DIR/.testnet-contracts.json"
NETWORK="testnet"
RPC_URL="https://soroban-testnet.stellar.org"
TOKEN_WASM="$SCRIPT_DIR/test-token/target/wasm32-unknown-unknown/release/test_token.wasm"
SWAP_WASM="$SCRIPT_DIR/test-swap/target/wasm32-unknown-unknown/release/test_swap.wasm"
MALICIOUS_TOKEN_WASM="$SCRIPT_DIR/test-malicious-token/target/wasm32-unknown-unknown/release/test_malicious_token.wasm"
DEPLOYER_IDENTITY="soroclear-deployer"

# ---------------------------------------------------------------------------
# Register the deployer identity. This runs before the health check below
# so both local runs and CI use the same --source-account identity instead
# of a raw secret key on the command line.
# ---------------------------------------------------------------------------
if [ -n "${SOROCLEAR_DEPLOYER_SECRET:-}" ]; then
  echo "Registering identity '$DEPLOYER_IDENTITY' from SOROCLEAR_DEPLOYER_SECRET"
  printf '%s' "${SOROCLEAR_DEPLOYER_SECRET:-}" | \
    stellar keys add "$DEPLOYER_IDENTITY" --secret-key --overwrite
elif stellar keys address "$DEPLOYER_IDENTITY" >/dev/null 2>&1; then
  echo "Using existing identity: $DEPLOYER_IDENTITY"
else
  echo "Generating new identity: $DEPLOYER_IDENTITY"
  stellar keys generate "$DEPLOYER_IDENTITY" --network "$NETWORK"
fi

DEPLOYER_PUBLIC="$(stellar keys address "$DEPLOYER_IDENTITY")"
echo "Deployer: $DEPLOYER_PUBLIC"

# ---------------------------------------------------------------------------
# Idempotency: skip if already deployed and contracts respond
# ---------------------------------------------------------------------------
if [ -f "$JSON_FILE" ]; then
  echo "Found existing $JSON_FILE — checking if contracts are alive..."
  TOKEN_ID=$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).tokenId)" -- "$JSON_FILE" 2>/dev/null || true)
  MALICIOUS_TOKEN_ID=$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).maliciousTokenId || '')" -- "$JSON_FILE" 2>/dev/null || true)
  if [ -n "$TOKEN_ID" ] && [ -n "$MALICIOUS_TOKEN_ID" ]; then
    # Quick health check: try to read the token symbol
    HEALTH=$(stellar contract invoke \
      --id "$TOKEN_ID" \
      --source-account "$DEPLOYER_IDENTITY" \
      --network "$NETWORK" \
      -- symbol 2>/dev/null || true)
    MALICIOUS_HEALTH=$(stellar contract invoke \
      --id "$MALICIOUS_TOKEN_ID" \
      --source-account "$DEPLOYER_IDENTITY" \
      --network "$NETWORK" \
      -- symbol 2>/dev/null || true)
    if [ -n "$HEALTH" ] && [ -n "$MALICIOUS_HEALTH" ]; then
      echo "Contracts still alive (symbol=$HEALTH). Skipping deploy."
      cat "$JSON_FILE"
      exit 0
    fi
  fi
  echo "Health check failed — redeploying."
  rm -f "$JSON_FILE"
fi

# ---------------------------------------------------------------------------
# Check WASM files exist
# ---------------------------------------------------------------------------
if [ ! -f "$TOKEN_WASM" ] || [ ! -f "$SWAP_WASM" ] || [ ! -f "$MALICIOUS_TOKEN_WASM" ]; then
  echo "ERROR: WASM files not found. Run contracts/build.sh first."
  exit 1
fi

# ---------------------------------------------------------------------------
# Fund via friendbot. `keys fund` submits the friendbot request and only
# returns once the account is confirmed funded, so there is no need for a
# fixed sleep to wait for the account to exist.
# ---------------------------------------------------------------------------
echo "Funding $DEPLOYER_PUBLIC via friendbot..."
stellar keys fund "$DEPLOYER_IDENTITY" --network "$NETWORK"

# ---------------------------------------------------------------------------
# Deploy test-token
# ---------------------------------------------------------------------------
echo "Deploying test-token..."
TOKEN_ID=$(stellar contract deploy \
  --wasm "$TOKEN_WASM" \
  --source-account "$DEPLOYER_IDENTITY" \
  --network "$NETWORK")
echo "  test-token deployed: $TOKEN_ID"

# Initialize token: mint 1_000_000 tokens (with 7 decimals = 1_000_000_0000000)
echo "Initializing test-token..."
stellar contract invoke \
  --id "$TOKEN_ID" \
  --source-account "$DEPLOYER_IDENTITY" \
  --network "$NETWORK" \
  -- initialize \
  --admin "$DEPLOYER_PUBLIC" \
  --supply "10000000000000"

# ---------------------------------------------------------------------------
# Deploy test-swap
# ---------------------------------------------------------------------------
echo "Deploying test-swap..."
SWAP_ID=$(stellar contract deploy \
  --wasm "$SWAP_WASM" \
  --source-account "$DEPLOYER_IDENTITY" \
  --network "$NETWORK")
echo "  test-swap deployed: $SWAP_ID"

# Fund the swap contract with some test-token balance so a swap() call that
# sends token back to the user (out of the swap contract's own holdings) has
# something to send instead of failing on an insufficient-balance assertion.
echo "Funding test-swap with test-token..."
stellar contract invoke \
  --id "$TOKEN_ID" \
  --source-account "$DEPLOYER_IDENTITY" \
  --network "$NETWORK" \
  --send=yes \
  -- transfer \
  --from "$DEPLOYER_PUBLIC" \
  --to "$SWAP_ID" \
  --amount "10000000000"

# ---------------------------------------------------------------------------
# Deploy test-malicious-token
# ---------------------------------------------------------------------------
echo "Deploying test-malicious-token..."
MALICIOUS_TOKEN_ID=$(stellar contract deploy \
  --wasm "$MALICIOUS_TOKEN_WASM" \
  --source-account "$DEPLOYER_IDENTITY" \
  --network "$NETWORK")
echo "  test-malicious-token deployed: $MALICIOUS_TOKEN_ID"

echo "Initializing test-malicious-token..."
stellar contract invoke \
  --id "$MALICIOUS_TOKEN_ID" \
  --source-account "$DEPLOYER_IDENTITY" \
  --network "$NETWORK" \
  -- initialize \
  --admin "$DEPLOYER_PUBLIC" \
  --supply "10000000000000"

# ---------------------------------------------------------------------------
# Write output
# ---------------------------------------------------------------------------
cat > "$JSON_FILE" <<EOF
{
  "tokenId": "$TOKEN_ID",
  "swapId": "$SWAP_ID",
  "maliciousTokenId": "$MALICIOUS_TOKEN_ID",
  "deployerPublic": "$DEPLOYER_PUBLIC",
  "rpcUrl": "$RPC_URL"
}
EOF

echo ""
echo "=== Deployment complete ==="
cat "$JSON_FILE"
