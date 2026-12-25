# SoroClear

Human-readable previews of prepared-but-unsigned Soroban transactions: see
token transfers, approvals, contract calls and risk warnings before you sign.

[![CI](https://github.com/soroclear/soroclear/actions/workflows/ci.yml/badge.svg)](https://github.com/soroclear/soroclear/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Live demo:** https://soroclear.github.io/soroclear/ (testnet only, read-only —
nothing is ever signed or submitted).

![SoroClear previewing an unlimited approval, with a critical warning shown in red](docs/images/demo-unlimited-approval.png)

*An unlimited approval, decoded and flagged before it's signed.*

---

## The problem

Soroban transactions are opaque blobs of base64 XDR. When a dApp asks a wallet
to sign one, the signer is approving *something*, but a raw XDR string gives
no way to tell what. It could be a small transfer. It could be an unlimited
approval that lets another address drain a token balance at any point in the
future. Short of decoding the XDR by hand, there is no way to know before
signing.

## What it does

SoroClear takes that XDR, simulates it against an RPC endpoint, decodes the
full authorisation tree the simulation produces, and turns it into something
readable. Here is the same unlimited-approval transaction as above, first as
the input SoroClear receives, then as what it prints — both captured from a
real run against Stellar testnet:

**Before** — the XDR a wallet would otherwise show as-is:

```
AAAAAgAAAADwkEgHE8jJnPag4fquvYcnM6UwlEHE6mUcoXj9dDWU5gCaTpwAXZF1AAAADQAAAAEAAAAA
AAAAAAAAAABrGD+6AAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABOEDxZ1poN/vz/SY/cS5d57r7tFj1D8ez
b9jCQDUXvlEAAAAHYXBwcm92ZQAAAAAEAAAAEgAAAAAAAAAA8JBIBxPIyZz2oOH6rr2HJzOlMJRBxOpl
... (truncated — 1200 characters of base64 in total)
```

**After** — `node packages/cli/dist/index.js preview --no-color <xdr>`:

```
SoroClear preview
Approve unlimited TEST for GDEU…EDBL

Warnings:
  [CRITICAL] UNLIMITED_APPROVAL: Unlimited approval granted to GDEUTEA2NCYRWKDKGSRIYSBVT2C4THVTUKNTPMHWWBDPLO4LN5NVEDBL on TEST
```

(Exit code `1`: the preview succeeded but at least one critical warning fired.)

## Install

**SoroClear is not published to npm.** Use it from a clone of this repository:

```sh
git clone https://github.com/soroclear/soroclear.git
cd soroclear
pnpm install
pnpm build
```

That builds `@soroclear/core`, `@soroclear/cli` and `@soroclear/react` into
each package's `dist/`. From there:

```sh
# CLI
node packages/cli/dist/index.js preview <xdr>

# Core and React, from your own project, as workspace/local dependencies
# — see "Quickstart" below.
```

### Use it in your own project (outside this repo)

Verified by packing each package with `pnpm pack` and installing the
resulting tarball into a fresh project with plain `npm install`:

```sh
cd packages/core && pnpm pack   # -> soroclear-core-0.0.1.tgz
cd ../cli && pnpm pack          # -> soroclear-cli-0.0.1.tgz
cd ../react && pnpm pack        # -> soroclear-react-0.0.1.tgz
```

`@soroclear/core` installs and runs standalone — importing
`previewTransaction` from the installed tarball and running it against a
real testnet transaction worked with no changes needed:

```sh
npm install /path/to/soroclear/packages/core/soroclear-core-0.0.1.tgz
```

`@soroclear/cli` and `@soroclear/react` each depend on `@soroclear/core` by
exact version in their packed `package.json` (`pnpm pack` resolves their
`workspace:*` dependency to the real version automatically — that part
works correctly). But since `@soroclear/core` isn't published to npm
either, installing the CLI or React tarball **by itself** fails: npm tries
to fetch `@soroclear/core@0.0.1` from the registry and gets a 404.
Installing both tarballs together in the same command works, because npm
then resolves the dependency from the tarball you gave it instead of the
registry:

```sh
npm install /path/to/soroclear/packages/core/soroclear-core-0.0.1.tgz \
            /path/to/soroclear/packages/cli/soroclear-cli-0.0.1.tgz
./node_modules/.bin/soroclear --version    # worked: prints "soroclear 0.0.1"
```

The CLI's bin entry (`dist/index.js`) keeps its executable bit through
`pnpm pack`, so no extra `chmod` step is needed. The same together-install
approach was verified for `@soroclear/react` plus `react`/`react-dom`: all
three named exports (`useTransactionPreview`, `TransactionPreview`,
`TransactionPreviewLoader`) and the `@soroclear/react/styles.css` subpath
export resolved correctly from the installed package.

## Quickstart

### Core (TypeScript)

```ts
import { previewTransaction } from "@soroclear/core";

const preview = await previewTransaction(
  preparedTxXdr, // base64 XDR string, or a stellar-sdk Transaction
  "https://soroban-testnet.stellar.org",
);

if (!preview.ok) {
  console.error(preview.summary); // "Simulation failed: ..."
} else {
  console.log(preview.summary); // "Transfer 250.0000000 TEST → GDLN…WSRA"
  for (const action of preview.actions) {
    console.log(action.type, action);
  }
  for (const warning of preview.warnings) {
    console.log(warning.severity, warning.code, warning.message);
  }
}
```

### CLI

```sh
node packages/cli/dist/index.js preview AAAAAgAAAA...
node packages/cli/dist/index.js preview --json --raw AAAAAgAAAA...
node packages/cli/dist/index.js preview --fail-on warn AAAAAgAAAA...
cat tx.xdr | node packages/cli/dist/index.js preview -
```

Use `--fail-on` to choose the lowest warning severity that returns exit code `1`
after a successful preview. The levels are `info`, `warn` and `critical` (default).
Full flag reference: [packages/cli/README.md](packages/cli/README.md).

### React

```tsx
import { TransactionPreviewLoader } from "@soroclear/react";
import "@soroclear/react/styles.css"; // optional, themeable via CSS variables

function Preview({ xdr }: { xdr: string | undefined }) {
  return <TransactionPreviewLoader tx={xdr} rpcUrl="https://soroban-testnet.stellar.org" />;
}
```

Or use the hook and component separately for custom loading/error states:
[packages/react/README.md](packages/react/README.md).

![SoroClear previewing a nested swap, showing the inner token transfer indented under the swap() call](docs/images/demo-swap.png)

*A `swap()` call decoded into the token transfer it authorises underneath it
— nested actions are shown indented under the call that contains them.*

![SoroClear previewing a plain 100 TEST transfer, with no warnings](docs/images/demo-transfer.png)

*A plain transfer with nothing to flag — the common case.*

## Warnings

Every warning SoroClear can emit, its severity, and what triggers it (exact
conditions — see [docs/WARNINGS.md](docs/WARNINGS.md) for full detail
including known false positives):

| Code | Severity | Triggers when |
| --- | --- | --- |
| `UNLIMITED_APPROVAL` | critical | A token approval's amount is at or above i128 max (2^127 − 1). |
| `SIMULATION_FAILED` | critical | `simulateTransaction` returned an error, or the input wasn't a single-operation Soroban invocation. |
| `APPROVAL_LONG_EXPIRY` | warn | A token approval's `expirationLedger` is more than 1,000,000 ledgers past `options.currentLedger` (only checked when `currentLedger` is supplied). |
| `UNKNOWN_TOKEN` | warn | A transfer or approval's token metadata (`symbol`/`decimals`) could not be resolved. |
| `UNKNOWN_INVOCATION` | warn | A call named like a SEP-41 function has the wrong argument count/types, or a SEP-41 call unexpectedly has sub-invocations. |
| `DEEP_NESTING` | warn | The invocation tree is more than 10 levels deep. |
| `MULTIPLE_SIGNERS` | warn | More than one distinct address is required to authorise the transaction. |
| `LARGE_TRANSFER` | warn | A transfer's raw amount exceeds 10^12 (or a configured per-asset `largeTransferThreshold`). |
| `BURN_DETECTED` | warn | A `burn` or `burn_from` call is present. |
| `SELF_TRANSFER` | info | A transfer's `from` and `to` are the same address. |
| `STATE_EXPIRY_RISK` | info | An action at depth ≥ 3 touches a contract not in `options.trustedContracts` (a heuristic — see limits below, not an actual ledger-entry TTL check). |
| `SUSPICIOUS_TOKEN_SYMBOL` | warn | A token's resolved `symbol()` needed sanitising (control characters, Unicode bidi overrides, zero-width characters, excess whitespace, or over 12 characters) or sanitised to empty. SoroClear always shows the sanitised value. |

## How it works

```mermaid
flowchart LR
  A["preparedTx XDR"] --> B["simulate.ts\nsimulateTransaction via RPC"]
  B -->|auth entries| C["walker.ts\nwalk the invocation tree"]
  C --> D["classifier.ts\nclassify each call"]
  D --> E["tokens.ts\nresolve symbol() / decimals()"]
  E --> F["warnings.ts\nanalyse risk warnings"]
  F --> G["PreviewResult\n{ ok, summary, actions, warnings, raw }"]
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the module-by-module
breakdown and design decisions, and [docs/API.md](docs/API.md) for the full
type reference.

## Honest limits

SoroClear is a **simulation-time preview**, not a security guarantee:

1. **TOCTOU gap.** Ledger state can change between simulation and actual
   submission. The preview shows what *would* happen at simulation time, not
   necessarily what *will* happen at signing time.
2. **Name-based SEP-41 detection.** A contract can name a function `transfer`
   and accept SEP-41-shaped arguments without being a token. SoroClear will
   misclassify it.
3. **No semantic analysis.** SoroClear does not read contract source or WASM.
   It cannot detect re-entrancy, hidden state changes, or logic bombs inside a
   contract call.
4. **Decimal trust.** The `decimals()` value comes from the token contract
   itself. A malicious token can lie about its decimals to make a large
   transfer look small.
5. **Sub-invocation completeness.** The decoded tree reflects what the RPC's
   simulation produces. If the RPC is compromised or buggy, the tree may be
   incomplete.
6. **No cross-transaction analysis.** SoroClear previews one transaction at a
   time.
7. **Asset code resolution.** We query `symbol()` on-chain or via a supplied
   resolver. A malicious token can return any symbol (e.g. "USDC") to confuse
   the user; SoroClear does not verify canonical identity.
8. **Implicit contract auth is invisible.** The auth tree only shows
   invocations that require authorisation from an address. A contract
   spending its own balance — for example, a swap contract sending the
   counter-asset back to the user out of its own holdings — authorises
   itself implicitly and never appears in the tree. SoroClear shows what the
   signer authorises, not every balance change the transaction causes.

Full analysis: [docs/DESIGN.md](docs/DESIGN.md) and
[docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).

## Packages

| Package | Description | Status |
| --- | --- | --- |
| [`@soroclear/core`](packages/core) | Simulates and decodes a transaction into actions and warnings. | Implemented. Not published. |
| [`@soroclear/cli`](packages/cli) | `soroclear preview` command-line tool. | Implemented. Not published. |
| [`@soroclear/react`](packages/react) | React hook (`useTransactionPreview`) and components. | Implemented. Not published. |
| [`apps/demo`](apps/demo) | Testnet demo app (the screenshots above). | Implemented. Deployed to GitHub Pages. |

## Repo layout

```
packages/
  core/     # @soroclear/core — the decoding/preview library
  cli/      # @soroclear/cli — the `soroclear` CLI
  react/    # @soroclear/react — hook + components
apps/
  demo/     # Testnet demo app (Vite + React)
contracts/  # Rust test contracts + testnet deploy script
docs/       # Design, architecture, warnings, API and threat-model docs
.github/    # CI workflows, issue/PR templates
```

## Development

```sh
pnpm install
pnpm -r build       # build before typecheck/test — some tests import dist
pnpm -r typecheck
pnpm -r lint
pnpm -r test        # unit tests; integration tests are skipped by default
```

Integration tests run against real Stellar testnet contracts and are gated
behind an environment variable:

```sh
bash contracts/build.sh
bash contracts/deploy-testnet.sh
SOROCLEAR_INTEGRATION=1 pnpm --filter @soroclear/core test
SOROCLEAR_INTEGRATION=1 pnpm --filter @soroclear/cli test
```

Full contributor guide, including the build-before-test ordering and the PR
checklist: [CONTRIBUTING.md](CONTRIBUTING.md).

## Planned work

Not implemented yet:

- Cross-checking the simulation's events (e.g. SEP-41 transfer events)
  against the decoded auth tree, to surface balance changes the signer
  didn't directly authorise (see limit 8 above).
- Record-mode simulation for transactions with unsigned address credentials.
- A real TTL check for `STATE_EXPIRY_RISK` (it is currently a depth/trust
  heuristic, not a ledger-entry TTL check).
- A wallet integration demo (e.g. Freighter).
- Publishing the packages to npm.
- Code-splitting the demo bundle (the production build is a single ~790 KB
  JS chunk today, mostly `@stellar/stellar-sdk`).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

See [SECURITY.md](SECURITY.md).

## Code of conduct

See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE)
