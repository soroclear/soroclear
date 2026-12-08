# @soroclear/react

React hook and components for rendering [SoroClear](https://github.com/soroclear/soroclear)
transaction previews: show a human-readable breakdown of a prepared-but-unsigned
Soroban transaction before the user signs it.

## Use from a clone

**Not published to npm.** Use it from a clone of the repository:

```sh
git clone https://github.com/soroclear/soroclear.git
cd soroclear
pnpm install
pnpm --filter @soroclear/react build
```

Then depend on it from another package in the same pnpm workspace with
`"@soroclear/react": "workspace:*"`, or pack it for an external project and
install it **together with the `@soroclear/core` tarball in the same
`npm install` command** (installing the React tarball alone fails: it
depends on `@soroclear/core` by exact version, which isn't published to npm
either, so npm tries the registry and 404s):

```sh
cd packages/core && pnpm pack && cd ../react && pnpm pack
cd /path/to/your/project
npm install /path/to/soroclear/packages/core/soroclear-core-0.0.1.tgz \
            /path/to/soroclear/packages/react/soroclear-react-0.0.1.tgz \
            react@">=18" react-dom@">=18"
```

Requires React >= 18.

## `useTransactionPreview`

Fetches and keeps up to date a preview for a transaction's XDR. Pass
`undefined` as `tx` to stay idle (e.g. before the user has pasted anything).

```tsx
import { useTransactionPreview } from "@soroclear/react";

function MyComponent({ xdr }: { xdr: string | undefined }) {
  const { status, result, error, refresh } = useTransactionPreview(
    xdr,
    "https://soroban-testnet.stellar.org",
  );

  if (status === "idle") return null;
  if (status === "loading") return <p>Loading…</p>;
  if (status === "error") return <p>Failed: {error?.message}</p>;

  // status === "success" — result.ok may still be false (simulation failed);
  // check result.warnings for a SIMULATION_FAILED entry in that case.
  return <button onClick={refresh}>{result?.summary}</button>;
}
```

The hook cancels any in-flight request (via `AbortController`) when `tx`,
`rpcUrl` or `options` change, and on unmount. A new `options` object literal
with the same values on every render will not trigger a refetch — only
`resolveToken` is exempt from the comparison and read fresh from a ref, so it
may safely be a new function on every render too.

## `<TransactionPreview>`

Renders an already-fetched `PreviewResult`: the summary, the nested action
tree, and risk warnings (sorted critical first).

```tsx
import { TransactionPreview } from "@soroclear/react";

<TransactionPreview result={previewResult} />;
```

Unstyled by default. Every element carries a `soroclear-`-prefixed class name
so you can style it yourself, or import the bundled stylesheet (see below).
Addresses are shown shortened (`GABC…WXYZ`) with the full value in a `title`
attribute and a keyboard-accessible copy button. Unlimited approvals are
marked with the `soroclear-unlimited` class. Unknown actions show their
reason plus an expandable `<details>` with the raw XDR.

## `<TransactionPreviewLoader>`

Combines the hook and the component: fetches the preview and renders the
loading / error / result states for you.

```tsx
import { TransactionPreviewLoader } from "@soroclear/react";

<TransactionPreviewLoader tx={xdr} rpcUrl="https://soroban-testnet.stellar.org" />;
```

## Theming

```ts
import "@soroclear/react/styles.css";
```

The stylesheet themes every `soroclear-` class via CSS variables scoped
under `.soroclear-preview` (e.g. `--soroclear-color-bg`,
`--soroclear-color-accent`, `--soroclear-color-critical-fg`) and switches
automatically between a light and dark palette based on
`prefers-color-scheme`. Override the variables on `.soroclear-preview` in
your own CSS to theme it; importing it is entirely optional.
