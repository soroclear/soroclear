import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { PreviewResult } from "@soroclear/core";
import { previewTransaction } from "@soroclear/core";
import {
  buildBurnScenario,
  buildSwapScenario,
  buildTransferScenario,
  buildUnlimitedApprovalScenario,
} from "./scenarios.js";
import { App } from "./App.js";

vi.mock("@soroclear/core", () => ({
  previewTransaction: vi.fn(),
}));

vi.mock("./scenarios.js", () => ({
  buildTransferScenario: vi.fn().mockResolvedValue("SCENARIO_XDR"),
  buildUnlimitedApprovalScenario: vi.fn().mockResolvedValue("SCENARIO_XDR"),
  buildSwapScenario: vi.fn().mockResolvedValue("SCENARIO_XDR"),
  buildBurnScenario: vi.fn().mockResolvedValue("SCENARIO_XDR"),
}));

const mockedPreview = vi.mocked(previewTransaction);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function makeResult(overrides: Partial<PreviewResult> = {}): PreviewResult {
  return {
    ok: true,
    summary: "Transfer 100.0000000 TEST -> GABC",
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

describe("App", () => {
  it("renders the heading and all four sample scenario buttons", () => {
    render(<App />);
    expect(screen.getByText("SoroClear Demo")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Simple transfer" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Unlimited approval" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Nested swap" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Burn" })).toBeTruthy();
  });

  it("previews a pasted XDR when Preview is clicked", async () => {
    mockedPreview.mockResolvedValue(makeResult());
    render(<App />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Transaction XDR (base64)"), "MYXDR");
    await user.click(screen.getByRole("button", { name: "Preview" }));

    await waitFor(() =>
      expect(screen.getByText("Transfer 100.0000000 TEST -> GABC")).toBeTruthy(),
    );
    expect(mockedPreview).toHaveBeenCalledWith("MYXDR", expect.any(String), expect.anything());
  });

  it("builds and previews the simple transfer sample scenario", async () => {
    mockedPreview.mockResolvedValue(makeResult({ summary: "scenario result" }));
    render(<App />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Simple transfer" }));

    await waitFor(() => expect(buildTransferScenario).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText("scenario result")).toBeTruthy());
    expect(mockedPreview).toHaveBeenCalledWith(
      "SCENARIO_XDR",
      expect.any(String),
      expect.anything(),
    );
  });

  it("loads the built scenario XDR into the textarea too", async () => {
    mockedPreview.mockResolvedValue(makeResult());
    render(<App />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Unlimited approval" }));

    await waitFor(() =>
      expect(screen.getByLabelText("Transaction XDR (base64)")).toHaveProperty(
        "value",
        "SCENARIO_XDR",
      ),
    );
    expect(buildUnlimitedApprovalScenario).toHaveBeenCalled();
  });

  it("shows an alert if building a sample scenario fails", async () => {
    vi.mocked(buildSwapScenario).mockRejectedValueOnce(new Error("RPC down"));
    render(<App />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Nested swap" }));

    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").textContent).toContain("RPC down");
  });

  it("explains that a scenario failure may mean testnet contracts need redeploying", async () => {
    vi.mocked(buildSwapScenario).mockRejectedValueOnce(new Error("RPC down"));
    render(<App />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Nested swap" }));

    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").textContent).toContain(
      "contracts/deploy-testnet.sh",
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "pasting your own XDR still works",
    );
  });

  it("links to the design doc's honest-limits section", () => {
    render(<App />);
    const link = screen.getByRole("link", { name: "docs/DESIGN.md" });
    expect(link.getAttribute("href")).toContain("DESIGN.md");
  });

  it("does not call buildBurnScenario until its button is clicked", () => {
    render(<App />);
    expect(buildBurnScenario).not.toHaveBeenCalled();
  });
});
