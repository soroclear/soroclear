import { describe, it, expect } from "vitest";
import { sanitizeAssetSymbol } from "./tokens.js";

describe("sanitizeAssetSymbol", () => {
  it("passes a clean symbol through unchanged and marks it not suspicious", () => {
    const result = sanitizeAssetSymbol("USDC");
    expect(result.value).toBe("USDC");
    expect(result.suspicious).toBe(false);
  });

  it("strips a right-to-left override character (U+202E)", () => {
    // "USDC" with an RLO before it would render reversed in a naive UI.
    const spoofed = "‮USDC";
    const result = sanitizeAssetSymbol(spoofed);
    expect(result.value).toBe("USDC");
    expect(result.value).not.toContain("‮");
    expect(result.suspicious).toBe(true);
  });

  it("strips zero-width characters", () => {
    const spoofed = "US​D‌C‍﻿";
    const result = sanitizeAssetSymbol(spoofed);
    expect(result.value).toBe("USDC");
    expect(result.suspicious).toBe(true);
  });

  it("strips newline/control-character injection and collapses whitespace", () => {
    const spoofed = "USD\nC\tINJECTED";
    const result = sanitizeAssetSymbol(spoofed);
    expect(result.value).not.toContain("\n");
    expect(result.value).not.toContain("\t");
    // \n and \t are stripped by the control-char pass before whitespace
    // collapsing ever sees them, so no separating space is introduced.
    expect(result.value).toBe("USDCINJECTED");
    expect(result.suspicious).toBe(true);
  });

  it("truncates an over-long symbol to 12 characters and flags it", () => {
    const tooLong = "THISISNOTAREALSTELLARASSETCODE";
    const result = sanitizeAssetSymbol(tooLong);
    expect(result.value).toHaveLength(12);
    expect(result.value).toBe(tooLong.slice(0, 12));
    expect(result.suspicious).toBe(true);
  });

  it("flags an empty result as suspicious even with no visible change", () => {
    const result = sanitizeAssetSymbol("");
    expect(result.value).toBe("");
    expect(result.suspicious).toBe(true);
  });

  it("flags a symbol that becomes empty once invisible characters are stripped", () => {
    const result = sanitizeAssetSymbol("​​‮");
    expect(result.value).toBe("");
    expect(result.suspicious).toBe(true);
  });

  it("collapses internal whitespace runs to a single space", () => {
    const result = sanitizeAssetSymbol("US   DC");
    expect(result.value).toBe("US DC");
    expect(result.suspicious).toBe(true);
  });

  it("does not flag a symbol at exactly the 12-character limit", () => {
    const exactlyTwelve = "ABCDEFGHIJKL";
    const result = sanitizeAssetSymbol(exactlyTwelve);
    expect(result.value).toBe(exactlyTwelve);
    expect(result.suspicious).toBe(false);
  });
});
