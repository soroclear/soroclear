import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import type { PreviewResult } from "@soroclear/core";
import type { rpc } from "@stellar/stellar-sdk";
import { previewTransaction } from "@soroclear/core";
import { useTransactionPreview } from "./useTransactionPreview.js";

vi.mock("@soroclear/core", () => ({
  previewTransaction: vi.fn(),
}));

const mockedPreview = vi.mocked(previewTransaction);

const mockSimulationResponse: rpc.Api.SimulateTransactionResponse = {
  id: "1",
  latestLedger: 1000,
  events: [],
  _parsed: true,
  error: "mock",
};

function makeResult(overrides: Partial<PreviewResult> = {}): PreviewResult {
  return {
    ok: true,
    summary: "Transfer 1.0000000 TEST -> GTO",
    actions: [],
    warnings: [],
    raw: { simulationResponse: mockSimulationResponse, transactionXdr: "XDR" },
    ...overrides,
  };
}

/** A promise plus its resolve/reject, for controlling resolution order in tests. */
function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  mockedPreview.mockReset();
});

describe("useTransactionPreview: idle", () => {
  it("is idle when tx is undefined", () => {
    const { result } = renderHook(() =>
      useTransactionPreview(undefined, "https://rpc.example.org"),
    );
    expect(result.current.status).toBe("idle");
    expect(result.current.result).toBeUndefined();
    expect(mockedPreview).not.toHaveBeenCalled();
  });

  it("goes back to idle when tx becomes undefined again", async () => {
    mockedPreview.mockResolvedValue(makeResult());
    const { result, rerender } = renderHook(
      ({ tx }: { tx: string | undefined }) =>
        useTransactionPreview(tx, "https://rpc.example.org"),
      { initialProps: { tx: "XDR1" as string | undefined } },
    );
    await waitFor(() => expect(result.current.status).toBe("success"));

    rerender({ tx: undefined });
    expect(result.current.status).toBe("idle");
  });
});

describe("useTransactionPreview: success / error", () => {
  it("transitions loading -> success with the resolved result", async () => {
    const { promise, resolve } = deferred<PreviewResult>();
    mockedPreview.mockReturnValue(promise);

    const { result } = renderHook(() =>
      useTransactionPreview("XDR", "https://rpc.example.org"),
    );
    expect(result.current.status).toBe("loading");

    act(() => resolve(makeResult()));
    await waitFor(() => expect(result.current.status).toBe("success"));
    expect(result.current.result?.summary).toBe("Transfer 1.0000000 TEST -> GTO");
    expect(result.current.error).toBeUndefined();
  });

  it("treats a failed simulation (ok: false) as status success, not error", async () => {
    mockedPreview.mockResolvedValue(
      makeResult({ ok: false, summary: "Simulation failed" }),
    );
    const { result } = renderHook(() =>
      useTransactionPreview("XDR", "https://rpc.example.org"),
    );
    await waitFor(() => expect(result.current.status).toBe("success"));
    expect(result.current.result?.ok).toBe(false);
    expect(result.current.error).toBeUndefined();
  });

  it("transitions loading -> error when previewTransaction throws", async () => {
    mockedPreview.mockRejectedValue(new Error("network down"));
    const { result } = renderHook(() =>
      useTransactionPreview("XDR", "https://rpc.example.org"),
    );
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.error?.message).toBe("network down");
    expect(result.current.result).toBeUndefined();
  });

  it("wraps a non-Error throw in an Error", async () => {
    mockedPreview.mockRejectedValue("boom");
    const { result } = renderHook(() =>
      useTransactionPreview("XDR", "https://rpc.example.org"),
    );
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.error?.message).toContain("boom");
  });
});

