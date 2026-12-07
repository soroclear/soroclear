import {
  Contract,
  rpc as stellarRpc,
  TransactionBuilder,
  Networks,
  xdr,
  Account,
} from "@stellar/stellar-sdk";
import type { TokenMeta, PreviewOptions } from "./types.js";

/**
 * A token metadata resolver that caches results per contractId
 * within a single preview call.
 */
export class TokenResolver {
  private cache = new Map<string, TokenMeta | null>();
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

    this.cache.set(contractId, result);
    return result;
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
