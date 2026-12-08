# Contributing to SoroClear

Thank you for your interest in contributing. SoroClear is not published to
npm — every contributor, like every user, works from a clone of this repo.

## Setup

```sh
git clone https://github.com/soroclear/soroclear.git
cd soroclear
pnpm install
```

## Required order: build before typecheck and test

Always build before running typecheck, lint, or test:

```sh
pnpm -r build
pnpm -r typecheck
pnpm -r lint
pnpm -r test
```

This order matters, not just as a convention. Some tests (notably the CLI's
`integration.test.ts`, which runs the real built `dist/index.js` as a
subprocess) import or exec the package's `dist/` output directly, not its
TypeScript source. If you skip the build, or build only the package you're
editing, those tests fail or silently run against stale output. When in
doubt, run `pnpm -r build` again before testing — it's quick and
incremental.

To work on a single package instead of the whole repo:

```sh
pnpm --filter @soroclear/core build
pnpm --filter @soroclear/core typecheck
pnpm --filter @soroclear/core test
```

(Still build the package's own dependencies first if you've changed them —
e.g. rebuild `@soroclear/core` before testing `@soroclear/react`, which
depends on it.)

## Unit tests vs. integration tests

Unit tests (the default `pnpm test`) never touch the network. They use
hand-built XDR, mocked RPC responses, or fake I/O, and are what CI runs on
every pull request.

Integration tests (`integration.test.ts` in `@soroclear/core` and
`@soroclear/cli`) run against contracts actually deployed on Stellar
testnet. They are skipped unless `SOROCLEAR_INTEGRATION=1` is set, both
locally and in CI, because they require network access and
already-deployed contracts.

To run them locally:

```sh
# Build and deploy the test contracts (requires the Rust toolchain and
# stellar-cli — see contracts/build.sh and contracts/deploy-testnet.sh for
# what each installs/expects)
bash contracts/build.sh
bash contracts/deploy-testnet.sh

# Build the packages, then run the integration tests
pnpm -r build
SOROCLEAR_INTEGRATION=1 pnpm --filter @soroclear/core test
SOROCLEAR_INTEGRATION=1 pnpm --filter @soroclear/cli test
```

`deploy-testnet.sh` needs a funded testnet account's secret key (see the
script itself for the expected environment variable) and writes the
resulting contract IDs to `contracts/.testnet-contracts.json`, which the
integration tests and the demo app both read.

In CI, the integration-test job is separate from the main build-and-test
job, only runs when the `SOROCLEAR_INTEGRATION` repository variable is set
to `1`, and is allowed to fail without blocking a PR
(`continue-on-error: true`) — testnet availability and funding are outside
this repo's control.

## Commit message style

Commits in this repo follow a loose conventional-commits style:
`type(scope): short description`, for example:

- `fix(react): handle missing clipboard API`
- `docs: add API reference`
- `test(core): keep WARNINGS.md in sync with WarningCode`
- `ci: check relative doc links`

Common types: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `ci`. The
scope (in parentheses) is usually a package name (`core`, `cli`, `react`,
`demo`) or omitted for repo-wide changes.

## Pull request checklist

- One PR per concern.
- `pnpm -r build && pnpm -r typecheck && pnpm -r lint && pnpm -r test` all
  pass locally.
- Tests added or updated for any behaviour change.
- If you added or changed a `WarningCode`: updated
  [docs/WARNINGS.md](docs/WARNINGS.md) (a vitest test in `@soroclear/core`
  enforces this) and the Warnings table in [README.md](README.md).
- If you changed `PreviewOptions`, `PreviewResult`, or the `Action` union:
  updated [docs/API.md](docs/API.md) and, if the change affects the design
  rationale, [docs/DESIGN.md](docs/DESIGN.md).
- If the change is security-relevant: reviewed
  [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).
- Commit messages follow the style above.

See [.github/pull_request_template.md](.github/pull_request_template.md)
for the template that's filled in automatically when you open a PR.

## What's automated, honestly

CI (`.github/workflows/ci.yml`) runs build, lint, typecheck, and unit tests
on every PR, across Node 20 and 22. It does **not** run integration tests
by default (see above), and does not run `scripts/check-links.mjs`'s doc-
link check as a required, blocking step beyond what that script itself
reports — check its output if you've added or moved a doc or image.
Nothing in CI deploys anything, publishes anything, or touches mainnet.
Review is manual: there is no automated code-review bot in this repo.

## Reporting bugs

Use the [bug report template](.github/ISSUE_TEMPLATE/bug_report.md).

## Requesting features

Use the [feature request template](.github/ISSUE_TEMPLATE/feature_request.md).

## Code style

- TypeScript strict mode, `verbatimModuleSyntax: true`.
- No `any` without a comment explaining why; no casts used just to silence
  the compiler.
- Prefer explicit types on public APIs.

## Security

If you find a security vulnerability, **do not open a public issue.** See
[SECURITY.md](SECURITY.md) for responsible disclosure instructions.

## Code of conduct

By participating in this project you agree to abide by its
[Code of Conduct](CODE_OF_CONDUCT.md).
