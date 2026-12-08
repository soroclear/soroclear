import { useState } from "react";
import { TransactionPreviewLoader } from "@soroclear/react";
import { RPC_URL } from "./contracts.js";

export function App() {
  const [xdrInput, setXdrInput] = useState("");
  const [previewTx, setPreviewTx] = useState<string | undefined>(undefined);

  const handlePreview = (): void => {
    setPreviewTx(xdrInput.trim() || undefined);
  };

  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <h1>SoroClear Demo</h1>
      <p>
        Paste the base64 XDR of a <strong>prepared-but-unsigned</strong> Soroban
        transaction and preview what it would do.
      </p>

      <section aria-label="XDR input" style={{ marginBottom: 16 }}>
        <label htmlFor="xdr-input">Transaction XDR (base64)</label>
        <textarea
          id="xdr-input"
          value={xdrInput}
          onChange={(e) => setXdrInput(e.target.value)}
          rows={6}
          style={{ width: "100%", fontFamily: "monospace", marginTop: 4 }}
          placeholder="AAAAAgAAAAD..."
        />
        <div style={{ marginTop: 8 }}>
          <button type="button" onClick={handlePreview}>
            Preview
          </button>
        </div>
      </section>

      <section aria-label="Preview result">
        <TransactionPreviewLoader tx={previewTx} rpcUrl={RPC_URL} />
      </section>

      <section aria-label="About this preview" style={{ marginTop: 24, fontSize: "0.9em" }}>
        <h2>What am I looking at?</h2>
        <p>
          SoroClear simulates the transaction and decodes its authorisation
          tree to show the token transfers, approvals and contract calls it
          would require you to authorise, plus any risk warnings.
        </p>
        <p>
          <strong>
            This shows what the signer authorises, not every balance change
          </strong>{" "}
          the transaction causes — a contract spending its own funds (for
          example, sending back the other side of a swap) never needs the
          signer&apos;s authorisation and so never appears in the tree. See{" "}
          <a
            href="https://github.com/soroclear/soroclear/blob/main/docs/DESIGN.md#5-honest-limits"
            target="_blank"
            rel="noreferrer"
          >
            docs/DESIGN.md
          </a>{" "}
          for this and SoroClear&apos;s other honest limits.
        </p>
      </section>
    </main>
  );
}
