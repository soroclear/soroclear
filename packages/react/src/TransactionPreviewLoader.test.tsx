import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { PreviewResult } from "@soroclear/core";
import { previewTransaction } from "@soroclear/core";
import { TransactionPreviewLoader } from "./TransactionPreviewLoader.js";

vi.mock("@soroclear/core", () => ({
  previewTransaction: vi.fn(),
}));

const mockedPreview = vi.mocked(previewTransaction);

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  mockedPreview.mockReset();
});

function makeResult(overrides: Partial<PreviewResult> = {}): PreviewResult {
  return {
    ok: true,
    summary: "Transfer 1.0000000 TEST -> GTO",
    actions: [],
    warnings: [],
    raw: {
      simulationResponse: {
        id: "1",
        latestLedger: 1000,
        events: [],
        _parsed: true,
        error: "mock",
      },
      transactionXdr: "RAWXDR",
    },
    ...overrides,
  };
}

describe("TransactionPreviewLoader", () => {
  it("renders nothing when tx is undefined", () => {
    const { container } = render(
      <TransactionPreviewLoader tx={undefined} rpcUrl="https://rpc.example.org" />,
    );
    expect(container.textContent).toBe("");
    expect(mockedPreview).not.toHaveBeenCalled();
  });

  it("shows a loading state while the preview is in flight", () => {
    mockedPreview.mockReturnValue(new Promise(() => {}));
    render(<TransactionPreviewLoader tx="XDR" rpcUrl="https://rpc.example.org" />);
    expect(screen.getByRole("status").textContent).toContain("Loading");
  });

  it("shows an error message with role='alert' when previewTransaction throws", async () => {
    mockedPreview.mockRejectedValue(new Error("rpc unreachable"));
    render(<TransactionPreviewLoader tx="XDR" rpcUrl="https://rpc.example.org" />);
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").textContent).toContain("rpc unreachable");
  });

  it("renders the TransactionPreview once the preview resolves", async () => {
    mockedPreview.mockResolvedValue(makeResult());
    render(<TransactionPreviewLoader tx="XDR" rpcUrl="https://rpc.example.org" />);
    await waitFor(() =>
      expect(screen.getByText("Transfer 1.0000000 TEST -> GTO")).toBeTruthy(),
    );
  });

  it("renders the TransactionPreview even when the simulation failed (ok: false)", async () => {
    mockedPreview.mockResolvedValue(makeResult({ ok: false, summary: "Simulation failed" }));
    render(<TransactionPreviewLoader tx="XDR" rpcUrl="https://rpc.example.org" />);
    await waitFor(() => expect(screen.getByText("Simulation failed")).toBeTruthy());
  });
});
