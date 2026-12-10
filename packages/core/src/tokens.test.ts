import { describe, it, expect, vi } from "vitest";
import {
  Address,
  Asset,
  Networks,
  rpc as stellarRpc,
  StrKey,
  xdr,
} from "@stellar/stellar-sdk";
import {
  parseSacInstanceEntry,
  sanitizeAssetSymbol,
  TokenResolver,
} from "./tokens.js";

describe("sanitizeAssetSymbol", () => {
  it("passes a clean symbol through unchanged and marks it not suspicious", () => {
    const result = sanitizeAssetSymbol("USDC");
    expect(result.value).toBe("USDC");
    expect(result.suspicious).toBe(false);
  });

  it("strips a right-to-left override character (U+202E)", () => {
    // "USDC" with an RLO before it would render reversed in a naive UI.
    const spoofed = "‮USDC";
    const result = sanitizeAssetSymbol(spoofed);
    expect(result.value).toBe("USDC");
    expect(result.value).not.toContain("‮");
    expect(result.suspicious).toBe(true);
  });

  it("strips zero-width characters", () => {
    const spoofed = "US​D‌C‍﻿";
    const result = sanitizeAssetSymbol(spoofed);
    expect(result.value).toBe("USDC");
    expect(result.suspicious).toBe(true);
  });

  it("strips newline/control-character injection and collapses whitespace", () => {
    const spoofed = "USD\nC\tINJECTED";
    const result = sanitizeAssetSymbol(spoofed);
    expect(result.value).not.toContain("\n");
    expect(result.value).not.toContain("\t");
    // \n and \t are stripped by the control-char pass before whitespace
    // collapsing ever sees them, so no separating space is introduced.
    expect(result.value).toBe("USDCINJECTED");
    expect(result.suspicious).toBe(true);
  });

  it("truncates an over-long symbol to 12 characters and flags it", () => {
    const tooLong = "THISISNOTAREALSTELLARASSETCODE";
    const result = sanitizeAssetSymbol(tooLong);
    expect(result.value).toHaveLength(12);
    expect(result.value).toBe(tooLong.slice(0, 12));
    expect(result.suspicious).toBe(true);
  });

  it("flags an empty result as suspicious even with no visible change", () => {
    const result = sanitizeAssetSymbol("");
    expect(result.value).toBe("");
    expect(result.suspicious).toBe(true);
  });

  it("flags a symbol that becomes empty once invisible characters are stripped", () => {
    const result = sanitizeAssetSymbol("​​‮");
    expect(result.value).toBe("");
    expect(result.suspicious).toBe(true);
  });

  it("collapses internal whitespace runs to a single space", () => {
    const result = sanitizeAssetSymbol("US   DC");
    expect(result.value).toBe("US DC");
    expect(result.suspicious).toBe(true);
  });

  it("does not flag a symbol at exactly the 12-character limit", () => {
    const exactlyTwelve = "ABCDEFGHIJKL";
    const result = sanitizeAssetSymbol(exactlyTwelve);
    expect(result.value).toBe(exactlyTwelve);
    expect(result.suspicious).toBe(false);
  });
});


// ---------------------------------------------------------------------------
// Helpers to build realistic SAC / Wasm contract-instance ledger entries
// ---------------------------------------------------------------------------

const TEST_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const TEST_XLM_SAC_ID = Asset.native().contractId(Networks.TESTNET);
const TEST_USDC_SAC_ID = new Asset("USDC", TEST_ISSUER).contractId(
  Networks.TESTNET,
);
const TEST_CUSTOM_CONTRACT_ID =
  "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";

function makeSacLedgerEntryData(
  contractId: string,
  asset:
    | { kind: "native" }
    | { kind: "alphanum4" | "alphanum12"; code: string; issuer: string },
  decimals = 7,
): xdr.LedgerEntryData {
  const metadataMap: xdr.ScMapEntry[] = [
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("decimal"),
      val: xdr.ScVal.scvU32(decimals),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("name"),
      val: xdr.ScVal.scvString(
        asset.kind === "native" ? "native" : `${asset.code}:${asset.issuer}`,
      ),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("symbol"),
      val: xdr.ScVal.scvString(
        asset.kind === "native" ? "native" : asset.code,
      ),
    }),
  ];

  const assetInfoVal =
    asset.kind === "native"
      ? xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Native")])
      : xdr.ScVal.scvVec([
          xdr.ScVal.scvSymbol(
            asset.kind === "alphanum4" ? "AlphaNum4" : "AlphaNum12",
          ),
          xdr.ScVal.scvMap([
            new xdr.ScMapEntry({
              key: xdr.ScVal.scvSymbol("asset_code"),
              val: xdr.ScVal.scvString(asset.code),
            }),
            new xdr.ScMapEntry({
              key: xdr.ScVal.scvSymbol("issuer"),
              val: xdr.ScVal.scvBytes(
                StrKey.decodeEd25519PublicKey(asset.issuer),
              ),
            }),
          ]),
        ]);

  const instance = new xdr.ScContractInstance({
    executable: xdr.ContractExecutable.contractExecutableStellarAsset(),
    storage: [
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol("METADATA"),
        val: xdr.ScVal.scvMap(metadataMap),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("AssetInfo")]),
        val: assetInfoVal,
      }),
    ],
  });

  return xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: Address.fromString(contractId).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
      val: xdr.ScVal.scvContractInstance(instance),
    }),
  );
}

function makeWasmLedgerEntryData(contractId: string): xdr.LedgerEntryData {
  const instance = new xdr.ScContractInstance({
    executable: xdr.ContractExecutable.contractExecutableWasm(
      new Uint8Array(32).fill(0xab),
    ),
    storage: [],
  });

  return xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: Address.fromString(contractId).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
      val: xdr.ScVal.scvContractInstance(instance),
    }),
  );
}

