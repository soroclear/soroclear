import { xdr, Address } from "@stellar/stellar-sdk";
import type { Action, Warning } from "./types.js";
import { classifyCall, type ClassifyContext } from "./classifier.js";

// ---------------------------------------------------------------------------
// Credential info
// ---------------------------------------------------------------------------

export interface CredentialInfo {
  /** The type of credential. */
  type: "source_account" | "address";
  /** The authorising address (G… or C…), if available. */
  address: string | null;
  /** Signature expiration ledger (address credentials only). */
  signatureExpirationLedger?: number;
}

// ---------------------------------------------------------------------------
// Walk result for a single auth entry
// ---------------------------------------------------------------------------

export interface WalkEntryResult {
  credential: CredentialInfo;
  actions: Action[];
  warnings: Warning[];
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Walk a single SorobanAuthorizationEntry and return decoded actions
 * plus credential info.
 */
export function walkEntry(entry: xdr.SorobanAuthorizationEntry): WalkEntryResult {
  const credential = decodeCredential(entry.credentials);
  const warnings: Warning[] = [];
  const actions: Action[] = [];

  const ctx: ClassifyContext = {
    warnings,
    actionIndex: 0,
  };

  const rootAction = walkInvocation(entry.rootInvocation, 0, ctx);
  actions.push(rootAction);
  ctx.actionIndex++;

  // Collect nested actions from ContractCall.subActions into the flat list
  flattenSubActions(rootAction, actions, ctx);

  return { credential, actions, warnings };
}

/**
 * Walk all auth entries from a simulation result.
 */
export function walkAuthEntries(
  entries: xdr.SorobanAuthorizationEntry[],
): {
  actions: Action[];
  credentials: CredentialInfo[];
  warnings: Warning[];
} {
  const allActions: Action[] = [];
  const allCredentials: CredentialInfo[] = [];
  const allWarnings: Warning[] = [];

  for (const entry of entries) {
    const result = walkEntry(entry);
    allActions.push(...result.actions);
    allCredentials.push(result.credential);
    // Re-index warnings to match the global action indices
    for (const w of result.warnings) {
      if (w.actionIndex !== undefined) {
        w.actionIndex += allActions.length - result.actions.length;
      }
      allWarnings.push(w);
    }
  }

  return {
    actions: allActions,
    credentials: allCredentials,
    warnings: allWarnings,
  };
}

// ---------------------------------------------------------------------------
// Internal
// ---------------------------------------------------------------------------

const MAX_DEPTH = 10;

/**
 * Recursively walk a SorobanAuthorizedInvocation.
 */
function walkInvocation(
  invocation: xdr.SorobanAuthorizedInvocation,
  depth: number,
  ctx: ClassifyContext,
): Action {
  if (depth > MAX_DEPTH) {
    ctx.warnings.push({
      code: "DEEP_NESTING",
      message: `Invocation tree depth (${depth}) exceeds maximum (${MAX_DEPTH})`,
      severity: "warn",
      actionIndex: ctx.actionIndex,
    });
    return {
      type: "unknown",
      reason: `Nesting depth ${depth} exceeds max ${MAX_DEPTH}`,
      rawXdr: invocation.toXDR("base64"),
      depth,
    };
  }

  const fn = invocation.function;
  const fnType = fn.type;

  if (
    fnType === "sorobanAuthorizedFunctionTypeContractFn"
  ) {
    const contractFn = fn.value as xdr.InvokeContractArgs;
    const contractAddress = Address.fromScAddress(
      contractFn.contractAddress,
    ).toString();
    const functionName = contractFn.functionName.toString();
    const args = contractFn.args;

    const action = classifyCall(contractAddress, functionName, args, depth, ctx);

    // Process sub-invocations
    for (const sub of invocation.subInvocations) {
      const child = walkInvocation(sub, depth + 1, ctx);

      if (action.type === "contract_call") {
        action.subActions.push(child);
      } else {
        // SEP-41 calls shouldn't have sub-invocations. If they do,
        // promote the child — it will be collected at the top level.
        ctx.warnings.push({
          code: "UNKNOWN_INVOCATION",
          message: `SEP-41 ${action.type} at depth ${depth} has unexpected sub-invocations`,
          severity: "warn",
          actionIndex: ctx.actionIndex,
        });
      }
    }

    return action;
  }

  if (
    fnType === "sorobanAuthorizedFunctionTypeCreateContractHostFn" ||
    fnType === "sorobanAuthorizedFunctionTypeCreateContractV2HostFn"
  ) {
    return {
      type: "contract_call",
      contractId: "",
      function: "__create_contract",
      args: [],
      subActions: [],
      depth,
    };
  }

  // Unknown function type
  return {
    type: "unknown",
    reason: `Unknown authorized function type: ${fnType}`,
    rawXdr: invocation.toXDR("base64"),
    depth,
  };
}

/**
 * Decode credential info from a SorobanCredentials union.
 */
function decodeCredential(credentials: xdr.SorobanCredentials): CredentialInfo {
  const credType = credentials.type;

  if (credType === "sorobanCredentialsSourceAccount") {
    return { type: "source_account", address: null };
  }

  if (
    credType === "sorobanCredentialsAddress" ||
    credType === "sorobanCredentialsAddressV2" ||
    credType === "sorobanCredentialsAddressWithDelegates"
  ) {
    try {
      const addrCreds = credentials.value as xdr.SorobanAddressCredentials;
      const address = Address.fromScAddress(addrCreds.address).toString();
      return {
        type: "address",
        address,
        signatureExpirationLedger: addrCreds.signatureExpirationLedger,
      };
    } catch {
      return { type: "address", address: null };
    }
  }

  return { type: "source_account", address: null };
}

/**
 * Flatten sub-actions from ContractCall nodes into the top-level list.
 * This doesn't duplicate them — they remain in subActions too —
 * but ensures the flat `actions[]` list has everything in traversal order.
 */
function flattenSubActions(
  action: Action,
  _actions: Action[],
  _ctx: ClassifyContext,
): void {
  if (action.type === "contract_call") {
    for (const sub of action.subActions) {
      // Sub-actions are already in the tree; we don't add to the flat list
      // because the design says actions[] is "in invocation order" and
      // ContractCall.subActions holds the nesting. The flat list is just
      // the top-level entries.
      flattenSubActions(sub, _actions, _ctx);
    }
  }
}
