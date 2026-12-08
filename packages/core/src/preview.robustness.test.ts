import { describe, it, expect } from "vitest";
import {
  Account,
  Address,
  Asset,
  Contract,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { previewTransaction } from "./preview.js";

/**
 * previewTransaction must never throw, for any input — a caller showing a
 * preview to a signer cannot afford an unhandled rejection. Every case here
 * calls the real previewTransaction (simulate.ts is NOT mocked, unlike
 * preview.test.ts), so these exercise the real XDR-parsing and
 * shape-validation path.
 */

const PASSPHRASE = Networks.TESTNET;
// Not a deployed contract — fine, since every case below either fails
// shape validation before any network call, or (the unreachable-RPC case)
// never gets a simulation response to decode in the first place.
const CONTRACT_ID = "CA4EB4LHLJUDP67T7UTD64JOLXT3V65ULD2Q7R5TN7MMEQBVC67FDA4T";
const SOURCE = Keypair.random().publicKey();
const DEST = Keypair.random().publicKey();
const REACHABLE_RPC = "https://mock-rpc.example.invalid"; // never actually dialed in cases that fail before the network step
const UNREACHABLE_RPC = "http://127.0.0.1:1"; // nothing listens here; connection refused fast

function freshAccount(): Account {
  return new Account(SOURCE, "100");
}

function i128(amount: bigint): xdr.ScVal {
  const lo = amount & 0xffff_ffff_ffff_ffffn;
  const hi = amount >> 64n;
  return xdr.ScVal.scvI128(new xdr.Int128Parts({ lo, hi }));
}

function buildSorobanTx(opCount: number): string {
  const builder = new TransactionBuilder(freshAccount(), {
    fee: "10000000",
    networkPassphrase: PASSPHRASE,
  });
  for (let i = 0; i < opCount; i++) {
    builder.addOperation(
      new Contract(CONTRACT_ID).call(
        "transfer",
        new Address(SOURCE).toScVal(),
        new Address(DEST).toScVal(),
        i128(100n),
      ),
    );
  }
  return builder.setTimeout(30).build().toXDR();
}

function buildClassicPaymentTx(): string {
  return new TransactionBuilder(freshAccount(), {
    fee: "100",
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(Operation.payment({ destination: DEST, asset: Asset.native(), amount: "10" }))
    .setTimeout(30)
    .build()
    .toXDR();
}

function buildFeeBumpTx(): string {
  const inner = new TransactionBuilder(freshAccount(), {
    fee: "100",
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(Operation.payment({ destination: DEST, asset: Asset.native(), amount: "10" }))
    .setTimeout(30)
    .build();
  return TransactionBuilder.buildFeeBumpTransaction(
    Keypair.random().publicKey(),
    "1000",
    inner,
    PASSPHRASE,
  ).toXDR();
}

/** Shared assertions for every malformed-input case: never throws, fails cleanly. */
function expectCleanFailure(result: Awaited<ReturnType<typeof previewTransaction>>) {
  expect(result.ok).toBe(false);
  expect(result.actions).toEqual([]);
  expect(result.warnings.some((w) => w.code === "SIMULATION_FAILED")).toBe(true);
  expect(result.warnings.find((w) => w.code === "SIMULATION_FAILED")?.severity).toBe("critical");
  expect(result.summary.length).toBeGreaterThan(0);
  expect(result.summary).toContain("Simulation failed");
}

describe("previewTransaction: never throws on malformed input", () => {
  it("handles an empty string", async () => {
    const result = await previewTransaction("", REACHABLE_RPC, { networkPassphrase: PASSPHRASE });
    expectCleanFailure(result);
  });

  it("handles a whitespace-only string", async () => {
    const result = await previewTransaction("   ", REACHABLE_RPC, { networkPassphrase: PASSPHRASE });
    expectCleanFailure(result);
  });

  it("handles a non-base64 string", async () => {
    const result = await previewTransaction("not valid! @#$%^&*()", REACHABLE_RPC, {
      networkPassphrase: PASSPHRASE,
    });
    expectCleanFailure(result);
  });

  it("handles valid base64 that is not XDR", async () => {
    const notXdr = Buffer.from(
      "hello world, this is definitely not xdr data at all",
    ).toString("base64");
    const result = await previewTransaction(notXdr, REACHABLE_RPC, {
      networkPassphrase: PASSPHRASE,
    });
    expectCleanFailure(result);
  });

  it("handles a fee-bump transaction", async () => {
    const result = await previewTransaction(buildFeeBumpTx(), REACHABLE_RPC, {
      networkPassphrase: PASSPHRASE,
    });
    expectCleanFailure(result);
  });

  it("handles a multi-operation Soroban transaction", async () => {
    const result = await previewTransaction(buildSorobanTx(2), REACHABLE_RPC, {
      networkPassphrase: PASSPHRASE,
    });
    expectCleanFailure(result);
  });

  it("handles a classic (non-Soroban) payment", async () => {
    const result = await previewTransaction(buildClassicPaymentTx(), REACHABLE_RPC, {
      networkPassphrase: PASSPHRASE,
    });
    expectCleanFailure(result);
  });

  it("handles an already-aborted AbortSignal", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await previewTransaction(buildSorobanTx(1), REACHABLE_RPC, {
      networkPassphrase: PASSPHRASE,
      signal: controller.signal,
    });
    expectCleanFailure(result);
  });

  it(
    "handles an unreachable RPC URL",
    async () => {
      const result = await previewTransaction(buildSorobanTx(1), UNREACHABLE_RPC, {
        networkPassphrase: PASSPHRASE,
      });
      expectCleanFailure(result);
    },
    15_000,
  );
});
