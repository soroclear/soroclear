import { xdr } from "@stellar/stellar-sdk";

/** i128 max = 2^127 - 1. An approval for this amount is treated as unlimited. */
export const I128_MAX = (1n << 127n) - 1n;

/**
 * Decode an i128 ScVal into a bigint.
 *
 * The Stellar XDR represents i128 as two parts:
 *   - hi: signed 64-bit (the upper 64 bits)
 *   - lo: unsigned 64-bit (the lower 64 bits)
 *
 * Combined: value = (hi << 64) | lo
 */
export function decodeI128(scVal: xdr.ScVal): bigint {
  if (scVal.type !== "scvI128") {
    throw new Error(`Expected scvI128, got ${scVal.type}`);
  }

  const parts = scVal.value as xdr.Int128Parts;
  const hi = BigInt(parts.hi);
  const lo = BigInt(parts.lo);

  // lo is unsigned 64-bit, hi is signed 64-bit
  // If lo came from a Uint64 it's already non-negative.
  // Combine: (hi << 64) | lo
  // We need lo to be treated as unsigned, so mask it.
  const loUnsigned = lo & 0xffff_ffff_ffff_ffffn;
  return (hi << 64n) | loUnsigned;
}

/**
 * Format a raw bigint amount with the given number of decimal places.
 *
 * Uses pure integer arithmetic — no floating-point.
 *
 * Examples:
 *   formatAmount(10000000n, 7) → "1.0000000"
 *   formatAmount(0n, 7)        → "0.0000000"
 *   formatAmount(100n, 0)      → "100"
 *   formatAmount(-500n, 2)     → "-5.00"
 */
export function formatAmount(raw: bigint, decimals: number): string {
  if (decimals < 0 || !Number.isInteger(decimals)) {
    throw new Error(`Invalid decimals: ${decimals}`);
  }

  if (decimals === 0) {
    return raw.toString();
  }

  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  const divisor = 10n ** BigInt(decimals);
  const wholePart = abs / divisor;
  const fractionalPart = abs % divisor;

  const fracStr = fractionalPart.toString().padStart(decimals, "0");
  const formatted = `${wholePart}.${fracStr}`;

  return negative ? `-${formatted}` : formatted;
}
