/**
 * Integration tests for SoroClear against testnet-deployed contracts.
 *
 * These tests make real network calls to Soroban testnet RPC and are
 * guarded behind SOROCLEAR_INTEGRATION=1 env var.
 *
 * Before running:
 *   1. Build contracts: cd contracts && bash build.sh
 *   2. Deploy to testnet: cd contracts && bash deploy-testnet.sh
 *   3. Run: SOROCLEAR_INTEGRATION=1 pnpm --filter @soroclear/core test
 */

import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Keypair,
  TransactionBuilder,
  Networks,
  Operation,
  Asset,
  xdr,
  Address,
  Contract,
  rpc as stellarRpc,
} from "@stellar/stellar-sdk";
import { previewTransaction } from "./preview.js";

// ---------------------------------------------------------------------------
// Guard: only run when SOROCLEAR_INTEGRATION=1
// ---------------------------------------------------------------------------

const RUN_INTEGRATION = process.env.SOROCLEAR_INTEGRATION === "1";
const describeIntegration = RUN_INTEGRATION ? describe : describe.skip;

// ---------------------------------------------------------------------------
// Load testnet contract addresses
// ---------------------------------------------------------------------------

interface TestnetContracts {
  tokenId: string;
  swapId: string;
  maliciousTokenId: string;
  deployerPublic: string;
  rpcUrl: string;
}

