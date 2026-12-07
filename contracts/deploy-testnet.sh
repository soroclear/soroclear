#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
JSON_FILE="$SCRIPT_DIR/.testnet-contracts.json"
RPC_URL="https://soroban-testnet.stellar.org"
NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
TOKEN_WASM="$SCRIPT_DIR/test-token/target/wasm32-unknown-unknown/release/test_token.wasm"
SWAP_WASM="$SCRIPT_DIR/test-swap/target/wasm32-unknown-unknown/release/test_swap.wasm"

# ---------------------------------------------------------------------------
# Idempotency: skip if already deployed and contracts respond
# ---------------------------------------------------------------------------
if [ -f "$JSON_FILE" ]; then
  echo "Found existing $JSON_FILE — checking if contracts are alive..."
  TOKEN_ID=$(node -e "console.log(JSON.parse(require('fs').readFileSync('$JSON_FILE','utf8')).tokenId)" 2>/dev/null || true)
  if [ -n "$TOKEN_ID" ]; then
    # Quick health check: try to read the token symbol
    HEALTH=$(stellar contract invoke \
      --id "$TOKEN_ID" \
      --source-account "$SOROCLEAR_DEPLOYER_SECRET" \
      --rpc-url "$RPC_URL" \
      --network-passphrase "$NETWORK_PASSPHRASE" \
      -- symbol 2>/dev/null || true)
    if [ -n "$HEALTH" ]; then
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
if [ ! -f "$TOKEN_WASM" ] || [ ! -f "$SWAP_WASM" ]; then
  echo "ERROR: WASM files not found. Run contracts/build.sh first."
  exit 1
fi

# ---------------------------------------------------------------------------
# Generate or use deployer keypair
# ---------------------------------------------------------------------------
if [ -n "${SOROCLEAR_DEPLOYER_SECRET:-}" ]; then
  echo "Using deployer key from SOROCLEAR_DEPLOYER_SECRET"
  DEPLOYER_SECRET="$SOROCLEAR_DEPLOYER_SECRET"
else
  echo "Generating new deployer keypair..."
  KEYPAIR=$(stellar keys generate soroclear-deployer --network testnet 2>&1 || true)
  DEPLOYER_SECRET=$(stellar keys show soroclear-deployer 2>/dev/null || true)
  if [ -z "$DEPLOYER_SECRET" ]; then
    echo "ERROR: Could not generate keypair. Set SOROCLEAR_DEPLOYER_SECRET."
    exit 1
  fi
fi

DEPLOYER_PUBLIC=$(stellar keys address soroclear-deployer 2>/dev/null || \
  stellar keys show --public "$DEPLOYER_SECRET" 2>/dev/null || true)

echo "Deployer: $DEPLOYER_PUBLIC"

# ---------------------------------------------------------------------------
# Fund via friendbot
# ---------------------------------------------------------------------------
echo "Funding via friendbot..."
curl -s "https://friendbot.stellar.org/?addr=$DEPLOYER_PUBLIC" > /dev/null || true
sleep 2

# ---------------------------------------------------------------------------
# Deploy test-token
# ---------------------------------------------------------------------------
echo "Deploying test-token..."
TOKEN_ID=$(stellar contract deploy \
  --wasm "$TOKEN_WASM" \
  --source-account "$DEPLOYER_SECRET" \
  --rpc-url "$RPC_URL" \
  --network-passphrase "$NETWORK_PASSPHRASE")
echo "  test-token deployed: $TOKEN_ID"

# Initialize token: mint 1_000_000 tokens (with 7 decimals = 1_000_000_0000000)
echo "Initializing test-token..."
stellar contract invoke \
  --id "$TOKEN_ID" \
  --source-account "$DEPLOYER_SECRET" \
  --rpc-url "$RPC_URL" \
  --network-passphrase "$NETWORK_PASSPHRASE" \
  -- initialize \
  --admin "$DEPLOYER_PUBLIC" \
  --supply "10000000000000"

# ---------------------------------------------------------------------------
# Deploy test-swap
# ---------------------------------------------------------------------------
echo "Deploying test-swap..."
SWAP_ID=$(stellar contract deploy \
  --wasm "$SWAP_WASM" \
  --source-account "$DEPLOYER_SECRET" \
  --rpc-url "$RPC_URL" \
  --network-passphrase "$NETWORK_PASSPHRASE")
echo "  test-swap deployed: $SWAP_ID"

# ---------------------------------------------------------------------------
# Write output
# ---------------------------------------------------------------------------
cat > "$JSON_FILE" <<EOF
{
  "tokenId": "$TOKEN_ID",
  "swapId": "$SWAP_ID",
  "deployerPublic": "$DEPLOYER_PUBLIC",
  "rpcUrl": "$RPC_URL"
}
EOF

echo ""
echo "=== Deployment complete ==="
cat "$JSON_FILE"
