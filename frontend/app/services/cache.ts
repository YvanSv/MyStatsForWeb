/**
 * Cache des réponses de l'API, par utilisateur : la dernière réponse reçue est rangée en mémoire
 * et dans le localStorage, pour l'afficher tout de suite à la visite suivante pendant qu'on recharge.
 * Il se vide à la déconnexion ; les clés portent l'id de l'utilisateur pour ne jamais mélanger deux comptes.
 */

export type CacheEntry<T> = { data: T; savedAt: number };

const PREFIX = "mystats:cache:v1:";
/** Au-delà, une réponse gardée est jugée trop ancienne pour être montrée (une semaine) */
export const CACHE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

// Copie en mémoire : même objet à chaque lecture (exigé par useSyncExternalStore), et lectures sans JSON.parse
const memory = new Map<string, CacheEntry<unknown> | null>();
const listeners = new Set<() => void>();

export const cacheKey = (userId: number | string, key: string) => `${PREFIX}${userId}:${key}`;

const storage = (): Storage | null => {
  try { return typeof window === "undefined" ? null : window.localStorage; }
  catch { return null; } // navigation privée stricte, stockage désactivé
};

const notify = () => listeners.forEach((listener) => listener());

/** Date locale AAAA-MM-JJ : à mettre dans la clé des données qui changent avec le jour (stats du jour, souvenirs) */
export const localDateKey = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

// Les clés datées s'accumulent : une fois par visite, on retire du stockage les réponses trop anciennes
let pruned = false;
function pruneExpired(store: Storage) {
  if (pruned) return;
  pruned = true;
  for (const key of Object.keys(store)) {
    if (!key.startsWith(PREFIX)) continue;
    try {
      const entry = JSON.parse(store.getItem(key) ?? "null") as CacheEntry<unknown> | null;
      if (!entry || Date.now() - entry.savedAt > CACHE_MAX_AGE) store.removeItem(key);
    } catch { store.removeItem(key); }
  }
}

export function subscribeCache(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function readCache<T>(fullKey: string): CacheEntry<T> | null {
  if (!memory.has(fullKey)) {
    let entry: CacheEntry<T> | null = null;
    try {
      const raw = storage()?.getItem(fullKey);
      if (raw) entry = JSON.parse(raw) as CacheEntry<T>;
    } catch { entry = null; } // contenu illisible : ignoré
    memory.set(fullKey, entry);
  }
  const entry = memory.get(fullKey) as CacheEntry<T> | null;
  return entry && Date.now() - entry.savedAt <= CACHE_MAX_AGE ? entry : null;
}

export function writeCache<T>(fullKey: string, data: T) {
  const entry: CacheEntry<T> = { data, savedAt: Date.now() };
  memory.set(fullKey, entry);
  const store = storage();
  try {
    if (store) pruneExpired(store);
    store?.setItem(fullKey, JSON.stringify(entry));
  }
  catch { /* stockage plein ou indisponible : la copie en mémoire suffit pour cette visite */ }
  notify();
}

/** Vide tout le cache (déconnexion, suppression du compte) */
export function clearCache() {
  memory.clear();
  pruned = false;
  const store = storage();
  if (store) {
    for (const key of Object.keys(store)) if (key.startsWith(PREFIX)) store.removeItem(key);
  }
  notify();
}
