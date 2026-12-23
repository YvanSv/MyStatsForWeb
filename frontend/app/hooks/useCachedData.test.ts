import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useCachedData } from "./useCachedData";
import { cacheKey, readCache, writeCache } from "../services/cache";

beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

describe("useCachedData", () => {
  it("sans donnée gardée : en chargement, puis la réponse, gardée pour la prochaine fois", async () => {
    const d = deferred<number>();
    const { result } = renderHook(() => useCachedData(1, "k", () => d.promise));
    expect(result.current).toMatchObject({ data: null, loading: true, refreshing: true });
    await act(async () => d.resolve(42));
    expect(result.current).toMatchObject({ data: 42, loading: false, refreshing: false, error: null });
    expect(readCache(cacheKey(1, "k"))?.data).toBe(42);
  });

  it("affiche tout de suite la donnée gardée, puis la remplace par la fraîche", async () => {
    writeCache(cacheKey(1, "k"), "ancienne");
    const d = deferred<string>();
    const fn = vi.fn(() => d.promise);
    const { result } = renderHook(() => useCachedData(1, "k", fn));
    expect(result.current).toMatchObject({ data: "ancienne", loading: false, refreshing: true });
    expect(fn).toHaveBeenCalledTimes(1); // l'appel part quand même, en arrière-plan
    await act(async () => d.resolve("fraîche"));
    expect(result.current).toMatchObject({ data: "fraîche", refreshing: false });
  });

  it("garde la donnée gardée si l'appel échoue, et expose l'erreur", async () => {
    writeCache(cacheKey(1, "k"), "ancienne");
    const err = new Error("boom");
    const { result } = renderHook(() => useCachedData(1, "k", () => Promise.reject(err)));
    await waitFor(() => expect(result.current.error).toBe(err));
    expect(result.current).toMatchObject({ data: "ancienne", loading: false, refreshing: false });
  });

  it("sans donnée gardée et en échec : plus en chargement, data à null", async () => {
    const { result } = renderHook(() => useCachedData(1, "k", () => Promise.reject(new Error("x"))));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBeNull();
  });

  it("ne mélange pas deux utilisateurs", async () => {
    writeCache(cacheKey(1, "k"), "à l'utilisateur 1");
    const { result } = renderHook(() => useCachedData(2, "k", () => new Promise<string>(() => {})));
    expect(result.current).toMatchObject({ data: null, loading: true });
  });

  it("ne charge rien tant que l'utilisateur n'est pas connu", () => {
    const fn = vi.fn(() => Promise.resolve(1));
    const { result } = renderHook(() => useCachedData(null, "k", fn));
    expect(fn).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ data: null, loading: false, refreshing: false });
  });

  it("recharge quand la clé change et ignore la réponse de l'ancienne clé", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const { result, rerender } = renderHook(({ k }) => useCachedData(1, k, k === "a" ? () => first.promise : () => second.promise), { initialProps: { k: "a" } });
    rerender({ k: "b" });
    await act(async () => first.resolve("A"));
    expect(result.current).toMatchObject({ data: null, loading: true });
    expect(readCache(cacheKey(1, "a"))).toBeNull();
    await act(async () => second.resolve("B"));
    expect(result.current.data).toBe("B");
  });

  it("retry relance l'appel", async () => {
    const fn = vi.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValueOnce(7);
    const { result } = renderHook(() => useCachedData(1, "k", fn));
    await waitFor(() => expect(result.current.error).not.toBeNull());
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.data).toBe(7));
    expect(result.current.error).toBeNull();
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("met à jour les autres composants qui lisent la même donnée", async () => {
    const reader = renderHook(() => useCachedData(1, "k", () => new Promise<string>(() => {})));
    renderHook(() => useCachedData(1, "k", () => Promise.resolve("partagée")));
    await waitFor(() => expect(reader.result.current.data).toBe("partagée"));
  });
});
