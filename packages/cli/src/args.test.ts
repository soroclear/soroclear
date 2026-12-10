import { describe, it, expect } from "vitest";
import {
  parseArgs,
  resolveNetworkPassphrase,
  ArgsError,
  DEFAULT_RPC_URL,
  DEFAULT_NETWORK,
} from "./args.js";

describe("parseArgs: XDR source", () => {
  it("parses a positional XDR argument", () => {
    const args = parseArgs(["AAAA"]);
    expect(args.xdrSource).toEqual({ kind: "arg", value: "AAAA" });
  });

  it("treats a positional '-' as stdin", () => {
    const args = parseArgs(["-"]);
    expect(args.xdrSource).toEqual({ kind: "stdin" });
  });

  it("parses --file into a file source", () => {
    const args = parseArgs(["--file", "/tmp/tx.xdr"]);
    expect(args.xdrSource).toEqual({ kind: "file", path: "/tmp/tx.xdr" });
  });

  it("throws when both a positional arg and --file are given", () => {
    expect(() => parseArgs(["AAAA", "--file", "/tmp/tx.xdr"])).toThrow(
      ArgsError,
    );
  });

  it("throws on more than one positional argument", () => {
    expect(() => parseArgs(["AAAA", "BBBB"])).toThrow(ArgsError);
  });

  it("throws when XDR input is missing entirely", () => {
    expect(() => parseArgs([])).toThrow(ArgsError);
  });

  it("does not require XDR when --help is passed", () => {
    expect(() => parseArgs(["--help"])).not.toThrow();
  });

  it("does not require XDR when --version is passed", () => {
    expect(() => parseArgs(["--version"])).not.toThrow();
  });
});

describe("parseArgs: subcommand handling", () => {
  it("strips a leading 'preview' subcommand token", () => {
    const args = parseArgs(["preview", "AAAA"]);
    expect(args.xdrSource).toEqual({ kind: "arg", value: "AAAA" });
  });

  it("works without the 'preview' token since it is the only command", () => {
    const args = parseArgs(["AAAA"]);
    expect(args.xdrSource).toEqual({ kind: "arg", value: "AAAA" });
  });
});

describe("parseArgs: defaults", () => {
  it("applies default rpcUrl, network and flags", () => {
    const args = parseArgs(["AAAA"]);
    expect(args.rpcUrl).toBe(DEFAULT_RPC_URL);
    expect(args.network).toBe(DEFAULT_NETWORK);
    expect(args.json).toBe(false);
    expect(args.raw).toBe(false);
    expect(args.trusted).toEqual([]);
    expect(args.currentLedger).toBeUndefined();
    expect(args.failOn).toBe("critical");
    expect(args.noColor).toBe(false);
    expect(args.help).toBe(false);
    expect(args.version).toBe(false);
  });
});

