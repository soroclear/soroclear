import { describe, it, expect, vi } from "vitest";
import type { Action, PreviewOptions, PreviewResult, Warning } from "@soroclear/core";
import type { rpc } from "@stellar/stellar-sdk";
import { run, type PreviewFn, type RunIO } from "./run.js";

const mockSimulationResponse: rpc.Api.SimulateTransactionResponse = {
  id: "1",
  latestLedger: 1000,
  events: [],
  _parsed: true,
  error: "mock",
};

function makeResult(overrides: Partial<PreviewResult> = {}): PreviewResult {
  return {
    ok: true,
    summary: "Transfer 1.0000000 TEST -> GTO",
    actions: [],
    warnings: [],
    raw: { simulationResponse: mockSimulationResponse, transactionXdr: "XDR" },
    ...overrides,
  };
}

const criticalWarning: Warning = {
  code: "UNLIMITED_APPROVAL",
  message: "Unlimited approval",
  severity: "critical",
};

function makeIO(overrides: Partial<RunIO> = {}): {
  io: RunIO;
  stdout: string[];
  stderr: string[];
} {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const io: RunIO = {
    stdout: (text) => stdout.push(text),
    stderr: (text) => stderr.push(text),
    readStdin: () => Promise.resolve(""),
    readFile: () => Promise.resolve(""),
    isTTY: false,
    env: {},
    ...overrides,
  };
  return { io, stdout, stderr };
}

describe("run: help / version", () => {
  it("prints help and exits 0 on --help", async () => {
    const { io, stdout } = makeIO();
    const previewFn: PreviewFn = vi.fn();
    const code = await run(["--help"], io, previewFn);
    expect(code).toBe(0);
    expect(stdout.join("")).toContain("Usage:");
    expect(stdout.join("")).toContain("--fail-on");
    expect(previewFn).not.toHaveBeenCalled();
  });

  it("prints the version and exits 0 on --version", async () => {
    const { io, stdout } = makeIO();
    const previewFn: PreviewFn = vi.fn();
    const code = await run(["--version"], io, previewFn);
    expect(code).toBe(0);
    expect(stdout.join("")).toContain("soroclear");
    expect(previewFn).not.toHaveBeenCalled();
  });
});

describe("run: bad usage", () => {
  it("rejects invalid --fail-on values before previewing", async () => {
    const { io, stderr } = makeIO();
    const previewFn: PreviewFn = vi.fn();
    const code = await run(["AAAA", "--fail-on", "bogus"], io, previewFn);
    expect(code).toBe(2);
    expect(stderr.join("")).toContain("--fail-on");
    expect(previewFn).not.toHaveBeenCalled();
  });

  it("exits 2 and writes to stderr on missing XDR", async () => {
    const { io, stderr } = makeIO();
    const previewFn: PreviewFn = vi.fn();
    const code = await run([], io, previewFn);
    expect(code).toBe(2);
    expect(stderr.join("")).toContain("Error:");
    expect(previewFn).not.toHaveBeenCalled();
  });

  it("exits 2 on an invalid flag", async () => {
    const { io } = makeIO();
    const previewFn: PreviewFn = vi.fn();
    const code = await run(["AAAA", "--bogus"], io, previewFn);
    expect(code).toBe(2);
  });

  it("exits 2 with a clear message when --network is non-testnet without --rpc", async () => {
    const { io, stderr } = makeIO();
    const previewFn: PreviewFn = vi.fn();
    const code = await run(["AAAA", "--network", "mainnet"], io, previewFn);
    expect(code).toBe(2);
    expect(stderr.join("")).toContain("--rpc");
    expect(previewFn).not.toHaveBeenCalled();
  });
});

describe("run: exit code mapping", () => {
  it.each<[string[], Warning["severity"][], number]>([
    [[], ["warn"], 0],
    [["--fail-on", "info"], [], 0],
    [["--fail-on", "info"], ["info"], 1],
    [["--fail-on", "warn"], ["info"], 0],
    [["--fail-on", "warn"], ["info", "warn"], 1],
    [["--fail-on", "warn"], ["critical"], 1],
    [["--fail-on", "critical"], ["warn"], 0],
    [["--fail-on", "critical"], ["critical"], 1],
  ])("with flags %j and warnings %j exits %i", async (flags, levels, expected) => {
    const { io } = makeIO();
    const warnings = levels.map((severity) => ({ ...criticalWarning, severity }));
    const previewFn: PreviewFn = vi.fn().mockResolvedValue(makeResult({ warnings }));
    expect(await run(["preview", ...flags, "AAAA"], io, previewFn)).toBe(expected);
  });

  it("keeps exit code 2 for failed previews even when warnings meet the threshold", async () => {
    const { io } = makeIO();
    const previewFn: PreviewFn = vi
      .fn()
      .mockResolvedValue(makeResult({ ok: false, warnings: [criticalWarning] }));
    expect(await run(["AAAA", "--fail-on", "info"], io, previewFn)).toBe(2);
  });

  it("exits 0 when ok with no critical warnings", async () => {
    const { io } = makeIO();
    const previewFn: PreviewFn = vi.fn().mockResolvedValue(makeResult());
    const code = await run(["AAAA"], io, previewFn);
    expect(code).toBe(0);
  });

  it("exits 1 when ok with a critical warning", async () => {
    const { io } = makeIO();
    const previewFn: PreviewFn = vi
      .fn()
      .mockResolvedValue(makeResult({ warnings: [criticalWarning] }));
    const code = await run(["AAAA"], io, previewFn);
    expect(code).toBe(1);
  });

  it("exits 2 when the preview failed (ok: false)", async () => {
    const { io } = makeIO();
    const previewFn: PreviewFn = vi
      .fn()
      .mockResolvedValue(makeResult({ ok: false, summary: "Simulation failed" }));
    const code = await run(["AAAA"], io, previewFn);
    expect(code).toBe(2);
  });

  it("exits 2 and reports the error when previewFn throws", async () => {
    const { io, stderr } = makeIO();
    const previewFn: PreviewFn = vi
      .fn()
      .mockRejectedValue(new Error("network down"));
    const code = await run(["AAAA"], io, previewFn);
    expect(code).toBe(2);
    expect(stderr.join("")).toContain("network down");
  });
});

