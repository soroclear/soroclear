# Architecture

This document describes how SoroClear is put together: the module map for
each package, the data flow from raw XDR to a `PreviewResult`, the key design
decisions and why they were made, the testing strategy, and step-by-step
guides for extending the two places most contributions touch — warnings and
recognised contract functions.

## Module map

### `packages/core/src` — `@soroclear/core`

| File | Purpose |
| --- | --- |
| `types.ts` | All shared types: `Action` union, `PreviewOptions`, `PreviewResult`, `Warning`, `WarningCode`, `CredentialInfo`, `TokenMeta`. |
| `amounts.ts` | Pure bigint arithmetic: `decodeI128`, `formatAmount`, and `I128_MAX`. No I/O. |
| `simulate.ts` | Validates the input is a single-operation `invokeHostFunction` transaction and calls RPC `simulateTransaction`. Never throws — returns a `SimulationOutcome`. |
| `walker.ts` | Walks the `SorobanAuthorizationEntry[]` tree from a simulation response into a flat-but-nested `Action[]`, decoding credentials and recursing into sub-invocations. Caps recursion at `MAX_DEPTH` (10). |
| `classifier.ts` | Given one invocation, decides whether it looks like a SEP-41 `transfer`/`transfer_from`/`approve`/`burn`/`burn_from` call or a generic contract call, and builds the matching `Action`. |
| `tokens.ts` | `TokenResolver`: resolves a token contract's `symbol()`/`decimals()`, either via a caller-supplied `resolveToken` or by querying the contract on-chain, with a per-call cache. Also `sanitizeAssetSymbol()` (strips spoofing characters from a resolved symbol) and `detectNetwork`. |
| `warnings.ts` | All risk-warning logic, centralised: `analyzeWarnings()` and the individual checks it calls. |
| `preview.ts` | Orchestrates the above into `previewTransaction()`, the package's main entry point, and builds the human-readable `summary` string. |
| `index.ts` | Public export surface — the only module other packages import from. |
| `*.test.ts` | Unit tests, one file per module above, same name. |
| `exports.test.ts` | Asserts `index.ts`'s exports match the intended public API (catches accidental export additions/removals). |
| `integration.test.ts` | Runs `previewTransaction` against real testnet-deployed contracts. Gated behind `SOROCLEAR_INTEGRATION=1`. |

### `packages/cli/src` — `@soroclear/cli`

| File | Purpose |
| --- | --- |
| `args.ts` | `parseArgs()`: turns `process.argv` into a typed `ParsedArgs`, including XDR source (positional / `--file` / stdin), network-name-to-passphrase resolution, and validation. |
| `format.ts` | Renders a `PreviewResult` as human-readable text (`formatHuman`) or JSON (`formatJson`), formats the action tree and warnings, decides ANSI color use, and computes the process exit code. |
| `run.ts` | `run(argv, io, previewFn)`: the testable core of the CLI, with all I/O (`stdout`/`stderr`/`readStdin`/`readFile`/`isTTY`/`env`) and the `previewTransaction` call itself injected as parameters. |
| `index.ts` | The actual entry point (`#!/usr/bin/env node`): wires real Node I/O and the real `previewTransaction` into `run()`, and sets `process.exitCode`. |
| `*.test.ts` | Unit tests for `args.ts`, `format.ts`, and `run.ts` (the last using fake `RunIO` and a fake `previewFn`, so no real network or process I/O). |
| `integration.test.ts` | Builds the CLI and runs it as a subprocess against real testnet contracts. Gated behind `SOROCLEAR_INTEGRATION=1`. |

### `packages/react/src` — `@soroclear/react`

| File | Purpose |
| --- | --- |
| `useTransactionPreview.ts` | Hook: calls `previewTransaction` in an effect keyed on `tx`/`rpcUrl`/a serialisable slice of `options`, exposes `{ status, result, error, refresh }`, and aborts the in-flight call (via `AbortController`) if inputs change or the component unmounts. |
| `TransactionPreview.tsx` | Pure presentational component: renders a `PreviewResult` (summary, action tree, sorted warnings, copy-to-clipboard addresses) with no data fetching of its own. |
| `TransactionPreviewLoader.tsx` | Convenience component that combines the hook and `TransactionPreview`, handling the idle/loading/error states so the common case is a single component. |
| `index.ts` | Public export surface. |
| `styles.css` | Optional stylesheet, themeable via CSS custom properties, for the class names `TransactionPreview` renders (`soroclear-*`). |
| `*.test.tsx` / `*.test.ts` | Component and hook tests using Testing Library + jsdom. `@soroclear/core`'s `previewTransaction` is mocked in the hook's tests; `TransactionPreview`'s own tests pass a hand-built `PreviewResult` directly as a prop and mock nothing. |

