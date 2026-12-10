# SoroClear — Design Document

> **Version:** 0.1.0 (Phase 0 — scaffolding)
> **Date:** 2026-12-07

---

## 1. Overview

SoroClear is a TypeScript library that takes a **prepared-but-unsigned** Soroban
transaction, simulates it against an RPC endpoint, decodes the full authorisation
tree, and returns a human-readable preview of what the transaction will do — token
transfers, approvals, contract calls, and risk warnings — so the signer can make
an informed decision before authorising.

### Entry point

```ts
function previewTransaction(
  preparedTx: string | Transaction,   // XDR string or stellar-sdk Transaction
  rpcUrl: string,                      // Soroban RPC endpoint
  options?: PreviewOptions,
): Promise<PreviewResult>;
```

---

## 2. Core types

### 2.1 PreviewResult

```ts
interface PreviewResult {
  /** Whether the simulation succeeded. */
  ok: boolean;

  /** Human-readable one-line summary, e.g. "Transfer 100.00 USDC → GA…B4". */
  summary: string;

  /** Decoded actions from the auth tree, in invocation order. */
  actions: Action[];

  /** Risk warnings (may be present even when ok === true). */
  warnings: Warning[];

  /** Raw simulation response for advanced users / debugging. */
  raw: {
    /** The XDR-encoded SorobanTransactionMeta returned by simulateTransaction. */
    simulationResponse: SorobanRpc.Api.SimulateTransactionResponse;
    /** The original transaction envelope, for reference. */
    transactionXdr: string;
  };
}
```

### 2.2 Action (discriminated union)

Every decoded authorisation node becomes one `Action`. The `type` discriminant
determines which fields are present.

```ts
type Action =
  | TokenTransfer
  | TokenApproval
  | ContractCall
  | UnknownAction;

interface TokenTransfer {
  type: "token_transfer";
  /** SEP-41 function that was called: "transfer" | "transfer_from". */
  function: "transfer" | "transfer_from";
  /** The contract address of the token. */
  contractId: string;
  /** Asset code if resolvable (e.g. "USDC"), otherwise null. */
  assetCode: string | null;
  /** Address of the sender / source of funds. */
  from: string;
  /** Address of the recipient. */
  to: string;
  /** Raw i128 amount as a bigint. */
  amountRaw: bigint;
  /** Human-readable amount after applying decimals, e.g. "100.00". */
  amountHuman: string;
  /** Number of decimals used to format amountHuman. */
  decimals: number;
  /** Depth in the invocation tree (0 = top-level). */
  depth: number;
}

interface TokenApproval {
  type: "token_approval";
  /** SEP-41 function: "approve". */
  function: "approve";
  /** The contract address of the token. */
  contractId: string;
  /** Asset code if resolvable, otherwise null. */
  assetCode: string | null;
  /** Address granting the approval. */
  from: string;
  /** Address being approved to spend. */
  spender: string;
  /** Raw i128 allowance as a bigint. */
  amountRaw: bigint;
  /** Human-readable allowance. */
  amountHuman: string;
  /** Number of decimals. */
  decimals: number;
  /** Ledger number at which the approval expires. */
  expirationLedger: number;
  /** Depth in the invocation tree. */
  depth: number;
}

interface ContractCall {
  type: "contract_call";
  /** Contract being invoked. */
  contractId: string;
  /** Function name on the contract. */
  function: string;
  /** Decoded arguments as JSON-safe values (best-effort). */
  args: unknown[];
  /** Sub-actions authorised inside this call. */
  subActions: Action[];
  /** Depth in the invocation tree. */
  depth: number;
}

interface UnknownAction {
  type: "unknown";
  /** Why we could not decode this entry. */
  reason: string;
  /** Raw XDR of the SorobanAuthorizedInvocation, base64-encoded. */
  rawXdr: string;
  /** Depth in the invocation tree. */
  depth: number;
}
```

### 2.3 Warning

```ts
interface Warning {
  /** Machine-readable code for programmatic handling. */
  code: WarningCode;
  /** Human-readable description. */
  message: string;
  /** Severity level. */
  severity: "info" | "warn" | "critical";
  /** If this warning relates to a specific action, its index in actions[]. */
  actionIndex?: number;
}

type WarningCode =
  | "UNLIMITED_APPROVAL"      // approve() with i128::MAX
  | "APPROVAL_LONG_EXPIRY"    // expirationLedger far in the future
  | "UNKNOWN_TOKEN"           // could not resolve asset code / decimals
  | "UNKNOWN_INVOCATION"      // auth entry we could not decode
  | "DEEP_NESTING"            // invocation tree deeper than threshold
  | "MULTIPLE_SIGNERS"        // tx requires auth from >1 address
  | "SIMULATION_FAILED"       // simulateTransaction returned an error
  | "LARGE_TRANSFER"          // transfer above a user-configurable threshold
  | "BURN_DETECTED"           // burn / burn_from call detected
  | "SELF_TRANSFER"           // from === to
  | "STATE_EXPIRY_RISK";      // entry TTL is low; may expire before signing
```