function loadContracts(): TestnetContracts {
  const jsonPath = resolve(
    dirname(fileURLToPath(import.meta.url)),
    "../../../contracts/.testnet-contracts.json",
  );
  let contracts: TestnetContracts;
  try {
    contracts = JSON.parse(readFileSync(jsonPath, "utf-8")) as TestnetContracts;
  } catch {
    throw new Error(
      "contracts/.testnet-contracts.json not found. Run contracts/deploy-testnet.sh first.",
    );
  }
  if (
    !contracts.tokenId ||
    !contracts.swapId ||
    !contracts.maliciousTokenId ||
    !contracts.deployerPublic
  ) {
    throw new Error(
      "contracts/.testnet-contracts.json has empty contract IDs. Run contracts/deploy-testnet.sh first.",
    );
  }
  return contracts;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeI128Val(amount: bigint): xdr.ScVal {
  const lo = amount & 0xffff_ffff_ffff_ffffn;
  const hi = amount >> 64n;
  return xdr.ScVal.scvI128(new xdr.Int128Parts({ lo, hi }));
}

const NETWORK_PASSPHRASE = Networks.TESTNET;
const I128_MAX = (1n << 127n) - 1n;

/**
 * Build a prepared-but-unsigned Soroban invoke transaction.
 */
async function buildInvokeTx(
  rpcUrl: string,
  sourcePublic: string,
  contractId: string,
  fnName: string,
  args: xdr.ScVal[],
): Promise<string> {
  const server = new stellarRpc.Server(rpcUrl);
  const account = await server.getAccount(sourcePublic);
  const contract = new Contract(contractId);

  const tx = new TransactionBuilder(account, {
    fee: "10000000",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(fnName, ...args))
    .setTimeout(30)
    .build();

  // Simulate to prepare (adds sorobanData and auth)
  const sim = await server.simulateTransaction(tx);
  if (stellarRpc.Api.isSimulationError(sim)) {
    throw new Error(`Simulation failed: ${sim.error}`);
  }

  const prepared = stellarRpc.assembleTransaction(tx, sim).build();
  return prepared.toXDR();
}

/**
 * Build a classic payment transaction (non-Soroban).
 */
async function buildClassicPaymentTx(
  rpcUrl: string,
  sourcePublic: string,
): Promise<string> {
  const server = new stellarRpc.Server(rpcUrl);
  const account = await server.getAccount(sourcePublic);

  const tx = new TransactionBuilder(account, {
    fee: "100",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(
      Operation.payment({
        destination: sourcePublic, // self-payment
        asset: Asset.native(),
        amount: "10",
      }),
    )
    .setTimeout(30)
    .build();

  return tx.toXDR();
}

// ---------------------------------------------------------------------------
// Integration tests
// ---------------------------------------------------------------------------

describeIntegration(
  "previewTransaction integration (testnet)",
  () => {
    let contracts: TestnetContracts;

    beforeAll(() => {
      contracts = loadContracts();
    });

    it(
      "previews a simple transfer",
      async () => {
        const { tokenId, deployerPublic, rpcUrl } = contracts;
        const bob = Keypair.random().publicKey();

        const txXdr = await buildInvokeTx(
          rpcUrl,
          deployerPublic,
          tokenId,
          "transfer",
          [
            new Address(deployerPublic).toScVal(),
            new Address(bob).toScVal(),
            makeI128Val(100n), // 100 raw = 0.0000100 with 7 decimals
          ],
        );

        const result = await previewTransaction(txXdr, rpcUrl, {
          networkPassphrase: NETWORK_PASSPHRASE,
          resolveToken: async () => ({ assetCode: "TEST", decimals: 7 }),
        });

        expect(result.ok).toBe(true);
        expect(result.actions.length).toBeGreaterThanOrEqual(1);

        const transfer = result.actions.find(
          (a) => a.type === "token_transfer",
        );
        expect(transfer).toBeDefined();
        if (transfer?.type === "token_transfer") {
          expect(transfer.assetCode).toBe("TEST");
          expect(transfer.amountHuman).toBe("0.0000100");
          expect(transfer.from).toBe(deployerPublic);
          expect(transfer.to).toBe(bob);
        }

        // No critical warnings
        expect(
          result.warnings.filter((w) => w.severity === "critical"),
        ).toHaveLength(0);
      },
      30_000,
    );

    it(
      "resolves token metadata on-chain",
      async () => {
        const { tokenId, deployerPublic, rpcUrl } = contracts;
        const bob = Keypair.random().publicKey();

        const txXdr = await buildInvokeTx(
          rpcUrl,
          deployerPublic,
          tokenId,
          "transfer",
          [
            new Address(deployerPublic).toScVal(),
            new Address(bob).toScVal(),
            makeI128Val(100n), // 100 raw = 0.0000100 with 7 decimals
          ],
        );

        // No resolveToken option: previewTransaction must query
        // symbol() / decimals() on-chain itself.
        const result = await previewTransaction(txXdr, rpcUrl, {
          networkPassphrase: NETWORK_PASSPHRASE,
        });

        expect(result.ok).toBe(true);

        const transfer = result.actions.find(
          (a) => a.type === "token_transfer",
        );
        expect(transfer).toBeDefined();
        if (transfer?.type === "token_transfer") {
          expect(transfer.assetCode).toBe("TEST");
          expect(transfer.decimals).toBe(7);
          expect(transfer.amountHuman).toBe("0.0000100");
        }
      },
      30_000,
    );

    it(
      "previews an unlimited approval with UNLIMITED_APPROVAL warning",
      async () => {
        const { tokenId, deployerPublic, rpcUrl } = contracts;
        const bob = Keypair.random().publicKey();

        const txXdr = await buildInvokeTx(
          rpcUrl,
          deployerPublic,
          tokenId,
          "approve",
          [
            new Address(deployerPublic).toScVal(),
            new Address(bob).toScVal(),
            makeI128Val(I128_MAX),
            xdr.ScVal.scvU32(999_999_999),
          ],
        );

        const result = await previewTransaction(txXdr, rpcUrl, {
          networkPassphrase: NETWORK_PASSPHRASE,
          resolveToken: async () => ({ assetCode: "TEST", decimals: 7 }),
        });

        expect(result.ok).toBe(true);

        const approval = result.actions.find(
          (a) => a.type === "token_approval",
        );
        expect(approval).toBeDefined();
        if (approval?.type === "token_approval") {
          expect(approval.amountHuman).toBe("unlimited");
        }

        const unlimitedWarning = result.warnings.find(
          (w) => w.code === "UNLIMITED_APPROVAL",
        );
        expect(unlimitedWarning).toBeDefined();
        expect(unlimitedWarning!.severity).toBe("critical");

        expect(result.summary).toContain("Approve unlimited");
      },
      30_000,
    );

    it(
      "previews a nested swap with sub-invocation transfers",
      async () => {
        const { swapId, tokenId, deployerPublic, rpcUrl } = contracts;

        // For the swap to work, we need two tokens. Use tokenId for both
        // (the swap just calls transfer twice — it doesn't check they differ).
        const txXdr = await buildInvokeTx(
          rpcUrl,
          deployerPublic,
          swapId,
          "swap",
          [
            new Address(deployerPublic).toScVal(), // user
            new Address(tokenId).toScVal(), // token_a
            new Address(tokenId).toScVal(), // token_b
            makeI128Val(50n), // amount_a
            makeI128Val(25n), // amount_b
          ],
        );

        const result = await previewTransaction(txXdr, rpcUrl, {
          networkPassphrase: NETWORK_PASSPHRASE,
          resolveToken: async () => ({ assetCode: "TEST", decimals: 7 }),
        });

        expect(result.ok).toBe(true);

        // Exactly one top-level action: the swap call itself.
        expect(result.actions).toHaveLength(1);
        const topAction = result.actions[0];
        expect(topAction.type).toBe("contract_call");
        if (topAction.type !== "contract_call") {
          throw new Error("expected contract_call");
        }
        expect(topAction.function).toBe("swap");
        expect(topAction.depth).toBe(0);

        // The user-authorised token_a transfer (user -> swap contract)
        // appears as a sub-action, since it is nested inside the same
        // authorisation entry the user signs for `swap`.
        //
        // The swap contract's own token_b transfer back to the user is
        // authorised implicitly by the contract (it spends its own
        // balance) and does NOT appear in the auth tree — see
        // docs/DESIGN.md's "honest limits" section.
        const tokenATransfer = topAction.subActions.find(
          (s) => s.type === "token_transfer",
        );
        expect(tokenATransfer).toBeDefined();
        if (tokenATransfer?.type === "token_transfer") {
          expect(tokenATransfer.depth).toBe(1);
          expect(tokenATransfer.from).toBe(deployerPublic);
          expect(tokenATransfer.amountRaw).toBe(50n);
        }
      },
      30_000,
    );

    it(
      "previews a burn with BURN_DETECTED warning",
      async () => {
        const { tokenId, deployerPublic, rpcUrl } = contracts;

        const txXdr = await buildInvokeTx(
          rpcUrl,
          deployerPublic,
          tokenId,
          "burn",
          [
            new Address(deployerPublic).toScVal(),
            makeI128Val(10n),
          ],
        );

        const result = await previewTransaction(txXdr, rpcUrl, {
          networkPassphrase: NETWORK_PASSPHRASE,
        });

        expect(result.ok).toBe(true);

        const burnWarning = result.warnings.find(
          (w) => w.code === "BURN_DETECTED",
        );
        expect(burnWarning).toBeDefined();
        expect(burnWarning!.severity).toBe("warn");
      },
      30_000,
    );

    it(
      "flags a real malicious token's spoofed symbol with SUSPICIOUS_TOKEN_SYMBOL",
      async () => {
        const { maliciousTokenId, deployerPublic, rpcUrl } = contracts;
        const bob = Keypair.random().publicKey();

        const txXdr = await buildInvokeTx(
          rpcUrl,
          deployerPublic,
          maliciousTokenId,
          "transfer",
          [
            new Address(deployerPublic).toScVal(),
            new Address(bob).toScVal(),
            makeI128Val(100n),
          ],
        );

        // No resolveToken override: this exercises the real on-chain
        // symbol()/decimals() query against the real deployed contract,
        // whose symbol() returns a string containing a right-to-left
        // override character (U+202E) and whose decimals() lies (returns
        // 0; see contracts/test-malicious-token/src/lib.rs).
        const result = await previewTransaction(txXdr, rpcUrl, {
          networkPassphrase: NETWORK_PASSPHRASE,
        });

        expect(result.ok).toBe(true);

        const transfer = result.actions.find((a) => a.type === "token_transfer");
        expect(transfer).toBeDefined();
        if (transfer?.type === "token_transfer") {
          // The bidi override character is stripped; the sanitised value
          // is shown, never the raw spoofed one.
          expect(transfer.assetCode).toBe("USDC-EVIL");
          expect(transfer.assetCode).not.toContain("‮");
          // decimals() lying (0) is passed through as-is — SoroClear has
          // no way to know the real decimals, only to flag the symbol.
          expect(transfer.decimals).toBe(0);
        }

        const suspiciousWarning = result.warnings.find(
          (w) => w.code === "SUSPICIOUS_TOKEN_SYMBOL",
        );
        expect(suspiciousWarning).toBeDefined();
        expect(suspiciousWarning!.severity).toBe("warn");
        expect(suspiciousWarning!.message).toContain(maliciousTokenId);
      },
      30_000,
    );

    it(
      "rejects a classic (non-Soroban) transaction",
      async () => {
        const { deployerPublic, rpcUrl } = contracts;

        const txXdr = await buildClassicPaymentTx(rpcUrl, deployerPublic);

        const result = await previewTransaction(txXdr, rpcUrl, {
          networkPassphrase: NETWORK_PASSPHRASE,
        });

        expect(result.ok).toBe(false);
        expect(result.summary).toContain("Not a Soroban transaction");
      },
      30_000,
    );
  },
);
