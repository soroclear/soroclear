# Contributing to SoroClear

Thank you for your interest in contributing to SoroClear! This document covers
the basics of how to contribute.

## Getting started

1. Fork the repo and clone it locally.
2. Install dependencies: `pnpm install`
3. Run the checks: `pnpm test && pnpm lint && pnpm typecheck`

## Development

This is a pnpm monorepo. The main library is in `packages/core`.

```bash
# Run all checks
pnpm test
pnpm lint
pnpm typecheck

# Run checks for a specific package
pnpm --filter @soroclear/core test
pnpm --filter @soroclear/core lint
```

## Pull requests

- One PR per concern.
- Write tests for new functionality.
- Run `pnpm lint && pnpm typecheck && pnpm test` before submitting.
- Keep commits focused and messages descriptive.
- Update the design doc if you're changing types or behaviour.

## Code style

- TypeScript strict mode.
- No `any` without a comment explaining why.
- Prefer explicit types on public APIs.

## Reporting bugs

Use the [bug report template](.github/ISSUE_TEMPLATE/bug_report.md).

## Requesting features

Use the [feature request template](.github/ISSUE_TEMPLATE/feature_request.md).

## Security

If you find a security vulnerability, **do not open a public issue.** See
[SECURITY.md](SECURITY.md) for responsible disclosure instructions.