### 2.4 PreviewOptions

```ts
interface PreviewOptions {
  /** Network passphrase (default: auto-detect from RPC). */
  networkPassphrase?: string;
  /** Abort signal for cancellation. */
  signal?: AbortSignal;
  /**
   * Optional token metadata resolver. When provided, SoroClear calls this
   * instead of making on-chain queries for asset code and decimals.
   */
  resolveToken?: (contractId: string) => Promise<TokenMeta | null>;
  /** Threshold (in human-readable units) above which LARGE_TRANSFER fires, per asset code. */
  largeTransferThreshold?: Record<string, string>;
  /**
   * Current ledger sequence number. When provided, enables the
   * APPROVAL_LONG_EXPIRY check (expirationLedger > currentLedger + 1_000_000).
   */
  currentLedger?: number;
  /**
   * Contract addresses exempt from STATE_EXPIRY_RISK warnings.
   * Actions at depth >= 3 touching contracts not in this list emit a warning.
   */
  trustedContracts?: string[];
}

interface TokenMeta {
  assetCode: string;
  decimals: number;
  /** True if this contract is a built-in Stellar Asset Contract (SAC). */
  isStellarAssetContract?: boolean;
  /** Classic Stellar issuer account (G...) when this is a non-native SAC. */
  issuer?: string;
}
```

---

## 3. Auth-tree walking

### 3.1 Background

A prepared Soroban transaction carries a `SorobanTransactionData` extension and
zero or more `SorobanAuthorizationEntry` values in
`Operation.body.invokeHostFunction.auth[]`. Each entry records one address's
authorisation for one invocation tree.

After calling `simulateTransaction`, the RPC fills these entries with the
authorisations the transaction actually requires. SoroClear reads **the simulated
auth entries**, not the ones the caller assembled.

### 3.2 Structure of a SorobanAuthorizationEntry

```
SorobanAuthorizationEntry
├── credentials: SorobanCredentials          // who is authorising
│   ├── SorobanCredentialsType.sourceAccount // implicit: source account signs
│   └── SorobanCredentialsType.address       // explicit: AddressCredentials
│       ├── address: ScAddress
│       ├── nonce: i64
│       ├── signatureExpirationLedger: u32
│       └── signature: ScVal                 // empty until signed
└── rootInvocation: SorobanAuthorizedInvocation
    ├── function: SorobanAuthorizedFunction
    │   ├── contractFn(contractAddress, functionName, args: ScVal[])
    │   └── createContractHostFn(...)
    └── subInvocations: SorobanAuthorizedInvocation[]   // recursive
```

### 3.3 Walk algorithm

```
walkEntry(entry):
  credential = decodeCredential(entry.credentials)
  actions = walkInvocation(entry.rootInvocation, depth=0)
  return { credential, actions }

walkInvocation(invocation, depth):
  fn = invocation.function
  if fn is contractFn:
    action = classifyCall(fn.contractAddress, fn.functionName, fn.args, depth)
    for sub in invocation.subInvocations:
      child = walkInvocation(sub, depth + 1)
      if action is ContractCall:
        action.subActions.push(child)
      else:
        // SEP-41 calls shouldn't have sub-invocations, but if they do,
        // promote the child to a top-level action and emit a warning
    return action
  else if fn is createContractHostFn:
    return ContractCall with function="__create_contract"
  else:
    return UnknownAction
```

### 3.4 Call classification (`classifyCall`)

| Contract function   | Action type      | Notes                                      |
| ------------------- | ---------------- | ------------------------------------------ |
| `transfer`          | TokenTransfer    | args: from, to, amount                     |
| `transfer_from`     | TokenTransfer    | args: spender, from, to, amount            |
| `approve`           | TokenApproval    | args: from, spender, amount, expiration    |
| `burn`              | ContractCall     | + `BURN_DETECTED` warning                  |
| `burn_from`         | ContractCall     | + `BURN_DETECTED` warning                  |
| anything else       | ContractCall     | generic contract call                      |

**SEP-41 detection is name-based.** We match the function name and check that the
argument count and types are consistent with the SEP-41 ABI. If a non-token
contract happens to export a function named `transfer` with matching arity, it
will be classified as a TokenTransfer — this is a known false-positive risk
documented in the threat model.

### 3.5 Amount decoding

SEP-41 token amounts are `i128` values. To produce a human-readable string:

1. Call the token contract's `decimals()` function (or use the `resolveToken`
   option) to get the number of decimal places.
