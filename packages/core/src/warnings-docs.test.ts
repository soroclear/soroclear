import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { WarningCode } from "./types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const WARNINGS_DOC_PATH = resolve(__dirname, "../../../docs/WARNINGS.md");

/**
 * Mirrors the WarningCode union from types.ts. TypeScript's exhaustiveness
 * checking on the Record below fails to compile if a code is added to or
 * removed from the union here, so this list cannot silently go stale —
 * unlike a plain string array, which could.
 */
const ALL_WARNING_CODES: Record<WarningCode, true> = {
  UNLIMITED_APPROVAL: true,
  APPROVAL_LONG_EXPIRY: true,
  UNKNOWN_TOKEN: true,
  UNKNOWN_INVOCATION: true,
  DEEP_NESTING: true,
  MULTIPLE_SIGNERS: true,
  SIMULATION_FAILED: true,
  LARGE_TRANSFER: true,
  BURN_DETECTED: true,
  SELF_TRANSFER: true,
  STATE_EXPIRY_RISK: true,
  SUSPICIOUS_TOKEN_SYMBOL: true,
};

describe("docs/WARNINGS.md stays in sync with WarningCode", () => {
  it("documents every WarningCode as a heading", () => {
    const doc = readFileSync(WARNINGS_DOC_PATH, "utf-8");
    const missing = Object.keys(ALL_WARNING_CODES).filter(
      (code) => !doc.includes(`## \`${code}\``),
    );
    expect(missing).toEqual([]);
  });
});
