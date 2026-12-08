import { describe, it, expect } from "vitest";
import { xdr, Address } from "@stellar/stellar-sdk";
import { walkAuthEntries } from "./walker.js";

const CONTRACT_ID = "CA4EB4LHLJUDP67T7UTD64JOLXT3V65ULD2Q7R5TN7MMEQBVC67FDA4T";

function leafInvocation(functionName: string): xdr.SorobanAuthorizedInvocation {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(CONTRACT_ID).toScAddress(),
        functionName,
        args: [],
      }),
    ),
    subInvocations: [],
  });
}

function buildWideTree(siblingCount: number): xdr.SorobanAuthorizedInvocation {
  const subInvocations = Array.from({ length: siblingCount }, (_, i) => leafInvocation(`leaf_${i}`));
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(CONTRACT_ID).toScAddress(),
        functionName: "root",
        args: [],
      }),
    ),
    subInvocations,
  });
}

function buildDeepChain(depth: number): xdr.SorobanAuthorizedInvocation {
  let node = leafInvocation("leaf");
  for (let i = 0; i < depth; i++) {
    node = new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        new xdr.InvokeContractArgs({
          contractAddress: new Address(CONTRACT_ID).toScAddress(),
          functionName: "wrap",
          args: [],
        }),
      ),
      subInvocations: [node],
    });
  }
  return node;
}

function makeEntry(root: xdr.SorobanAuthorizedInvocation): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: root,
  });
}

describe("walker: wide and deep trees", () => {
  it("handles 5000 sibling sub-invocations quickly", () => {
    const entry = makeEntry(buildWideTree(5000));

    const start = performance.now();
    const result = walkAuthEntries([entry]);
    const elapsedMs = performance.now() - start;

    const root = result.actions[0];
    expect(root.type).toBe("contract_call");
    if (root.type === "contract_call") {
      expect(root.subActions).toHaveLength(5000);
    }
    // Generous bound: this should take low milliseconds in practice, not
    // seconds. 5s leaves wide headroom for slow CI runners while still
    // catching an accidental O(n^2) regression.
    expect(elapsedMs).toBeLessThan(5000);
  });

  it("handles a depth-50 chain without blowing the stack, bounded by MAX_DEPTH", () => {
    const entry = makeEntry(buildDeepChain(50));

    const start = performance.now();
    const result = walkAuthEntries([entry]);
    const elapsedMs = performance.now() - start;

    expect(elapsedMs).toBeLessThan(1000);
    expect(result.warnings.some((w) => w.code === "DEEP_NESTING")).toBe(true);

    // The recursion is capped at MAX_DEPTH (10): walk down from the root
    // and confirm it bottoms out in an "unknown" leaf well before depth 50.
    let node = result.actions[0];
    let depth = 0;
    while (node.type === "contract_call" && node.subActions.length > 0) {
      node = node.subActions[0];
      depth++;
    }
    expect(node.type).toBe("unknown");
    expect(depth).toBeLessThan(50);
  });
});
