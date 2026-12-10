import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { Action, PreviewResult, Warning } from "@soroclear/core";
import { TransactionPreview } from "./TransactionPreview.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/**
 * userEvent.setup() (re)installs jsdom's own Clipboard stub on navigator, so
 * it must run before we spy on navigator.clipboard.writeText, not after.
 */
function setupUserEventWithClipboard(): {
  user: ReturnType<typeof userEvent.setup>;
  writeText: ReturnType<typeof vi.fn>;
} {
  const user = userEvent.setup();
  const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  return { user, writeText };
}

const transferAction: Action = {
  type: "token_transfer",
  function: "transfer",
  contractId: "CTOKEN",
  assetCode: "TEST",
  from: "GAFROM1234567890",
  to: "GATO1234567890",
  amountRaw: 100n,
  amountHuman: "0.0000100",
  decimals: 7,
  depth: 0,
};

const unlimitedApproval: Action = {
  type: "token_approval",
  function: "approve",
  contractId: "CTOKEN",
  assetCode: "TEST",
  from: "GAFROM1234567890",
  spender: "GASPENDER1234567890",
  amountRaw: (1n << 127n) - 1n,
  amountHuman: "unlimited",
  decimals: 7,
  expirationLedger: 999_999_999,
  depth: 0,
};

const limitedApproval: Action = {
  ...unlimitedApproval,
  amountRaw: 500n,
  amountHuman: "0.0000500",
};

const unknownAction: Action = {
  type: "unknown",
  reason: "could not decode invocation",
  rawXdr: "AAAABASE64RAWXDR",
  depth: 0,
};

function contractCall(subActions: Action[]): Action {
  return {
    type: "contract_call",
    contractId: "CSWAP",
    function: "swap",
    args: [],
    subActions,
    depth: 0,
  };
}

function makeResult(overrides: Partial<PreviewResult> = {}): PreviewResult {
  return {
    ok: true,
    summary: "Transfer 0.0000100 TEST -> GATO1234567890",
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

const criticalWarning: Warning = {
  code: "UNLIMITED_APPROVAL",
  message: "Unlimited approval granted",
  severity: "critical",
};

const warnWarning: Warning = {
  code: "BURN_DETECTED",
  message: "Token burn detected",
  severity: "warn",
};

const infoWarning: Warning = {
  code: "STATE_EXPIRY_RISK",
  message: "Touches an untrusted contract",
  severity: "info",
};

describe("TransactionPreview: summary", () => {
  it("renders the summary text", () => {
    render(<TransactionPreview result={makeResult()} />);
    expect(screen.getByText("Transfer 0.0000100 TEST -> GATO1234567890")).toBeTruthy();
  });

  it("omits the Actions section when there are no actions", () => {
    render(<TransactionPreview result={makeResult({ actions: [] })} />);
    expect(screen.queryByText("Actions")).toBeNull();
  });

  it("omits the Warnings section when there are no warnings", () => {
    render(<TransactionPreview result={makeResult({ warnings: [] })} />);
    expect(screen.queryByText("Warnings")).toBeNull();
  });
});

describe("TransactionPreview: actions", () => {
  it("renders a token_transfer action with amount, asset and addresses", () => {
    render(<TransactionPreview result={makeResult({ actions: [transferAction] })} />);
    const region = screen.getByRole("region", { name: "Actions" });
    expect(within(region).getByText(/Transfer 0\.0000100 TEST/)).toBeTruthy();
  });

  it("renders a token_approval action with the spender", () => {
    render(<TransactionPreview result={makeResult({ actions: [limitedApproval] })} />);
    const region = screen.getByRole("region", { name: "Actions" });
    expect(within(region).getByText(/Approve 0\.0000500 TEST/)).toBeTruthy();
  });

  it("marks an unlimited approval visually distinct and shows 'unlimited' as text", () => {
    render(<TransactionPreview result={makeResult({ actions: [unlimitedApproval] })} />);
    const item = screen.getByText(/Approve unlimited TEST/).closest("li");
    expect(item).not.toBeNull();
    expect(item?.className).toContain("soroclear-unlimited");
  });

  it("renders a contract_call action with nested sub-actions indented in a nested list", () => {
    const nested: Action = { ...transferAction, depth: 1 };
    render(<TransactionPreview result={makeResult({ actions: [contractCall([nested])] })} />);
    expect(screen.getByText(/Call swap\(\)/)).toBeTruthy();
    const outerList = screen.getByRole("region", { name: "Actions" }).querySelector(
      "ol.soroclear-action-list",
    );
    const nestedList = outerList?.querySelector("ol.soroclear-action-list-nested");
    expect(nestedList).not.toBeNull();
    expect(nestedList?.textContent).toContain("Transfer 0.0000100 TEST");
  });

  it("renders an unknown action with its reason and an expandable raw XDR", () => {
    render(<TransactionPreview result={makeResult({ actions: [unknownAction] })} />);
    expect(screen.getByText(/could not decode invocation/)).toBeTruthy();
    // Raw XDR is present in the DOM but hidden inside a closed <details>.
    const details = screen.getByText("Show raw XDR").closest("details");
    expect(details).not.toBeNull();
    expect(details?.hasAttribute("open")).toBe(false);
    expect(details?.textContent).toContain("AAAABASE64RAWXDR");
  });
});

describe("TransactionPreview: addresses", () => {
  it("shortens a long address for display and keeps the full value in the title attribute", () => {
    render(<TransactionPreview result={makeResult({ actions: [transferAction] })} />);
    const addressSpans = screen.getAllByTitle("GAFROM1234567890");
    expect(addressSpans).toHaveLength(1);
    expect(addressSpans[0].textContent).toContain("…");
    expect(addressSpans[0].textContent).not.toContain("GAFROM1234567890");
  });

  it("copies the full address to the clipboard when the copy button is clicked", async () => {
    const { user, writeText } = setupUserEventWithClipboard();

    render(<TransactionPreview result={makeResult({ actions: [transferAction] })} />);
    const button = screen.getByRole("button", { name: "Copy address GAFROM1234567890" });
    await user.click(button);

    expect(writeText).toHaveBeenCalledWith("GAFROM1234567890");
  });

  it("the copy button is reachable and activatable via the keyboard", async () => {
    const { user, writeText } = setupUserEventWithClipboard();

    render(<TransactionPreview result={makeResult({ actions: [transferAction] })} />);
    const button = screen.getByRole("button", { name: "Copy address GAFROM1234567890" });
    button.focus();
    expect(document.activeElement).toBe(button);

    await user.keyboard("{Enter}");

    expect(writeText).toHaveBeenCalledWith("GAFROM1234567890");
  });

  it("hides the copy button when navigator.clipboard is unavailable (insecure context)", () => {
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });

    render(<TransactionPreview result={makeResult({ actions: [transferAction] })} />);
    expect(screen.queryByRole("button", { name: /Copy address/ })).toBeNull();
    // The address itself, including its full value, is still shown.
    expect(screen.getAllByTitle("GAFROM1234567890")).toHaveLength(1);

    if (original) Object.defineProperty(navigator, "clipboard", original);
  });

  it("clears the pending 'Copied' timeout on unmount", async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

    const { unmount } = render(
      <TransactionPreview result={makeResult({ actions: [transferAction] })} />,
    );
    const button = screen.getByRole("button", { name: "Copy address GAFROM1234567890" });
    fireEvent.click(button);

    await waitFor(() => expect(button.textContent).toBe("Copied"));

    const callsBeforeUnmount = clearTimeoutSpy.mock.calls.length;
    unmount();
    expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(callsBeforeUnmount);
  });
});

