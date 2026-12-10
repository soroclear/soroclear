import type { Warning } from "@soroclear/core";
import { parseArgs as nodeParseArgs } from "node:util";

// ---------------------------------------------------------------------------
// Network name -> passphrase mapping
//
// These mirror @stellar/stellar-sdk's Networks.TESTNET / PUBLIC / FUTURENET
// constants. They are hardcoded (rather than imported) so the CLI has zero
// runtime dependencies beyond @soroclear/core.
// ---------------------------------------------------------------------------

const NETWORK_PASSPHRASES: Record<string, string> = {
  testnet: "Test SDF Network ; September 2015",
  mainnet: "Public Global Stellar Network ; September 2015",
  futurenet: "Test SDF Future Network ; October 2022",
};

/** Resolve a network name (testnet/mainnet/futurenet) to its passphrase. Any other string is treated as a literal passphrase. */
export function resolveNetworkPassphrase(network: string): string {
  return NETWORK_PASSPHRASES[network.toLowerCase()] ?? network;
}

export const DEFAULT_RPC_URL = "https://soroban-testnet.stellar.org";
export const DEFAULT_NETWORK = "testnet";
export type Severity = Warning["severity"];
export const DEFAULT_FAIL_ON: Severity = "critical";
const VALID_SEVERITIES: readonly Severity[] = ["info", "warn", "critical"];

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type XdrSource =
  | { kind: "arg"; value: string }
  | { kind: "file"; path: string }
  | { kind: "stdin" }
  | { kind: "missing" };

export interface ParsedArgs {
  xdrSource: XdrSource;
  rpcUrl: string;
  network: string;
  json: boolean;
  raw: boolean;
  trusted: string[];
  currentLedger: number | undefined;
  failOn: Severity;
  noColor: boolean;
  help: boolean;
  version: boolean;
}

export class ArgsError extends Error {}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/**
 * Parse and validate CLI arguments (excluding "node" and the script path).
 *
 * Accepts both `soroclear preview [xdr] [options]` and, since preview is the
 * only command, a bare `soroclear [xdr] [options]`.
 */
export function parseArgs(argv: string[]): ParsedArgs {
  const rest = argv[0] === "preview" ? argv.slice(1) : argv;

  let values: {
    file?: string;
    rpc?: string;
    network?: string;
    json?: boolean;
    raw?: boolean;
    trusted?: string[];
    "current-ledger"?: string;
    "fail-on"?: string;
    "no-color"?: boolean;
    help?: boolean;
    version?: boolean;
  };
  let positionals: string[];

  try {
    const parsed = nodeParseArgs({
      args: rest,
      allowPositionals: true,
      options: {
        file: { type: "string" },
        rpc: { type: "string" },
        network: { type: "string" },
        json: { type: "boolean" },
        raw: { type: "boolean" },
        trusted: { type: "string", multiple: true },
        "current-ledger": { type: "string" },
        "fail-on": { type: "string" },
        "no-color": { type: "boolean" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (err) {
    throw new ArgsError(err instanceof Error ? err.message : String(err));
  }

  if (positionals.length > 1) {
    throw new ArgsError(`Unexpected extra argument: ${positionals[1]}`);
  }

  const positional = positionals[0];

  if (positional !== undefined && values.file !== undefined) {
    throw new ArgsError(
      "Cannot combine a positional XDR argument with --file",
    );
  }

  let xdrSource: XdrSource;
  if (values.file !== undefined) {
    xdrSource = { kind: "file", path: values.file };
  } else if (positional === "-") {
    xdrSource = { kind: "stdin" };
  } else if (positional !== undefined) {
    xdrSource = { kind: "arg", value: positional };
  } else {
    xdrSource = { kind: "missing" };
  }

  const help = values.help ?? false;
  const version = values.version ?? false;

  if (!help && !version && xdrSource.kind === "missing") {
    throw new ArgsError(
      'Missing XDR input. Provide it as a positional argument, --file <path>, or "-" for stdin.',
    );
  }

  const network = values.network ?? DEFAULT_NETWORK;
  if (network.trim().length === 0) {
    throw new ArgsError("--network must not be empty");
  }

  const rpcExplicit = values.rpc !== undefined;
  if (
    !help &&
    !version &&
    network.toLowerCase() !== DEFAULT_NETWORK &&
    !rpcExplicit
  ) {
    throw new ArgsError(
      `--network ${network} requires --rpc to be set explicitly ` +
        `(the default RPC endpoint, ${DEFAULT_RPC_URL}, is testnet-only)`,
    );
  }

  let currentLedger: number | undefined;
  if (values["current-ledger"] !== undefined) {
    const raw = values["current-ledger"];
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0) {
      throw new ArgsError(`Invalid --current-ledger value: ${raw}`);
    }
    currentLedger = n;
  }

  let failOn: Severity = DEFAULT_FAIL_ON;
  if (values["fail-on"] !== undefined) {
    const normalized = values["fail-on"].toLowerCase();
    if (!VALID_SEVERITIES.includes(normalized as Severity)) {
      throw new ArgsError(
        `Invalid --fail-on value: ${values["fail-on"]} (expected info, warn, or critical)`,
      );
    }
    failOn = normalized as Severity;
  }

  return {
    xdrSource,
    rpcUrl: values.rpc ?? DEFAULT_RPC_URL,
    network,
    json: values.json ?? false,
    raw: values.raw ?? false,
    trusted: values.trusted ?? [],
    currentLedger,
    failOn,
    noColor: values["no-color"] ?? false,
    help,
    version,
  };
}