2. Divide the raw i128 by 10^decimals using bigint arithmetic and string
   formatting (no floating-point).
3. If `decimals()` fails, return `amountRaw.toString()` as `amountHuman`, set
   `decimals: 0`, and emit an `UNKNOWN_TOKEN` warning.

### 3.6 Credential types

| Credential type   | Meaning                                   | Handling                                   |
| ----------------- | ----------------------------------------- | ------------------------------------------ |
| `sourceAccount`   | TX source account implicitly authorises   | Noted as signer; no extra signature needed |
| `address`         | An explicit address (G… or C…) authorises | Extract address; check for multi-signer    |

**CAP-71 (Soroban address credentials):** The `address` variant uses an
`AddressCredentials` struct containing the authorising `ScAddress`, a nonce, and
a `signatureExpirationLedger`. The `signature` field is an `ScVal` that is empty
in the simulation response — it gets filled when the user actually signs.
SoroClear only inspects the address and expiration, never the signature.

If the auth tree contains entries for more than one distinct address, SoroClear
emits a `MULTIPLE_SIGNERS` warning — the user should know the transaction
requires authorisation from parties other than themselves.

---

## 4. Data flow

```
                                   ┌───────────────┐
  preparedTx (XDR) ───────────────►│               │
                                   │  SoroClear    │
  rpcUrl ──────────────────────────►│  core         │
                                   │               │
         simulateTransaction ◄─────┤               │
         (Soroban RPC)       ──────►               │
                                   │  1. parse auth │
                                   │  2. walk tree  │
                                   │  3. classify   │
                                   │  4. resolve $  │
                                   │  5. warnings   │
                                   │               │
                                   └───────┬───────┘
                                           │
                                    PreviewResult
                                    {ok, summary, actions, warnings, raw}
```

---

## 5. Honest limits

SoroClear is a **simulation-time preview**. It has fundamental limits:

1. **TOCTOU gap.** Ledger state can change between simulation and actual
   submission. The preview shows what *would* happen at simulation time, not
   what *will* happen at signing time.

2. **Name-based SEP-41 detection.** A malicious contract can name its function
   `transfer` and accept the same argument types as SEP-41 without being a
   token. SoroClear will misclassify it.

3. **No semantic analysis.** SoroClear does not read contract source or WASM. It
   cannot detect re-entrancy, hidden state changes, or logic bombs inside a
   contract call.

4. **Decimal trust.** The `decimals()` value comes from the token contract
   itself. A malicious token can lie about its decimals to make a large transfer
   look small.

5. **Sub-invocation completeness.** The simulation's auth tree reflects what the
   RPC node's simulation produces. If the RPC is compromised or buggy, the tree
   may be incomplete.

6. **No cross-transaction analysis.** SoroClear previews one transaction at a
   time. A multi-tx attack that looks benign per-transaction cannot be caught.

7. **Asset code resolution.** We query `symbol()` on-chain or via the user's
   resolver. A malicious token can return any symbol (e.g. "USDC") to confuse
   the user. SoroClear does not verify that a token is *the* canonical USDC.

8. **Implicit contract auth is invisible.** The auth tree only shows
   invocations that require authorisation from an address (a signer, via
   `require_auth`). Value moved by a contract spending its own balance — for
   example, a swap contract sending the counter-asset back to the user out of
   its own holdings — authorises itself implicitly and never appears in the
   tree. SoroClear therefore shows what the signer authorises, not every
   balance change the transaction causes. A future improvement is
   cross-checking the simulation's events (e.g. SEP-41 transfer events) against
   the decoded auth tree to surface balance changes the signer didn't directly
   authorise.

## Stellar Asset Contract (SAC) Detection

Before simulating `symbol()` and `decimals()` on a token contract, `TokenResolver` queries the contract's persistent `scvLedgerKeyContractInstance` ledger entry via `getLedgerEntries`. If the instance's `executable` is `ContractExecutableStellarAsset`, the contract is a built-in Stellar Asset Contract wrapping a classic Stellar asset. `TokenResolver` reads the canonical `AssetInfo` (`Native` → `XLM`, or `AlphaNum4`/`AlphaNum12` → `asset_code` + Ed25519 `issuer`) and `METADATA.decimal` directly from the ledger entry and returns `isStellarAssetContract: true` (plus `issuer` for non-native assets).

Because ledger-verified SAC metadata is enforced by the Stellar protocol rather than returned by untrusted contract code, confirmed SACs bypass `sanitizeAssetSymbol()` and do not emit `SUSPICIOUS_TOKEN_SYMBOL`. Custom Wasm token contracts (`ContractExecutableWasm`) fall back to `symbol()`/`decimals()` simulation with `isStellarAssetContract: false` and continue to undergo full symbol sanitisation.
