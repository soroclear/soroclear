import { describe, it, expect, vi } from "vitest";
import { xdr, Address, rpc as stellarRpc } from "@stellar/stellar-sdk";
import type { PreviewResult } from "./types.js";

// Mock the simulate module — we don't want real RPC calls
vi.mock("./simulate.js", () => ({
  simulate: vi.fn(),
}));

// Mock the tokens module — we don't want real on-chain queries
vi.mock("./tokens.js", () => {
  const MockTokenResolver = vi.fn();
  MockTokenResolver.prototype.resolve = vi.fn().mockResolvedValue(null);
  MockTokenResolver.prototype.isSuspicious = vi.fn().mockReturnValue(false);
  return {
    TokenResolver: MockTokenResolver,
    detectNetwork: vi.fn().mockResolvedValue("Test SDF Network ; September 2015"),
  };
});

import { previewTransaction } from "./preview.js";
import { simulate } from "./simulate.js";
import { TokenResolver } from "./tokens.js";
import type { SimulationOutcome } from "./simulate.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const CONTRACT =
  "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";
const ALICE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const BOB = "GBWXTWBZ6G7FQWYAQ3WGYGLV2DIV7NUGMIMKFJSI5BS2XFW74ITPSOIE";

function makeAddrVal(addr: string): xdr.ScVal {
  return new Address(addr).toScVal();
}

function makeI128Val(amount: bigint): xdr.ScVal {
  const lo = amount & 0xffff_ffff_ffff_ffffn;
  const hi = amount >> 64n;
  return xdr.ScVal.scvI128(new xdr.Int128Parts({ lo, hi }));
}

function makeContractFn(
  contractAddr: string,
  fnName: string,
  args: xdr.ScVal[],
): xdr.SorobanAuthorizedFunction {
  return xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
    new xdr.InvokeContractArgs({
      contractAddress: new Address(contractAddr).toScAddress(),
      functionName: fnName,
      args,
    }),
  );
}

function makeAuthEntry(
  fn: xdr.SorobanAuthorizedFunction,
): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: fn,
      subInvocations: [],
    }),
  });
}

const MOCK_TX_XDR = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

function mockSimSuccess(
  authEntries: xdr.SorobanAuthorizationEntry[],
): SimulationOutcome {
  return {
    ok: true,
    authEntries,
    response: {
      id: "1",
      latestLedger: 100,
      events: [],
      _parsed: true,
      transactionData: {} as unknown as stellarRpc.Api.SimulateTransactionSuccessResponse["transactionData"],
      minResourceFee: "100",
      result: {
        auth: authEntries,
        retval: xdr.ScVal.scvVoid(),
      },
    } as stellarRpc.Api.SimulateTransactionSuccessResponse,
    transactionXdr: MOCK_TX_XDR,
  };
}

