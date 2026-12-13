import { useEffect, useState } from "react";
import type { TransactionPreviewLoaderProps } from "@soroclear/react";
import { RPC_URL } from "./contracts.js";
type ScenarioBuilder = keyof Pick<
  typeof import("./scenarios.js"),
  "buildBurnScenario" | "buildSwapScenario" | "buildTransferScenario" | "buildUnlimitedApprovalScenario"
>;
interface Scenario {
  label: string;
  builder: ScenarioBuilder;
}

const SCENARIOS: Scenario[] = [
  { label: "Simple transfer", builder: "buildTransferScenario" },
  { label: "Unlimited approval", builder: "buildUnlimitedApprovalScenario" },
  { label: "Nested swap", builder: "buildSwapScenario" },
  { label: "Burn", builder: "buildBurnScenario" },
];

type PreviewLoader = typeof import("@soroclear/react").TransactionPreviewLoader;

function DeferredPreview(props: TransactionPreviewLoaderProps) {
  const { tx } = props;
  const [Loader, setLoader] = useState<PreviewLoader>();
  const [failedFor, setFailedFor] = useState<string>();

  useEffect(() => {
    if (!tx || Loader) return;
    let active = true;
    void import("@soroclear/react").then(
      ({ TransactionPreviewLoader }) => {
        if (active) setLoader(() => TransactionPreviewLoader);
      },
      () => {
        if (active) setFailedFor(tx);
      },
    );
    return () => {
      active = false;
    };
  }, [tx, Loader]);

  if (!tx) return null;
  if (Loader) return <Loader {...props} />;
  if (failedFor === tx) return <p className="soroclear-error" role="alert">Failed to load preview</p>;
  return <p className="soroclear-loading" role="status">Loading preview&hellip;</p>;
}

export function App() {
  const [xdrInput, setXdrInput] = useState("");
  const [previewTx, setPreviewTx] = useState<string | undefined>(undefined);
  const [loadingScenario, setLoadingScenario] = useState<string | undefined>(undefined);
  const [scenarioError, setScenarioError] = useState<string | undefined>(undefined);

  const handlePreview = (): void => {
    setScenarioError(undefined);
    setPreviewTx(xdrInput.trim() || undefined);
  };

  const handleScenario = async (scenario: Scenario): Promise<void> => {
    setScenarioError(undefined);
    setLoadingScenario(scenario.label);
    try {
      const builders = await import("./scenarios.js");
      const xdr = await builders[scenario.builder]();
      setXdrInput(xdr);
      setPreviewTx(xdr);
    } catch (error) {
      setScenarioError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoadingScenario(undefined);
    }
  };

  return (
    <main style={{ maxWidth: 720, margin: "0 auto", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <h1>SoroClear Demo</h1>
      <p>
        Paste the base64 XDR of a <strong>prepared-but-unsigned</strong> Soroban
        transaction and preview what it would do, or try a sample scenario
        built live against Stellar testnet contracts.
      </p>

      <section aria-label="Sample scenarios" style={{ marginBottom: 16 }}>
        <h2>Sample scenarios (testnet)</h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {SCENARIOS.map((scenario) => (
            <button
              key={scenario.label}
              type="button"
              onClick={() => handleScenario(scenario)}
              disabled={loadingScenario !== undefined}
            >
              {loadingScenario === scenario.label ? "Building…" : scenario.label}
            </button>
          ))}
        </div>
        {scenarioError && (
          <div role="alert" style={{ color: "#991b1b" }}>
            <p>Failed to build scenario: {scenarioError}</p>
            <p>
              The sample scenarios use contracts deployed on Stellar testnet.
              If testnet was reset they must be redeployed (see
              contracts/deploy-testnet.sh); pasting your own XDR still works.
            </p>
          </div>
        )}
      </section>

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
        <DeferredPreview tx={previewTx} rpcUrl={RPC_URL} />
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
