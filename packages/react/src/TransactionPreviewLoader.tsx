import type { PreviewOptions } from "@soroclear/core";
import { useTransactionPreview } from "./useTransactionPreview.js";
import { TransactionPreview } from "./TransactionPreview.js";

export interface TransactionPreviewLoaderProps {
  tx: string | undefined;
  rpcUrl: string;
  options?: PreviewOptions;
}

export function TransactionPreviewLoader({ tx, rpcUrl, options }: TransactionPreviewLoaderProps) {
  const { status, result, error } = useTransactionPreview(tx, rpcUrl, options);

  switch (status) {
    case "idle":
      return null;
    case "loading":
      return (
        <p className="soroclear-loading" role="status">
          Loading preview&hellip;
        </p>
      );
    case "error":
      return (
        <p className="soroclear-error" role="alert">
          {error?.message ?? "Failed to load preview"}
        </p>
      );
    case "success":
      return result ? <TransactionPreview result={result} /> : null;
  }
}
