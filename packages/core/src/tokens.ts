import {
  Contract,
  rpc as stellarRpc,
  TransactionBuilder,
  Networks,
  xdr,
  Account,
} from "@stellar/stellar-sdk";
import type { TokenMeta, PreviewOptions } from "./types.js";

// ---------------------------------------------------------------------------
// Asset symbol sanitisation
//
// A token contract's symbol() is attacker-controlled: a malicious token can
// return a string containing Unicode bidi overrides, zero-width characters,
// or control characters to spoof a different asset code visually, or an
// excessively long string to disrupt a UI that doesn't expect one. We
// sanitise every resolved symbol — both the on-chain path and a caller's
// own resolveToken — before it's shown to a signer.
// ---------------------------------------------------------------------------

/**
 * Stellar classic asset codes are at most 12 alphanumeric characters (the
 * longer of the two classic lengths, 4 or 12). SEP-41's symbol() isn't
 * bound to that limit, but a legitimate asset code deployed on Stellar
 * realistically fits it, so anything longer is already atypical — cap
 * display length here rather than let a crafted long string stretch a UI.
 */
const MAX_SYMBOL_LENGTH = 12;

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F-\u009F]/g;
/** Bidi override (U+202A-E) and isolate (U+2066-9) formatting characters. */
const BIDI_OVERRIDE_ISOLATE_RE = /[‪-‮⁦-⁩]/g;
/** Zero-width space/joiner/non-joiner and the zero-width no-break space (BOM). */
const ZERO_WIDTH_RE = /[​-‍﻿]/g;
const WHITESPACE_RE = /\s+/g;

export interface SanitizedSymbol {
  /** The sanitised value — use this, never the raw input, for display. */
  value: string;
  /** True if sanitisation altered the value, or it was empty either way. */
  suspicious: boolean;
}

/** Strip dangerous/invisible characters from a token symbol and cap its length. */
export function sanitizeAssetSymbol(raw: string): SanitizedSymbol {
  let value = raw
    .replace(CONTROL_CHARS_RE, "")
    .replace(BIDI_OVERRIDE_ISOLATE_RE, "")
    .replace(ZERO_WIDTH_RE, "")
    .replace(WHITESPACE_RE, " ")
    .trim();

  const tooLong = value.length > MAX_SYMBOL_LENGTH;
  if (tooLong) {
    value = value.slice(0, MAX_SYMBOL_LENGTH);
  }

  const changed = value !== raw;
  return { value, suspicious: changed || value.length === 0 };
}

/**
 * A token metadata resolver that caches results per contractId
 * within a single preview call.
 */
export class TokenResolver {
  private cache = new Map<string, TokenMeta | null>();
  private suspiciousContracts = new Set<string>();
  private rpcServer: stellarRpc.Server;
  private networkPassphrase: string;
  private userResolver?: PreviewOptions["resolveToken"];

  constructor(
    rpcUrl: string,
    networkPassphrase: string,
    userResolver?: PreviewOptions["resolveToken"],
  ) {
    this.rpcServer = new stellarRpc.Server(rpcUrl);
    this.networkPassphrase = networkPassphrase;
    this.userResolver = userResolver;
  }

  /**
   * Resolve token metadata for a contract.
   * Returns null if resolution fails (caller should emit UNKNOWN_TOKEN).
   * The returned assetCode is always sanitised; check isSuspicious() for
   * whether sanitisation changed anything (caller should emit
   * SUSPICIOUS_TOKEN_SYMBOL).
   */
  async resolve(contractId: string): Promise<TokenMeta | null> {
    if (this.cache.has(contractId)) {
      return this.cache.get(contractId)!;
    }

    let result: TokenMeta | null = null;

    // Try user-provided resolver first
    if (this.userResolver) {
      try {
        result = await this.userResolver(contractId);
      } catch {
        // Fall through to on-chain resolution
      }
    }

    // Fall back to on-chain resolution
    if (!result) {
      result = await this.resolveOnChain(contractId);
    }

    if (result) {
      const sanitized = sanitizeAssetSymbol(result.assetCode);
      if (sanitized.suspicious) {
        this.suspiciousContracts.add(contractId);
      }
      result = { ...result, assetCode: sanitized.value };
    }

    this.cache.set(contractId, result);
    return result;
  }

  /** True if the symbol resolved for this contract was sanitised (changed or empty). */
  isSuspicious(contractId: string): boolean {
    return this.suspiciousContracts.has(contractId);
  }

  /**
   * Query symbol() and decimals() on-chain.
   */
  private async resolveOnChain(contractId: string): Promise<TokenMeta | null> {
    try {
      const contract = new Contract(contractId);

      // We need a source account for building the transaction.
      // Use a dummy account — these are read-only simulation calls.
      const dummyAccount = new Account(
        "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
        "0",
      );

      const [assetCode, decimals] = await Promise.all([
        this.callContractFn(contract, dummyAccount, "symbol"),
        this.callContractFn(contract, dummyAccount, "decimals"),
      ]);

      if (assetCode === null || decimals === null) {
        return null;
      }

      return {
        assetCode: String(assetCode),
        decimals: Number(decimals),
      };
    } catch {
      return null;
    }
  }

  /**
   * Simulate a single read-only contract function call.
   */
  private async callContractFn(
    contract: Contract,
    source: Account,
    fnName: string,
  ): Promise<unknown> {
    try {
      const tx = new TransactionBuilder(source, {
        fee: "100",
        networkPassphrase: this.networkPassphrase,
      })
        .addOperation(contract.call(fnName))
        .setTimeout(30)
        .build();

      const sim = await this.rpcServer.simulateTransaction(tx);

      if (stellarRpc.Api.isSimulationSuccess(sim) && sim.result) {
        return decodeRetval(sim.result.retval);
      }
      return null;
    } catch {
      return null;
    }
  }
}

/**
 * Best-effort decode of a simulation return value.
 */
function decodeRetval(val: xdr.ScVal): unknown {
  switch (val.type) {
    case "scvString":
    case "scvSymbol":
      return val.value?.toString() ?? "";
    case "scvU32":
    case "scvI32":
      return val.value as number;
    case "scvU64":
    case "scvI64":
      return Number(val.value as bigint);
    case "scvBool":
      return val.value as boolean;
    default:
      return null;
  }
}

/**
 * Detect network passphrase from an RPC endpoint.
 */
export async function detectNetwork(rpcUrl: string): Promise<string> {
  try {
    const server = new stellarRpc.Server(rpcUrl);
    const health = await server.getNetwork();
    return health.passphrase ?? Networks.TESTNET;
  } catch {
    // Default to testnet if detection fails
    return Networks.TESTNET;
  }
}
