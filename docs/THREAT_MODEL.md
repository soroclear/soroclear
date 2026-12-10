# SoroClear — Threat Model

> **Version:** 0.1.0 (Phase 0)
> **Date:** 2026-12-07

---

## 1. What can a malicious contract do that SoroClear will NOT detect?

### 1.1 State-dependent branching

A contract can inspect ledger state (block number, timestamp, caller,
balances) and behave differently at simulation time vs. execution time. For
example:

- **Time-bomb:** `if ledger.timestamp > X { drain_all() } else { do_normal() }`.
  At simulation time the bomb hasn't triggered, so SoroClear shows a benign
  preview. At execution time it fires.

- **Balance-gated logic:** The contract checks if a certain balance has crossed
  a threshold before activating a hidden transfer. The simulation runs against
  current state, which may be below the threshold.

SoroClear cannot detect these because it does not analyse WASM bytecode or
source — it only reads the simulation's auth tree output.

### 1.2 Re-entrancy and callback manipulation

A contract can call back into the caller or into another contract in ways that
produce additional side-effects not reflected in the top-level auth tree. While
Soroban's auth model requires explicit authorisation entries for each address,
the *contract's own* actions (using its own address) do not need separate auth
entries — they just execute. A malicious contract can:

- Move **its own** funds in ways the auth tree doesn't surface.
- Manipulate shared state (liquidity pool reserves, oracle prices) as a
  side-effect of an otherwise-innocent-looking call.

### 1.3 SEP-41 impersonation

Any contract can export functions named `transfer`, `approve`, etc. with
matching argument types. SoroClear classifies by name, so it will show:

> "Transfer 100.00 USDC → GA…"

…even if the contract is not a token and the call does something completely
different. We mitigate this with an `UNKNOWN_TOKEN` warning when we can't
resolve token metadata, but a sophisticated attacker can also implement
`symbol()` and `decimals()` to return convincing lies.

### 1.4 Decimal manipulation

A malicious token contract can return `decimals() = 0` so that a raw amount of
`1000000000000` displays as "1000000000000" (looks like a lot) or
`decimals() = 18` so it displays as "0.000001" (looks like nothing). The user
has no way to verify decimals without checking the contract source.

### 1.5 Hidden value transfer via non-auth side-effects

Soroban contracts can modify arbitrary ledger entries (within their data
footprint) without those changes appearing in the auth tree. For example, a
contract can update a mapping that records "User X owes Y to address Z" — this
is a pure storage write, not an auth-requiring operation, and SoroClear will
not see it.

---

## 2. What can a compromised frontend do after the preview is shown?

A compromised frontend (e.g. a dApp with injected malicious JavaScript) can:

### 2.1 Swap the transaction after preview

The frontend calls `previewTransaction(txA)`, shows the user SoroClear's safe
preview of txA, then submits `txB` to the wallet for signing. SoroClear has no
way to enforce that the previewed transaction is the one actually signed —
**that is the wallet's responsibility.**

**Mitigation:** Wallets should call `previewTransaction` themselves on the exact
XDR they present for signing, not trust the dApp's preview. SoroClear's React
component (Phase 2+) will be designed for wallet integration, not dApp
integration, for this reason.

### 2.2 Modify the preview display

If the frontend renders SoroClear's output, it can alter the DOM to hide
warnings or change displayed amounts. The user sees the tampered preview, not
SoroClear's actual output.

**Mitigation:** This is why wallet-side rendering matters. A wallet extension
(like Freighter) that runs SoroClear in its own isolated context is not
vulnerable to dApp DOM manipulation.

### 2.3 Suppress warnings

The frontend can filter out `Warning[]` entries before displaying them, hiding
critical alerts from the user.

**Mitigation:** Same as above — wallet-side integration. Additionally, the
`PreviewResult.ok` field being `false` or warnings with `severity: "critical"`
should trigger hard-stops in wallet UIs, not soft dismissals.

---

## 3. What happens if ledger state changes between simulation and signing?

This is the **TOCTOU (Time-of-Check-to-Time-of-Use) gap** — SoroClear's most
fundamental limitation.

### What can change:

| State change                     | Effect on preview accuracy            |
| -------------------------------- | ------------------------------------- |
| Token balance decreases          | Transfer may fail (insufficient funds)|
| Approval is consumed             | Double-approve risk                   |
| Contract is upgraded             | Entirely different behaviour          |
| Oracle price moves               | DeFi call outcomes change             |
| Ledger entry TTL expires         | Entry may be archived                 |
| New auth requirements added      | TX may need additional signatures     |

### Severity:

- **Short gap (< 5 seconds):** Low risk for most operations. Typical in
  wallet-signing flows.
- **Medium gap (minutes):** Moderate risk. Pool reserves, oracle prices can move
  meaningfully.
