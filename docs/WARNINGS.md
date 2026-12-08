# Warnings reference

Every `WarningCode` SoroClear can emit, in the order they appear in the
`WarningCode` union in
[`packages/core/src/types.ts`](../packages/core/src/types.ts). A `Warning`
also carries a `message` (human-readable, includes the specific values
involved) and, for most codes, an `actionIndex` pointing at the `Action` it
concerns.

A vitest test,
[`packages/core/src/warnings-docs.test.ts`](../packages/core/src/warnings-docs.test.ts),
reads this file and fails the build if any `WarningCode` is missing from it
— this document cannot silently drift out of sync with the code.

## `UNLIMITED_APPROVAL`

- **Severity:** critical
- **Fires when:** a `token_approval` action's `amountRaw` is `>= I128_MAX`
  (`2^127 - 1`). Source: `warnings.ts`, inside `walkActions()`.
- **Why it matters:** an unlimited approval lets the spender move the
  signer's entire balance of that token at any point before the approval
  expires, not just the amount the signer currently has in mind.
- **Known limits:** only amounts at or above the i128 maximum trigger this.
  A merely very large but finite approval (e.g. 10^30 of a token with 7
  decimals) is not "unlimited" and will not trigger it — it may still
  trigger `LARGE_TRANSFER`-style review on the caller's part, but SoroClear
  has no separate "very large approval" warning.
- **Affecting options:** none.

## `APPROVAL_LONG_EXPIRY`

- **Severity:** warn
- **Fires when:** a `token_approval` action's `expirationLedger` is more
  than 1,000,000 ledgers past `options.currentLedger` — and only when
  `options.currentLedger` is supplied; with no `currentLedger`, this check
  is skipped entirely (not "fired", just not run). Source: `warnings.ts`,
  inside `walkActions()`.
- **Why it matters:** an approval that doesn't expire for a very long time
  behaves similarly to an unlimited one in practice, since the signer has
  little practical ability to revisit and revoke it.
- **Known limits:** the 1,000,000-ledger threshold is fixed and not
  configurable. On Stellar's current ~5 second ledger close time that's
  roughly 58 days — a reasonable approval window for some use cases will
  still trigger this.
- **Affecting options:** `options.currentLedger` (required for this check
  to run at all; the CLI's `--current-ledger` flag sets it).

## `UNKNOWN_TOKEN`

- **Severity:** warn
- **Fires when:** a `token_transfer` or `token_approval` action's
  `assetCode` is `null` — i.e. its `symbol()`/`decimals()` metadata could
  not be resolved. Source: `warnings.ts`, inside `walkActions()`.
- **Why it matters:** without a resolved symbol and decimals, the amount
  shown (`amountHuman`) cannot be trusted as a human-readable value — a
  transfer could be shown as a raw, undecimalised number.
- **Known limits:** resolution failure can mean the token genuinely doesn't
  implement SEP-41's `symbol()`/`decimals()`, or can simply mean the RPC
  call to query them failed transiently. SoroClear does not distinguish the
  two.
- **Affecting options:** `options.resolveToken` (a custom resolver can avoid
  this by succeeding where the default on-chain query would fail, or can
  itself return nothing and leave the warning in place).

## `UNKNOWN_INVOCATION`

- **Severity:** warn
- **Fires when:** either (a) a call named like a SEP-41 function
  (`transfer`, `transfer_from`, `approve`) has an argument count or
  argument type that doesn't match the expected shape — source:
  `classifier.ts`'s `classifyTransfer`/`classifyTransferFrom`/
  `classifyApprove` — or (b) a call that *was* successfully classified as a
  SEP-41 transfer or approval unexpectedly has sub-invocations of its own,
  which SEP-41 calls shouldn't — source: `walker.ts`'s `walkInvocation()`.
- **Why it matters:** this is SoroClear's signal that a function with a
  familiar name did not behave the way a real SEP-41 token would, which
  could mean it's not actually a token contract at all (see "Honest limits"
  point 2 in the [README](../README.md)) — the signer should look closer at
  what it actually does rather than trusting the summary.
- **Known limits:** this does not prove malice. A perfectly legitimate
  contract could simply reuse the name `transfer` for something unrelated
  to tokens.
- **Affecting options:** none.

