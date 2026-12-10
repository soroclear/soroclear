import type { rpc } from "@stellar/stellar-sdk";

// ---------------------------------------------------------------------------
// Warning codes
// ---------------------------------------------------------------------------

export type WarningCode =
  | "UNLIMITED_APPROVAL"
  | "APPROVAL_LONG_EXPIRY"
  | "UNKNOWN_TOKEN"
  | "UNKNOWN_INVOCATION"
  | "DEEP_NESTING"
  | "MULTIPLE_SIGNERS"
  | "SIMULATION_FAILED"
  | "LARGE_TRANSFER"
  | "BURN_DETECTED"
  | "SELF_TRANSFER"
  | "STATE_EXPIRY_RISK"
  | "SUSPICIOUS_TOKEN_SYMBOL";

export interface Warning {
  /** Machine-readable code for programmatic handling. */
  code: WarningCode;
  /** Human-readable description. */
  message: string;
  /** Severity level. */
  severity: "info" | "warn" | "critical";
  /** If this warning relates to a specific action, its index in actions[]. */
  actionIndex?: number;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export interface TokenTransfer {
  type: "token_transfer";
  /** SEP-41 function that was called. */
  function: "transfer" | "transfer_from";
  /** The contract address of the token. */
  contractId: string;
  /** Asset code if resolvable (e.g. "USDC"), otherwise null. */
  assetCode: string | null;
  /** Address of the sender / source of funds. */
  from: string;
  /** Address of the recipient. */
  to: string;
  /** Raw i128 amount as a bigint. */
  amountRaw: bigint;
  /** Human-readable amount after applying decimals, e.g. "100.00". */
  amountHuman: string;
  /** Number of decimals used to format amountHuman. */
  decimals: number;
  /** Depth in the invocation tree (0 = top-level). */
  depth: number;
}

export interface TokenApproval {
  type: "token_approval";
  /** SEP-41 function. */
  function: "approve";
  /** The contract address of the token. */
  contractId: string;
  /** Asset code if resolvable, otherwise null. */
  assetCode: string | null;
  /** Address granting the approval. */
  from: string;
  /** Address being approved to spend. */
  spender: string;
  /** Raw i128 allowance as a bigint. */
  amountRaw: bigint;
  /** Human-readable allowance. */
  amountHuman: string;
  /** Number of decimals. */
  decimals: number;
  /** Ledger number at which the approval expires. */
  expirationLedger: number;
  /** Depth in the invocation tree. */
  depth: number;
}

export interface ContractCall {
  type: "contract_call";
  /** Contract being invoked. */
  contractId: string;
  /** Function name on the contract. */
  function: string;
  /** Decoded arguments as JSON-safe values (best-effort). */
  args: unknown[];
  /** Sub-actions authorised inside this call. */
  subActions: Action[];
  /** Depth in the invocation tree. */
  depth: number;
}

export interface UnknownAction {
  type: "unknown";
  /** Why we could not decode this entry. */
  reason: string;
  /** Raw XDR of the SorobanAuthorizedInvocation, base64-encoded. */
  rawXdr: string;
  /** Depth in the invocation tree. */
  depth: number;
}

export interface TokenBurn {
  type: "token_burn";
  /** SEP-41 function that was called. */
  function: "burn" | "burn_from";
  /** The contract address of the token. */
  contractId: string;
  /** Asset code if resolvable (e.g. "USDC"), otherwise null. */
  assetCode: string | null;
  /** Address whose balance is burned. */
  from: string;
  /** Raw i128 amount as a bigint. */
  amountRaw: bigint;
  /** Human-readable amount after applying decimals, e.g. "500.00". */
  amountHuman: string;
  /** Number of decimals used to format amountHuman. */
  decimals: number;
  /** Depth in the invocation tree (0 = top-level). */
  depth: number;
}

export type Action =
  | TokenTransfer
  | TokenApproval
  | TokenBurn
  | ContractCall
  | UnknownAction;

// ---------------------------------------------------------------------------
// Token metadata
// ---------------------------------------------------------------------------

export interface TokenMeta {
  assetCode: string;
  decimals: number;
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export interface PreviewOptions {
  /** Network passphrase (default: auto-detect from RPC). */
  networkPassphrase?: string;
  /** Abort signal for cancellation. */
  signal?: AbortSignal;
  /**
   * Optional token metadata resolver. When provided, SoroClear calls this
   * instead of making on-chain queries for asset code and decimals.
   */
  resolveToken?: (contractId: string) => Promise<TokenMeta | null>;
  /** Threshold (in human-readable units) above which LARGE_TRANSFER fires. */
  largeTransferThreshold?: Record<string, string>;
  /**
   * Current ledger sequence number. When provided, enables the
   * APPROVAL_LONG_EXPIRY check (expirationLedger > currentLedger + 1_000_000).
   */
  currentLedger?: number;
  /**
   * Contract addresses exempt from STATE_EXPIRY_RISK warnings.
   * Actions at depth >= 3 touching contracts not in this list emit a warning.
   */
  trustedContracts?: string[];
}

// ---------------------------------------------------------------------------
// Result
// ---------------------------------------------------------------------------

export interface PreviewResult {
  /** Whether the simulation succeeded. */
  ok: boolean;
  /** Human-readable one-line summary, e.g. "Transfer 100.00 USDC → GA…B4". */
  summary: string;
  /** Decoded actions from the auth tree, in invocation order. */
  actions: Action[];
  /** Risk warnings (may be present even when ok === true). */
  warnings: Warning[];
  /** Raw simulation response for advanced users / debugging. */
  raw: {
    /** The simulation response from the RPC. */
    simulationResponse: rpc.Api.SimulateTransactionResponse;
    /** The original transaction envelope XDR, for reference. */
    transactionXdr: string;
  };
}
