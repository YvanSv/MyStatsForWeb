import { DependencyList, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cacheKey, readCache, subscribeCache, writeCache } from "../services/cache";

type Outcome = { key: string; attempt: number; error: unknown };

/**
 * Charge une donnée en « affiche l'ancienne, recharge en arrière-plan » :
 * - la dernière réponse gardée pour cet utilisateur s'affiche tout de suite ;
 * - l'appel part en même temps, et sa réponse remplace l'ancienne dès qu'elle arrive.
 *
 * `key` identifie la donnée (une clé par endpoint et par filtres) ; `null` désactive le chargement
 * (utilisateur pas encore connu). L'appel est relancé quand la clé ou `deps` changent (pas à chaque nouvelle `fn`).
 *
 * Renvoie `data` (gardée puis fraîche), `loading` (rien à montrer encore), `refreshing` (appel en cours),
 * `error` (dernier appel en échec ; l'ancienne donnée reste affichée) et `retry`.
 */
export function useCachedData<T>(
  userId: number | string | null | undefined, key: string | null, fn: () => Promise<T>, deps: DependencyList = [],
) {
  const fullKey = userId != null && key ? cacheKey(userId, key) : null;
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const fnRef = useRef(fn);
  useEffect(() => { fnRef.current = fn; });

  // Lu depuis le stockage seulement après l'hydratation (rien côté serveur) : pas d'écart de rendu
  const entry = useSyncExternalStore(
    subscribeCache,
    () => (fullKey ? readCache<T>(fullKey) : null),
    () => null,
  );

  useEffect(() => {
    if (!fullKey) return;
    let cancelled = false;
    fnRef.current()
      .then((data) => {
        if (cancelled) return;
        writeCache(fullKey, data);
        setOutcome({ key: fullKey, attempt, error: null });
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("Erreur chargement:", error);
        setOutcome({ key: fullKey, attempt, error });
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullKey, attempt, ...deps]);

  const settled = outcome !== null && outcome.key === fullKey && outcome.attempt === attempt;
  const error = settled ? outcome.error : null;
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return {
    data: entry ? entry.data : null,
    /** Aucune donnée à montrer et l'appel n'a pas encore répondu : afficher le squelette */
    loading: fullKey !== null && !entry && !settled,
    /** Un appel est en cours (l'ancienne donnée peut déjà être affichée) */
    refreshing: fullKey !== null && !settled,
    error,
    retry,
  };
}
