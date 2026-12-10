import { xdr, Address } from "@stellar/stellar-sdk";
import type {
  Action,
  TokenTransfer,
  TokenApproval,
  TokenBurn,
  ContractCall,
  Warning,
} from "./types.js";
import { decodeI128 } from "./amounts.js";

/** Context passed through the classification pipeline. */
export interface ClassifyContext {
  /** Warnings accumulated during classification. */
  warnings: Warning[];
  /** Current index in the global actions array (for warning.actionIndex). */
  actionIndex: number;
}

/**
 * Check if an ScVal is an address type (scvAddress).
 */
function isAddressScVal(val: xdr.ScVal): boolean {
  return val.type === "scvAddress";
}

/**
 * Check if an ScVal is an i128 type.
 */
function isI128ScVal(val: xdr.ScVal): boolean {
  return val.type === "scvI128";
}

/**
 * Check if an ScVal is a u32 type.
 */
function isU32ScVal(val: xdr.ScVal): boolean {
  return val.type === "scvU32";
}

/**
 * Safely extract an Address string from an ScVal.
 * Returns null if the ScVal is not an address.
 */
function extractAddress(val: xdr.ScVal): string | null {
  if (!isAddressScVal(val)) return null;
  try {
    return Address.fromScVal(val).toString();
  } catch {
    return null;
  }
}

/**
 * Safely extract a u32 from an ScVal.
 */
function extractU32(val: xdr.ScVal): number | null {
  if (!isU32ScVal(val)) return null;
  return val.value as number;
}

/**
 * Classify a contract function call into one of the Action types.
 *
 * SEP-41 detection is name-based with argument validation:
 *   - transfer(Address, Address, i128) → TokenTransfer
 *   - transfer_from(Address, Address, Address, i128) → TokenTransfer
 *   - approve(Address, Address, i128, u32) → TokenApproval
 *   - burn / burn_from → ContractCall + BURN_DETECTED warning
 *   - anything else → ContractCall
 *
 * If the function name matches a SEP-41 name but the arguments don't match
 * the expected types/count, we fall back to ContractCall with a warning.
 */
export function classifyCall(
  contractId: string,
  functionName: string,
  args: xdr.ScVal[],
  depth: number,
  ctx: ClassifyContext,
): Action {
  switch (functionName) {
    case "transfer":
      return classifyTransfer(contractId, functionName, args, depth, ctx);
    case "transfer_from":
      return classifyTransferFrom(contractId, functionName, args, depth, ctx);
    case "approve":
      return classifyApprove(contractId, functionName, args, depth, ctx);
    case "burn":
    case "burn_from":
      return classifyBurn(contractId, functionName, args, depth, ctx);
    default:
      return makeContractCall(contractId, functionName, args, depth);
  }
}

/**
 * Classify a `transfer(from, to, amount)` call.
 */
function classifyTransfer(
  contractId: string,
  functionName: "transfer" | "transfer_from",
  args: xdr.ScVal[],
  depth: number,
  ctx: ClassifyContext,
): TokenTransfer | ContractCall {
  // transfer expects 3 args: Address, Address, i128
  if (
    args.length !== 3 ||
    !isAddressScVal(args[0]) ||
    !isAddressScVal(args[1]) ||
    !isI128ScVal(args[2])
  ) {
    ctx.warnings.push({
      code: "UNKNOWN_INVOCATION",
      message: `Function '${functionName}' has SEP-41 name but unexpected arguments (count=${args.length})`,
      severity: "warn",
      actionIndex: ctx.actionIndex,
    });
    return makeContractCall(contractId, functionName, args, depth);
  }

  const from = extractAddress(args[0])!;
  const to = extractAddress(args[1])!;
  const amountRaw = decodeI128(args[2]);

  return {
    type: "token_transfer",
    function: "transfer",
    contractId,
    assetCode: null, // resolved later by token metadata
    from,
    to,
    amountRaw,
    amountHuman: "", // formatted later after decimals lookup
    decimals: 0,
    depth,
  };
}

/**
 * Classify a `transfer_from(spender, from, to, amount)` call.
 */
function classifyTransferFrom(
  contractId: string,
  functionName: "transfer" | "transfer_from",
  args: xdr.ScVal[],
  depth: number,
  ctx: ClassifyContext,
): TokenTransfer | ContractCall {
  // transfer_from expects 4 args: Address, Address, Address, i128
  if (
    args.length !== 4 ||
    !isAddressScVal(args[0]) ||
    !isAddressScVal(args[1]) ||
    !isAddressScVal(args[2]) ||
    !isI128ScVal(args[3])
  ) {
    ctx.warnings.push({
      code: "UNKNOWN_INVOCATION",
      message: `Function '${functionName}' has SEP-41 name but unexpected arguments (count=${args.length})`,
      severity: "warn",
      actionIndex: ctx.actionIndex,
    });
    return makeContractCall(contractId, functionName, args, depth);
  }

  // spender is args[0], from is args[1], to is args[2]
  const from = extractAddress(args[1])!;
  const to = extractAddress(args[2])!;
  const amountRaw = decodeI128(args[3]);

  return {
    type: "token_transfer",
    function: "transfer_from",
    contractId,
    assetCode: null,
    from,
    to,
    amountRaw,
    amountHuman: "",
    decimals: 0,
    depth,
  };
}

