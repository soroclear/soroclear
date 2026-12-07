/**
 * Integration test for the built CLI against testnet-deployed contracts.
 *
 * Guarded behind SOROCLEAR_INTEGRATION=1. Before running:
 *   1. Build contracts: cd contracts && bash build.sh
 *   2. Deploy to testnet: cd contracts && bash deploy-testnet.sh
 *   3. Build the CLI: pnpm --filter @soroclear/cli build
 *   4. Run: SOROCLEAR_INTEGRATION=1 pnpm --filter @soroclear/cli test
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Keypair,
  TransactionBuilder,
  Networks,
  Contract,
  Address,
  xdr,
  rpc as stellarRpc,
} from "@stellar/stellar-sdk";

const RUN_INTEGRATION = process.env.SOROCLEAR_INTEGRATION === "1";
const describeIntegration = RUN_INTEGRATION ? describe : describe.skip;

interface TestnetContracts {
  tokenId: string;
  swapId: string;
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
    contracts = JSON.parse(
      readFileSync(jsonPath, "utf-8"),
    ) as TestnetContracts;
  } catch {
    throw new Error(
      "contracts/.testnet-contracts.json not found. Run contracts/deploy-testnet.sh first.",
    );
  }
  if (!contracts.tokenId || !contracts.deployerPublic) {
    throw new Error(
      "contracts/.testnet-contracts.json has empty contract IDs. Run contracts/deploy-testnet.sh first.",
    );
  }
  return contracts;
}

function makeI128Val(amount: bigint): xdr.ScVal {
  const lo = amount & 0xffff_ffff_ffff_ffffn;
  const hi = amount >> 64n;
  return xdr.ScVal.scvI128(new xdr.Int128Parts({ lo, hi }));
}

const I128_MAX = (1n << 127n) - 1n;
const NETWORK_PASSPHRASE = Networks.TESTNET;

/** Builds a prepared-but-unsigned "approve" tx with an unlimited allowance. */
async function buildUnlimitedApprovalXdr(
  rpcUrl: string,
  sourcePublic: string,
  tokenId: string,
): Promise<string> {
  const server = new stellarRpc.Server(rpcUrl);
  const account = await server.getAccount(sourcePublic);
  const contract = new Contract(tokenId);
  const spender = Keypair.random().publicKey();

  const tx = new TransactionBuilder(account, {
    fee: "10000000",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(
      contract.call(
        "approve",
        new Address(sourcePublic).toScVal(),
        new Address(spender).toScVal(),
        makeI128Val(I128_MAX),
        xdr.ScVal.scvU32(999_999_999),
      ),
    )
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (stellarRpc.Api.isSimulationError(sim)) {
    throw new Error(`Simulation failed: ${sim.error}`);
  }
  const prepared = stellarRpc.assembleTransaction(tx, sim).build();
  return prepared.toXDR();
}

const CLI_ENTRY = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../dist/index.js",
);

interface CliRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

function runCli(args: string[]): CliRunResult {
  try {
    const stdout = execFileSync(process.execPath, [CLI_ENTRY, ...args], {
      encoding: "utf-8",
    });
    return { exitCode: 0, stdout, stderr: "" };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return {
      exitCode: e.status ?? 1,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? "",
    };
  }
}

describeIntegration("CLI integration (testnet)", () => {
  let contracts: TestnetContracts;

  beforeAll(() => {
    contracts = loadContracts();
  });

  it(
    "exits 1 and reports UNLIMITED_APPROVAL for an unlimited approval transaction",
    async () => {
      const xdrStr = await buildUnlimitedApprovalXdr(
        contracts.rpcUrl,
        contracts.deployerPublic,
        contracts.tokenId,
      );

      const result = runCli([
        "preview",
        xdrStr,
        "--rpc",
        contracts.rpcUrl,
        "--network",
        "testnet",
        "--no-color",
      ]);

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toContain("UNLIMITED_APPROVAL");
      expect(result.stdout).toContain("unlimited");
      expect(result.stdout).not.toMatch(/\d{10,}/);
    },
    30_000,
  );
});
