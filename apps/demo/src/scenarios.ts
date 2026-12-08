import {
  Address,
  Contract,
  Keypair,
  Networks,
  TransactionBuilder,
  xdr,
  rpc as stellarRpc,
} from "@stellar/stellar-sdk";
import { RPC_URL, SOURCE_ACCOUNT, SWAP_ID, TOKEN_ID } from "./contracts.js";

const I128_MAX = (1n << 127n) - 1n;

function i128(amount: bigint): xdr.ScVal {
  const lo = amount & 0xffff_ffff_ffff_ffffn;
  const hi = amount >> 64n;
  return xdr.ScVal.scvI128(new xdr.Int128Parts({ lo, hi }));
}

function randomAddress(): string {
  return Keypair.random().publicKey();
}

/**
 * Builds and simulates a single contract invocation against live testnet
 * state, then returns the prepared (simulation-assembled), unsigned
 * transaction as base64 XDR. Never signs or submits anything.
 */
async function prepareInvocation(
  contractId: string,
  fn: string,
  args: xdr.ScVal[],
): Promise<string> {
  const server = new stellarRpc.Server(RPC_URL);
  const account = await server.getAccount(SOURCE_ACCOUNT);
  const contract = new Contract(contractId);

  const tx = new TransactionBuilder(account, {
    fee: "10000000",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(fn, ...args))
    .setTimeout(30)
    .build();

  const simulation = await server.simulateTransaction(tx);
  if (stellarRpc.Api.isSimulationError(simulation)) {
    throw new Error(`Simulation failed: ${simulation.error}`);
  }

  const prepared = stellarRpc.assembleTransaction(tx, simulation).build();
  return prepared.toXDR();
}

export async function buildTransferScenario(): Promise<string> {
  return prepareInvocation(TOKEN_ID, "transfer", [
    new Address(SOURCE_ACCOUNT).toScVal(),
    new Address(randomAddress()).toScVal(),
    i128(100_0000000n), // 100 TEST
  ]);
}

export async function buildUnlimitedApprovalScenario(): Promise<string> {
  return prepareInvocation(TOKEN_ID, "approve", [
    new Address(SOURCE_ACCOUNT).toScVal(),
    new Address(randomAddress()).toScVal(),
    i128(I128_MAX),
    xdr.ScVal.scvU32(999_999_999),
  ]);
}

export async function buildSwapScenario(): Promise<string> {
  // Only one token contract is deployed for this demo, so the swap uses it
  // as both sides: the user sends 10 TEST into the swap contract and
  // receives 5 TEST back out of the swap contract's own (pre-funded)
  // balance. The resulting auth tree still nests two token transfers under
  // the swap() call, which is what this scenario is meant to show.
  return prepareInvocation(SWAP_ID, "swap", [
    new Address(SOURCE_ACCOUNT).toScVal(),
    new Address(TOKEN_ID).toScVal(),
    new Address(TOKEN_ID).toScVal(),
    i128(10_0000000n),
    i128(5_0000000n),
  ]);
}

export async function buildBurnScenario(): Promise<string> {
  return prepareInvocation(TOKEN_ID, "burn", [
    new Address(SOURCE_ACCOUNT).toScVal(),
    i128(1_0000000n),
  ]);
}