describe("parseSacInstanceEntry", () => {
  it("extracts native XLM from a native SAC ledger entry", () => {
    const entry = makeSacLedgerEntryData(TEST_XLM_SAC_ID, { kind: "native" });
    const meta = parseSacInstanceEntry(entry);
    expect(meta).toEqual({
      assetCode: "XLM",
      decimals: 7,
      isStellarAssetContract: true,
    });
  });

  it("extracts classic AlphaNum4 asset code and issuer from a SAC ledger entry", () => {
    const entry = makeSacLedgerEntryData(TEST_USDC_SAC_ID, {
      kind: "alphanum4",
      code: "USDC",
      issuer: TEST_ISSUER,
    });
    const meta = parseSacInstanceEntry(entry);
    expect(meta).toEqual({
      assetCode: "USDC",
      decimals: 7,
      isStellarAssetContract: true,
      issuer: TEST_ISSUER,
    });
  });

  it("extracts classic AlphaNum12 asset code and issuer from a SAC ledger entry", () => {
    const entry = makeSacLedgerEntryData(TEST_CUSTOM_CONTRACT_ID, {
      kind: "alphanum12",
      code: "LONGERASSET1",
      issuer: TEST_ISSUER,
    });
    const meta = parseSacInstanceEntry(entry);
    expect(meta).toEqual({
      assetCode: "LONGERASSET1",
      decimals: 7,
      isStellarAssetContract: true,
      issuer: TEST_ISSUER,
    });
  });

  it("returns null for a custom Wasm contract instance", () => {
    const entry = makeWasmLedgerEntryData(TEST_CUSTOM_CONTRACT_ID);
    expect(parseSacInstanceEntry(entry)).toBeNull();
  });
});

describe("TokenResolver SAC detection", () => {
  it("resolves a classic SAC from getLedgerEntries without calling simulateTransaction", async () => {
    const resolver = new TokenResolver(
      "https://soroban-testnet.stellar.org",
      Networks.TESTNET,
    );
    const rpcServer = (resolver as unknown as { rpcServer: stellarRpc.Server })
      .rpcServer;

    const getLedgerEntriesSpy = vi
      .spyOn(rpcServer, "getLedgerEntries")
      .mockResolvedValue({
        latestLedger: 1000,
        entries: [
          {
            key: xdr.LedgerKey.contractData(
              new xdr.LedgerKeyContractData({
                contract: Address.fromString(TEST_USDC_SAC_ID).toScAddress(),
                key: xdr.ScVal.scvLedgerKeyContractInstance(),
                durability: xdr.ContractDataDurability.persistent,
              }),
            ),
            val: makeSacLedgerEntryData(TEST_USDC_SAC_ID, {
              kind: "alphanum4",
              code: "USDC",
              issuer: TEST_ISSUER,
            }),
            lastModifiedLedgerSeq: 999,
          },
        ],
      });
    const simulateSpy = vi.spyOn(rpcServer, "simulateTransaction");

    const meta = await resolver.resolve(TEST_USDC_SAC_ID);
    expect(meta).toEqual({
      assetCode: "USDC",
      decimals: 7,
      isStellarAssetContract: true,
      issuer: TEST_ISSUER,
    });
    expect(resolver.isSuspicious(TEST_USDC_SAC_ID)).toBe(false);
    expect(getLedgerEntriesSpy).toHaveBeenCalledTimes(1);
    expect(simulateSpy).not.toHaveBeenCalled();
  });

  it("falls back to symbol()/decimals() and runs sanitisation for non-SAC Wasm contracts", async () => {
    const resolver = new TokenResolver(
      "https://soroban-testnet.stellar.org",
      Networks.TESTNET,
    );
    const rpcServer = (resolver as unknown as { rpcServer: stellarRpc.Server })
      .rpcServer;

    vi.spyOn(rpcServer, "getLedgerEntries").mockResolvedValue({
      latestLedger: 1000,
      entries: [
        {
          key: xdr.LedgerKey.contractData(
            new xdr.LedgerKeyContractData({
              contract: Address.fromString(
                TEST_CUSTOM_CONTRACT_ID,
              ).toScAddress(),
              key: xdr.ScVal.scvLedgerKeyContractInstance(),
              durability: xdr.ContractDataDurability.persistent,
            }),
          ),
          val: makeWasmLedgerEntryData(TEST_CUSTOM_CONTRACT_ID),
          lastModifiedLedgerSeq: 999,
        },
      ],
    });

    vi.spyOn(rpcServer, "simulateTransaction")
      .mockResolvedValueOnce({
        id: "1",
        latestLedger: 1000,
        events: [],
        result: { auth: [], retval: xdr.ScVal.scvString("\u202EUSDC") },
        minResourceFee: "100",
        transactionData: {} as never,
      } as unknown as stellarRpc.Api.SimulateTransactionResponse)
      .mockResolvedValueOnce({
        id: "2",
        latestLedger: 1000,
        events: [],
        result: { auth: [], retval: xdr.ScVal.scvU32(6) },
        minResourceFee: "100",
        transactionData: {} as never,
      } as unknown as stellarRpc.Api.SimulateTransactionResponse);

    const meta = await resolver.resolve(TEST_CUSTOM_CONTRACT_ID);
    expect(meta).toEqual({
      assetCode: "USDC",
      decimals: 6,
      isStellarAssetContract: false,
    });
    expect(resolver.isSuspicious(TEST_CUSTOM_CONTRACT_ID)).toBe(true);
  });
});