describe("useTransactionPreview: call arguments", () => {
  it("calls previewTransaction with tx, rpcUrl and the serialisable options", async () => {
    mockedPreview.mockResolvedValue(makeResult());
    renderHook(() =>
      useTransactionPreview("XDR", "https://rpc.example.org", {
        networkPassphrase: "Test SDF Network ; September 2015",
        currentLedger: 42,
        trustedContracts: ["CONTRACT_A"],
      }),
    );
    await waitFor(() => expect(mockedPreview).toHaveBeenCalledTimes(1));
    const [tx, rpcUrl, options] = mockedPreview.mock.calls[0];
    expect(tx).toBe("XDR");
    expect(rpcUrl).toBe("https://rpc.example.org");
    expect(options?.networkPassphrase).toBe("Test SDF Network ; September 2015");
    expect(options?.currentLedger).toBe(42);
    expect(options?.trustedContracts).toEqual(["CONTRACT_A"]);
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("useTransactionPreview: cancellation", () => {
  it("aborts the in-flight request when tx changes", async () => {
    const first = deferred<PreviewResult>();
    mockedPreview.mockReturnValueOnce(first.promise);

    const { rerender } = renderHook(
      ({ tx }: { tx: string }) => useTransactionPreview(tx, "https://rpc.example.org"),
      { initialProps: { tx: "XDR1" } },
    );
    const firstSignal = mockedPreview.mock.calls[0][2]?.signal;
    expect(firstSignal?.aborted).toBe(false);

    mockedPreview.mockReturnValueOnce(deferred<PreviewResult>().promise);
    rerender({ tx: "XDR2" });

    expect(firstSignal?.aborted).toBe(true);
  });

  it("aborts the in-flight request when rpcUrl changes", () => {
    mockedPreview.mockReturnValueOnce(deferred<PreviewResult>().promise);
    const { rerender } = renderHook(
      ({ rpcUrl }: { rpcUrl: string }) => useTransactionPreview("XDR", rpcUrl),
      { initialProps: { rpcUrl: "https://a.example.org" } },
    );
    const firstSignal = mockedPreview.mock.calls[0][2]?.signal;

    mockedPreview.mockReturnValueOnce(deferred<PreviewResult>().promise);
    rerender({ rpcUrl: "https://b.example.org" });

    expect(firstSignal?.aborted).toBe(true);
  });

  it("aborts the in-flight request on unmount", () => {
    mockedPreview.mockReturnValueOnce(deferred<PreviewResult>().promise);
    const { unmount } = renderHook(() =>
      useTransactionPreview("XDR", "https://rpc.example.org"),
    );
    const signal = mockedPreview.mock.calls[0][2]?.signal;
    expect(signal?.aborted).toBe(false);

    unmount();
    expect(signal?.aborted).toBe(true);
  });

  it("ignores a stale response that resolves after a newer request has already resolved", async () => {
    const first = deferred<PreviewResult>();
    const second = deferred<PreviewResult>();
    mockedPreview.mockReturnValueOnce(first.promise);
    mockedPreview.mockReturnValueOnce(second.promise);

    const { result, rerender } = renderHook(
      ({ tx }: { tx: string }) => useTransactionPreview(tx, "https://rpc.example.org"),
      { initialProps: { tx: "XDR1" } },
    );
    rerender({ tx: "XDR2" });

    // The newer (second) request resolves first...
    act(() => second.resolve(makeResult({ summary: "second" })));
    await waitFor(() => expect(result.current.result?.summary).toBe("second"));

    // ...then the older (first) request resolves. It must not overwrite state.
    act(() => first.resolve(makeResult({ summary: "first (stale)" })));
    expect(result.current.result?.summary).toBe("second");
  });
});

describe("useTransactionPreview: options stability", () => {
  it("does not refetch when a new options object literal has identical values", async () => {
    mockedPreview.mockResolvedValue(makeResult());
    const { rerender } = renderHook(
      ({ currentLedger }: { currentLedger: number }) =>
        useTransactionPreview("XDR", "https://rpc.example.org", { currentLedger }),
      { initialProps: { currentLedger: 42 } },
    );
    await waitFor(() => expect(mockedPreview).toHaveBeenCalledTimes(1));

    // Same value, brand-new object literal (as a new render would create).
    rerender({ currentLedger: 42 });
    expect(mockedPreview).toHaveBeenCalledTimes(1);
  });

  it("does refetch when a serialisable option value actually changes", async () => {
    mockedPreview.mockResolvedValue(makeResult());
    const { rerender } = renderHook(
      ({ currentLedger }: { currentLedger: number }) =>
        useTransactionPreview("XDR", "https://rpc.example.org", { currentLedger }),
      { initialProps: { currentLedger: 42 } },
    );
    await waitFor(() => expect(mockedPreview).toHaveBeenCalledTimes(1));

    rerender({ currentLedger: 43 });
    await waitFor(() => expect(mockedPreview).toHaveBeenCalledTimes(2));
  });

  it("does not refetch when only the resolveToken function identity changes", async () => {
    mockedPreview.mockResolvedValue(makeResult());
    const { rerender } = renderHook(
      ({ resolveToken }: { resolveToken: () => Promise<null> }) =>
        useTransactionPreview("XDR", "https://rpc.example.org", { resolveToken }),
      { initialProps: { resolveToken: () => Promise.resolve(null) } },
    );
    await waitFor(() => expect(mockedPreview).toHaveBeenCalledTimes(1));

    rerender({ resolveToken: () => Promise.resolve(null) });
    expect(mockedPreview).toHaveBeenCalledTimes(1);
  });

  it("uses the latest resolveToken when a request is actually made", async () => {
    mockedPreview.mockResolvedValue(makeResult());
    const firstResolveToken = vi.fn().mockResolvedValue(null);
    const secondResolveToken = vi.fn().mockResolvedValue(null);

    const { rerender, result } = renderHook(
      ({ resolveToken }: { resolveToken: () => Promise<null> }) =>
        useTransactionPreview("XDR", "https://rpc.example.org", { resolveToken }),
      { initialProps: { resolveToken: firstResolveToken } },
    );
    await waitFor(() => expect(mockedPreview).toHaveBeenCalledTimes(1));

    rerender({ resolveToken: secondResolveToken });
    act(() => result.current.refresh());
    await waitFor(() => expect(mockedPreview).toHaveBeenCalledTimes(2));

    expect(mockedPreview.mock.calls[1][2]?.resolveToken).toBe(secondResolveToken);
  });
});

describe("useTransactionPreview: refresh", () => {
  it("refetches when refresh() is called even though nothing else changed", async () => {
    mockedPreview.mockResolvedValue(makeResult());
    const { result } = renderHook(() =>
      useTransactionPreview("XDR", "https://rpc.example.org"),
    );
    await waitFor(() => expect(mockedPreview).toHaveBeenCalledTimes(1));

    act(() => result.current.refresh());
    await waitFor(() => expect(mockedPreview).toHaveBeenCalledTimes(2));
  });
});
