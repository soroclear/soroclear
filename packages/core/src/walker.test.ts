import { describe, it, expect } from "vitest";
import { xdr, Address } from "@stellar/stellar-sdk";
import { walkEntry, walkAuthEntries } from "./walker.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const CONTRACT =
  "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM";
const ALICE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const BOB = "GBWXTWBZ6G7FQWYAQ3WGYGLV2DIV7NUGMIMKFJSI5BS2XFW74ITPSOIE";

function makeAddrVal(addr: string): xdr.ScVal {
  return new Address(addr).toScVal();
}

function makeI128Val(amount: bigint): xdr.ScVal {
  const lo = amount & 0xffff_ffff_ffff_ffffn;
  const hi = amount >> 64n;
  return xdr.ScVal.scvI128(new xdr.Int128Parts({ lo, hi }));
}

function makeContractFn(
  contractAddr: string,
  fnName: string,
  args: xdr.ScVal[],
): xdr.SorobanAuthorizedFunction {
  return xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
    new xdr.InvokeContractArgs({
      contractAddress: new Address(contractAddr).toScAddress(),
      functionName: fnName,
      args,
    }),
  );
}

function makeInvocation(
  fn: xdr.SorobanAuthorizedFunction,
  subInvocations: xdr.SorobanAuthorizedInvocation[] = [],
): xdr.SorobanAuthorizedInvocation {
  return new xdr.SorobanAuthorizedInvocation({
    function: fn,
    subInvocations,
  });
}

function makeSourceAccountEntry(
  invocation: xdr.SorobanAuthorizedInvocation,
): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: invocation,
  });
}

