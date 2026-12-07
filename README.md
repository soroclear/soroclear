# SoroClear

[![CI](https://github.com/soroclear/soroclear/actions/workflows/ci.yml/badge.svg)](https://github.com/soroclear/soroclear/actions/workflows/ci.yml)

**Human-readable Soroban transaction previews — see token transfers, approvals
and risk warnings before you sign.**

---

## The problem

Soroban transactions are opaque blobs of XDR. When a dApp asks you to sign one,
you're approving *something* — but you can't tell what. Maybe it's a 10 USDC
transfer. Maybe it's an unlimited approval to drain your wallet. You have no way
to know.

## What SoroClear does

One function call:

```ts
import { previewTransaction } from "@soroclear/core";

const preview = await previewTransaction(preparedTx, rpcUrl);
// preview.summary  → "Transfer 100.00 USDC → GA…B4"
// preview.actions  → [{ type: "token_transfer", from, to, amountHuman, ... }]
// preview.warnings → [{ code: "LARGE_TRANSFER", severity: "warn", ... }]
```

SoroClear takes a prepared-but-unsigned transaction, simulates it on the RPC,
decodes the full authorisation tree, and returns:

- **Actions:** Token transfers, approvals, contract calls — decoded and labelled.
- **Warnings:** Unlimited approvals, unknown tokens, deep nesting, burns, large
  transfers, and more.
- **Summary:** A one-line human-readable description.
- **Raw data:** The full simulation response, for power users.

## Install

> ⚠️ Not yet published. Coming in Phase 1.

```bash
pnpm add @soroclear/core
```

## Quickstart

> ⚠️ Implementation coming in Phase 1.

```ts
import { previewTransaction } from "@soroclear/core";

const preview = await previewTransaction(
  "AAAAAgAAAAA...",              // prepared transaction XDR
  "https://soroban-testnet.stellar.org",
);

if (!preview.ok) {
  console.error("Simulation failed:", preview.warnings);
} else {
  console.log(preview.summary);
  for (const action of preview.actions) {
    console.log(action);
  }
}
```

## Honest limits

SoroClear is a **simulation-time preview**, not a security guarantee. It cannot:

1. **Detect state-dependent attacks.** A contract can behave differently at
   execution time than at simulation time.
2. **Verify token identity.** Any contract can claim to be "USDC" via its
   `symbol()` function.
3. **Read contract source.** We decode auth trees, not WASM bytecode.
4. **Prevent TOCTOU attacks.** Ledger state can change between simulation and
   signing.
5. **Catch cross-transaction attacks.** Each transaction is previewed in
   isolation.

See [docs/DESIGN.md](docs/DESIGN.md) and [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) for the full
analysis.

## Packages

| Package            | Description                          | Status       |
| ------------------ | ------------------------------------ | ------------ |
| `@soroclear/core`  | Core library — types and preview fn  | 🔨 Phase 0   |
| `@soroclear/react` | React component for wallet UIs       | 📋 Planned   |
| `@soroclear/cli`   | CLI tool for inspecting transactions | 📋 Planned   |

## Roadmap

- [x] **Phase 0:** Design doc, threat model, type definitions, monorepo scaffold
- [ ] **Phase 1:** Core `previewTransaction` implementation
- [ ] **Phase 2:** React component + Freighter demo
- [ ] **Phase 3:** CLI tool
- [ ] **Phase 4:** Rust test contracts + integration tests
- [ ] **Phase 5:** Publish to npm, documentation site

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