describe("run: XDR input sources", () => {
  it("reads the XDR from a positional argument", async () => {
    const { io } = makeIO();
    const previewFn: PreviewFn = vi.fn().mockResolvedValue(makeResult());
    await run(["MYXDR"], io, previewFn);
    expect(previewFn).toHaveBeenCalledWith(
      "MYXDR",
      expect.any(String),
      expect.anything(),
    );
  });

  it("reads the XDR from stdin via the injected reader when the arg is '-'", async () => {
    const { io } = makeIO({ readStdin: () => Promise.resolve("STDINXDR\n") });
    const previewFn: PreviewFn = vi.fn().mockResolvedValue(makeResult());
    await run(["-"], io, previewFn);
    expect(previewFn).toHaveBeenCalledWith(
      "STDINXDR",
      expect.any(String),
      expect.anything(),
    );
  });

  it("reads the XDR from a file via the injected reader when --file is given", async () => {
    const { io } = makeIO({
      readFile: (path) => Promise.resolve(`FILEXDR:${path}`),
    });
    const previewFn: PreviewFn = vi.fn().mockResolvedValue(makeResult());
    await run(["--file", "/tmp/tx.xdr"], io, previewFn);
    expect(previewFn).toHaveBeenCalledWith(
      "FILEXDR:/tmp/tx.xdr",
      expect.any(String),
      expect.anything(),
    );
  });

  it("exits 2 when the file reader throws", async () => {
    const { io, stderr } = makeIO({
      readFile: () => Promise.reject(new Error("ENOENT")),
    });
    const previewFn: PreviewFn = vi.fn();
    const code = await run(["--file", "/missing.xdr"], io, previewFn);
    expect(code).toBe(2);
    expect(stderr.join("")).toContain("ENOENT");
  });
});

describe("run: option mapping", () => {
  it("maps --network, --trusted and --current-ledger onto PreviewOptions", async () => {
    const { io } = makeIO();
    let capturedOptions: PreviewOptions | undefined;
    const previewFn: PreviewFn = vi.fn((_xdr, _rpc, options) => {
      capturedOptions = options;
      return Promise.resolve(makeResult());
    });
    await run(
      [
        "AAAA",
        "--network",
        "mainnet",
        "--rpc",
        "https://mainnet.example.org",
        "--trusted",
        "CONTRACT_A",
        "--current-ledger",
        "42",
      ],
      io,
      previewFn,
    );
    expect(capturedOptions?.networkPassphrase).toBe(
      "Public Global Stellar Network ; September 2015",
    );
    expect(capturedOptions?.trustedContracts).toEqual(["CONTRACT_A"]);
    expect(capturedOptions?.currentLedger).toBe(42);
  });

  it("passes the --rpc URL through to previewFn", async () => {
    const { io } = makeIO();
    const previewFn: PreviewFn = vi.fn().mockResolvedValue(makeResult());
    await run(["AAAA", "--rpc", "https://example.org/rpc"], io, previewFn);
    expect(previewFn).toHaveBeenCalledWith(
      "AAAA",
      "https://example.org/rpc",
      expect.anything(),
    );
  });
});

describe("run: output format", () => {
  it("prints JSON when --json is passed", async () => {
    const { io, stdout } = makeIO();
    const previewFn: PreviewFn = vi.fn().mockResolvedValue(makeResult());
    await run(["AAAA", "--json"], io, previewFn);
    const parsed = JSON.parse(stdout.join(""));
    expect(parsed.ok).toBe(true);
  });

  it("prints human-readable text by default", async () => {
    const { io, stdout } = makeIO();
    const previewFn: PreviewFn = vi.fn().mockResolvedValue(makeResult());
    await run(["AAAA"], io, previewFn);
    expect(stdout.join("")).toContain("SoroClear preview");
  });

  it("does not colorize human output when not a TTY", async () => {
    const { io, stdout } = makeIO({ isTTY: false });
    const transfer: Action = {
      type: "token_transfer",
      function: "transfer",
      contractId: "CTOKEN",
      assetCode: "TEST",
      from: "GFROM",
      to: "GTO",
      amountRaw: 1n,
      amountHuman: "0.0000001",
      decimals: 7,
      depth: 0,
    };
    const previewFn: PreviewFn = vi
      .fn()
      .mockResolvedValue(makeResult({ actions: [transfer], warnings: [criticalWarning] }));
    await run(["AAAA"], io, previewFn);
    expect(stdout.join("")).not.toContain("\x1b[");
  });
});