/**
 * Classify an `approve(from, spender, amount, expirationLedger)` call.
 */
function classifyApprove(
  contractId: string,
  functionName: string,
  args: xdr.ScVal[],
  depth: number,
  ctx: ClassifyContext,
): TokenApproval | ContractCall {
  // approve expects 4 args: Address, Address, i128, u32
  if (
    args.length !== 4 ||
    !isAddressScVal(args[0]) ||
    !isAddressScVal(args[1]) ||
    !isI128ScVal(args[2]) ||
    !isU32ScVal(args[3])
  ) {
    ctx.warnings.push({
      code: "UNKNOWN_INVOCATION",
      message: `Function '${functionName}' has SEP-41 name but unexpected arguments (count=${args.length})`,
      severity: "warn",
      actionIndex: ctx.actionIndex,
    });
    return makeContractCall(contractId, functionName, args, depth);
  }

  const from = extractAddress(args[0])!;
  const spender = extractAddress(args[1])!;
  const amountRaw = decodeI128(args[2]);
  const expirationLedger = extractU32(args[3])!;

  return {
    type: "token_approval",
    function: "approve",
    contractId,
    assetCode: null,
    from,
    spender,
    amountRaw,
    amountHuman: "",
    decimals: 0,
    expirationLedger,
    depth,
  };
}

/**
 * Classify a `burn(from, amount)` or `burn_from(spender, from, amount)` call
 * into a dedicated TokenBurn action with decoded amount, plus BURN_DETECTED warning.
 */
function classifyBurn(
  contractId: string,
  functionName: "burn" | "burn_from",
  args: xdr.ScVal[],
  depth: number,
  ctx: ClassifyContext,
): TokenBurn | ContractCall {
  ctx.warnings.push({
    code: "BURN_DETECTED",
    message: `Token burn detected: ${functionName}() on ${contractId}`,
    severity: "warn",
    actionIndex: ctx.actionIndex,
  });

  if (functionName === "burn") {
    if (args.length !== 2 || !isAddressScVal(args[0]) || !isI128ScVal(args[1])) {
      ctx.warnings.push({
        code: "UNKNOWN_INVOCATION",
        message: `Function 'burn' has SEP-41 name but unexpected arguments (count=${args.length})`,
        severity: "warn",
        actionIndex: ctx.actionIndex,
      });
      return makeContractCall(contractId, functionName, args, depth);
    }
    return {
      type: "token_burn",
      function: "burn",
      contractId,
      assetCode: null,
      from: extractAddress(args[0])!,
      amountRaw: decodeI128(args[1]),
      amountHuman: "",
      decimals: 0,
      depth,
    };
  }

  // burn_from(spender, from, amount)
  if (
    args.length !== 3 ||
    !isAddressScVal(args[0]) ||
    !isAddressScVal(args[1]) ||
    !isI128ScVal(args[2])
  ) {
    ctx.warnings.push({
      code: "UNKNOWN_INVOCATION",
      message: `Function 'burn_from' has SEP-41 name but unexpected arguments (count=${args.length})`,
      severity: "warn",
      actionIndex: ctx.actionIndex,
    });
    return makeContractCall(contractId, functionName, args, depth);
  }
  return {
    type: "token_burn",
    function: "burn_from",
    contractId,
    assetCode: null,
    from: extractAddress(args[1])!,
    amountRaw: decodeI128(args[2]),
    amountHuman: "",
    decimals: 0,
    depth,
  };
}

/**
 * Build a generic ContractCall action.
 */
function makeContractCall(
  contractId: string,
  functionName: string,
  args: xdr.ScVal[],
  depth: number,
): ContractCall {
  return {
    type: "contract_call",
    contractId,
    function: functionName,
    args: args.map(bestEffortDecode),
    subActions: [],
    depth,
  };
}

/**
 * Best-effort decode of an ScVal into a JSON-safe value.
 */
function bestEffortDecode(val: xdr.ScVal): unknown {
  switch (val.type) {
    case "scvBool":
      return val.value as boolean;
    case "scvVoid":
      return null;
    case "scvU32":
    case "scvI32":
      return val.value as number;
    case "scvU64":
    case "scvI64":
      return (val.value as bigint).toString();
    case "scvI128": {
      try {
        return decodeI128(val).toString();
      } catch {
        return "<i128:decode-error>";
      }
    }
    case "scvAddress": {
      try {
        return Address.fromScVal(val).toString();
      } catch {
        return "<address:decode-error>";
      }
    }
    case "scvString":
    case "scvSymbol":
      return val.value?.toString() ?? "";
    case "scvBytes":
      return `<bytes>`;
    default:
      return `<${val.type}>`;
  }
}