describe("TransactionPreview: warnings", () => {
  it("sorts warnings critical, then warn, then info", () => {
    render(
      <TransactionPreview
        result={makeResult({ warnings: [infoWarning, criticalWarning, warnWarning] })}
      />,
    );
    const region = screen.getByRole("region", { name: "Warnings" });
    const items = within(region).getAllByRole("listitem");
    expect(items.map((li) => li.className)).toEqual([
      expect.stringContaining("soroclear-warning-critical"),
      expect.stringContaining("soroclear-warning-warn"),
      expect.stringContaining("soroclear-warning-info"),
    ]);
  });

  it("gives a critical warning role='alert'", () => {
    render(<TransactionPreview result={makeResult({ warnings: [criticalWarning] })} />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("UNLIMITED_APPROVAL");
  });

  it("does not give a non-critical warning role='alert'", () => {
    render(<TransactionPreview result={makeResult({ warnings: [warnWarning] })} />);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the severity as visible text, not only via color", () => {
    render(<TransactionPreview result={makeResult({ warnings: [infoWarning] })} />);
    expect(screen.getByText("INFO")).toBeTruthy();
  });

  it("shows both the warning code and the message", () => {
    render(<TransactionPreview result={makeResult({ warnings: [warnWarning] })} />);
    expect(screen.getByText("BURN_DETECTED")).toBeTruthy();
    expect(screen.getByText(/Token burn detected/)).toBeTruthy();
  });
});


describe("TransactionPreview SAC issuer display", () => {
  const ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

  it("renders the classic issuer address for SAC token transfers", () => {
    const { container } = render(
      <TransactionPreview
        result={{
          ok: true,
          summary: "Transfer 100.00 USDC → GBBB…BBBB",
          actions: [
            {
              type: "token_transfer",
              function: "transfer",
              contractId: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
              assetCode: "USDC",
              isStellarAssetContract: true,
              issuer: ISSUER,
              from: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
              to: "GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
              amountRaw: 100_0000000n,
              amountHuman: "100.00",
              decimals: 7,
              depth: 0,
            },
          ],
          warnings: [],
          raw: { simulationResponse: {} as never, transactionXdr: "AAAA" },
        }}
      />,
    );
    const issuerSpan = container.querySelector(".soroclear-issuer");
    expect(issuerSpan).not.toBeNull();
    expect(issuerSpan?.textContent).toContain("issuer");
    expect(issuerSpan?.querySelector(`[title="${ISSUER}"]`)).not.toBeNull();
  });
});
