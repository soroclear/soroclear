import type { PreviewOptions, PreviewResult } from "@soroclear/core";
import { ArgsError, parseArgs, resolveNetworkPassphrase } from "./args.js";
import {
  computeExitCode,
  formatHelp,
  formatHuman,
  formatJson,
  shouldUseColor,
} from "./format.js";

/** Matches the signature of @soroclear/core's previewTransaction. */
export type PreviewFn = (
  preparedTx: string,
  rpcUrl: string,
  options?: PreviewOptions,
) => Promise<PreviewResult>;

/** I/O injected by the entry point, so run() is testable without real stdin/stdout. */
export interface RunIO {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  readStdin: () => Promise<string>;
  readFile: (path: string) => Promise<string>;
  isTTY: boolean;
  env: Record<string, string | undefined>;
}

const VERSION = "0.0.1";

/**
 * Run the CLI given argv (excluding "node" and the script path), injected
 * I/O, and the previewTransaction function to call. Returns the process
 * exit code; never throws for expected failure modes.
 */
export async function run(
  argv: string[],
  io: RunIO,
  previewFn: PreviewFn,
): Promise<number> {
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    if (err instanceof ArgsError) {
      io.stderr(`Error: ${err.message}\n`);
      return 2;
    }
    throw err;
  }

  if (args.help) {
    io.stdout(formatHelp());
    return 0;
  }

  if (args.version) {
    io.stdout(`soroclear ${VERSION}\n`);
    return 0;
  }

  let xdr: string;
  try {
    switch (args.xdrSource.kind) {
      case "arg":
        xdr = args.xdrSource.value;
        break;
      case "file":
        xdr = (await io.readFile(args.xdrSource.path)).trim();
        break;
      case "stdin":
        xdr = (await io.readStdin()).trim();
        break;
      case "missing":
        // parseArgs() already rejects this unless --help/--version was set,
        // both handled above, so this is unreachable in practice.
        io.stderr("Error: missing XDR input\n");
        return 2;
    }
  } catch (err) {
    io.stderr(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    return 2;
  }

  const options: PreviewOptions = {
    networkPassphrase: resolveNetworkPassphrase(args.network),
  };
  if (args.trusted.length > 0) {
    options.trustedContracts = args.trusted;
  }
  if (args.currentLedger !== undefined) {
    options.currentLedger = args.currentLedger;
  }

  let result: PreviewResult;
  try {
    result = await previewFn(xdr, args.rpcUrl, options);
  } catch (err) {
    io.stderr(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
    return 2;
  }

  if (args.json) {
    io.stdout(formatJson(result, { raw: args.raw }));
  } else {
    const color = shouldUseColor({
      isTTY: io.isTTY,
      noColor: args.noColor,
      env: io.env,
    });
    io.stdout(formatHuman(result, { color }));
  }

  return computeExitCode(result, args.failOn);
}
