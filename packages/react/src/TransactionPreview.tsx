import { useCallback, useEffect, useRef, useState } from "react";
import type { Action, PreviewResult, Warning } from "@soroclear/core";

export interface TransactionPreviewProps {
  result: PreviewResult;
}

const SEVERITY_ORDER: Record<Warning["severity"], number> = {
  critical: 0,
  warn: 1,
  info: 2,
};

function sortWarnings(warnings: Warning[]): Warning[] {
  return [...warnings].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
  );
}

function shortenAddress(address: string): string {
  if (address.length <= 11) return address;
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

function AddressDisplay({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // navigator.clipboard is undefined in insecure contexts (plain HTTP,
  // outside localhost) and in older browsers, so hide the button instead
  // of throwing when it is clicked.
  const hasClipboard = typeof navigator !== "undefined" && !!navigator.clipboard;

  useEffect(() => {
    return () => {
      if (timeoutRef.current !== undefined) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const handleCopy = useCallback(() => {
    void navigator.clipboard.writeText(address).then(() => {
      setCopied(true);
      timeoutRef.current = setTimeout(() => setCopied(false), 1500);
    });
  }, [address]);

  return (
    <span className="soroclear-address" title={address}>
      <span className="soroclear-address-text">{shortenAddress(address)}</span>
      {hasClipboard && (
        <button
          type="button"
          className="soroclear-copy-button"
          onClick={handleCopy}
          aria-label={`Copy address ${address}`}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      )}
    </span>
  );
}

function ActionNode({ action }: { action: Action }) {
  switch (action.type) {
    case "token_transfer": {
      const asset = action.assetCode ?? action.contractId;
      return (
        <li className="soroclear-action soroclear-action-transfer">
          Transfer {action.amountHuman} {asset}
          {action.issuer && (
            <span className="soroclear-issuer">
              {" "}
              (issuer <AddressDisplay address={action.issuer} />)
            </span>
          )}{" "}
          from <AddressDisplay address={action.from} /> to{" "}
          <AddressDisplay address={action.to} />
        </li>
      );
    }
    case "token_approval": {
      const asset = action.assetCode ?? action.contractId;
      const unlimited = action.amountHuman === "unlimited";
      return (
        <li
          className={
            unlimited
              ? "soroclear-action soroclear-action-approval soroclear-unlimited"
              : "soroclear-action soroclear-action-approval"
          }
        >
          Approve {action.amountHuman} {asset}
          {action.issuer && (
            <span className="soroclear-issuer">
              {" "}
              (issuer <AddressDisplay address={action.issuer} />)
            </span>
          )}{" "}
          for <AddressDisplay address={action.spender} />
        </li>
      );
    }
    case "contract_call":
      return (
        <li className="soroclear-action soroclear-action-call">
          Call {action.function}() on <AddressDisplay address={action.contractId} />
          {action.subActions.length > 0 && (
            <ol className="soroclear-action-list soroclear-action-list-nested">
              {action.subActions.map((sub, i) => (
                <ActionNode key={i} action={sub} />
              ))}
            </ol>
          )}
        </li>
      );
    case "unknown":
      return (
        <li className="soroclear-action soroclear-action-unknown">
          Unknown action: {action.reason}
          <details className="soroclear-raw-xdr">
            <summary>Show raw XDR</summary>
            <pre>{action.rawXdr}</pre>
          </details>
        </li>
      );
  }
}

function WarningItem({ warning }: { warning: Warning }) {
  const isCritical = warning.severity === "critical";
  const content = (
    <>
      <span className="soroclear-warning-severity">
        {warning.severity.toUpperCase()}
      </span>{" "}
      <span className="soroclear-warning-code">{warning.code}</span>:{" "}
      <span className="soroclear-warning-message">{warning.message}</span>
    </>
  );
  return (
    <li className={`soroclear-warning soroclear-warning-${warning.severity}`}>
      {/* role="alert" goes on an inner span rather than the <li> itself, so
          a critical warning keeps its native listitem semantics too. */}
      {isCritical ? <span role="alert">{content}</span> : content}
    </li>
  );
}

export function TransactionPreview({ result }: TransactionPreviewProps) {
  const sortedWarnings = sortWarnings(result.warnings);

  return (
    <div className="soroclear-preview">
      <p className="soroclear-summary">{result.summary}</p>

      {result.actions.length > 0 && (
        <section aria-label="Actions" className="soroclear-section">
          <h3 className="soroclear-heading">Actions</h3>
          <ol className="soroclear-action-list">
            {result.actions.map((action, i) => (
              <ActionNode key={i} action={action} />
            ))}
          </ol>
        </section>
      )}

      {sortedWarnings.length > 0 && (
        <section aria-label="Warnings" className="soroclear-section">
          <h3 className="soroclear-heading">Warnings</h3>
          <ul className="soroclear-warning-list">
            {sortedWarnings.map((warning, i) => (
              <WarningItem key={i} warning={warning} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
