# API reference (`@soroclear/core`)

This covers the public API exported from
[`packages/core/src/index.ts`](../packages/core/src/index.ts). For the CLI,
see [packages/cli/README.md](../packages/cli/README.md). For React, see
[packages/react/README.md](../packages/react/README.md).

## `previewTransaction`

```ts
function previewTransaction(
  preparedTx: string | Transaction,
  rpcUrl: string,
  options?: PreviewOptions,
): Promise<PreviewResult>
```

- `preparedTx` — a base64 transaction-envelope XDR string, or a
  `stellar-sdk` `Transaction` object. Must contain exactly one
  `invokeHostFunction` operation; anything else is reported as a failed
  preview (`SIMULATION_FAILED`), not thrown.
- `rpcUrl` — the Soroban RPC endpoint to simulate against. There is no
  default: the caller always picks the endpoint, so it's never ambiguous
  which network a preview ran against (this is also the reason `rpcUrl` is
  a required positional parameter rather than a `PreviewOptions` field).
- `options` — see `PreviewOptions` below. All fields optional.
- Returns a `Promise<PreviewResult>`. Never rejects for expected failure
  modes (bad XDR, simulation errors, network errors while simulating) — it
  resolves with `ok: false` instead. It can still reject if something
  outside the simulate/walk/classify/resolve pipeline throws unexpectedly
  (this is not a documented contract either way; treat it as not expected).

## `PreviewOptions`

