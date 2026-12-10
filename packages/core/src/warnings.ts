import type {
  Action,
  Warning,
  PreviewOptions,
} from "./types.js";
import type { CredentialInfo } from "./walker.js";
import { I128_MAX } from "./amounts.js";

/** Default raw-amount threshold for LARGE_TRANSFER (10^12). */
const DEFAULT_LARGE_TRANSFER_RAW = 10n ** 12n;

/** Ledger distance beyond which an approval is considered "long expiry". */
const LONG_EXPIRY_LEDGER_DISTANCE = 1_000_000;

/** Minimum depth to trigger STATE_EXPIRY_RISK. */
const STATE_EXPIRY_DEPTH = 3;

/**
 * Analyse decoded actions and credentials and return all risk warnings.
 *
 * This centralises every warning that depends on decoded data (after
 * token metadata has been resolved and amounts formatted). Warnings
 * that are emitted during decoding itself — DEEP_NESTING (walker.ts),
 * BURN_DETECTED / UNKNOWN_INVOCATION (classifier.ts) — stay where
 * they are and arrive via the `existingWarnings` parameter.
 */
export function analyzeWarnings(
  actions: Action[],
  credentials: CredentialInfo[],
  options?: PreviewOptions,
  existingWarnings: Warning[] = [],
): Warning[] {
  const warnings: Warning[] = [...existingWarnings];

  // --- MULTIPLE_SIGNERS ---
  checkMultipleSigners(credentials, warnings);

  // --- Per-action checks (recursive into subActions) ---
  walkActions(actions, warnings, options, 0);

  return warnings;
}

// ---------------------------------------------------------------------------
// Individual checks
// ---------------------------------------------------------------------------

function checkMultipleSigners(
  credentials: CredentialInfo[],
  warnings: Warning[],
): void {
  const distinctAddresses = new Set(
    credentials
      .filter((c) => c.type === "address" && c.address !== null)
      .map((c) => c.address!),
  );
  if (distinctAddresses.size > 1) {
    warnings.push({
      code: "MULTIPLE_SIGNERS",
      message: `Transaction requires authorisation from ${distinctAddresses.size} distinct addresses`,
      severity: "warn",
    });
  }
}

function walkActions(
  actions: Action[],
  warnings: Warning[],
  options: PreviewOptions | undefined,
  baseIndex: number,
): void {
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    const actionIndex = baseIndex + i;

    // --- UNKNOWN_TOKEN ---
    if (
      (action.type === "token_transfer" || action.type === "token_approval") &&
      action.assetCode === null
    ) {
      warnings.push({
        code: "UNKNOWN_TOKEN",
        message: `Could not resolve token metadata for ${action.contractId}`,
        severity: "warn",
        actionIndex,
      });
    }

    // --- UNLIMITED_APPROVAL ---
    if (action.type === "token_approval" && action.amountRaw >= I128_MAX) {
      warnings.push({
        code: "UNLIMITED_APPROVAL",
        message: `Unlimited approval granted to ${action.spender} on ${action.assetCode ?? action.contractId}`,
        severity: "critical",
        actionIndex,
      });
    }

    // --- APPROVAL_LONG_EXPIRY ---
    if (
      action.type === "token_approval" &&
      options?.currentLedger !== undefined
    ) {
      const longExpiryDistance =
        options.approvalLongExpiryLedgerDistance ?? LONG_EXPIRY_LEDGER_DISTANCE;
      if (
        action.expirationLedger >
        options.currentLedger + longExpiryDistance
      ) {
        warnings.push({
          code: "APPROVAL_LONG_EXPIRY",
          message: `Approval expires at ledger ${action.expirationLedger}, which is more than ${longExpiryDistance} ledgers from now (current: ${options.currentLedger})`,
          severity: "warn",
          actionIndex,
        });
      }
    }

    // --- SELF_TRANSFER ---
    if (action.type === "token_transfer" && action.from === action.to) {
      warnings.push({
        code: "SELF_TRANSFER",
        message: `Self-transfer: ${action.from} is both sender and recipient`,
        severity: "info",
        actionIndex,
      });
    }

    // --- LARGE_TRANSFER ---
    if (action.type === "token_transfer") {
      checkLargeTransfer(action, actionIndex, warnings, options);
    }

    // --- STATE_EXPIRY_RISK ---
    checkStateExpiryRisk(action, actionIndex, warnings, options);

    // Recurse into sub-actions
    if (action.type === "contract_call" && action.subActions.length > 0) {
      walkActions(action.subActions, warnings, options, actionIndex + 1);
    }
  }
}

function checkLargeTransfer(
  action: Action & { type: "token_transfer" },
  actionIndex: number,
  warnings: Warning[],
  options?: PreviewOptions,
): void {
  // If the caller provided per-asset thresholds, use those
  if (options?.largeTransferThreshold && action.assetCode) {
    const threshold = options.largeTransferThreshold[action.assetCode];
    if (threshold) {
      const thresholdRaw = parseDecimalToBigint(threshold, action.decimals);
      if (action.amountRaw > thresholdRaw) {
        warnings.push({
          code: "LARGE_TRANSFER",
          message: `Transfer of ${action.amountHuman} ${action.assetCode} exceeds threshold of ${threshold}`,
          severity: "warn",
          actionIndex,
        });
      }
      return;
    }
  }

  // Default: raw amount > 10^12
  if (action.amountRaw > DEFAULT_LARGE_TRANSFER_RAW) {
    warnings.push({
      code: "LARGE_TRANSFER",
      message: `Transfer of ${action.amountHuman} (raw: ${action.amountRaw}) exceeds default threshold`,
      severity: "warn",
      actionIndex,
    });
  }
}

function checkStateExpiryRisk(
  action: Action,
  actionIndex: number,
  warnings: Warning[],
  options?: PreviewOptions,
): void {
  if (action.depth < STATE_EXPIRY_DEPTH) return;

  // Get the contractId — only relevant for contract-touching actions
  let contractId: string | null = null;
  if (
    action.type === "token_transfer" ||
    action.type === "token_approval" ||
    action.type === "contract_call"
  ) {
    contractId = action.contractId;
  }
  if (!contractId) return;

  // Check if the contract is in the trusted list
  const trusted = options?.trustedContracts ?? [];
  if (trusted.includes(contractId)) return;

  warnings.push({
    code: "STATE_EXPIRY_RISK",
    message: `Action at depth ${action.depth} touches contract ${contractId} which is not in the trusted list`,
    severity: "info",
    actionIndex,
  });
}

/**
 * Parse a human-readable decimal string into a bigint with the given decimals.
 */
function parseDecimalToBigint(value: string, decimals: number): bigint {
  const parts = value.split(".");
  const wholePart = parts[0] ?? "0";
  let fracPart = parts[1] ?? "";

  if (fracPart.length < decimals) {
    fracPart = fracPart.padEnd(decimals, "0");
  } else {
    fracPart = fracPart.slice(0, decimals);
  }

  return BigInt(wholePart + fracPart);
}
