import type { Transaction } from "@stellar/stellar-sdk";
import type {
  PreviewResult,
  PreviewOptions,
  Action,
  Warning,
} from "./types.js";
import { simulate } from "./simulate.js";
import { walkAuthEntries } from "./walker.js";
import { TokenResolver, detectNetwork } from "./tokens.js";
import { formatAmount } from "./amounts.js";

/**
 * Preview a prepared-but-unsigned Soroban transaction.
 *
 * Takes a transaction (XDR string or Transaction object) and an RPC URL,
 * simulates it, decodes the full authorisation tree, and returns a
 * human-readable preview of what the transaction will do.
 *
 * @param preparedTx - Base64 XDR string or stellar-sdk Transaction object
 * @param rpcUrl - Soroban RPC endpoint URL
 * @param options - Optional configuration
 * @returns PreviewResult with decoded actions, warnings, and summary
 */
export async function previewTransaction(
  preparedTx: string | Transaction,
  rpcUrl: string,
  options?: PreviewOptions,
): Promise<PreviewResult> {
  // 1. Detect network passphrase
  const networkPassphrase =
    options?.networkPassphrase ?? (await detectNetwork(rpcUrl));

  // 2. Simulate the transaction
  const simResult = await simulate(
    preparedTx,
    rpcUrl,
    networkPassphrase,
    options?.signal,
  );

  // If simulation failed, return early with the error result
  if (!simResult.ok) {
    return simResult.result;
  }

  // 3. Walk the auth entries
  const { actions, credentials, warnings } = walkAuthEntries(
    simResult.authEntries,
  );

  // 4. Check for multiple signers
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

  // 5. Resolve token metadata and format amounts
  const tokenResolver = new TokenResolver(
    rpcUrl,
    networkPassphrase,
    options?.resolveToken,
  );
  await resolveTokenMetadata(actions, tokenResolver, warnings);

  // 6. Check for self-transfers and large transfers
  checkTransferWarnings(actions, warnings, options);

  // 7. Build the summary
  const summary = buildSummary(actions, warnings);

  return {
    ok: true,
    summary,
    actions,
    warnings,
    raw: {
      simulationResponse: simResult.response,
      transactionXdr: simResult.transactionXdr,
    },
  };
}

/**
 * Resolve token metadata for all token-related actions and format amounts.
 */
async function resolveTokenMetadata(
  actions: Action[],
  resolver: TokenResolver,
  warnings: Warning[],
): Promise<void> {
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];

    if (action.type === "token_transfer" || action.type === "token_approval") {
      const meta = await resolver.resolve(action.contractId);
      if (meta) {
        action.assetCode = meta.assetCode;
        action.decimals = meta.decimals;
        action.amountHuman = formatAmount(action.amountRaw, meta.decimals);
      } else {
        // Could not resolve — use raw amount and emit warning
        action.amountHuman = action.amountRaw.toString();
        action.decimals = 0;
        warnings.push({
          code: "UNKNOWN_TOKEN",
          message: `Could not resolve token metadata for ${action.contractId}`,
          severity: "warn",
          actionIndex: i,
        });
      }

      // Check for unlimited approval
      if (action.type === "token_approval") {
        // i128 max is (2^127) - 1
        const I128_MAX = (1n << 127n) - 1n;
        if (action.amountRaw >= I128_MAX) {
          warnings.push({
            code: "UNLIMITED_APPROVAL",
            message: `Unlimited approval granted to ${action.spender} on ${action.assetCode ?? action.contractId}`,
            severity: "critical",
            actionIndex: i,
          });
        }
      }
    }

    // Recurse into sub-actions of contract calls
    if (action.type === "contract_call" && action.subActions.length > 0) {
      await resolveTokenMetadata(action.subActions, resolver, warnings);
    }
  }
}

/**
 * Check for self-transfers and large transfers.
 */
function checkTransferWarnings(
  actions: Action[],
  warnings: Warning[],
  options?: PreviewOptions,
): void {
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];

    if (action.type === "token_transfer") {
      // Self-transfer check
      if (action.from === action.to) {
        warnings.push({
          code: "SELF_TRANSFER",
          message: `Self-transfer: ${action.from} is both sender and recipient`,
          severity: "info",
          actionIndex: i,
        });
      }

      // Large transfer check
      if (options?.largeTransferThreshold && action.assetCode) {
        const threshold = options.largeTransferThreshold[action.assetCode];
        if (threshold) {
          // Compare as strings of decimal numbers — both are already formatted
          // without floating point, so we can compare the numeric values.
          const thresholdRaw = parseDecimalToBigint(threshold, action.decimals);
          if (action.amountRaw > thresholdRaw) {
            warnings.push({
              code: "LARGE_TRANSFER",
              message: `Transfer of ${action.amountHuman} ${action.assetCode} exceeds threshold of ${threshold}`,
              severity: "warn",
              actionIndex: i,
            });
          }
        }
      }
    }

    // Recurse into sub-actions
    if (action.type === "contract_call") {
      checkTransferWarnings(action.subActions, warnings, options);
    }
  }
}

/**
 * Parse a human-readable decimal string into a bigint with the given decimals.
 */
function parseDecimalToBigint(value: string, decimals: number): bigint {
  const parts = value.split(".");
  const wholePart = parts[0] ?? "0";
  let fracPart = parts[1] ?? "";

  // Pad or truncate fractional part to match decimals
  if (fracPart.length < decimals) {
    fracPart = fracPart.padEnd(decimals, "0");
  } else {
    fracPart = fracPart.slice(0, decimals);
  }

  return BigInt(wholePart + fracPart);
}

/**
 * Build a one-line human-readable summary of the preview.
 */
function buildSummary(actions: Action[], warnings: Warning[]): string {
  if (actions.length === 0) {
    if (warnings.some((w) => w.code === "SIMULATION_FAILED")) {
      return "Simulation failed";
    }
    return "No authorised actions detected";
  }

  const parts: string[] = [];

  for (const action of actions) {
    switch (action.type) {
      case "token_transfer": {
        const asset = action.assetCode ?? shortenAddress(action.contractId);
        const to = shortenAddress(action.to);
        parts.push(`Transfer ${action.amountHuman} ${asset} → ${to}`);
        break;
      }
      case "token_approval": {
        const asset = action.assetCode ?? shortenAddress(action.contractId);
        const spender = shortenAddress(action.spender);
        parts.push(`Approve ${action.amountHuman} ${asset} for ${spender}`);
        break;
      }
      case "contract_call": {
        const contract = shortenAddress(action.contractId);
        parts.push(`Call ${action.function}() on ${contract}`);
        break;
      }
      case "unknown":
        parts.push("Unknown action");
        break;
    }
  }

  return parts.join("; ");
}

/**
 * Shorten an address for display: "GABC…WXYZ"
 */
function shortenAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}
