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
import { formatAmount, I128_MAX } from "./amounts.js";
import { analyzeWarnings } from "./warnings.js";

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
  const { actions, credentials, warnings: decodingWarnings } = walkAuthEntries(
    simResult.authEntries,
  );

  // 4. Resolve token metadata and format amounts
  const tokenResolver = new TokenResolver(
    rpcUrl,
    networkPassphrase,
    options?.resolveToken,
  );
  const tokenWarnings: Warning[] = [];
  await resolveTokenMetadata(actions, tokenResolver, tokenWarnings, 0);

  // 5. Analyse warnings (centralised in warnings.ts)
  const warnings = analyzeWarnings(
    actions,
    credentials,
    options,
    [...decodingWarnings, ...tokenWarnings],
  );

  // 6. Build the summary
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
 * Appends a SUSPICIOUS_TOKEN_SYMBOL warning to `warnings` for any action
 * whose resolved symbol the TokenResolver had to sanitise.
 */
async function resolveTokenMetadata(
  actions: Action[],
  resolver: TokenResolver,
  warnings: Warning[],
  baseIndex: number,
): Promise<void> {
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    const actionIndex = baseIndex + i;

    if (action.type === "token_transfer" || action.type === "token_approval" || action.type === "token_burn") {
      const meta = await resolver.resolve(action.contractId);
      if (meta) {
        action.assetCode = meta.assetCode;
        action.decimals = meta.decimals;
        action.amountHuman = formatAmount(action.amountRaw, meta.decimals);

        if (resolver.isSuspicious(action.contractId)) {
          warnings.push({
            code: "SUSPICIOUS_TOKEN_SYMBOL",
            message: `Token ${action.contractId} returned a symbol that needed sanitising; showing "${meta.assetCode}"`,
            severity: "warn",
            actionIndex,
          });
        }
      } else {
        // Could not resolve — use raw amount; warning emitted by analyzeWarnings
        action.amountHuman = action.amountRaw.toString();
        action.decimals = 0;
      }

      // An approval for (close to) the i128 max is effectively unlimited;
      // show that instead of a 30+ digit number.
      if (action.type === "token_approval" && action.amountRaw >= I128_MAX) {
        action.amountHuman = "unlimited";
      }
    }

    // Recurse into sub-actions of contract calls
    if (action.type === "contract_call" && action.subActions.length > 0) {
      await resolveTokenMetadata(action.subActions, resolver, warnings, actionIndex + 1);
    }
  }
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
      case "token_burn": {
        const asset = action.assetCode ?? shortenAddress(action.contractId);
        const from = shortenAddress(action.from);
        parts.push(`Burn ${action.amountHuman} ${asset} from ${from}`);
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
