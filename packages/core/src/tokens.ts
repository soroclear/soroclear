import {
  Address,
  Contract,
  rpc as stellarRpc,
  StrKey,
  TransactionBuilder,
  Networks,
  xdr,
  Account,
} from "@stellar/stellar-sdk";
import type { TokenMeta, PreviewOptions } from "./types.js";

// ---------------------------------------------------------------------------
// Asset symbol sanitisation
//
// A custom token contract's symbol() is attacker-controlled: a malicious token
// can return a string containing Unicode bidi overrides, zero-width characters,
// or control characters to spoof a different asset code visually, or an
// excessively long string to disrupt a UI that doesn't expect one. We sanitise
// every non-SAC resolved symbol — both the on-chain symbol() path and a
// caller's own resolveToken — before it's shown to a signer.
//
// Confirmed Stellar Asset Contracts (SACs) are an exception: their classic
// asset code and issuer come directly from the ledger's contract instance
// entry (ContractExecutableStellarAsset + AssetInfo storage) enforced by the
// Stellar protocol, not from a contract symbol() call, so they do not need
// symbol sanitisation.
// ---------------------------------------------------------------------------

/**
 * Stellar classic asset codes are at most 12 alphanumeric characters (the
 * longer of the two classic lengths, 4 or 12). SEP-41's symbol() isn't
 * bound to that limit, but a legitimate asset code deployed on Stellar
 * realistically fits it, so anything longer is already atypical — cap
 * display length here rather than let a crafted long string stretch a UI.
 */
const MAX_SYMBOL_LENGTH = 12;

/** Stellar Asset Contracts always use 7 decimal places (stroops). */
const SAC_DEFAULT_DECIMALS = 7;

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F-\u009F]/g;
/** Bidi override (U+202A-E) and isolate (U+2066-9) formatting characters. */
const BIDI_OVERRIDE_ISOLATE_RE = /[\u202A-\u202E\u2066-\u2069]/g;
/** Zero-width space/joiner/non-joiner and the zero-width no-break space (BOM). */
const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/g;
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
 * Extract canonical classic asset metadata from a Soroban contract instance
 * ledger entry if and only if it is a Stellar Asset Contract (SAC).
 *
 * Returns null for non-SAC contracts (e.g. Wasm contracts) or malformed
 * ledger entries.
 */
export function parseSacInstanceEntry(
  entryData: xdr.LedgerEntryData,
): TokenMeta | null {
  if (entryData.type !== "contractData") {
    return null;
  }

  const contractData = entryData.value;
  if (contractData.val.type !== "scvContractInstance") {
    return null;
  }

  const instance = contractData.val.value;
  if (instance.executable.type !== "contractExecutableStellarAsset") {
    return null;
  }

  const storage = instance.storage ?? [];
  let decimals = SAC_DEFAULT_DECIMALS;
  let assetCode: string | null = null;
  let issuer: string | undefined;

  for (const item of storage) {
    // METADATA map contains { decimal: u32, name: string, symbol: string }
    if (
      item.key.type === "scvSymbol" &&
      item.key.value.toString() === "METADATA" &&
      item.val.type === "scvMap" &&
      item.val.value
    ) {
      for (const kv of item.val.value) {
        if (
          kv.key.type === "scvSymbol" &&
          kv.key.value.toString() === "decimal" &&
          kv.val.type === "scvU32"
        ) {
          decimals = kv.val.value as number;
        }
      }
    }

    // AssetInfo enum stored under key Vec[Symbol("AssetInfo")]
    if (
      item.key.type === "scvVec" &&
      item.key.value &&
      item.key.value.length === 1 &&
      item.key.value[0].type === "scvSymbol" &&
      item.key.value[0].value.toString() === "AssetInfo" &&
      item.val.type === "scvVec" &&
      item.val.value &&
      item.val.value.length >= 1
    ) {
      const variant = item.val.value[0];
      if (variant.type !== "scvSymbol") {
        continue;
      }
      const variantName = variant.value.toString();

      if (variantName === "Native") {
        assetCode = "XLM";
        issuer = undefined;
      } else if (
        (variantName === "AlphaNum4" || variantName === "AlphaNum12") &&
        item.val.value.length >= 2 &&
        item.val.value[1].type === "scvMap" &&
        item.val.value[1].value
      ) {
        for (const field of item.val.value[1].value) {
          if (field.key.type !== "scvSymbol") continue;
          const fieldName = field.key.value.toString();
          if (fieldName === "asset_code" && field.val.type === "scvString") {
            assetCode = field.val.value.toString();
          } else if (fieldName === "issuer" && field.val.type === "scvBytes") {
            const rawBytes = (field.val.value as { value?: Uint8Array }).value ?? field.val.value;
            if (rawBytes instanceof Uint8Array && rawBytes.length === 32) {
              issuer = StrKey.encodeEd25519PublicKey(Buffer.from(rawBytes));
            }
          }
        }
      }
    }
  }

  if (!assetCode) {
    return null;
  }

  return issuer !== undefined
    ? { assetCode, decimals, isStellarAssetContract: true, issuer }
    : { assetCode, decimals, isStellarAssetContract: true };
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
   *
   * For confirmed Stellar Asset Contracts (SACs) resolved from ledger data,
   * the canonical classic asset code and issuer are returned directly without
   * symbol sanitisation. For all other tokens (and caller-supplied resolvers),
   * the returned assetCode is sanitised; check isSuspicious() for whether
   * sanitisation changed anything (caller should emit SUSPICIOUS_TOKEN_SYMBOL).
   */
  async resolve(contractId: string): Promise<TokenMeta | null> {
    if (this.cache.has(contractId)) {
      return this.cache.get(contractId)!;
    }

    let result: TokenMeta | null = null;
    let verifiedSac = false;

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
      const onChain = await this.resolveOnChain(contractId);
      if (onChain) {
        result = onChain;
        verifiedSac = onChain.isStellarAssetContract === true;
      }
    }

    if (result && !verifiedSac) {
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
   * Check whether a contract is a built-in Stellar Asset Contract (SAC) by
   * inspecting its persistent contract-instance ledger entry.
   */
  private async resolveStellarAssetContract(
    contractId: string,
  ): Promise<TokenMeta | null> {
    try {
      const key = xdr.LedgerKey.contractData(
        new xdr.LedgerKeyContractData({
          contract: Address.fromString(contractId).toScAddress(),
          key: xdr.ScVal.scvLedgerKeyContractInstance(),
          durability: xdr.ContractDataDurability.persistent,
        }),
      );

      const response = await this.rpcServer.getLedgerEntries(key);
      const entry = response.entries?.[0];
      if (!entry) {
        return null;
      }

      return parseSacInstanceEntry(entry.val);
    } catch {
      return null;
    }
  }

  /**
   * Resolve token metadata on-chain: first inspect the contract instance
   * ledger entry for SAC detection, falling back to symbol()/decimals()
   * simulation for custom SEP-41 contracts.
   */
  private async resolveOnChain(contractId: string): Promise<TokenMeta | null> {
    const sacMeta = await this.resolveStellarAssetContract(contractId);
    if (sacMeta) {
      return sacMeta;
    }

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
        isStellarAssetContract: false,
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
