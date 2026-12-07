import { describe, it, expect } from "vitest";
import type {
  Action,
  TokenTransfer,
  TokenApproval,
  ContractCall,
  UnknownAction,
  Warning,
} from "./types.js";

describe("Type definitions", () => {
  it("Action discriminated union narrows on type field", () => {
    const transfer: TokenTransfer = {
      type: "token_transfer",
      function: "transfer",
      contractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
      assetCode: "USDC",
      from: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
      to: "GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
      amountRaw: 10000000n,
      amountHuman: "1.0000000",
      decimals: 7,
      depth: 0,
    };

    const action: Action = transfer;
    expect(action.type).toBe("token_transfer");

    // Type narrowing check
    if (action.type === "token_transfer") {
      expect(action.from).toBeDefined();
      expect(action.to).toBeDefined();
      expect(action.amountRaw).toBe(10000000n);
    }
  });

  it("Warning type has required fields", () => {
    const warning: Warning = {
      code: "UNLIMITED_APPROVAL",
      message: "This approval grants unlimited spending",
      severity: "critical",
      actionIndex: 0,
    };

    expect(warning.severity).toBe("critical");
    expect(warning.actionIndex).toBe(0);
  });

  it("ContractCall can contain nested subActions", () => {
    const inner: TokenTransfer = {
      type: "token_transfer",
      function: "transfer",
      contractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
      assetCode: null,
      from: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
      to: "GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
      amountRaw: 500n,
      amountHuman: "500",
      decimals: 0,
      depth: 1,
    };

    const call: ContractCall = {
      type: "contract_call",
      contractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
      function: "swap",
      args: [],
      subActions: [inner],
      depth: 0,
    };

    expect(call.subActions).toHaveLength(1);
    expect(call.subActions[0].type).toBe("token_transfer");
  });

  it("UnknownAction captures raw XDR", () => {
    const unknown: UnknownAction = {
      type: "unknown",
      reason: "Unrecognised invocation function type",
      rawXdr: "AAAAAA==",
      depth: 0,
    };

    expect(unknown.reason).toBeTruthy();
    expect(unknown.rawXdr).toBeTruthy();
  });

  it("TokenApproval includes expiration ledger", () => {
    const approval: TokenApproval = {
      type: "token_approval",
      function: "approve",
      contractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
      assetCode: "USDC",
      from: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
      spender: "GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
      amountRaw: 2n ** 127n - 1n,
      amountHuman: "unlimited",
      decimals: 7,
      expirationLedger: 999999999,
      depth: 0,
    };

    expect(approval.expirationLedger).toBeGreaterThan(0);
  });
});