### `apps/demo`

A Vite + React app (not published as a package) that exercises `@soroclear/react` end to end against real testnet contracts, and is deployed to GitHub Pages. See its own files for the sample-scenario builders (`src/scenarios.ts`) and the UI (`src/App.tsx`).

## Data flow

```mermaid
flowchart LR
  A["base64 XDR\n(prepared, unsigned)"] --> B["simulate.ts\nvalidate shape, call\nsimulateTransaction via RPC"]
  B -->|SimulationFailure| X["PreviewResult\nok: false"]
  B -->|SimulationSuccess\n+ auth entries| C["walker.ts\nwalkAuthEntries()\nrecurse into sub-invocations"]
  C -->|one invocation at a time| D["classifier.ts\nclassifyCall()\nname/shape match against SEP-41"]
  D -->|token_transfer / token_approval| E["tokens.ts\nTokenResolver\nresolve symbol()/decimals()"]
  D -->|contract_call / unknown| F
  E --> F["Action[]\n(tree, via subActions)"]
  F --> G["warnings.ts\nanalyzeWarnings()"]
  G --> H["preview.ts\nbuildSummary()"]
  H --> I["PreviewResult\n{ ok, summary, actions, warnings, raw }"]
```

`walker.ts` and `classifier.ts` run together, recursively: each
`SorobanAuthorizedInvocation` node is classified, and if it is a
`contract_call` with sub-invocations, the walker recurses into them before
moving on — so the tree is built depth-first.

## Key design decisions

**Pure decoder, not an RPC wrapper.** `@soroclear/core` takes a *prepared*
transaction (already built, with a host-function invocation and, usually,
simulated once to gather its auth entries) and an RPC URL, and returns a
decoded, judged result. It does not build transactions, sign them, or submit
them. This keeps the library's job to one thing — explain what a transaction
would do — so it can sit in front of any wallet or signing flow without
caring how that flow is implemented.

**Injected I/O in the CLI.** `run()` in `packages/cli/src/run.ts` takes
`stdout`/`stderr`/`readStdin`/`readFile`/`isTTY`/`env` and the
`previewTransaction` function itself as parameters, rather than calling
`process.stdout.write` or the real network directly. `index.ts` is the only
file that wires in the real versions. This means `run.test.ts` can test
argument parsing, output formatting, and exit codes without spawning a
process or touching the network — only `integration.test.ts` does that, and
only when explicitly enabled.

**A tree of actions, not a flat list.** `Action` has a `contract_call`
variant with its own `subActions: Action[]`, mirroring the real nesting of
Soroban authorised invocations (e.g. a `swap()` call that itself authorises
an inner `transfer()`). A flat list would lose which action is a
sub-requirement of which, which matters for understanding what a contract
call actually does — see "Honest limits" point 8 in the [README](../README.md)
for what this nesting does *not* capture (implicit, unauthorised balance
changes).

**Warnings centralised in `warnings.ts`.** Every `WarningCode` the walker or
classifier could in principle notice is instead collected into one module,
`analyzeWarnings()`, which receives the already-built action tree and the
caller's `PreviewOptions` and decides what to flag. (Four codes are
exceptions, emitted outside `analyzeWarnings()` because they depend on
information only available in the moment: `UNKNOWN_INVOCATION` and
`BURN_DETECTED` from `classifier.ts` at classification time;
`DEEP_NESTING` from `walker.ts` at walk time; and
`SUSPICIOUS_TOKEN_SYMBOL` from `preview.ts`'s `resolveTokenMetadata()`,
right after `tokens.ts` resolves and sanitises each token's symbol. See
"How to add a warning code" below for which path a new code should
take.) Keeping the cross-action checks (like `SELF_TRANSFER`,
`MULTIPLE_SIGNERS`, `LARGE_TRANSFER`) in one place makes it possible to
reason about every risk check SoroClear runs by reading one file.

**`resolveToken` as the extension point.** `PreviewOptions.resolveToken` lets
a caller supply their own `(contractId) => TokenMeta | undefined` instead of
(or before falling back to) an on-chain `symbol()`/`decimals()` query. This
is how a consumer with its own token registry, or one that wants to avoid
the extra RPC round-trips, can override resolution without forking the
library.

## Testing strategy

