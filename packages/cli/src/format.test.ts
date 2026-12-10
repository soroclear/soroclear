import { describe, it, expect } from "vitest";
import type { rpc } from "@stellar/stellar-sdk";
import type { Action, PreviewResult, Warning } from "@soroclear/core";
import {
  bigintReplacer,
  computeExitCode,
  formatActionTree,
  formatHelp,
  formatHuman,
  formatJson,
  formatWarningLine,
  formatWarnings,
  shouldUseColor,
} from "./format.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const transferAction: Action = {
  type: "token_transfer",
  function: "transfer",
  contractId: "CTOKEN",
  assetCode: "TEST",
  from: "GFROM",
  to: "GTO",
  amountRaw: 100n,
  amountHuman: "0.0000100",
  decimals: 7,
  depth: 0,
};

const transferUnknownAsset: Action = {
  ...transferAction,
  assetCode: null,
};

const approvalAction: Action = {
  type: "token_approval",
  function: "approve",
  contractId: "CTOKEN",
  assetCode: "TEST",
  from: "GFROM",
  spender: "GSPENDER",
  amountRaw: (1n << 127n) - 1n,
  amountHuman: "unlimited",
  decimals: 7,
  expirationLedger: 999_999_999,
  depth: 0,
};

const unknownAction: Action = {
  type: "unknown",
  reason: "could not decode",
  rawXdr: "AAAA",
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

const criticalWarning: Warning = {
  code: "UNLIMITED_APPROVAL",
  message: "Unlimited approval granted",
  severity: "critical",
  actionIndex: 0,
};

const warnWarning: Warning = {
  code: "BURN_DETECTED",
  message: "Token burn detected",
  severity: "warn",
};

// A minimal, genuinely-typed SimulateTransactionErrorResponse (one member
// of the SimulateTransactionResponse union) so no cast is needed.
const mockSimulationResponse: rpc.Api.SimulateTransactionResponse = {
  id: "1",
  latestLedger: 1000,
  events: [],
  _parsed: true,
  error: "mock simulation response for tests",
};

function makeResult(overrides: Partial<PreviewResult> = {}): PreviewResult {
  return {
    ok: true,
    summary: "Transfer 0.0000100 TEST -> GTO",
    actions: [],
    warnings: [],
    raw: {
      simulationResponse: mockSimulationResponse,
      transactionXdr: "RAWXDR",
    },
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Action tree
// ---------------------------------------------------------------------------

describe("formatActionTree", () => {
  it("formats a token_transfer with amount and asset code", () => {
    const [line] = formatActionTree([transferAction]);
    expect(line).toContain("0.0000100");
    expect(line).toContain("TEST");
    expect(line).toContain("GFROM");
    expect(line).toContain("GTO");
  });

  it("falls back to contractId when assetCode is null", () => {
    const [line] = formatActionTree([transferUnknownAsset]);
    expect(line).toContain("CTOKEN");
  });

  it("formats a token_approval with spender and asset", () => {
    const [line] = formatActionTree([approvalAction]);
    expect(line).toContain("Approve");
    expect(line).toContain("GSPENDER");
    expect(line).toContain("TEST");
  });

  it("shows 'unlimited' for an unlimited approval instead of a giant number", () => {
    const [line] = formatActionTree([approvalAction]);
    expect(line).toContain("unlimited");
    expect(line).not.toMatch(/\d{10,}/);
  });

  it("formats a contract_call with function and contract id", () => {
    const [line] = formatActionTree([contractCall([])]);
    expect(line).toContain("swap()");
    expect(line).toContain("CSWAP");
  });

  it("formats an unknown action with its reason", () => {
    const [line] = formatActionTree([unknownAction]);
    expect(line).toContain("could not decode");
  });

  it("indents nested sub-actions by depth", () => {
    const nested: Action = { ...transferAction, depth: 1 };
    const lines = formatActionTree([contractCall([nested])]);
    expect(lines).toHaveLength(2);
    expect(lines[1].startsWith("  ")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Warnings
// ---------------------------------------------------------------------------

describe("formatWarningLine / formatWarnings", () => {
  it("includes code, severity and message without color", () => {
    const line = formatWarningLine(criticalWarning, false);
    expect(line).toContain("CRITICAL");
    expect(line).toContain("UNLIMITED_APPROVAL");
    expect(line).toContain("Unlimited approval granted");
    expect(line).not.toContain("\x1b[");
  });

  it("includes ANSI escape codes when color is enabled", () => {
    const line = formatWarningLine(criticalWarning, true);
    expect(line).toContain("\x1b[");
  });

  it("formats one line per warning", () => {
    const lines = formatWarnings([criticalWarning, warnWarning], false);
    expect(lines).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Human output
// ---------------------------------------------------------------------------

describe("formatHuman", () => {
  it("always includes the summary", () => {
    const text = formatHuman(makeResult(), { color: false });
    expect(text).toContain("Transfer 0.0000100 TEST -> GTO");
  });

  it("omits the Actions section when there are no actions", () => {
    const text = formatHuman(makeResult({ actions: [] }), { color: false });
    expect(text).not.toContain("Actions:");
  });

  it("omits the Warnings section when there are no warnings", () => {
    const text = formatHuman(makeResult({ warnings: [] }), { color: false });
    expect(text).not.toContain("Warnings:");
  });

  it("omits the Actions section for a single leaf action, since the summary already covers it", () => {
    const text = formatHuman(
      makeResult({ actions: [transferAction], warnings: [warnWarning] }),
      { color: false },
    );
    expect(text).not.toContain("Actions:");
    // The summary line itself is still present exactly once.
    expect(text.match(/Transfer 0\.0000100 TEST -> GTO/g)).toHaveLength(1);
    expect(text).toContain("Warnings:");
    expect(text).toContain("BURN_DETECTED");
  });

  it("keeps the Actions section for a single top-level action that has sub-actions", () => {
    const nested: Action = { ...transferAction, depth: 1 };
    const text = formatHuman(
      makeResult({ actions: [contractCall([nested])] }),
      { color: false },
    );
    expect(text).toContain("Actions:");
    expect(text).toContain("swap()");
  });

  it("keeps the Actions section when there are multiple top-level actions", () => {
    const text = formatHuman(
      makeResult({ actions: [transferAction, approvalAction] }),
      { color: false },
    );
    expect(text).toContain("Actions:");
  });

  it("never prints the exact same non-empty line twice", () => {
    const text = formatHuman(
      makeResult({ actions: [transferAction], warnings: [criticalWarning] }),
      { color: false },
    );
    const nonEmptyLines = text.split("\n").filter((l) => l.length > 0);
    expect(new Set(nonEmptyLines).size).toBe(nonEmptyLines.length);
  });
});

// ---------------------------------------------------------------------------
// shouldUseColor
// ---------------------------------------------------------------------------

describe("shouldUseColor", () => {
  it("is false when --no-color was passed", () => {
    expect(
      shouldUseColor({ isTTY: true, noColor: true, env: {} }),
    ).toBe(false);
  });

  it("is false when NO_COLOR is set in the environment", () => {
    expect(
      shouldUseColor({ isTTY: true, noColor: false, env: { NO_COLOR: "1" } }),
    ).toBe(false);
  });

  it("is true on a TTY with no overrides", () => {
    expect(
      shouldUseColor({ isTTY: true, noColor: false, env: {} }),
    ).toBe(true);
  });

  it("is false when stdout is not a TTY", () => {
    expect(
      shouldUseColor({ isTTY: false, noColor: false, env: {} }),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// JSON output / bigint serialisation
// ---------------------------------------------------------------------------

describe("bigintReplacer", () => {
  it("converts bigint values to decimal strings", () => {
    expect(bigintReplacer("amountRaw", 123n)).toBe("123");
  });

  it("leaves non-bigint values unchanged", () => {
    expect(bigintReplacer("x", "hello")).toBe("hello");
    expect(bigintReplacer("x", 42)).toBe(42);
  });
});

describe("formatJson", () => {
  it("omits raw.simulationResponse by default", () => {
    const text = formatJson(makeResult(), { raw: false });
    const parsed = JSON.parse(text);
    expect(parsed.raw.simulationResponse).toBeUndefined();
    expect(parsed.raw.transactionXdr).toBe("RAWXDR");
  });

  it("includes raw.simulationResponse when raw: true", () => {
    const text = formatJson(makeResult(), { raw: true });
    const parsed = JSON.parse(text);
    expect(parsed.raw.simulationResponse).toEqual(mockSimulationResponse);
  });

  it("serialises bigint amounts as strings without throwing", () => {
    const text = formatJson(
      makeResult({ actions: [transferAction, approvalAction] }),
      { raw: false },
    );
    expect(() => JSON.parse(text)).not.toThrow();
    const parsed = JSON.parse(text);
    expect(parsed.actions[0].amountRaw).toBe("100");
    expect(parsed.actions[1].amountRaw).toBe(((1n << 127n) - 1n).toString());
  });

  it("round-trips the full PreviewResult shape", () => {
    const result = makeResult({
      actions: [transferAction],
      warnings: [warnWarning],
    });
    const parsed = JSON.parse(formatJson(result, { raw: false }));
    expect(parsed.ok).toBe(true);
    expect(parsed.summary).toBe(result.summary);
    expect(parsed.warnings).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Exit codes
// ---------------------------------------------------------------------------

describe("computeExitCode", () => {
  it("returns 0 when ok with no critical warnings", () => {
    expect(computeExitCode(makeResult({ warnings: [warnWarning] }))).toBe(0);
  });

  it("returns 1 when ok with at least one critical warning", () => {
    expect(
      computeExitCode(makeResult({ warnings: [criticalWarning] })),
    ).toBe(1);
  });

  it("returns 2 when the preview failed", () => {
    expect(computeExitCode(makeResult({ ok: false }))).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Help text
// ---------------------------------------------------------------------------

describe("formatHelp", () => {
  it("includes a usage line and exit code table", () => {
    const text = formatHelp();
    expect(text).toContain("Usage:");
    expect(text).toContain("Exit codes:");
  });
});


describe("SAC issuer formatting", () => {
  const ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

  it("includes assetCode:issuer in formatActionTree for SAC transfers and approvals", () => {
    const lines = formatActionTree([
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
        amountHuman: "100.0000000",
        decimals: 7,
        depth: 0,
      },
      {
        type: "token_approval",
        function: "approve",
        contractId: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
        assetCode: "USDC",
        isStellarAssetContract: true,
        issuer: ISSUER,
        from: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
        spender: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4",
        amountRaw: 50_0000000n,
        amountHuman: "50.0000000",
        decimals: 7,
        expirationLedger: 123456,
        depth: 0,
      },
    ]);
    expect(lines[0]).toContain(`USDC:${ISSUER}`);
    expect(lines[1]).toContain(`USDC:${ISSUER}`);
  });

  it("shows the Actions section with issuer in formatHuman even for a single SAC transfer", () => {
    const output = formatHuman(
      {
        ok: true,
        summary: "Transfer 100.0000000 USDC → GBBB…BBBB",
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
            amountHuman: "100.0000000",
            decimals: 7,
            depth: 0,
          },
        ],
        warnings: [],
        raw: { simulationResponse: {} as never, transactionXdr: "AAAA" },
      },
      { color: false },
    );
    expect(output).toContain("Actions:");
    expect(output).toContain(`USDC:${ISSUER}`);
  });
});
