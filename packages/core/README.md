# @soroclear/core

Human-readable Soroban transaction previews: simulate a prepared-but-unsigned
transaction, decode its authorisation tree, and get back token transfers,
approvals, contract calls and risk warnings.

## Use from a clone

**Not published to npm.** Use it from a clone of the repository:

```sh
git clone https://github.com/soroclear/soroclear.git
cd soroclear
pnpm install
pnpm --filter @soroclear/core build
```

Then import it from another package in the same pnpm workspace with
`"@soroclear/core": "workspace:*"` in that package's `dependencies`, or
from an external project with `pnpm pack` (run inside `packages/core`) and
install the resulting tarball by path:

```sh
cd packages/core && pnpm pack
# creates soroclear-core-0.0.1.tgz in packages/core/
cd /path/to/your/project
npm install /path/to/soroclear/packages/core/soroclear-core-0.0.1.tgz
```

Requires Node.js >= 20. Depends on `@stellar/stellar-sdk`.

## Usage

```ts
import { previewTransaction } from "@soroclear/core";

const preview = await previewTransaction(
  preparedTxXdr, // base64 XDR string, or a stellar-sdk Transaction
  "https://soroban-testnet.stellar.org",
);

console.log(preview.summary);
// "Transfer 100.0000000 USDC -> GA...WXYZ"

for (const action of preview.actions) {
  console.log(action.type, action);
}

for (const warning of preview.warnings) {
  console.log(warning.severity, warning.code, warning.message);
}
```

`previewTransaction` never throws on simulation or decoding failure: check
`preview.ok` and `preview.warnings` instead.

### Options

```ts
await previewTransaction(preparedTxXdr, rpcUrl, {
  networkPassphrase: Networks.TESTNET, // default: auto-detected from the RPC
  resolveToken: async (contractId) => ({ assetCode: "USDC", decimals: 7 }),
  currentLedger: 123456, // enables the APPROVAL_LONG_EXPIRY warning
  trustedContracts: ["CA..."], // exempt from STATE_EXPIRY_RISK
  largeTransferThreshold: { USDC: "1000" },
});
```

### Advanced exports

For callers building their own formatting or tooling on top of the decoded
result:

```ts
import {
  decodeI128,
  formatAmount,
  walkAuthEntries,
  analyzeWarnings,
} from "@soroclear/core";
```

## Documentation

See [docs/DESIGN.md](https://github.com/soroclear/soroclear/blob/main/docs/DESIGN.md)
in the repository for the full type reference, the auth-tree walk
algorithm, and this library's honest limits.