- **`@soroclear/core` unit tests** mock nothing network-related except where
  a module's own dependency needs it (e.g. `tokens.test.ts` and
  `preview.test.ts` construct fake RPC responses rather than hitting a real
  server). `amounts.test.ts`, `classifier.test.ts`, `walker.test.ts`, and
  `warnings.test.ts` work against hand-built XDR/`Action` values with no
  network at all.
- **`@soroclear/core` integration tests** (`integration.test.ts`) deploy
  real contracts to Stellar testnet (via `contracts/deploy-testnet.sh`) and
  call `previewTransaction` against them for real. Gated behind
  `SOROCLEAR_INTEGRATION=1` so the default `pnpm test` run is fast and
  offline.
- **`@soroclear/cli` unit tests** test `args.ts` and `format.ts` directly
  (pure functions), and `run.ts` via a fake `RunIO` and a fake `previewFn` —
  no subprocess, no real stdio.
- **`@soroclear/cli` integration test** builds the CLI and runs the real
  built `dist/index.js` as a subprocess against real testnet contracts.
  Gated the same way.
- **`@soroclear/react` hook tests** (`useTransactionPreview.test.ts`) mock
  `@soroclear/core`'s `previewTransaction` with `vi.mock`, so they test the
  hook's state machine and effect lifecycle (loading → success/error, abort
  on unmount or input change) without any real preview logic running.
- **`@soroclear/react` component tests** (`TransactionPreview.test.tsx`,
  `TransactionPreviewLoader.test.tsx`) pass hand-built `PreviewResult`
  values (or mock the hook, for the loader) directly as props — they test
  rendering, not data fetching.
- **`apps/demo` tests** mock both `@soroclear/core` and the app's own
  scenario builders (`./scenarios.js`), so they test the UI's state
  transitions, not real testnet calls.

## How to add a warning code

1. Add the new string to the `WarningCode` union in
   [`packages/core/src/types.ts`](../packages/core/src/types.ts).
2. Decide where the check belongs:
   - If it needs only the final action tree (e.g. it compares two actions,
     or needs every action at once), add a check function to
     [`packages/core/src/warnings.ts`](../packages/core/src/warnings.ts) and
     call it from `analyzeWarnings()`.
   - If it can only be known while classifying one invocation (e.g. it
     depends on the raw arguments before they're turned into an `Action`),
     emit it directly from
     [`packages/core/src/classifier.ts`](../packages/core/src/classifier.ts)
     instead, the way `UNKNOWN_INVOCATION` and `BURN_DETECTED` are.
   - If it depends on the walk itself (e.g. recursion depth), emit it from
     [`packages/core/src/walker.ts`](../packages/core/src/walker.ts), the
     way `DEEP_NESTING` is.
3. Write unit tests in the matching `*.test.ts` file that trigger and that
   do *not* trigger the new code, including any boundary condition.
4. Document the new code in [docs/WARNINGS.md](WARNINGS.md): firing
   condition, severity, why it matters, and known false positives. A vitest
   test (`packages/core/src/warnings-docs.test.ts`) fails the build if a
   `WarningCode` is missing from that file, so this step is enforced.
5. Add the code to the Warnings table in the root
   [README.md](../README.md).

## How to add a recognised contract function

SoroClear currently recognises the SEP-41 functions `transfer`,
`transfer_from`, `approve`, `burn`, and `burn_from` by name and argument
shape, in
[`packages/core/src/classifier.ts`](../packages/core/src/classifier.ts)'s
`classifyCall()`. To recognise another function:

1. Add a case to the `switch` in `classifyCall()` for the function name.
2. Write a `classifyX()` function that checks the invocation's argument
   count and `ScVal` types match what you expect (following the existing
   `classifyTransfer`/`classifyApprove` as a template), and either returns a
   specific `Action` variant or falls through to `makeContractCall()` (with
   an `UNKNOWN_INVOCATION` warning) if the shape doesn't match.
3. If the new function implies a new kind of `Action` (rather than reusing
   `token_transfer`/`token_approval`/`contract_call`), add the new variant
   to the `Action` union in `types.ts`, and handle it in every place that
   switches on `Action["type"]`: `preview.ts`'s `buildSummary()`,
   `packages/cli/src/format.ts`'s `formatActionLine()`, and
   `packages/react/src/TransactionPreview.tsx`'s `ActionNode()`. TypeScript's
   exhaustiveness checking on these switches will fail to compile until all
   three are updated.
4. Add unit tests in `classifier.test.ts` covering a correctly-shaped call,
   and at least one incorrectly-shaped call that should fall back to
   `UNKNOWN_INVOCATION`.
