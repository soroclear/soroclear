import type { Action, PreviewResult, Warning } from "@soroclear/core";
import { DEFAULT_RPC_URL } from "./args.js";

// ---------------------------------------------------------------------------
// Color
// ---------------------------------------------------------------------------

const ANSI = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  gray: "\x1b[90m",
};

function paint(text: string, code: string, color: boolean): string {
  return color ? `${code}${text}${ANSI.reset}` : text;
}

export function shouldUseColor(opts: {
  isTTY: boolean;
  noColor: boolean;
  env: Record<string, string | undefined>;
}): boolean {
  if (opts.noColor) return false;
  if (opts.env.NO_COLOR !== undefined) return false;
  return opts.isTTY;
}

function severityColor(severity: Warning["severity"]): string {
  switch (severity) {
    case "critical":
      return ANSI.red;
    case "warn":
      return ANSI.yellow;
    case "info":
      return ANSI.gray;
  }
}

// ---------------------------------------------------------------------------
// Action tree formatting
// ---------------------------------------------------------------------------

function formatAssetLabel(action: { assetCode: string | null; contractId: string; issuer?: string }): string {
  if (action.assetCode && action.issuer) {
    return `${action.assetCode}:${action.issuer}`;
  }
  return action.assetCode ?? action.contractId;
}

function formatActionLine(action: Action): string {
  const indent = "  ".repeat(action.depth);
  switch (action.type) {
    case "token_transfer": {
      const asset = formatAssetLabel(action);
      return `${indent}Transfer ${action.amountHuman} ${asset}  ${action.from} -> ${action.to}`;
    }
    case "token_approval": {
      const asset = formatAssetLabel(action);
      return `${indent}Approve ${action.amountHuman} ${asset} for ${action.spender}`;
    }
    case "contract_call":
      return `${indent}Call ${action.function}() on ${action.contractId}`;
    case "unknown":
      return `${indent}Unknown action (${action.reason})`;
  }
}

export function formatActionTree(actions: Action[]): string[] {
  const lines: string[] = [];
  const walk = (list: Action[]): void => {
    for (const action of list) {
      lines.push(formatActionLine(action));
      if (action.type === "contract_call" && action.subActions.length > 0) {
        walk(action.subActions);
      }
    }
  };
  walk(actions);
  return lines;
}

// ---------------------------------------------------------------------------
// Warnings formatting
// ---------------------------------------------------------------------------

export function formatWarningLine(warning: Warning, color: boolean): string {
  const label = paint(warning.severity.toUpperCase(), severityColor(warning.severity), color);
  return `  [${label}] ${warning.code}: ${warning.message}`;
}

export function formatWarnings(warnings: Warning[], color: boolean): string[] {
  return warnings.map((w) => formatWarningLine(w, color));
}

// ---------------------------------------------------------------------------
// Human-readable output
// ---------------------------------------------------------------------------

export function formatHuman(result: PreviewResult, opts: { color: boolean }): string {
  const lines: string[] = [];

  lines.push(paint("SoroClear preview", ANSI.bold, opts.color));
  lines.push(result.summary);

  const treeLines = formatActionTree(result.actions);

  // The summary is already a one-line rendering of a single top-level
  // action. If that action has no sub-actions, the Actions section below
  // would just repeat it (same content, only the address shortening
  // differs), so skip it. A single action WITH sub-actions (e.g. a swap)
  // still gets an Actions section, since the tree shows nesting the
  // summary does not.
  const hasIssuerDetail =
    result.actions.length === 1 &&
    (result.actions[0].type === "token_transfer" ||
      result.actions[0].type === "token_approval") &&
    Boolean(result.actions[0].issuer);

  const summaryAlreadyCoversActions =
    result.actions.length === 1 && treeLines.length === 1 && !hasIssuerDetail;

  if (treeLines.length > 0 && !summaryAlreadyCoversActions) {
    lines.push("");
    lines.push(paint("Actions:", ANSI.bold, opts.color));
    lines.push(...treeLines);
  }

  if (result.warnings.length > 0) {
    lines.push("");
    lines.push(paint("Warnings:", ANSI.bold, opts.color));
    lines.push(...formatWarnings(result.warnings, opts.color));
  }

  return lines.join("\n") + "\n";
}

// ---------------------------------------------------------------------------
// JSON output
// ---------------------------------------------------------------------------

/** JSON.stringify replacer that serialises bigints as decimal strings. */
export function bigintReplacer(_key: string, value: unknown): unknown {
  return typeof value === "bigint" ? value.toString() : value;
}

export function formatJson(result: PreviewResult, opts: { raw: boolean }): string {
  const raw = opts.raw
    ? result.raw
    : { transactionXdr: result.raw.transactionXdr };

  const output = {
    ok: result.ok,
    summary: result.summary,
    actions: result.actions,
    warnings: result.warnings,
    raw,
  };

  return JSON.stringify(output, bigintReplacer, 2) + "\n";
}

// ---------------------------------------------------------------------------
// Exit codes
// ---------------------------------------------------------------------------

/** 0 = ok, no critical warnings. 1 = ok, at least one critical warning. 2 = preview failed. */
export function computeExitCode(result: PreviewResult): 0 | 1 | 2 {
  if (!result.ok) return 2;
  const hasCritical = result.warnings.some((w) => w.severity === "critical");
  return hasCritical ? 1 : 0;
}

// ---------------------------------------------------------------------------
// Help text
// ---------------------------------------------------------------------------

export function formatHelp(): string {
  return `Usage: soroclear preview [xdr] [options]

Preview a prepared-but-unsigned Soroban transaction: decode its
authorisation tree and report token transfers, approvals and risk
warnings before signing.

XDR input (choose one):
  [xdr]                   Base64 transaction XDR as a positional argument
  -                        Read XDR from stdin
  --file <path>            Read XDR from a file

Options:
  --rpc <url>              Soroban RPC endpoint (default: ${DEFAULT_RPC_URL})
  --network <name>         testnet | mainnet | futurenet | a raw passphrase (default: testnet)
  --json                   Print the full result as JSON
  --raw                    Include the raw simulation response in --json output
  --trusted <contractId>   Mark a contract as trusted (repeatable)
  --current-ledger <n>     Current ledger sequence; enables APPROVAL_LONG_EXPIRY checks
  --no-color               Disable ANSI colors
  -h, --help               Show this help
  -v, --version            Show the version number

Exit codes:
  0  ok, no critical warnings
  1  ok, at least one critical warning
  2  preview failed, or bad usage
`;
}
