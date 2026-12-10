import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { xdr } from "@stellar/stellar-sdk";
import { decodeI128, formatAmount } from "./amounts.js";

// ---------------------------------------------------------------------------
// Seeded PRNG (mulberry32) — retained for deterministic reproducibility
// alongside fast-check property-based tests (with shrinking).
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SEED = 0xc0ffee;
const SAMPLE_COUNT = 1000;

function randomUint64(rng: () => number): bigint {
  const hi32 = BigInt(Math.floor(rng() * 0x100000000));
  const lo32 = BigInt(Math.floor(rng() * 0x100000000));
  return (hi32 << 32n) | lo32;
}

/** A uniformly-distributed random i128, built the same way decodeI128 combines hi/lo. */
function randomI128(rng: () => number): bigint {
  let hi = randomUint64(rng);
  if (hi >= 1n << 63n) hi -= 1n << 64n; // reinterpret as signed 64-bit
  const lo = randomUint64(rng);
  return (hi << 64n) | lo;
}

/**
 * Inverse of decodeI128: split a bigint into signed-hi/unsigned-lo
 * Int128Parts, the same split the XDR format itself uses.
 */
function encodeI128(value: bigint): xdr.ScVal {
  const hi = value >> 64n;
  const lo = value & 0xffff_ffff_ffff_ffffn;
  return xdr.ScVal.scvI128(new xdr.Int128Parts({ hi, lo }));
}

/**
 * Independent inverse of formatAmount, for round-trip assertions. Does not
 * reuse any of formatAmount's internals.
 */
function parseFormatted(formatted: string, decimals: number): bigint {
  const negative = formatted.startsWith("-");
  const unsigned = negative ? formatted.slice(1) : formatted;

  let value: bigint;
  if (decimals === 0) {
    value = BigInt(unsigned);
  } else {
    const dotIndex = unsigned.indexOf(".");
    if (dotIndex === -1) {
      throw new Error(`Expected a decimal point in "${formatted}"`);
    }
    const wholeStr = unsigned.slice(0, dotIndex);
    const fracStr = unsigned.slice(dotIndex + 1);
    if (fracStr.length !== decimals) {
      throw new Error(
        `Expected ${decimals} fractional digits in "${formatted}", got ${fracStr.length}`,
      );
    }
    value = BigInt(wholeStr) * 10n ** BigInt(decimals) + BigInt(fracStr);
  }

  return negative ? -value : value;
}

const I128_MIN = -(1n << 127n);
const I128_MAX = (1n << 127n) - 1n;

const EDGE_VALUES: bigint[] = [
  0n,
  1n,
  -1n,
  (1n << 63n) - 1n,
  1n << 63n,
  1n << 64n,
  (1n << 64n) + 1n,
  I128_MIN,
  I128_MAX,
];

const RANDOM_VALUES: bigint[] = (() => {
  const rng = mulberry32(SEED);
  const values: bigint[] = [];
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    values.push(randomI128(rng));
  }
  return values;
})();

const ALL_VALUES = [...EDGE_VALUES, ...RANDOM_VALUES];

const arbI128 = fc.bigInt({ min: I128_MIN, max: I128_MAX });
const arbDecimals = fc.integer({ min: 0, max: 18 });

describe("decodeI128: encode/decode round trip", () => {
  it.each(EDGE_VALUES.map((v) => [v.toString(), v] as const))(
    "round-trips edge value %s",
    (_label, value) => {
      expect(decodeI128(encodeI128(value))).toBe(value);
    },
  );

  it(`round-trips ${SAMPLE_COUNT} seeded random i128 values (seed ${SEED})`, () => {
    for (const value of RANDOM_VALUES) {
      expect(value).toBeGreaterThanOrEqual(I128_MIN);
      expect(value).toBeLessThanOrEqual(I128_MAX);
      expect(decodeI128(encodeI128(value))).toBe(value);
    }
  });

  it("property: decodeI128(encodeI128(x)) === x for arbitrary i128 values", () => {
    fc.assert(
      fc.property(arbI128, (value) => {
        expect(decodeI128(encodeI128(value))).toBe(value);
      }),
      {
        numRuns: 250,
        examples: EDGE_VALUES.map((v) => [v] as [bigint]),
      },
    );
  });
});

describe("formatAmount: round-trip invariant", () => {
  const DECIMALS_RANGE = Array.from({ length: 19 }, (_, i) => i); // 0..18

  it("parsing formatAmount's output recovers the original value, for every value and every decimals in 0..18", () => {
    for (const decimals of DECIMALS_RANGE) {
      for (const value of ALL_VALUES) {
        const formatted = formatAmount(value, decimals);
        const recovered = parseFormatted(formatted, decimals);
        expect(recovered, `formatAmount(${value}n, ${decimals}) -> "${formatted}"`).toBe(value);
      }
    }
  });

  it("never produces a fractional part longer or shorter than `decimals`", () => {
    for (const decimals of DECIMALS_RANGE) {
      if (decimals === 0) continue;
      for (const value of EDGE_VALUES) {
        const formatted = formatAmount(value, decimals);
        const unsigned = formatted.startsWith("-") ? formatted.slice(1) : formatted;
        const fracStr = unsigned.slice(unsigned.indexOf(".") + 1);
        expect(fracStr).toHaveLength(decimals);
      }
    }
  });

  it("property: parseFormatted(formatAmount(x, d), d) === x and exact fractional length", () => {
    const edgeExamples: [bigint, number][] = EDGE_VALUES.flatMap((v) => [
      [v, 0],
      [v, 7],
      [v, 18],
    ]);
    fc.assert(
      fc.property(arbI128, arbDecimals, (value, decimals) => {
        const formatted = formatAmount(value, decimals);
        expect(parseFormatted(formatted, decimals)).toBe(value);
        if (decimals > 0) {
          const unsigned = formatted.startsWith("-") ? formatted.slice(1) : formatted;
          const fracStr = unsigned.slice(unsigned.indexOf(".") + 1);
          expect(fracStr).toHaveLength(decimals);
        } else {
          expect(formatted).not.toContain(".");
        }
      }),
      {
        numRuns: 300,
        examples: edgeExamples,
      },
    );
  });
});
