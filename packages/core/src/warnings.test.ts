import { describe, it, expect } from "vitest";
import type {
  TokenTransfer,
  TokenApproval,
  ContractCall,
} from "./types.js";
import type { CredentialInfo } from "./walker.js";
import { analyzeWarnings } from "./warnings.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const CONTRACT =
  "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";
const ALICE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const BOB = "GBWXTWBZ6G7FQWYAQ3WGYGLV2DIV7NUGMIMKFJSI5BS2XFW74ITPSOIE";

const I128_MAX = (1n << 127n) - 1n;

function makeTransfer(overrides: Partial<TokenTransfer> = {}): TokenTransfer {
  return {
    type: "token_transfer",
    function: "transfer",
    contractId: CONTRACT,
    assetCode: "USDC",
    from: ALICE,
    to: BOB,
    amountRaw: 10_000_000n,
    amountHuman: "1.0000000",
    decimals: 7,
    depth: 0,
    ...overrides,
  };
}

function makeApproval(overrides: Partial<TokenApproval> = {}): TokenApproval {
  return {
    type: "token_approval",
    function: "approve",
    contractId: CONTRACT,
    assetCode: "USDC",
    from: ALICE,
    spender: BOB,
    amountRaw: 100_000_000n,
    amountHuman: "10.0000000",
    decimals: 7,
    expirationLedger: 500_000,
    depth: 0,
    ...overrides,
  };
}

function makeContractCall(
  overrides: Partial<ContractCall> = {},
): ContractCall {
  return {
    type: "contract_call",
    contractId: CONTRACT,
    function: "swap",
    args: [],
    subActions: [],
    depth: 0,
    ...overrides,
  };
}

function sourceAccountCred(): CredentialInfo {
  return { type: "source_account", address: null };
}

