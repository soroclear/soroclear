/**
 * Locks the public API surface against the built entry point (dist/index.js),
 * not the TypeScript source, so an accidental export addition or removal
 * fails CI. Run `pnpm build` before this test (CI always builds first).
 */
import { describe, it, expect } from "vitest";
import * as pkg from "../dist/index.js";
import type {
  Action,
  ContractCall,
  CredentialInfo,
  PreviewOptions,
  PreviewResult,
  TokenApproval,
  TokenMeta,
  TokenTransfer,
  UnknownAction,
  Warning,
  WarningCode,
} from "../dist/index.js";

// Type-only reference: fails to compile if any of these type exports is
// missing from dist/index.d.ts. Exported so it counts as "used".
export type TypeExportCheck = [
  Action,
  ContractCall,
  CredentialInfo,
  PreviewOptions,
  PreviewResult,
  TokenApproval,
  TokenMeta,
  TokenTransfer,
  UnknownAction,
  Warning,
  WarningCode,
];

const EXPECTED_VALUE_EXPORTS = [
  "analyzeWarnings",
  "decodeI128",
  "formatAmount",
  "previewTransaction",
  "walkAuthEntries",
].sort();

describe("public API surface (dist/index.js)", () => {
  it("exports exactly the intended runtime values", () => {
    expect(Object.keys(pkg).sort()).toEqual(EXPECTED_VALUE_EXPORTS);
  });

  it("does not export internals", () => {
    expect(Object.keys(pkg)).not.toContain("TokenResolver");
    expect(Object.keys(pkg)).not.toContain("classifyCall");
  });

  it("previewTransaction is callable", () => {
    expect(typeof pkg.previewTransaction).toBe("function");
  });

  it("decodeI128 and formatAmount are callable and correct", () => {
    expect(pkg.formatAmount(10_000_000n, 7)).toBe("1.0000000");
    expect(typeof pkg.decodeI128).toBe("function");
    expect(typeof pkg.walkAuthEntries).toBe("function");
    expect(typeof pkg.analyzeWarnings).toBe("function");
  });
});