- **Long gap (hours+):** High risk. Contract upgrades, governance actions, large
  balance changes all become plausible.

### Mitigation:

SoroClear can emit a `STATE_EXPIRY_RISK` warning when it detects that ledger
entries in the transaction's footprint have low TTLs. However, it **cannot**
detect all forms of state change — it would need to re-simulate at signing time,
which is the wallet's job.

**Recommendation:** Wallets should re-simulate immediately before presenting the
signing prompt, not cache old simulation results.

---

## 4. What if the RPC endpoint itself is malicious?

A malicious or compromised RPC node can:

### 4.1 Return a falsified simulation

The RPC controls the `simulateTransaction` response. It can:

- **Omit auth entries:** Make a dangerous transaction look like it requires no
  authorisation.
- **Add fake auth entries:** Show phantom transfers that don't exist, to confuse
  or scare the user into rejecting a legitimate transaction (griefing).
- **Alter amounts:** Return a simulation where the transfer is 1 USDC instead of
  1,000,000 USDC.
- **Return stale state:** Simulate against an old ledger to hide recent contract
  upgrades or balance changes.

### 4.2 SoroClear trusts the RPC

SoroClear **must** trust the RPC to return an honest simulation. It has no way
to verify correctness — it doesn't run a Soroban VM locally.

### Mitigation:

- Users should use trusted RPC providers or run their own nodes.
- Wallets can cross-check by simulating against multiple independent RPCs.
- The RPC endpoint (`rpcUrl`, a required parameter of `previewTransaction`,
  not a `PreviewOptions` field) is always explicit, never auto-detected, so
  the caller always knows which node they're hitting.
- Future: Merkle proofs of simulation results could allow trustless verification,
  but this is not on the Stellar roadmap today.

---

## 5. Trust assumptions

SoroClear's preview is accurate **if and only if** all of the following hold:

| # | Assumption                                       | If violated…                                |
|---|--------------------------------------------------|---------------------------------------------|
| 1 | The RPC endpoint returns honest simulations      | Preview may be completely wrong              |
| 2 | Ledger state does not change before signing      | Preview may not reflect execution outcome    |
| 3 | The wallet signs the same TX that was previewed  | Preview is irrelevant to what gets signed    |
| 4 | Token contracts honestly report decimals/symbol  | Amounts and asset names may be misleading    |
| 5 | The user reads and understands the preview       | Social engineering still works               |
| 6 | The frontend does not tamper with the display    | User sees a falsified preview                |
| 7 | Contract behaviour is deterministic w.r.t. state | Simulation matches execution                 |

### Trust boundary diagram

```
  TRUSTED                              UNTRUSTED
  ─────────────────────────────────    ──────────────────────────────
  │ SoroClear core library        │    │ RPC endpoint               │
  │ Wallet extension (renderer)   │    │ dApp frontend              │
  │ User's signing key            │    │ Smart contracts            │
  │                               │    │ Token metadata (on-chain)  │
  │                               │    │ Network state (mutable)    │
  ─────────────────────────────────    ──────────────────────────────
```

SoroClear sits at the boundary: it is trusted code that consumes untrusted data
(from the RPC and from contracts) and produces a best-effort interpretation. It
is **not** a security guarantee — it is a **readability layer** that makes
informed consent possible.

---

## 6. Out-of-scope threats

The following are real risks but are outside SoroClear's responsibility:

- **Key compromise:** If the user's private key is stolen, no preview helps.
- **Wallet vulnerabilities:** Bugs in Freighter, xBull, etc. are not our problem.
- **Social engineering:** A user who ignores "⚠ CRITICAL" warnings cannot be
  saved by software.
- **Network-level attacks:** DNS hijacking, BGP hijacking to redirect RPC
  traffic are infrastructure problems.
- **Regulatory compliance:** SoroClear does not evaluate whether a transaction
  violates any laws.

## Stellar Asset Contract (SAC) Identity Verification

Custom SEP-41 contracts can return arbitrary strings from `symbol()` to impersonate well-known assets. While `SUSPICIOUS_TOKEN_SYMBOL` defends against visual spoofing via control, bidi, zero-width, and over-long characters, a custom contract can still return a clean ASCII `"USDC"`.

To give signers a stronger identity signal, `TokenResolver` inspects each token's persistent contract-instance ledger entry via `getLedgerEntries`. When the ledger entry's executable type is `ContractExecutableStellarAsset`, SoroClear extracts the protocol-canonical classic asset code and issuer account (`G...`) from `AssetInfo` storage rather than trusting a contract `symbol()` call, sets `isStellarAssetContract: true` and `issuer`, and surfaces the issuer in both the CLI (`CODE:ISSUER`) and `@soroclear/react` (`(issuer G…)`). Evaluating whether a given issuer is trustworthy remains the responsibility of the wallet or signer; SoroClear reports the canonical issuer without maintaining a hardcoded allowlist.