function addressCred(addr: string): CredentialInfo {
  return { type: "address", address: addr, signatureExpirationLedger: 999999 };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("analyzeWarnings", () => {
  // --- APPROVAL_LONG_EXPIRY ---

  describe("APPROVAL_LONG_EXPIRY", () => {
    it("warns when expirationLedger > currentLedger + 1_000_000", () => {
      const approval = makeApproval({
        expirationLedger: 2_000_001,
      });
      const warnings = analyzeWarnings(
        [approval],
        [sourceAccountCred()],
        { currentLedger: 1_000_000 },
      );
      expect(warnings.some((w) => w.code === "APPROVAL_LONG_EXPIRY")).toBe(true);
    });

    it("does NOT warn when expirationLedger === currentLedger + 1_000_000", () => {
      const approval = makeApproval({
        expirationLedger: 2_000_000,
      });
      const warnings = analyzeWarnings(
        [approval],
        [sourceAccountCred()],
        { currentLedger: 1_000_000 },
      );
      expect(warnings.some((w) => w.code === "APPROVAL_LONG_EXPIRY")).toBe(
        false,
      );
    });

    it("skips check when currentLedger is not provided", () => {
      const approval = makeApproval({
        expirationLedger: 999_999_999,
      });
      const warnings = analyzeWarnings(
        [approval],
        [sourceAccountCred()],
        {}, // no currentLedger
      );
      expect(warnings.some((w) => w.code === "APPROVAL_LONG_EXPIRY")).toBe(
        false,
      );
    });

    it("fires earlier when a custom smaller approvalLongExpiryLedgerDistance is set", () => {
      const approval = makeApproval({
        expirationLedger: 1_010_001,
      });
      const warnings = analyzeWarnings(
        [approval],
        [sourceAccountCred()],
        { currentLedger: 1_000_000, approvalLongExpiryLedgerDistance: 10_000 },
      );
      const w = warnings.find((item) => item.code === "APPROVAL_LONG_EXPIRY");
      expect(w).toBeDefined();
      expect(w!.message).toContain("10000");
    });

    it("does NOT fire when a custom larger approvalLongExpiryLedgerDistance allows the expiry", () => {
      const approval = makeApproval({
        expirationLedger: 2_500_000,
      });
      const warnings = analyzeWarnings(
        [approval],
        [sourceAccountCred()],
        { currentLedger: 1_000_000, approvalLongExpiryLedgerDistance: 2_000_000 },
      );
      expect(warnings.some((w) => w.code === "APPROVAL_LONG_EXPIRY")).toBe(
        false,
      );
    });
  });

  // --- LARGE_TRANSFER ---

  describe("LARGE_TRANSFER", () => {
    it("warns when amountRaw > default threshold (10^12)", () => {
      const transfer = makeTransfer({
        amountRaw: 10n ** 12n + 1n,
        amountHuman: "100000.0000001",
      });
      const warnings = analyzeWarnings(
        [transfer],
        [sourceAccountCred()],
      );
      expect(warnings.some((w) => w.code === "LARGE_TRANSFER")).toBe(true);
    });

    it("does NOT warn when amountRaw === default threshold (10^12)", () => {
      const transfer = makeTransfer({
        amountRaw: 10n ** 12n,
        amountHuman: "100000.0000000",
      });
      const warnings = analyzeWarnings(
        [transfer],
        [sourceAccountCred()],
      );
      expect(warnings.some((w) => w.code === "LARGE_TRANSFER")).toBe(false);
    });

    it("uses per-asset threshold when provided", () => {
      const transfer = makeTransfer({
        amountRaw: 1_000_0000000n, // 1000 USDC with 7 decimals
        amountHuman: "1000.0000000",
        assetCode: "USDC",
        decimals: 7,
      });
      const warnings = analyzeWarnings(
        [transfer],
        [sourceAccountCred()],
        { largeTransferThreshold: { USDC: "999" } },
      );
      expect(warnings.some((w) => w.code === "LARGE_TRANSFER")).toBe(true);
    });
  });

  // --- SELF_TRANSFER ---

  describe("SELF_TRANSFER", () => {
    it("warns when from === to", () => {
      const transfer = makeTransfer({ from: ALICE, to: ALICE });
      const warnings = analyzeWarnings(
        [transfer],
        [sourceAccountCred()],
      );
      const selfWarning = warnings.find((w) => w.code === "SELF_TRANSFER");
      expect(selfWarning).toBeDefined();
      expect(selfWarning!.severity).toBe("info");
    });

    it("does NOT warn when from !== to", () => {
      const transfer = makeTransfer({ from: ALICE, to: BOB });
      const warnings = analyzeWarnings(
        [transfer],
        [sourceAccountCred()],
      );
      expect(warnings.some((w) => w.code === "SELF_TRANSFER")).toBe(false);
    });
  });

  // --- STATE_EXPIRY_RISK ---

  describe("STATE_EXPIRY_RISK", () => {
    it("warns at depth >= 3 when contract is not trusted", () => {
      const deepAction = makeTransfer({ depth: 3 });
      const warnings = analyzeWarnings(
        [deepAction],
        [sourceAccountCred()],
      );
      expect(warnings.some((w) => w.code === "STATE_EXPIRY_RISK")).toBe(true);
    });

    it("does NOT warn at depth >= 3 when contract IS trusted", () => {
      const deepAction = makeTransfer({ depth: 3, contractId: CONTRACT });
      const warnings = analyzeWarnings(
        [deepAction],
        [sourceAccountCred()],
        { trustedContracts: [CONTRACT] },
      );
      expect(warnings.some((w) => w.code === "STATE_EXPIRY_RISK")).toBe(false);
    });

    it("does NOT warn at depth < 3", () => {
      const shallowAction = makeTransfer({ depth: 2 });
      const warnings = analyzeWarnings(
        [shallowAction],
        [sourceAccountCred()],
      );
      expect(warnings.some((w) => w.code === "STATE_EXPIRY_RISK")).toBe(false);
    });

    it("warns for contract_call at depth >= 3", () => {
      const deepCall = makeContractCall({ depth: 4 });
      const warnings = analyzeWarnings(
        [deepCall],
        [sourceAccountCred()],
      );
      expect(warnings.some((w) => w.code === "STATE_EXPIRY_RISK")).toBe(true);
    });
  });

  // --- UNLIMITED_APPROVAL ---

  describe("UNLIMITED_APPROVAL", () => {
    it("warns on i128 max approval", () => {
      const approval = makeApproval({ amountRaw: I128_MAX });
      const warnings = analyzeWarnings(
        [approval],
        [sourceAccountCred()],
      );
      const unlimWarning = warnings.find(
        (w) => w.code === "UNLIMITED_APPROVAL",
      );
      expect(unlimWarning).toBeDefined();
      expect(unlimWarning!.severity).toBe("critical");
    });

    it("does NOT warn for large but sub-max approval", () => {
      const approval = makeApproval({ amountRaw: I128_MAX - 1n });
      const warnings = analyzeWarnings(
        [approval],
        [sourceAccountCred()],
      );
      expect(warnings.some((w) => w.code === "UNLIMITED_APPROVAL")).toBe(false);
    });
  });

  // --- UNKNOWN_TOKEN ---

  describe("UNKNOWN_TOKEN", () => {
    it("warns when assetCode is null", () => {
      const transfer = makeTransfer({ assetCode: null });
      const warnings = analyzeWarnings(
        [transfer],
        [sourceAccountCred()],
      );
      expect(warnings.some((w) => w.code === "UNKNOWN_TOKEN")).toBe(true);
    });

    it("does NOT warn when assetCode is set", () => {
      const transfer = makeTransfer({ assetCode: "USDC" });
      const warnings = analyzeWarnings(
        [transfer],
        [sourceAccountCred()],
      );
      expect(warnings.some((w) => w.code === "UNKNOWN_TOKEN")).toBe(false);
    });
  });

  // --- MULTIPLE_SIGNERS ---

  describe("MULTIPLE_SIGNERS", () => {
    it("warns when >1 distinct address credentials", () => {
      const transfer = makeTransfer();
      const warnings = analyzeWarnings(
        [transfer],
        [addressCred(ALICE), addressCred(BOB)],
      );
      expect(warnings.some((w) => w.code === "MULTIPLE_SIGNERS")).toBe(true);
    });

    it("does NOT warn for single address credential", () => {
      const transfer = makeTransfer();
      const warnings = analyzeWarnings(
        [transfer],
        [addressCred(ALICE)],
      );
      expect(warnings.some((w) => w.code === "MULTIPLE_SIGNERS")).toBe(false);
    });

    it("does NOT warn for source-account credentials only", () => {
      const transfer = makeTransfer();
      const warnings = analyzeWarnings(
        [transfer],
        [sourceAccountCred(), sourceAccountCred()],
      );
      expect(warnings.some((w) => w.code === "MULTIPLE_SIGNERS")).toBe(false);
    });
  });

  // --- Interaction: multiple warnings from one action ---

  describe("multi-warning interaction", () => {
    it("fires UNLIMITED_APPROVAL + APPROVAL_LONG_EXPIRY + UNKNOWN_TOKEN simultaneously", () => {
      const approval = makeApproval({
        amountRaw: I128_MAX,
        assetCode: null,
        expirationLedger: 3_000_000,
      });
      const warnings = analyzeWarnings(
        [approval],
        [sourceAccountCred()],
        { currentLedger: 1_000_000 },
      );

      const codes = warnings.map((w) => w.code);
      expect(codes).toContain("UNLIMITED_APPROVAL");
      expect(codes).toContain("APPROVAL_LONG_EXPIRY");
      expect(codes).toContain("UNKNOWN_TOKEN");
    });

    it("fires SELF_TRANSFER + LARGE_TRANSFER simultaneously", () => {
      const transfer = makeTransfer({
        from: ALICE,
        to: ALICE,
        amountRaw: 10n ** 12n + 1n,
        amountHuman: "100000.0000001",
      });
      const warnings = analyzeWarnings(
        [transfer],
        [sourceAccountCred()],
      );

      const codes = warnings.map((w) => w.code);
      expect(codes).toContain("SELF_TRANSFER");
      expect(codes).toContain("LARGE_TRANSFER");
    });
  });

  // --- existingWarnings pass-through ---

  describe("existingWarnings", () => {
    it("preserves warnings from decoding (e.g. BURN_DETECTED)", () => {
      const transfer = makeTransfer();
      const existing = [
        {
          code: "BURN_DETECTED" as const,
          message: "burn detected",
          severity: "warn" as const,
          actionIndex: 0,
        },
      ];
      const warnings = analyzeWarnings(
        [transfer],
        [sourceAccountCred()],
        {},
        existing,
      );
      expect(warnings.some((w) => w.code === "BURN_DETECTED")).toBe(true);
    });
  });
});
