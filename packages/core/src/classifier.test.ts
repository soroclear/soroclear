import { describe, it, expect } from "vitest";
import { xdr, Address } from "@stellar/stellar-sdk";
import { classifyCall, type ClassifyContext } from "./classifier.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const CONTRACT_ID =
  "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";
const ALICE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const BOB = "GBWXTWBZ6G7FQWYAQ3WGYGLV2DIV7NUGMIMKFJSI5BS2XFW74ITPSOIE";
const CAROL = "GBMBNFAU64NGVTSNUHWX46IAI67ZBY6PMJGYPD6UQENDCHCX72KYJS3A";

function makeAddrVal(addr: string): xdr.ScVal {
  return new Address(addr).toScVal();
}

function makeI128Val(amount: bigint): xdr.ScVal {
  const lo = amount & 0xffff_ffff_ffff_ffffn;
  const hi = amount >> 64n;
  return xdr.ScVal.scvI128(new xdr.Int128Parts({ lo, hi }));
}

function makeU32Val(value: number): xdr.ScVal {
  return xdr.ScVal.scvU32(value);
}

function freshCtx(): ClassifyContext {
  return { warnings: [], actionIndex: 0 };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("classifyCall", () => {
  describe("transfer", () => {
    it("classifies a valid transfer as TokenTransfer", () => {
      const ctx = freshCtx();
      const args = [makeAddrVal(ALICE), makeAddrVal(BOB), makeI128Val(100n)];
      const action = classifyCall(CONTRACT_ID, "transfer", args, 0, ctx);

      expect(action.type).toBe("token_transfer");
      if (action.type === "token_transfer") {
        expect(action.function).toBe("transfer");
        expect(action.from).toBe(ALICE);
        expect(action.to).toBe(BOB);
        expect(action.amountRaw).toBe(100n);
        expect(action.contractId).toBe(CONTRACT_ID);
        expect(action.depth).toBe(0);
      }
      expect(ctx.warnings).toHaveLength(0);
    });

    it("falls back to ContractCall if arg count is wrong", () => {
      const ctx = freshCtx();
      const args = [makeAddrVal(ALICE), makeI128Val(100n)]; // only 2 args
      const action = classifyCall(CONTRACT_ID, "transfer", args, 0, ctx);

      expect(action.type).toBe("contract_call");
      expect(ctx.warnings).toHaveLength(1);
      expect(ctx.warnings[0].code).toBe("UNKNOWN_INVOCATION");
    });

    it("falls back to ContractCall if arg types are wrong", () => {
      const ctx = freshCtx();
      const args = [
        makeAddrVal(ALICE),
        makeAddrVal(BOB),
        xdr.ScVal.scvU32(100), // should be i128
      ];
      const action = classifyCall(CONTRACT_ID, "transfer", args, 0, ctx);

      expect(action.type).toBe("contract_call");
      expect(ctx.warnings).toHaveLength(1);
    });
  });

  describe("transfer_from", () => {
    it("classifies a valid transfer_from as TokenTransfer", () => {
      const ctx = freshCtx();
      const args = [
        makeAddrVal(CAROL), // spender
        makeAddrVal(ALICE), // from
        makeAddrVal(BOB), // to
        makeI128Val(500n), // amount
      ];
      const action = classifyCall(
        CONTRACT_ID,
        "transfer_from",
        args,
        1,
        ctx,
      );

      expect(action.type).toBe("token_transfer");
      if (action.type === "token_transfer") {
        expect(action.function).toBe("transfer_from");
        expect(action.from).toBe(ALICE);
        expect(action.to).toBe(BOB);
        expect(action.amountRaw).toBe(500n);
        expect(action.depth).toBe(1);
      }
      expect(ctx.warnings).toHaveLength(0);
    });

    it("falls back to ContractCall with wrong arg count", () => {
      const ctx = freshCtx();
      const args = [makeAddrVal(ALICE), makeAddrVal(BOB), makeI128Val(100n)];
      const action = classifyCall(
        CONTRACT_ID,
        "transfer_from",
        args,
        0,
        ctx,
      );

      expect(action.type).toBe("contract_call");
      expect(ctx.warnings).toHaveLength(1);
    });
  });

  describe("approve", () => {
    it("classifies a valid approve as TokenApproval", () => {
      const ctx = freshCtx();
      const args = [
        makeAddrVal(ALICE), // from
        makeAddrVal(BOB), // spender
        makeI128Val(1000n), // amount
        makeU32Val(999999), // expirationLedger
      ];
      const action = classifyCall(CONTRACT_ID, "approve", args, 0, ctx);

      expect(action.type).toBe("token_approval");
      if (action.type === "token_approval") {
        expect(action.from).toBe(ALICE);
        expect(action.spender).toBe(BOB);
        expect(action.amountRaw).toBe(1000n);
        expect(action.expirationLedger).toBe(999999);
      }
      expect(ctx.warnings).toHaveLength(0);
    });

    it("falls back if expiration arg is not u32", () => {
      const ctx = freshCtx();
      const args = [
        makeAddrVal(ALICE),
        makeAddrVal(BOB),
        makeI128Val(1000n),
        makeI128Val(999n), // should be u32, not i128
      ];
      const action = classifyCall(CONTRACT_ID, "approve", args, 0, ctx);

      expect(action.type).toBe("contract_call");
      expect(ctx.warnings).toHaveLength(1);
    });
  });

  describe("burn / burn_from", () => {
    it("classifies valid burn as TokenBurn with decoded amount and BURN_DETECTED warning", () => {
      const ctx = freshCtx();
      const args = [makeAddrVal(ALICE), makeI128Val(100n)];
      const action = classifyCall(CONTRACT_ID, "burn", args, 0, ctx);

      expect(action.type).toBe("token_burn");
      if (action.type === "token_burn") {
        expect(action.function).toBe("burn");
        expect(action.from).toBe(ALICE);
        expect(action.amountRaw).toBe(100n);
        expect(action.contractId).toBe(CONTRACT_ID);
        expect(action.depth).toBe(0);
      }
      expect(ctx.warnings).toHaveLength(1);
      expect(ctx.warnings[0].code).toBe("BURN_DETECTED");
    });

    it("classifies valid burn_from as TokenBurn with decoded from/amount and BURN_DETECTED warning", () => {
      const ctx = freshCtx();
      const args = [
        makeAddrVal(CAROL), // spender
        makeAddrVal(ALICE), // from
        makeI128Val(500n),
      ];
      const action = classifyCall(CONTRACT_ID, "burn_from", args, 1, ctx);

      expect(action.type).toBe("token_burn");
      if (action.type === "token_burn") {
        expect(action.function).toBe("burn_from");
        expect(action.from).toBe(ALICE);
        expect(action.amountRaw).toBe(500n);
        expect(action.depth).toBe(1);
      }
      expect(ctx.warnings).toHaveLength(1);
      expect(ctx.warnings[0].code).toBe("BURN_DETECTED");
    });

    it("falls back to ContractCall on malformed burn args while keeping BURN_DETECTED", () => {
      const ctx = freshCtx();
      const args = [makeAddrVal(ALICE)];
      const action = classifyCall(CONTRACT_ID, "burn", args, 0, ctx);

      expect(action.type).toBe("contract_call");
      expect(ctx.warnings.map((w) => w.code)).toEqual([
        "BURN_DETECTED",
        "UNKNOWN_INVOCATION",
      ]);
    });
  });

  describe("unknown function", () => {
    it("classifies unknown functions as ContractCall", () => {
      const ctx = freshCtx();
      const args = [xdr.ScVal.scvU32(42)];
      const action = classifyCall(CONTRACT_ID, "swap", args, 0, ctx);

      expect(action.type).toBe("contract_call");
      if (action.type === "contract_call") {
        expect(action.function).toBe("swap");
        expect(action.args).toHaveLength(1);
        expect(action.args[0]).toBe(42);
      }
      expect(ctx.warnings).toHaveLength(0);
    });
  });
});