| Field | Type | Default | Effect |
| --- | --- | --- | --- |
| `networkPassphrase` | `string` | auto-detected via `server.getNetwork()` against `rpcUrl` (falls back to `Networks.TESTNET` if that call fails) | The network passphrase used both to parse XDR input and to simulate. Set this explicitly to avoid the extra `getNetwork()` round-trip, or when previewing against a network the RPC endpoint itself can't identify. |
| `signal` | `AbortSignal` | none | Aborts the simulation call if the signal fires before the RPC responds. `@soroclear/react`'s hook uses this to cancel a stale request when its inputs change or the component unmounts. |
| `resolveToken` | `(contractId: string) => Promise<TokenMeta \| null>` | none (falls back to on-chain `symbol()`/`decimals()` queries) | Called once per distinct token contract in the transaction, before the on-chain fallback. Return `null` to fall through to the on-chain query; return a `TokenMeta` to skip it entirely. The `assetCode` it returns is sanitised the same way the on-chain path's is — see below. |
| `largeTransferThreshold` | `Record<string, string>` (asset code → human-readable decimal string) | none (falls back to a fixed raw-amount threshold of `10^12`) | Per-asset override for when `LARGE_TRANSFER` fires. See [docs/WARNINGS.md](WARNINGS.md#large_transfer). |
| `currentLedger` | `number` | none (check is skipped entirely) | Enables the `APPROVAL_LONG_EXPIRY` check, which compares an approval's `expirationLedger` against `currentLedger + 1,000,000`. |
| `trustedContracts` | `string[]` | `[]` | Contract IDs exempt from `STATE_EXPIRY_RISK`. See [docs/WARNINGS.md](WARNINGS.md#state_expiry_risk) for why that warning is a heuristic, not a real TTL check. |

### Token symbol sanitisation

Before calling `symbol()`/`decimals()`, SoroClear checks the contract's
persistent instance ledger entry via `getLedgerEntries`. If the contract
is a built-in **Stellar Asset Contract (SAC)** (`ContractExecutableStellarAsset`),
`TokenMeta`, `TokenTransfer`, and `TokenApproval` are populated with
`isStellarAssetContract: true`, the canonical classic `assetCode` (`"XLM"`
for native, or the classic `AssetInfo.asset_code`), and `issuer` (for
non-native classic assets) sourced directly from ledger state. Because
SAC asset codes are protocol-enforced rather than contract-controlled,
ledger-verified SACs bypass symbol sanitisation.

For custom (non-SAC) token contracts and caller-supplied `resolveToken`
results, a token's `symbol()` is attacker-controlled. Whichever source
resolves it — the default on-chain `symbol()` query, or a caller's own
`resolveToken` — SoroClear strips control characters, Unicode bidi
override/isolate characters (e.g. a right-to-left override, U+202E),
zero-width characters, and collapses whitespace, then caps the result to
12 characters (Stellar's classic asset code length). `TokenTransfer.assetCode`
and `TokenApproval.assetCode` are always this sanitised value, never the
raw one. If sanitising changed anything, or the result is empty,
SoroClear emits `SUSPICIOUS_TOKEN_SYMBOL` — see
[docs/WARNINGS.md](WARNINGS.md#suspicious_token_symbol).

## `PreviewResult`

```ts
interface PreviewResult {
  ok: boolean;
  summary: string;
  actions: Action[];
  warnings: Warning[];
  raw: {
    simulationResponse: rpc.Api.SimulateTransactionResponse;
    transactionXdr: string;
  };
}
```

- `ok` — `false` only when simulation itself failed or the input wasn't a
  valid single-operation Soroban invocation; in that case `actions` is
  `[]` and `warnings` contains exactly one `SIMULATION_FAILED` entry.
- `summary` — one line, built by joining a short description of each
  top-level action with `"; "`. Does not include nested sub-actions.
- `actions` — the decoded authorisation tree, one entry per top-level
  `SorobanAuthorizationEntry`, each possibly containing nested
  `subActions`.
- `warnings` — every warning that fired, in the order each check ran (not
  sorted by severity — the CLI and `@soroclear/react` both sort by severity
  themselves when rendering). See [docs/WARNINGS.md](WARNINGS.md) for the
  full list.
- `raw` — the unmodified RPC simulation response and the original
  transaction XDR, for callers that need more than the decoded summary.

## `Warning`

```ts
interface Warning {
  code: WarningCode;
  message: string;
  severity: "info" | "warn" | "critical";
  actionIndex?: number;
}
```

`actionIndex`, when present, is the index into the top-level `actions`
array that the warning concerns — not an index into a nested `subActions`
array. See [docs/WARNINGS.md](WARNINGS.md) for the full `WarningCode` list
and firing conditions.

## `Action`

A discriminated union on `type`, each variant also carrying `depth` (0 =
top-level). Examples below are real, captured from `previewTransaction`
run against contracts deployed on Stellar testnet (some fields, like
addresses, will differ on a fresh deployment).

### `token_transfer`

```json
{
  "type": "token_transfer",
  "function": "transfer",
  "contractId": "CA4EB4LHLJUDP67T7UTD64JOLXT3V65ULD2Q7R5TN7MMEQBVC67FDA4T",
  "assetCode": "TEST",
  "from": "GDYJASAHCPEMTHHWUDQ7VLV5Q4TTHJJQSRA4J2TFDSQXR7LUGWKONS46",
  "to": "GDNDNUXQFKBDONL3Z7NVDF5R6HDFJJHOJGX647L7P5F4GDJOXAZMDH3X",
  "amountRaw": "1000000000",
  "amountHuman": "100.0000000",
  "decimals": 7,
  "depth": 0
}
```

(`amountRaw` is a `bigint` in TypeScript; it's shown here as a string
because `JSON.stringify` cannot serialise `bigint` on its own — the CLI's
`--json` output does the same conversion.)

### `token_approval`

```json
{
  "type": "token_approval",
  "function": "approve",
  "contractId": "CA4EB4LHLJUDP67T7UTD64JOLXT3V65ULD2Q7R5TN7MMEQBVC67FDA4T",
  "assetCode": "TEST",
  "from": "GDYJASAHCPEMTHHWUDQ7VLV5Q4TTHJJQSRA4J2TFDSQXR7LUGWKONS46",
  "spender": "GDKTRI6R73XC5C62MO76HN47K6GIH42VY7GPIQTRZ3QMCMZLAY4CMQZR",
  "amountRaw": "170141183460469231731687303715884105727",
  "amountHuman": "unlimited",
  "decimals": 7,
  "expirationLedger": 999999999,
  "depth": 0
}
```

`amountRaw` here is exactly `I128_MAX` (`2^127 - 1`), which is why
`amountHuman` reads `"unlimited"` instead of the 39-digit decimal, and why
this triggered an `UNLIMITED_APPROVAL` warning (not shown in this excerpt —
see [docs/WARNINGS.md](WARNINGS.md#unlimited_approval)).

### `contract_call` (with nested `subActions`)

Captured from a `swap()` call that takes 10 TEST from the caller and sends
back 5 TEST from the swap contract's own balance. Only the caller's side
needs the caller's authorisation and so only it appears nested below —
see "Honest limits" point 8 in the [README](../README.md) for why the
contract's own outgoing transfer never appears in this tree at all:

```json
{
  "type": "contract_call",
  "contractId": "CCXRH4NLRY2XVOHX2AQWSNHLMJBRXJC222GTKTUBSHGKP4NCE6P5G5A7",
  "function": "swap",
  "args": [
    "GDYJASAHCPEMTHHWUDQ7VLV5Q4TTHJJQSRA4J2TFDSQXR7LUGWKONS46",
    "CA4EB4LHLJUDP67T7UTD64JOLXT3V65ULD2Q7R5TN7MMEQBVC67FDA4T",
    "CA4EB4LHLJUDP67T7UTD64JOLXT3V65ULD2Q7R5TN7MMEQBVC67FDA4T",
    "100000000",
    "50000000"
  ],
  "subActions": [
    {
      "type": "token_transfer",
      "function": "transfer",
      "contractId": "CA4EB4LHLJUDP67T7UTD64JOLXT3V65ULD2Q7R5TN7MMEQBVC67FDA4T",
      "assetCode": "TEST",
      "from": "GDYJASAHCPEMTHHWUDQ7VLV5Q4TTHJJQSRA4J2TFDSQXR7LUGWKONS46",
      "to": "CCXRH4NLRY2XVOHX2AQWSNHLMJBRXJC222GTKTUBSHGKP4NCE6P5G5A7",
      "amountRaw": "100000000",
      "amountHuman": "10.0000000",
      "decimals": 7,
      "depth": 1
    }
  ],
  "depth": 0
}
```

`args` is a best-effort decode of the call's raw arguments into JSON-safe
values (addresses and i128s become strings; see `bestEffortDecode()` in
`classifier.ts`) — it is not re-typed or validated the way SEP-41 arguments
are.

### `unknown`

Captured by constructing an authorisation tree 11 levels deep (one past
the `MAX_DEPTH` of 10) and walking it — the 11th level becomes `unknown`
rather than being classified further, alongside a `DEEP_NESTING` warning:

```json
{
  "type": "unknown",
  "reason": "Nesting depth 11 exceeds max 10",
  "rawXdr": "AAAAAAAAAAE4QPFnWmg3+/P9Jj9xLl3nuvu0WPUPx7Nv2MJANRe+UQAAAARub29wAAAAAAAAAAA=",
  "depth": 11
}
```

The accompanying warning:

```json
{
  "code": "DEEP_NESTING",
  "message": "Invocation tree depth (11) exceeds maximum (10)",
  "severity": "warn",
  "actionIndex": 0
}
```

`unknown` also covers a `SorobanAuthorizedFunction` variant the walker
doesn't recognise at all (only theoretically reachable today — every
variant the SDK currently defines is handled).

## Other exported helpers

```ts
function decodeI128(scVal: xdr.ScVal): bigint
```
Decodes an `xdr.ScVal` of type `scvI128` into a `bigint`. Throws if the
value isn't an i128.

```ts
function formatAmount(raw: bigint, decimals: number): string
```
Pure integer formatting of a raw amount into a decimal string (no
floating-point). `formatAmount(10000000n, 7) === "1.0000000"`.

```ts
function walkAuthEntries(
  entries: xdr.SorobanAuthorizationEntry[],
): { actions: Action[]; credentials: CredentialInfo[]; warnings: Warning[] }
```
The lower-level decoder `previewTransaction` calls internally: turns raw
`SorobanAuthorizationEntry[]` (as found on a simulation response) into
actions, credentials and any decoding-time warnings, without simulating or
resolving token metadata itself. Useful for working directly from a
simulation response you already have.

```ts
function analyzeWarnings(
  actions: Action[],
  credentials: CredentialInfo[],
  options?: PreviewOptions,
  existingWarnings?: Warning[],
): Warning[]
```
The lower-level risk-analysis step `previewTransaction` calls internally,
exposed for callers who build their own action tree (e.g. via
`walkAuthEntries`) and want the same warning checks applied to it.

### Exported types

`Action`, `ContractCall`, `PreviewOptions`, `PreviewResult`, `TokenApproval`,
`TokenMeta`, `TokenTransfer`, `UnknownAction`, `Warning`, `WarningCode`,
`CredentialInfo` — all described above or self-explanatory from their
field names; see
[`packages/core/src/types.ts`](../packages/core/src/types.ts) for the exact
field-level JSDoc.

## CLI reference

`@soroclear/cli` wraps `previewTransaction` as the `soroclear preview`
command: XDR input from a positional argument, `--file`, or stdin;
`--json`/`--raw` for machine-readable output; `--trusted`,
`--current-ledger`, `--network`, `--rpc` mapping directly to the
`PreviewOptions` fields above. Full flag reference and exit codes:
[packages/cli/README.md](../packages/cli/README.md).