function mockSimFailure(error: string): SimulationOutcome {
  return {
    ok: false,
    result: {
      ok: false,
      summary: `Simulation failed: ${error}`,
      actions: [],
      warnings: [
        {
          code: "SIMULATION_FAILED",
          message: error,
          severity: "critical",
        },
      ],
      raw: {
        simulationResponse: null as unknown as stellarRpc.Api.SimulateTransactionResponse,
        transactionXdr: MOCK_TX_XDR,
      },
    } satisfies PreviewResult,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("previewTransaction", () => {
  it("returns a correct PreviewResult for a transfer + approval", async () => {
    // Build mock auth entries
    const transferEntry = makeAuthEntry(
      makeContractFn(CONTRACT, "transfer", [
        makeAddrVal(ALICE),
        makeAddrVal(BOB),
        makeI128Val(10_000_000n),
      ]),
    );

    const approvalEntry = makeAuthEntry(
      makeContractFn(CONTRACT, "approve", [
        makeAddrVal(ALICE),
        makeAddrVal(BOB),
        makeI128Val(500_000_000n),
        xdr.ScVal.scvU32(999999),
      ]),
    );

    // Mock simulate to return success
    vi.mocked(simulate).mockResolvedValue(
      mockSimSuccess([transferEntry, approvalEntry]),
    );

    // Mock token resolver to return USDC metadata
    vi.mocked(TokenResolver).prototype.resolve = vi
      .fn()
      .mockResolvedValue({ assetCode: "USDC", decimals: 7 });

    const result = await previewTransaction(
      MOCK_TX_XDR,
      "https://mock-rpc.example.com",
      {
        networkPassphrase: "Test SDF Network ; September 2015",
      },
    );

    // Check overall shape
    expect(result.ok).toBe(true);
    expect(result.actions).toHaveLength(2);
    expect(result.raw.transactionXdr).toBe(MOCK_TX_XDR);

    // Check transfer action
    const transfer = result.actions[0];
    expect(transfer.type).toBe("token_transfer");
    if (transfer.type === "token_transfer") {
      expect(transfer.function).toBe("transfer");
      expect(transfer.from).toBe(ALICE);
      expect(transfer.to).toBe(BOB);
      expect(transfer.amountRaw).toBe(10_000_000n);
      expect(transfer.amountHuman).toBe("1.0000000");
      expect(transfer.assetCode).toBe("USDC");
      expect(transfer.decimals).toBe(7);
    }

    // Check approval action
    const approval = result.actions[1];
    expect(approval.type).toBe("token_approval");
    if (approval.type === "token_approval") {
      expect(approval.function).toBe("approve");
      expect(approval.from).toBe(ALICE);
      expect(approval.spender).toBe(BOB);
      expect(approval.amountRaw).toBe(500_000_000n);
      expect(approval.amountHuman).toBe("50.0000000");
      expect(approval.expirationLedger).toBe(999999);
    }

    // Check summary includes both
    expect(result.summary).toContain("Transfer");
    expect(result.summary).toContain("USDC");
    expect(result.summary).toContain("Approve");
  });

  it("returns ok:false when simulation fails", async () => {
    vi.mocked(simulate).mockResolvedValue(
      mockSimFailure("host invocation failed"),
    );

    const result = await previewTransaction(
      MOCK_TX_XDR,
      "https://mock-rpc.example.com",
      {
        networkPassphrase: "Test SDF Network ; September 2015",
      },
    );

    expect(result.ok).toBe(false);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0].code).toBe("SIMULATION_FAILED");
    expect(result.warnings[0].severity).toBe("critical");
    expect(result.actions).toHaveLength(0);
  });

  it("emits UNKNOWN_TOKEN when token resolver returns null", async () => {
    const transferEntry = makeAuthEntry(
      makeContractFn(CONTRACT, "transfer", [
        makeAddrVal(ALICE),
        makeAddrVal(BOB),
        makeI128Val(100n),
      ]),
    );

    vi.mocked(simulate).mockResolvedValue(
      mockSimSuccess([transferEntry]),
    );

    // Token resolver returns null
    vi.mocked(TokenResolver).prototype.resolve = vi
      .fn()
      .mockResolvedValue(null);

    const result = await previewTransaction(
      MOCK_TX_XDR,
      "https://mock-rpc.example.com",
      {
        networkPassphrase: "Test SDF Network ; September 2015",
      },
    );

    expect(result.ok).toBe(true);
    expect(result.warnings.some((w) => w.code === "UNKNOWN_TOKEN")).toBe(true);

    const transfer = result.actions[0];
    if (transfer.type === "token_transfer") {
      expect(transfer.assetCode).toBeNull();
      expect(transfer.amountHuman).toBe("100");
    }
  });

  it("detects unlimited approval", async () => {
    const I128_MAX = (1n << 127n) - 1n;

    const approvalEntry = makeAuthEntry(
      makeContractFn(CONTRACT, "approve", [
        makeAddrVal(ALICE),
        makeAddrVal(BOB),
        makeI128Val(I128_MAX),
        xdr.ScVal.scvU32(999999),
      ]),
    );

    vi.mocked(simulate).mockResolvedValue(
      mockSimSuccess([approvalEntry]),
    );

    vi.mocked(TokenResolver).prototype.resolve = vi
      .fn()
      .mockResolvedValue({ assetCode: "USDC", decimals: 7 });

    const result = await previewTransaction(
      MOCK_TX_XDR,
      "https://mock-rpc.example.com",
      {
        networkPassphrase: "Test SDF Network ; September 2015",
      },
    );

    expect(result.ok).toBe(true);
    expect(
      result.warnings.some((w) => w.code === "UNLIMITED_APPROVAL"),
    ).toBe(true);
    expect(
      result.warnings.find((w) => w.code === "UNLIMITED_APPROVAL")?.severity,
    ).toBe("critical");

    const approval = result.actions[0];
    expect(approval.type).toBe("token_approval");
    if (approval.type === "token_approval") {
      expect(approval.amountHuman).toBe("unlimited");
    }

    expect(result.summary).toContain("Approve unlimited USDC");
  });

  it("shows 'unlimited' for an unlimited approval even when the token cannot be resolved", async () => {
    const I128_MAX = (1n << 127n) - 1n;

    const approvalEntry = makeAuthEntry(
      makeContractFn(CONTRACT, "approve", [
        makeAddrVal(ALICE),
        makeAddrVal(BOB),
        makeI128Val(I128_MAX),
        xdr.ScVal.scvU32(999999),
      ]),
    );

    vi.mocked(simulate).mockResolvedValue(mockSimSuccess([approvalEntry]));
    vi.mocked(TokenResolver).prototype.resolve = vi
      .fn()
      .mockResolvedValue(null);

    const result = await previewTransaction(
      MOCK_TX_XDR,
      "https://mock-rpc.example.com",
      {
        networkPassphrase: "Test SDF Network ; September 2015",
      },
    );

    const approval = result.actions[0];
    if (approval.type === "token_approval") {
      expect(approval.amountHuman).toBe("unlimited");
    }
    expect(result.summary).toContain("Approve unlimited");
  });

  it("does not show 'unlimited' for an approval just below i128 max", async () => {
    const JUST_BELOW_MAX = (1n << 127n) - 2n;

    const approvalEntry = makeAuthEntry(
      makeContractFn(CONTRACT, "approve", [
        makeAddrVal(ALICE),
        makeAddrVal(BOB),
        makeI128Val(JUST_BELOW_MAX),
        xdr.ScVal.scvU32(999999),
      ]),
    );

    vi.mocked(simulate).mockResolvedValue(mockSimSuccess([approvalEntry]));
    vi.mocked(TokenResolver).prototype.resolve = vi
      .fn()
      .mockResolvedValue({ assetCode: "USDC", decimals: 7 });

    const result = await previewTransaction(
      MOCK_TX_XDR,
      "https://mock-rpc.example.com",
      {
        networkPassphrase: "Test SDF Network ; September 2015",
      },
    );

    const approval = result.actions[0];
    if (approval.type === "token_approval") {
      expect(approval.amountHuman).not.toBe("unlimited");
    }
  });

  it("emits SUSPICIOUS_TOKEN_SYMBOL when the token resolver flags a contract", async () => {
    const transferEntry = makeAuthEntry(
      makeContractFn(CONTRACT, "transfer", [
        makeAddrVal(ALICE),
        makeAddrVal(BOB),
        makeI128Val(100n),
      ]),
    );

    vi.mocked(simulate).mockResolvedValue(mockSimSuccess([transferEntry]));
    vi.mocked(TokenResolver).prototype.resolve = vi
      .fn()
      .mockResolvedValue({ assetCode: "USDC", decimals: 7 }); // already-sanitised value
    vi.mocked(TokenResolver).prototype.isSuspicious = vi.fn().mockReturnValue(true);

    const result = await previewTransaction(
      MOCK_TX_XDR,
      "https://mock-rpc.example.com",
      { networkPassphrase: "Test SDF Network ; September 2015" },
    );

    expect(result.ok).toBe(true);
    const warning = result.warnings.find((w) => w.code === "SUSPICIOUS_TOKEN_SYMBOL");
    expect(warning).toBeDefined();
    expect(warning?.severity).toBe("warn");
    expect(warning?.actionIndex).toBe(0);
    expect(warning?.message).toContain(CONTRACT);
  });

  it("does not emit SUSPICIOUS_TOKEN_SYMBOL for a clean symbol", async () => {
    const transferEntry = makeAuthEntry(
      makeContractFn(CONTRACT, "transfer", [
        makeAddrVal(ALICE),
        makeAddrVal(BOB),
        makeI128Val(100n),
      ]),
    );

    vi.mocked(simulate).mockResolvedValue(mockSimSuccess([transferEntry]));
    vi.mocked(TokenResolver).prototype.resolve = vi
      .fn()
      .mockResolvedValue({ assetCode: "USDC", decimals: 7 });
    vi.mocked(TokenResolver).prototype.isSuspicious = vi.fn().mockReturnValue(false);

    const result = await previewTransaction(
      MOCK_TX_XDR,
      "https://mock-rpc.example.com",
      { networkPassphrase: "Test SDF Network ; September 2015" },
    );

    expect(result.warnings.some((w) => w.code === "SUSPICIOUS_TOKEN_SYMBOL")).toBe(false);
  });
});
