/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { ApiError } from "@/app/services/api";
import { useDashboardData } from "./useDashboardData";
import { INITIAL_STATS } from "./utils";
import { cacheKey, readCache, writeCache } from "@/app/services/cache";

const h = vi.hoisted(() => ({ getDashboard: vi.fn(), getProfile: vi.fn(), viewer: null as number | null }));
vi.mock("@/app/context/authContext", () => ({ useCurrentUserId: () => h.viewer }));
vi.mock("@/app/hooks/useProfile", () => ({ useProfile: () => ({ getDashboard: h.getDashboard, getProfile: h.getProfile }) }));

const base = { id: "7", range: "lifetime", offset: 0, customStart: "", customEnd: "" };
const stats = { ...INITIAL_STATS, totalStreams: 12 };

beforeEach(() => {
  h.viewer = null;
  h.getDashboard.mockReset().mockResolvedValue(stats);
  h.getProfile.mockReset().mockResolvedValue({ display_name: "Yvan" });
});

describe("useDashboardData", () => {
  it("sans id : rien n'est chargé", () => {
    const { result } = renderHook(() => useDashboardData({ ...base, id: undefined }));
    expect(result.current.loading).toBe(false);
    expect(h.getProfile).not.toHaveBeenCalled();
    expect(h.getDashboard).not.toHaveBeenCalled();
  });

  it("charge profil et stats puis termine le chargement", async () => {
    const { result } = renderHook(() => useDashboardData(base));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(h.getProfile).toHaveBeenCalledWith("7");
    expect(h.getDashboard).toHaveBeenCalledWith("7", null, null);
    expect(result.current.profile).toEqual({ display_name: "Yvan" });
    expect(result.current.extendedStats.totalStreams).toBe(12);
  });

  it("période personnalisée : bornes en ISO local et exposées au format des inputs", async () => {
    const { result } = renderHook(() => useDashboardData({ ...base, range: "custom", customStart: "2026-03-01", customEnd: "2026-03-05" }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(h.getDashboard).toHaveBeenCalledWith("7", new Date("2026-03-01T00:00:00").toISOString(), new Date("2026-03-05T23:59:59.999").toISOString());
    expect(result.current.startDate).toBe("2026-03-01");
    expect(result.current.endDate).toBe("2026-03-05");
  });

  it("erreur de stats : conservée, puis retry relance seulement les stats", async () => {
    h.getDashboard.mockRejectedValueOnce(new ApiError(500, "x"));
    const { result } = renderHook(() => useDashboardData(base));
    await waitFor(() => expect(result.current.statsError).not.toBeNull());
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.statsError).toBeNull());
    await waitFor(() => expect(result.current.extendedStats.totalStreams).toBe(12));
    expect(h.getDashboard).toHaveBeenCalledTimes(2);
    expect(h.getProfile).toHaveBeenCalledTimes(1);
  });

  it("erreur de profil exposée", async () => {
    const err = new ApiError(404, "nf");
    h.getProfile.mockRejectedValueOnce(err);
    const { result } = renderHook(() => useDashboardData(base));
    await waitFor(() => expect(result.current.profileError).toBe(err));
    expect(result.current.profile).toBeNull();
  });
});

describe("useDashboardData – cache de la dernière version vue", () => {
  it("affiche tout de suite le profil et les stats déjà vus, sans chargement, puis les frais", async () => {
    h.viewer = 1;
    writeCache(cacheKey(1, "dashboard:profile:7"), { display_name: "Ancien" });
    writeCache(cacheKey(1, "dashboard:stats:7::"), { ...INITIAL_STATS, totalStreams: 3 });
    let resolveStats!: (v: unknown) => void;
    h.getDashboard.mockReturnValue(new Promise((res) => { resolveStats = res; }));
    const { result } = renderHook(() => useDashboardData(base));
    await waitFor(() => expect(result.current.extendedStats.totalStreams).toBe(3));
    expect(result.current.loading).toBe(false);
    await act(async () => resolveStats(stats));
    expect(result.current.extendedStats.totalStreams).toBe(12);
    expect(result.current.profile).toEqual({ display_name: "Yvan" });
    expect(readCache<{ totalStreams: number }>(cacheKey(1, "dashboard:stats:7::"))?.data.totalStreams).toBe(12);
  });

  it("garde une entrée par période", async () => {
    h.viewer = 1;
    const { result } = renderHook(() => useDashboardData({ ...base, range: "custom", customStart: "2026-03-01", customEnd: "2026-03-05" }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const from = new Date("2026-03-01T00:00:00").toISOString();
    const to = new Date("2026-03-05T23:59:59.999").toISOString();
    expect(readCache(cacheKey(1, `dashboard:stats:7:${from}:${to}`))).not.toBeNull();
    expect(readCache(cacheKey(1, "dashboard:stats:7::"))).toBeNull();
  });

  it("sans utilisateur connecté, rien n'est gardé", async () => {
    const { result } = renderHook(() => useDashboardData(base));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(Object.keys(localStorage).filter((key) => key.startsWith("mystats:cache:"))).toEqual([]);
  });
});
