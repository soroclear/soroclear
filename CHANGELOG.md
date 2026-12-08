# Changelog

All notable changes to this project are documented here. The format is
based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

This project has not made a release: nothing is published to npm, and each
package's `0.0.1` version in its `package.json` is a placeholder, not a
version history. Everything below is grouped under **Unreleased**.

## [Unreleased]

### Added

- `@soroclear/core`: `previewTransaction()`, the main entry point. Given a
  prepared-but-unsigned transaction (XDR string or `Transaction`) and an
  RPC URL, it simulates the transaction, decodes its
  `SorobanAuthorizationEntry` tree into a flat-but-nested `Action[]`
  (`token_transfer`, `token_approval`, `contract_call`, `unknown`),
  resolves token metadata (`symbol()`/`decimals()`, on-chain or via a
  caller-supplied resolver), and runs risk analysis producing 12 warning
  codes: `UNLIMITED_APPROVAL`, `APPROVAL_LONG_EXPIRY`, `UNKNOWN_TOKEN`,
  `UNKNOWN_INVOCATION`, `DEEP_NESTING`, `MULTIPLE_SIGNERS`,
  `SIMULATION_FAILED`, `LARGE_TRANSFER`, `BURN_DETECTED`, `SELF_TRANSFER`,
  `STATE_EXPIRY_RISK`, `SUSPICIOUS_TOKEN_SYMBOL`. Never throws — malformed
  or hostile input resolves to `ok: false` with a `SIMULATION_FAILED`
  warning.
- `@soroclear/cli`: a `soroclear preview` command. Reads XDR from a
  positional argument, `--file`, or stdin; prints a human-readable or
  `--json` preview; exit code reflects the worst warning severity
  (0 = clean, 1 = critical warning, 2 = preview failed or bad usage).
- `@soroclear/react`: the `useTransactionPreview` hook, the
  `<TransactionPreview>` presentational component, the
  `<TransactionPreviewLoader>` convenience component combining both, and
  an optional themeable stylesheet (`styles.css`, CSS custom properties,
  light/dark via `prefers-color-scheme`).
- `apps/demo`: a Vite + React demo, deployed to GitHub Pages, with sample
  scenarios (transfer, unlimited approval, nested swap, burn) built live
  against contracts deployed on Stellar testnet, plus free-form XDR
  pasting.
- `contracts/`: three Rust test contracts — `test-token` (a SEP-41 token),
  `test-swap` (a contract that nests a token transfer inside its own
  `swap()` authorisation, to exercise sub-action decoding), and
  `test-malicious-token` (a token whose `symbol()` returns a string
  containing a Unicode right-to-left override character and whose
  `decimals()` lies) — plus `build.sh` and `deploy-testnet.sh` to build
  and deploy all three.
- CI (`.github/workflows/ci.yml`): build/lint/typecheck/test across Node
  20 and 22 on every PR, a separate integration-test job (gated behind a
  repository variable) that deploys the contracts above and runs the real
  testnet-backed test suites, and a relative-doc-link checker
  (`scripts/check-links.mjs`).
- Test coverage (`@vitest/coverage-v8`) for `@soroclear/core` and
  `@soroclear/cli`, via a `coverage` script in each package.
- Documentation: `docs/DESIGN.md`, `docs/THREAT_MODEL.md`,
  `docs/ARCHITECTURE.md`, `docs/WARNINGS.md`, `docs/API.md`, and a root
  `README.md` with real captured CLI output and demo screenshots.
- `CONTRIBUTING.md`, `SECURITY.md`, issue/PR templates, and this
  changelog.

### Fixed

- `@soroclear/react`'s address copy-to-clipboard button now hides itself
  (instead of throwing when clicked) when `navigator.clipboard` is
  unavailable, such as in an insecure (non-HTTPS, non-localhost) context.
- The demo now explains that a failed sample scenario likely means the
  testnet contracts need redeploying (testnet periodically resets), and
  that pasting a transaction's own XDR still works regardless.
- Several documentation inaccuracies found during review were corrected:
  package READMEs claiming an `npm install` that doesn't work (nothing is
  published), `docs/THREAT_MODEL.md` describing `rpcUrl` as a
  `PreviewOptions` field when it's a separate required parameter, and
  `docs/DESIGN.md`'s `PreviewOptions` interface missing fields that exist
  in the real type.

### Security

- Added the `SUSPICIOUS_TOKEN_SYMBOL` warning: a token contract's
  `symbol()` is attacker-controlled, so every resolved symbol is
  sanitised (control characters, Unicode bidi override/isolate
  characters, zero-width characters, and excess length stripped/capped)
  before being shown to a signer, and the warning fires whenever
  sanitising changed anything or the result was empty.
