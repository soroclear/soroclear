import { describe, it, expect } from "vitest";
import { xdr } from "@stellar/stellar-sdk";
import { decodeI128, formatAmount } from "./amounts.js";

describe("decodeI128", () => {
  it("decodes a simple positive value", () => {
    const parts = new xdr.Int128Parts({ lo: 100n, hi: 0n });
    const val = xdr.ScVal.scvI128(parts);
    expect(decodeI128(val)).toBe(100n);
  });

  it("decodes zero", () => {
    const parts = new xdr.Int128Parts({ lo: 0n, hi: 0n });
    const val = xdr.ScVal.scvI128(parts);
    expect(decodeI128(val)).toBe(0n);
  });

  it("decodes a large value using hi bits", () => {
    // hi=1, lo=0 means 2^64
    const parts = new xdr.Int128Parts({ lo: 0n, hi: 1n });
    const val = xdr.ScVal.scvI128(parts);
    expect(decodeI128(val)).toBe(1n << 64n);
  });

  it("decodes i128 max (2^127 - 1)", () => {
    const I128_MAX = (1n << 127n) - 1n;
    const hi = I128_MAX >> 64n;
    const lo = I128_MAX & 0xffff_ffff_ffff_ffffn;
    const parts = new xdr.Int128Parts({ lo, hi });
    const val = xdr.ScVal.scvI128(parts);
    expect(decodeI128(val)).toBe(I128_MAX);
  });

  it("decodes a negative value (hi is negative)", () => {
    // -1 in i128: hi=-1, lo=max_u64
    const parts = new xdr.Int128Parts({
      lo: 0xffff_ffff_ffff_ffffn,
      hi: -1n,
    });
    const val = xdr.ScVal.scvI128(parts);
    expect(decodeI128(val)).toBe(-1n);
  });

  it("throws on non-i128 ScVal", () => {
    const val = xdr.ScVal.scvU32(42);
    expect(() => decodeI128(val)).toThrow("Expected scvI128");
  });
});

describe("formatAmount", () => {
  it("formats with 7 decimals (Stellar standard)", () => {
    expect(formatAmount(10000000n, 7)).toBe("1.0000000");
  });

  it("formats zero with decimals", () => {
    expect(formatAmount(0n, 7)).toBe("0.0000000");
  });

  it("formats with 0 decimals", () => {
    expect(formatAmount(100n, 0)).toBe("100");
  });

  it("formats a fractional amount", () => {
    expect(formatAmount(1234567n, 7)).toBe("0.1234567");
  });

  it("formats a large amount", () => {
    expect(formatAmount(123456789_0000000n, 7)).toBe("123456789.0000000");
  });

  it("formats negative amount", () => {
    expect(formatAmount(-5_00n, 2)).toBe("-5.00");
  });

  it("pads fractional part correctly", () => {
    expect(formatAmount(1n, 7)).toBe("0.0000001");
  });

  it("throws on negative decimals", () => {
    expect(() => formatAmount(100n, -1)).toThrow("Invalid decimals");
  });
});