## `DEEP_NESTING`

- **Severity:** warn
- **Fires when:** the invocation tree is walked past depth 10 (i.e. depth
  `> MAX_DEPTH`, so an 11th nested level). The over-deep node itself becomes
  an `unknown` action rather than being classified further. Source:
  `walker.ts`'s `walkInvocation()`.
- **Why it matters:** caps how much of the tree SoroClear will recurse
  into, as a safety limit against pathological or adversarially deep
  invocation chains; past this point the signer is shown that part of the
  tree is unexamined, not that it's safe.
- **Known limits:** the depth 10 cutoff is fixed, not configurable. A
  legitimate, deeply-composed set of contract calls (rare in practice) would
  also trigger this past the cutoff.
- **Affecting options:** none.

## `MULTIPLE_SIGNERS`

- **Severity:** warn
- **Fires when:** more than one distinct address appears across the
  transaction's authorisation credentials (i.e. more than one address is
  required to authorise it). Source: `warnings.ts`'s
  `checkMultipleSigners()`.
- **Why it matters:** a transaction that needs several different parties to
  sign is a different, and usually higher-stakes, situation than a
  single-signer transaction — the signer should know they are one of
  several required approvals, not the only one.
- **Known limits:** this counts distinct *address*-type credentials only;
  source-account credentials (where authorisation comes implicitly from
  being the transaction's source account) don't carry an address and aren't
  counted toward this total.
- **Affecting options:** none.

## `SIMULATION_FAILED`

- **Severity:** critical
- **Fires when:** `simulateTransaction` returns a simulation error, the RPC
  response isn't recognisable as either a success or an error, the input
  isn't a single-operation `invokeHostFunction` transaction, the XDR fails
  to parse, or any other exception occurs while preparing to simulate.
  Source: `simulate.ts`'s `makeFailure()`, called from several places in
  `simulate()`.
- **Why it matters:** this is the only warning that accompanies
  `PreviewResult.ok === false` — it means SoroClear could not determine
  what the transaction does at all, so there is nothing else to show.
- **Known limits:** the `message` on this warning comes straight from the
  RPC's or the SDK's own error text, so its wording isn't standardised
  across the different ways simulation can fail.
- **Affecting options:** none directly, but a bad `networkPassphrase` or an
  unreachable `rpcUrl` are common causes.

## `LARGE_TRANSFER`

- **Severity:** warn
- **Fires when:** a `token_transfer` action's raw amount exceeds a
  threshold. With no per-asset threshold configured, the default is a raw
  amount `> 10^12`. With `options.largeTransferThreshold[assetCode]` set for
  that transfer's asset, that human-readable decimal threshold is used
  instead (converted to the asset's raw units) and the default is not
  consulted. Source: `warnings.ts`'s `checkLargeTransfer()`.
- **Why it matters:** flags transfers large enough to warrant a second look
  before signing, independent of whether the transfer is otherwise
  well-formed.
- **Known limits:** the default raw threshold (10^12) is asset-agnostic —
  for a token with few decimals, 10^12 raw units can be a small real-world
  amount, and for one with many decimals it can be enormous. Configure
  `largeTransferThreshold` per asset for a meaningful threshold in a given
  deployment.
- **Affecting options:** `options.largeTransferThreshold` (a map of asset
  code to a human-readable decimal string threshold).

## `BURN_DETECTED`

- **Severity:** warn
- **Fires when:** a call to `burn` or `burn_from` is classified. Source:
  `classifier.ts`'s `classifyBurn()`.
- **Why it matters:** burning destroys tokens outright (as opposed to
  moving them), which is usually a rarer and more consequential action than
  an ordinary transfer and is easy to overlook if a signer is only scanning
  for transfers and approvals.
- **Known limits:** burns are reported as a generic `contract_call` action
  (with this warning attached), not as a dedicated action type with a
  decoded amount — the burned amount isn't surfaced in structured form, only
  in the call's raw `args`.
- **Affecting options:** none.

## `SELF_TRANSFER`

- **Severity:** info
- **Fires when:** a `token_transfer` action's `from` and `to` are the same
  address. Source: `warnings.ts`, inside `walkActions()`.
- **Why it matters:** usually harmless (e.g. a no-op path in some contract
  logic), but worth surfacing since a transfer that doesn't actually move
  value anywhere is unusual enough to be worth noting.
- **Known limits:** none beyond the general classifier limits — if the
  `from`/`to` addresses were misclassified, this could fire falsely, but
  that would require the underlying classification to already be wrong.
- **Affecting options:** none.

## `STATE_EXPIRY_RISK`

- **Severity:** info
- **Fires when:** an action at depth `>= 3` has a `contractId` (i.e. it's a
  `token_transfer`, `token_approval`, or `contract_call`) that is not in
  `options.trustedContracts`. Source: `warnings.ts`'s
  `checkStateExpiryRisk()`.
- **Why it matters:** deeply-nested calls into contracts the caller hasn't
  vetted are a reasonable thing to flag for extra scrutiny.
- **Known limits:** despite the name, **this is not an actual ledger-entry
  TTL (time-to-live) check.** It is a depth-and-trust heuristic only: it
  does not query any contract's or token balance's real archival/eviction
  TTL on-chain. The name describes the intended future behaviour (see
  "Planned work" in the [README](../README.md): "a real TTL check for
  `STATE_EXPIRY_RISK`"), not what the code currently does. Treat every
  occurrence of this warning today as "this touches an untrusted contract
  at depth ≥ 3", not as "this entry's state may expire."
- **Affecting options:** `options.trustedContracts` (a list of contract IDs
  to exempt from this check).

## `SUSPICIOUS_TOKEN_SYMBOL`

- **Severity:** warn
- **Fires when:** a token contract's resolved `symbol()` needed sanitising
  — either because sanitisation changed the value (stripped control
  characters, Unicode bidi override/isolate characters such as RTL
  override U+202E, or zero-width characters; collapsed whitespace; or
  truncated it past 12 characters), or because the sanitised value is
  empty. Source: `tokens.ts`'s `sanitizeAssetSymbol()`, called from
  `TokenResolver.resolve()`; the warning itself is pushed from
  `preview.ts`'s `resolveTokenMetadata()`, which checks
  `TokenResolver.isSuspicious()` after resolving each token action.
- **Why it matters:** a token contract fully controls what its `symbol()`
  returns. A malicious token can return a string crafted to visually spoof
  a different, trusted asset code — for example by embedding a right-to-
  left override character to reverse how the rest of the string renders,
  or padding with zero-width characters that a careless string comparison
  would ignore but a human reading it would not expect. SoroClear always
  shows the **sanitised** value (`action.assetCode`), never the raw one, so
  this warning is the signer's indication that what they're looking at was
  cleaned up from something stranger.
- **Known limits:** sanitisation handles the specific spoofing techniques
  listed above (control characters, bidi formatting characters, zero-width
  characters, excess whitespace, excess length). It does not attempt
  confusable-character (homoglyph) detection — a symbol using Cyrillic or
  Greek letters that merely *look* like Latin ones (e.g. a Cyrillic "Ѕ"
  for Latin "S") passes through unflagged, since a determined attacker can
  use real homoglyphs that need no sanitising at all. A 12-character cap
  is a judgement call — SoroClear picked it to match the classic Stellar
  asset code length, not a value defined by SEP-41 itself.
- **Affecting options:** none. Sanitisation always runs, on both the
  default on-chain resolution and the result of a caller-supplied
  `resolveToken`.

## Summary of options that affect warnings

| Option | Affects |
| --- | --- |
| `currentLedger` | `APPROVAL_LONG_EXPIRY` (required for it to run at all) |
| `trustedContracts` | `STATE_EXPIRY_RISK` (exempts listed contracts) |
| `largeTransferThreshold` | `LARGE_TRANSFER` (per-asset threshold override) |
| `resolveToken` | `UNKNOWN_TOKEN` (can prevent it by resolving metadata a default on-chain query would miss); also passes through `SUSPICIOUS_TOKEN_SYMBOL` sanitisation like the default resolver |

## Coverage check

All 12 members of the `WarningCode` union are documented above, and every
one is emitted from at least one place in the source
(`warnings.ts`, `classifier.ts`, `walker.ts`, or `tokens.ts`/`preview.ts`)
— none is declared but never emitted, and none is emitted but missing
from the union.
