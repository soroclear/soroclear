# @soroclear/cli

A command-line tool for previewing prepared-but-unsigned Soroban
transactions: decode the authorisation tree and see token transfers,
approvals, contract calls and risk warnings before signing.

Zero runtime dependencies beyond `@soroclear/core`.

## Use from a clone

**Not published to npm.** Use it from a clone of the repository:

```sh
git clone https://github.com/soroclear/soroclear.git
cd soroclear
pnpm install
pnpm --filter @soroclear/cli build
node packages/cli/dist/index.js preview <xdr>
```

To use the CLI as an installed binary outside the repo, pack both this
package and `@soroclear/core` and install both tarballs **in the same
`npm install` command**:

```sh
cd packages/core && pnpm pack && cd ../cli && pnpm pack
cd /path/to/your/project
npm install /path/to/soroclear/packages/core/soroclear-core-0.0.1.tgz \
            /path/to/soroclear/packages/cli/soroclear-cli-0.0.1.tgz
./node_modules/.bin/soroclear --version
```

Installing the CLI tarball by itself fails: its `package.json` depends on
`@soroclear/core` by exact version, and since that version isn't published
to npm either, npm tries to fetch it from the registry and 404s. Installing
both tarballs together in one command avoids this, since npm resolves the
dependency from the tarball you gave it directly rather than the registry.

Requires Node.js >= 20.

## Usage

```
soroclear preview [xdr] [options]
```

### XDR input (pick one)

| Form | Example |
| --- | --- |
| Positional argument | `soroclear preview AAAAAgAAAA...` |
| From a file | `soroclear preview --file tx.xdr` |
| From stdin | `cat tx.xdr \| soroclear preview -` |

### Options

| Flag | Description | Default |
| --- | --- | --- |
| `--rpc <url>` | Soroban RPC endpoint | `https://soroban-testnet.stellar.org` |
| `--network <name>` | `testnet`, `mainnet`, `futurenet`, or a raw passphrase | `testnet` |
| `--json` | Print the full result as JSON | off |
| `--raw` | Include the raw simulation response in `--json` output | off |
| `--trusted <contractId>` | Mark a contract as trusted (repeatable) | none |
| `--current-ledger <n>` | Current ledger sequence; enables the `APPROVAL_LONG_EXPIRY` warning | unset |
| `--fail-on <severity>` | Minimum severity for exit code `1` (`info`, `warn`, `critical`) | `critical` |
| `--no-color` | Disable ANSI colors | off |
| `-h, --help` | Show help | |
| `-v, --version` | Show the version number | |

ANSI colors are also disabled automatically when stdout is not a TTY or
when the `NO_COLOR` environment variable is set.

### Examples

```sh
# Preview a transaction on testnet
soroclear preview AAAAAgAAAA...

# Preview on mainnet, as JSON, with the raw simulation response included
soroclear preview --network mainnet --json --raw AAAAAgAAAA...

# Pipe XDR in from a file
cat tx.xdr | soroclear preview -

# Exit 1 for warn or critical warnings, while still showing info messages
soroclear preview --fail-on warn AAAAAgAAAA...
```

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Preview succeeded, no warnings at or above the threshold |
| `1` | Preview succeeded, at least one warning at or above the threshold (default: `critical`) |
| `2` | Preview failed (simulation error), or bad usage |

Results print to stdout; errors print to stderr.

## Documentation

See the [repository docs](https://github.com/soroclear/soroclear/blob/main/docs/DESIGN.md)
for the full type reference and this library's honest limits.
