import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { xdr, Address, Keypair } from "@stellar/stellar-sdk";
import { classifyCall } from "./classifier.js";
import type { ClassifyContext } from "./classifier.js";

const I128_MIN = -(1n << 127n);
const I128_MAX = (1n << 127n) - 1n;

const SAMPLE_ADDRESSES = [
  Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1)).publicKey(),
  Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2)).publicKey(),
  Keypair.fromRawEd25519Seed(Buffer.alloc(32, 3)).publicKey(),
];

const SAMPLE_CONTRACT_ID = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

function encodeI128(value: bigint): xdr.ScVal {
  const hi = value >> 64n;
  const lo = value & 0xffff_ffff_ffff_ffffn;
  return xdr.ScVal.scvI128(new xdr.Int128Parts({ hi, lo }));
}

const arbAddress = fc.constantFrom(...SAMPLE_ADDRESSES);
const arbAddressScVal = arbAddress.map((addr) => Address.fromString(addr).toScVal());
const arbI128 = fc.bigInt({ min: I128_MIN, max: I128_MAX });
const arbI128ScVal = arbI128.map(encodeI128);
const arbU32 = fc.integer({ min: 0, max: 0xffffffff });
const arbU32ScVal = arbU32.map((n) => xdr.ScVal.scvU32(n));
const arbI32ScVal = fc
  .integer({ min: -0x80000000, max: 0x7fffffff })
  .map((n) => xdr.ScVal.scvI32(n));
const arbBoolScVal = fc.boolean().map((b) => xdr.ScVal.scvBool(b));
const arbVoidScVal = fc.constant(xdr.ScVal.scvVoid());
const arbStringScVal = fc.string({ maxLength: 32 }).map((s) => xdr.ScVal.scvString(s));
const arbSymbolScVal = fc.string({ maxLength: 24 }).map((s) => xdr.ScVal.scvSymbol(s));
const arbBytesScVal = fc
  .uint8Array({ maxLength: 32 })
  .map((bytes) => xdr.ScVal.scvBytes(Buffer.from(bytes)));

const arbNonAddressScVal = fc.oneof(
  arbI128ScVal,
  arbU32ScVal,
  arbI32ScVal,
  arbBoolScVal,
  arbVoidScVal,
  arbStringScVal,
  arbSymbolScVal,
  arbBytesScVal,
);

const arbScVal = fc.oneof(arbAddressScVal, arbNonAddressScVal);

const arbFnName = fc.oneof(
  fc.constantFrom("transfer", "transfer_from", "approve", "burn", "burn_from"),
  fc.string({ maxLength: 32 }),
);

const arbDepth = fc.integer({ min: 0, max: 10 });

describe("classifyCall: property-based tests", () => {
  it("never throws and always returns a well-typed Action for arbitrary function names and ScVal arrays", () => {
    fc.assert(
      fc.property(
        arbFnName,
        fc.array(arbScVal, { minLength: 0, maxLength: 8 }),
        arbDepth,
        (fnName, args, depth) => {
          const ctx: ClassifyContext = { warnings: [], actionIndex: 0 };
          const action = classifyCall(SAMPLE_CONTRACT_ID, fnName, args, depth, ctx);

          expect(["token_transfer", "token_approval", "contract_call"]).toContain(action.type);
          expect(action.depth).toBe(depth);
          if (action.type !== "unknown") {
            expect(action.contractId).toBe(SAMPLE_CONTRACT_ID);
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it("classifies every valid transfer(Address, Address, i128) as token_transfer with exact decoded amount", () => {
    fc.assert(
      fc.property(arbAddress, arbAddress, arbI128, arbDepth, (from, to, amount, depth) => {
        const ctx: ClassifyContext = { warnings: [], actionIndex: 0 };
        const args = [
          Address.fromString(from).toScVal(),
          Address.fromString(to).toScVal(),
          encodeI128(amount),
        ];
        const action = classifyCall(SAMPLE_CONTRACT_ID, "transfer", args, depth, ctx);

        expect(action.type).toBe("token_transfer");
        if (action.type === "token_transfer") {
          expect(action.function).toBe("transfer");
          expect(action.from).toBe(from);
          expect(action.to).toBe(to);
          expect(action.amountRaw).toBe(amount);
        }
        expect(ctx.warnings).toHaveLength(0);
      }),
      { numRuns: 150 },
    );
  });

  it("classifies every valid transfer_from(Address, Address, Address, i128) as token_transfer", () => {
    fc.assert(
      fc.property(
        arbAddress,
        arbAddress,
        arbAddress,
        arbI128,
        arbDepth,
        (spender, from, to, amount, depth) => {
          const ctx: ClassifyContext = { warnings: [], actionIndex: 0 };
          const args = [
            Address.fromString(spender).toScVal(),
            Address.fromString(from).toScVal(),
            Address.fromString(to).toScVal(),
            encodeI128(amount),
          ];
          const action = classifyCall(SAMPLE_CONTRACT_ID, "transfer_from", args, depth, ctx);

          expect(action.type).toBe("token_transfer");
          if (action.type === "token_transfer") {
            expect(action.function).toBe("transfer_from");
            expect(action.from).toBe(from);
            expect(action.to).toBe(to);
            expect(action.amountRaw).toBe(amount);
          }
          expect(ctx.warnings).toHaveLength(0);
        },
      ),
      { numRuns: 150 },
    );
  });

  it("classifies every valid approve(Address, Address, i128, u32) as token_approval", () => {
    fc.assert(
      fc.property(
        arbAddress,
        arbAddress,
        arbI128,
        arbU32,
        arbDepth,
        (from, spender, amount, expirationLedger, depth) => {
          const ctx: ClassifyContext = { warnings: [], actionIndex: 0 };
          const args = [
            Address.fromString(from).toScVal(),
            Address.fromString(spender).toScVal(),
            encodeI128(amount),
            xdr.ScVal.scvU32(expirationLedger),
          ];
          const action = classifyCall(SAMPLE_CONTRACT_ID, "approve", args, depth, ctx);

          expect(action.type).toBe("token_approval");
          if (action.type === "token_approval") {
            expect(action.function).toBe("approve");
            expect(action.from).toBe(from);
            expect(action.spender).toBe(spender);
            expect(action.amountRaw).toBe(amount);
            expect(action.expirationLedger).toBe(expirationLedger);
          }
          expect(ctx.warnings).toHaveLength(0);
        },
      ),
      { numRuns: 150 },
    );
  });

  it("falls back to contract_call with UNKNOWN_INVOCATION when SEP-41 calls have malformed args", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("transfer", "transfer_from", "approve"),
        fc.array(arbNonAddressScVal, { minLength: 0, maxLength: 6 }),
        (fnName, args) => {
          const ctx: ClassifyContext = { warnings: [], actionIndex: 2 };
          const action = classifyCall(SAMPLE_CONTRACT_ID, fnName, args, 0, ctx);

          expect(action.type).toBe("contract_call");
          expect(ctx.warnings.some((w) => w.code === "UNKNOWN_INVOCATION")).toBe(true);
        },
      ),
      { numRuns: 150 },
    );
  });

  it("always emits BURN_DETECTED for burn and burn_from regardless of arguments", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("burn", "burn_from"),
        fc.array(arbScVal, { minLength: 0, maxLength: 6 }),
        (fnName, args) => {
          const ctx: ClassifyContext = { warnings: [], actionIndex: 1 };
          const action = classifyCall(SAMPLE_CONTRACT_ID, fnName, args, 0, ctx);

          expect(action.type).toBe("contract_call");
          expect(ctx.warnings.some((w) => w.code === "BURN_DETECTED")).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });
});