describe("parseArgs: flags", () => {
  it("--rpc overrides the default RPC URL", () => {
    const args = parseArgs(["AAAA", "--rpc", "https://example.org/rpc"]);
    expect(args.rpcUrl).toBe("https://example.org/rpc");
  });

  it("--network overrides the default network when --rpc is also given", () => {
    const args = parseArgs([
      "AAAA",
      "--network",
      "mainnet",
      "--rpc",
      "https://mainnet.example.org",
    ]);
    expect(args.network).toBe("mainnet");
  });

  it("accepts a raw passphrase as --network when --rpc is also given", () => {
    const args = parseArgs([
      "AAAA",
      "--network",
      "My Custom Passphrase",
      "--rpc",
      "https://custom.example.org",
    ]);
    expect(args.network).toBe("My Custom Passphrase");
  });

  it("throws on an empty --network value", () => {
    expect(() => parseArgs(["AAAA", "--network", ""])).toThrow(ArgsError);
    expect(() => parseArgs(["AAAA", "--network", "   "])).toThrow(ArgsError);
  });

  it("throws when --network is non-testnet and --rpc was not given", () => {
    expect(() => parseArgs(["AAAA", "--network", "mainnet"])).toThrow(
      ArgsError,
    );
    expect(() =>
      parseArgs(["AAAA", "--network", "futurenet"]),
    ).toThrow(ArgsError);
    expect(() =>
      parseArgs(["AAAA", "--network", "Some Custom Passphrase"]),
    ).toThrow(ArgsError);
  });

  it("does not throw when --network is testnet (explicit or default) without --rpc", () => {
    expect(() => parseArgs(["AAAA"])).not.toThrow();
    expect(() => parseArgs(["AAAA", "--network", "testnet"])).not.toThrow();
    expect(() => parseArgs(["AAAA", "--network", "TESTNET"])).not.toThrow();
  });

  it("does not throw for a non-testnet --network when --rpc is explicit", () => {
    expect(() =>
      parseArgs(["AAAA", "--network", "mainnet", "--rpc", "https://x.org"]),
    ).not.toThrow();
  });

  it("does not require --rpc for a non-testnet --network when --help or --version is set", () => {
    expect(() => parseArgs(["--help", "--network", "mainnet"])).not.toThrow();
    expect(() =>
      parseArgs(["--version", "--network", "mainnet"]),
    ).not.toThrow();
  });

  it("--json sets json to true", () => {
    expect(parseArgs(["AAAA", "--json"]).json).toBe(true);
  });

  it("--raw sets raw to true", () => {
    expect(parseArgs(["AAAA", "--raw"]).raw).toBe(true);
  });

  it("collects repeated --trusted flags into an array", () => {
    const args = parseArgs([
      "AAAA",
      "--trusted",
      "CONTRACT_A",
      "--trusted",
      "CONTRACT_B",
    ]);
    expect(args.trusted).toEqual(["CONTRACT_A", "CONTRACT_B"]);
  });

  it("a single --trusted still produces a one-element array", () => {
    const args = parseArgs(["AAAA", "--trusted", "CONTRACT_A"]);
    expect(args.trusted).toEqual(["CONTRACT_A"]);
  });

  it("parses --current-ledger as a number", () => {
    const args = parseArgs(["AAAA", "--current-ledger", "123456"]);
    expect(args.currentLedger).toBe(123456);
  });

  it("throws on a non-numeric --current-ledger", () => {
    expect(() =>
      parseArgs(["AAAA", "--current-ledger", "not-a-number"]),
    ).toThrow(ArgsError);
  });

  it("throws on a negative --current-ledger", () => {
    expect(() => parseArgs(["AAAA", "--current-ledger", "-5"])).toThrow(
      ArgsError,
    );
  });

  it("throws on a non-integer --current-ledger", () => {
    expect(() => parseArgs(["AAAA", "--current-ledger", "1.5"])).toThrow(
      ArgsError,
    );
  });

  it("parses --fail-on for info, warn, and critical (case-insensitive)", () => {
    expect(parseArgs(["AAAA", "--fail-on", "info"]).failOn).toBe("info");
    expect(parseArgs(["AAAA", "--fail-on", "warn"]).failOn).toBe("warn");
    expect(parseArgs(["AAAA", "--fail-on", "CRITICAL"]).failOn).toBe("critical");
  });

  it("throws ArgsError on an invalid --fail-on severity", () => {
    expect(() => parseArgs(["AAAA", "--fail-on", "high"])).toThrow(ArgsError);
    expect(() => parseArgs(["AAAA", "--fail-on", ""])).toThrow(ArgsError);
  });

  it("--no-color sets noColor to true", () => {
    expect(parseArgs(["AAAA", "--no-color"]).noColor).toBe(true);
  });

  it("--help sets help to true", () => {
    expect(parseArgs(["--help"]).help).toBe(true);
  });

  it("-h sets help to true", () => {
    expect(parseArgs(["-h"]).help).toBe(true);
  });

  it("--version sets version to true", () => {
    expect(parseArgs(["--version"]).version).toBe(true);
  });

  it("-v sets version to true", () => {
    expect(parseArgs(["-v"]).version).toBe(true);
  });

  it("throws ArgsError on an unknown flag", () => {
    expect(() => parseArgs(["AAAA", "--bogus"])).toThrow(ArgsError);
  });
});

describe("resolveNetworkPassphrase", () => {
  it("maps 'testnet' to the testnet passphrase", () => {
    expect(resolveNetworkPassphrase("testnet")).toBe(
      "Test SDF Network ; September 2015",
    );
  });

  it("maps 'mainnet' to the public network passphrase", () => {
    expect(resolveNetworkPassphrase("mainnet")).toBe(
      "Public Global Stellar Network ; September 2015",
    );
  });

  it("maps 'futurenet' to the futurenet passphrase", () => {
    expect(resolveNetworkPassphrase("futurenet")).toBe(
      "Test SDF Future Network ; October 2022",
    );
  });

  it("is case-insensitive for known network names", () => {
    expect(resolveNetworkPassphrase("TESTNET")).toBe(
      "Test SDF Network ; September 2015",
    );
  });

  it("passes through an unrecognised string as a literal passphrase", () => {
    expect(resolveNetworkPassphrase("Some Custom Passphrase")).toBe(
      "Some Custom Passphrase",
    );
  });
});
