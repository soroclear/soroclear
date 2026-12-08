import { useCallback, useEffect, useRef, useState } from "react";
import type { PreviewOptions, PreviewResult } from "@soroclear/core";
import { previewTransaction } from "@soroclear/core";

export type PreviewStatus = "idle" | "loading" | "success" | "error";

export interface UseTransactionPreviewResult {
  status: PreviewStatus;
  result: PreviewResult | undefined;
  error: Error | undefined;
  refresh: () => void;
}

interface SerialisableOptions {
  networkPassphrase?: string;
  largeTransferThreshold?: Record<string, string>;
  currentLedger?: number;
  trustedContracts?: string[];
}

// resolveToken (a function) and signal (internally managed) are excluded so
// that a fresh options object literal with the same values, as is typical
// on every render, does not look like a change.
function serialisablePart(options: PreviewOptions | undefined): SerialisableOptions {
  if (!options) return {};
  const { networkPassphrase, largeTransferThreshold, currentLedger, trustedContracts } = options;
  return { networkPassphrase, largeTransferThreshold, currentLedger, trustedContracts };
}

interface State {
  status: PreviewStatus;
  result: PreviewResult | undefined;
  error: Error | undefined;
}

const IDLE_STATE: State = { status: "idle", result: undefined, error: undefined };

export function useTransactionPreview(
  tx: string | undefined,
  rpcUrl: string,
  options?: PreviewOptions,
): UseTransactionPreviewResult {
  const [state, setState] = useState<State>(IDLE_STATE);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const resolveTokenRef = useRef(options?.resolveToken);
  resolveTokenRef.current = options?.resolveToken;

  const optionsKey = JSON.stringify(serialisablePart(options));

  useEffect(() => {
    if (tx === undefined) {
      setState(IDLE_STATE);
      return;
    }

    let active = true;
    const controller = new AbortController();
    setState({ status: "loading", result: undefined, error: undefined });

    const callOptions: PreviewOptions = {
      ...(JSON.parse(optionsKey) as SerialisableOptions),
      resolveToken: resolveTokenRef.current,
      signal: controller.signal,
    };

    previewTransaction(tx, rpcUrl, callOptions)
      .then((result) => {
        if (!active) return;
        setState({ status: "success", result, error: undefined });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setState({
          status: "error",
          result: undefined,
          error: error instanceof Error ? error : new Error(String(error)),
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [tx, rpcUrl, optionsKey, refreshNonce]);

  const refresh = useCallback(() => {
    setRefreshNonce((n) => n + 1);
  }, []);

  return { ...state, refresh };
}
