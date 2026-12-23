import { afterEach, describe, expect, it, vi } from "vitest";
import { CACHE_MAX_AGE, cacheKey, clearCache, localDateKey, readCache, subscribeCache, writeCache } from "./cache";

afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe("cache des réponses de l'API", () => {
  it("range une réponse par utilisateur et par clé, en mémoire et dans le localStorage", () => {
    writeCache(cacheKey(1, "home:weekly"), { total: 42 });
    expect(readCache(cacheKey(1, "home:weekly"))?.data).toEqual({ total: 42 });
    expect(readCache(cacheKey(2, "home:weekly"))).toBeNull();
    expect(JSON.parse(localStorage.getItem("mystats:cache:v1:1:home:weekly")!).data).toEqual({ total: 42 });
  });

  it("relit le localStorage d'une visite précédente", () => {
    localStorage.setItem(cacheKey(1, "k"), JSON.stringify({ data: [1, 2], savedAt: Date.now() }));
    expect(readCache(cacheKey(1, "k"))?.data).toEqual([1, 2]);
  });

  it("renvoie le même objet à chaque lecture (exigé par useSyncExternalStore)", () => {
    writeCache(cacheKey(1, "k"), { a: 1 });
    expect(readCache(cacheKey(1, "k"))).toBe(readCache(cacheKey(1, "k")));
  });

  it("ignore un contenu illisible", () => {
    localStorage.setItem(cacheKey(1, "bad"), "{pas du json");
    expect(readCache(cacheKey(1, "bad"))).toBeNull();
  });

  it("ne montre pas une réponse de plus d'une semaine", () => {
    vi.useFakeTimers();
    writeCache(cacheKey(1, "old"), 1);
    vi.advanceTimersByTime(CACHE_MAX_AGE + 1000);
    expect(readCache(cacheKey(1, "old"))).toBeNull();
  });

  it("retire du stockage les réponses trop anciennes", () => {
    localStorage.setItem(cacheKey(1, "home:today:2020-01-01"), JSON.stringify({ data: 1, savedAt: 0 }));
    writeCache(cacheKey(1, "fresh"), 2);
    expect(localStorage.getItem(cacheKey(1, "home:today:2020-01-01"))).toBeNull();
  });

  it("prévient les abonnés à chaque écriture et au vidage", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeCache(listener);
    writeCache(cacheKey(1, "k"), 1);
    clearCache();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    writeCache(cacheKey(1, "k"), 2);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("vide tout le cache, sans toucher aux autres données du localStorage", () => {
    localStorage.setItem("language", "fr");
    writeCache(cacheKey(1, "a"), 1);
    writeCache(cacheKey(2, "b"), 2);
    clearCache();
    expect(readCache(cacheKey(1, "a"))).toBeNull();
    expect(readCache(cacheKey(2, "b"))).toBeNull();
    expect(localStorage.getItem("language")).toBe("fr");
  });

  it("date locale AAAA-MM-JJ pour les clés qui changent chaque jour", () => {
    expect(localDateKey(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
  });
});