function makeAddressEntry(
  addr: string,
  invocation: xdr.SorobanAuthorizedInvocation,
): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(addr).toScAddress(),
        nonce: xdr.Int64.fromString("12345"),
        signatureExpirationLedger: 999999,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: invocation,
  });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("walkEntry", () => {
  it("walks a single transfer with source-account credentials", () => {
    const fn = makeContractFn(CONTRACT, "transfer", [
      makeAddrVal(ALICE),
      makeAddrVal(BOB),
      makeI128Val(10_000_000n),
    ]);
    const inv = makeInvocation(fn);
    const entry = makeSourceAccountEntry(inv);

    const result = walkEntry(entry);

    expect(result.credential.type).toBe("source_account");
    expect(result.credential.address).toBeNull();
    expect(result.actions).toHaveLength(1);
    expect(result.actions[0].type).toBe("token_transfer");
    if (result.actions[0].type === "token_transfer") {
      expect(result.actions[0].from).toBe(ALICE);
      expect(result.actions[0].to).toBe(BOB);
      expect(result.actions[0].amountRaw).toBe(10_000_000n);
      expect(result.actions[0].depth).toBe(0);
    }
  });

  it("walks a single transfer with address credentials", () => {
    const fn = makeContractFn(CONTRACT, "transfer", [
      makeAddrVal(ALICE),
      makeAddrVal(BOB),
      makeI128Val(500n),
    ]);
    const inv = makeInvocation(fn);
    const entry = makeAddressEntry(ALICE, inv);

    const result = walkEntry(entry);

    expect(result.credential.type).toBe("address");
    expect(result.credential.address).toBe(ALICE);
    expect(result.credential.signatureExpirationLedger).toBe(999999);
    expect(result.actions).toHaveLength(1);
  });

  it("walks a contract call with one nested sub-invocation", () => {
    const innerFn = makeContractFn(CONTRACT, "transfer", [
      makeAddrVal(ALICE),
      makeAddrVal(BOB),
      makeI128Val(100n),
    ]);
    const innerInv = makeInvocation(innerFn);

    const outerFn = makeContractFn(CONTRACT, "swap", [
      xdr.ScVal.scvU32(42),
    ]);
    const outerInv = makeInvocation(outerFn, [innerInv]);

    const entry = makeSourceAccountEntry(outerInv);
    const result = walkEntry(entry);

    // Top-level action is the contract call
    expect(result.actions).toHaveLength(1);
    expect(result.actions[0].type).toBe("contract_call");
    if (result.actions[0].type === "contract_call") {
      expect(result.actions[0].function).toBe("swap");
      expect(result.actions[0].depth).toBe(0);
      expect(result.actions[0].subActions).toHaveLength(1);
      expect(result.actions[0].subActions[0].type).toBe("token_transfer");
      if (result.actions[0].subActions[0].type === "token_transfer") {
        expect(result.actions[0].subActions[0].depth).toBe(1);
      }
    }
  });

  it("walks two levels of nesting", () => {
    const level2Fn = makeContractFn(CONTRACT, "transfer", [
      makeAddrVal(ALICE),
      makeAddrVal(BOB),
      makeI128Val(50n),
    ]);
    const level2Inv = makeInvocation(level2Fn);

    const level1Fn = makeContractFn(CONTRACT, "do_stuff", []);
    const level1Inv = makeInvocation(level1Fn, [level2Inv]);

    const level0Fn = makeContractFn(CONTRACT, "execute", []);
    const level0Inv = makeInvocation(level0Fn, [level1Inv]);

    const entry = makeSourceAccountEntry(level0Inv);
    const result = walkEntry(entry);

    expect(result.actions).toHaveLength(1);
    const top = result.actions[0];
    expect(top.type).toBe("contract_call");
    if (top.type === "contract_call") {
      expect(top.depth).toBe(0);
      expect(top.subActions).toHaveLength(1);
      const mid = top.subActions[0];
      expect(mid.type).toBe("contract_call");
      if (mid.type === "contract_call") {
        expect(mid.depth).toBe(1);
        expect(mid.subActions).toHaveLength(1);
        const inner = mid.subActions[0];
        expect(inner.type).toBe("token_transfer");
        if (inner.type === "token_transfer") {
          expect(inner.depth).toBe(2);
        }
      }
    }
  });

  it("handles createContractHostFn", () => {
    const createFn =
      xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractHostFn(
        new xdr.CreateContractArgs({
          contractIdPreimage:
            xdr.ContractIdPreimage.contractIdPreimageFromAddress(
              new xdr.ContractIdPreimageFromAddress({
                address: new Address(ALICE).toScAddress(),
                salt: new Uint8Array(32),
              }),
            ),
          executable: xdr.ContractExecutable.contractExecutableStellarAsset(),
        }),
      );
    const inv = makeInvocation(createFn);
    const entry = makeSourceAccountEntry(inv);

    const result = walkEntry(entry);

    expect(result.actions).toHaveLength(1);
    expect(result.actions[0].type).toBe("contract_call");
    if (result.actions[0].type === "contract_call") {
      expect(result.actions[0].function).toBe("__create_contract");
    }
  });
});

describe("walkAuthEntries", () => {
  it("handles empty entries", () => {
    const result = walkAuthEntries([]);
    expect(result.actions).toHaveLength(0);
    expect(result.credentials).toHaveLength(0);
    expect(result.warnings).toHaveLength(0);
  });

  it("walks multiple entries and collects credentials", () => {
    const fn1 = makeContractFn(CONTRACT, "transfer", [
      makeAddrVal(ALICE),
      makeAddrVal(BOB),
      makeI128Val(100n),
    ]);
    const fn2 = makeContractFn(CONTRACT, "approve", [
      makeAddrVal(ALICE),
      makeAddrVal(BOB),
      makeI128Val(500n),
      xdr.ScVal.scvU32(999999),
    ]);

    const entry1 = makeAddressEntry(ALICE, makeInvocation(fn1));
    const entry2 = makeSourceAccountEntry(makeInvocation(fn2));

    const result = walkAuthEntries([entry1, entry2]);

    expect(result.actions).toHaveLength(2);
    expect(result.credentials).toHaveLength(2);
    expect(result.credentials[0].type).toBe("address");
    expect(result.credentials[0].address).toBe(ALICE);
    expect(result.credentials[1].type).toBe("source_account");
  });
});
