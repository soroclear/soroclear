import {
  TransactionBuilder,
  rpc as stellarRpc,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import type { PreviewResult } from "./types.js";

/** The parts of a simulation we need downstream. */
export interface SimulationSuccess {
  ok: true;
  authEntries: xdr.SorobanAuthorizationEntry[];
  response: stellarRpc.Api.SimulateTransactionResponse;
  transactionXdr: string;
}

export interface SimulationFailure {
  ok: false;
  result: PreviewResult;
}

export type SimulationOutcome = SimulationSuccess | SimulationFailure;

/**
 * Simulate a Soroban transaction and extract auth entries.
 *
 * Never throws — returns a failed PreviewResult on any error.
 */
export async function simulate(
  input: string | Transaction,
  rpcUrl: string,
  networkPassphrase: string,
  signal?: AbortSignal,
): Promise<SimulationOutcome> {
  try {
    // Parse if XDR string
    let tx: Transaction;
    let txXdr: string;

    if (typeof input === "string") {
      txXdr = input;
      tx = TransactionBuilder.fromXDR(input, networkPassphrase) as Transaction;
    } else {
      tx = input;
      txXdr = tx.toXDR();
    }

    // Check for abort
    if (signal?.aborted) {
      return makeFailure(txXdr, "Preview aborted", null);
    }

    // Verify this is a Soroban transaction (single invokeHostFunction op)
    const ops = tx.operations;
    if (ops.length !== 1 || ops[0].type !== "invokeHostFunction") {
      return makeFailure(txXdr, "Not a Soroban transaction", null);
    }

    const server = new stellarRpc.Server(rpcUrl);
    const sim = await server.simulateTransaction(tx);

    if (stellarRpc.Api.isSimulationError(sim)) {
      return makeFailure(
        txXdr,
        `Simulation failed: ${sim.error}`,
        sim,
      );
    }

    if (!stellarRpc.Api.isSimulationSuccess(sim)) {
      return makeFailure(txXdr, "Unexpected simulation response", sim);
    }

    // Extract auth entries from the simulation result
    const authEntries = sim.result?.auth ?? [];

    return {
      ok: true,
      authEntries,
      response: sim,
      transactionXdr: txXdr,
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Unknown simulation error";
    return makeFailure(
      typeof input === "string" ? input : input.toXDR(),
      message,
      null,
    );
  }
}

function makeFailure(
  transactionXdr: string,
  errorMessage: string,
  response: stellarRpc.Api.SimulateTransactionResponse | null,
): SimulationFailure {
  return {
    ok: false,
    result: {
      ok: false,
      summary: `Simulation failed: ${errorMessage}`,
      actions: [],
      warnings: [
        {
          code: "SIMULATION_FAILED",
          message: errorMessage,
          severity: "critical",
        },
      ],
      raw: {
        simulationResponse:
          response as stellarRpc.Api.SimulateTransactionResponse,
        transactionXdr,
      },
    },
  };
}
