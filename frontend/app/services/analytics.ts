import { API_ENDPOINTS } from "../constants/routes";

/**
 * Mesure d'audience (dashboard KPI de l'admin) : pages vues et fonctionnalités utilisées, envoyées par lots.
 *
 * Rien de personnel ne part d'ici : le backend normalise les pages (identifiants masqués) et ne garde que
 * quelques propriétés courtes ; on n'envoie jamais de texte saisi. L'utilisateur connecté est reconnu par
 * son cookie de session, un visiteur anonyme par un identifiant aléatoire gardé dans ce navigateur.
 */
export type AnalyticsEvent =
  | "page_view" | "search" | "search_result_open" | "playlist_open" | "compare_apply"
  | "period_change" | "language_change" | "resume_export" | "profile_share";

type Props = Record<string, string | number | boolean>;
type QueuedEvent = { name: AnalyticsEvent; path?: string; props?: Props };

const VISITOR_KEY = "mystats:visitor";
const MAX_BATCH = 30;
const FLUSH_DELAY = 5000;

let queue: QueuedEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;
// Désactivé en test : les suites qui comptent les appels à fetch ne doivent pas voir passer la mesure
let enabled = process.env.NODE_ENV !== "test";

/** Active ou coupe l'envoi (tests uniquement) ; vide la file. */
export const setAnalyticsEnabled = (value: boolean) => {
  enabled = value;
  queue = [];
  if (timer) clearTimeout(timer);
  timer = null;
};

const visitorId = (): string | undefined => {
  try {
    let id = localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return undefined; // stockage indisponible (navigation privée stricte) : l'événement part sans visiteur
  }
};

/** Envoie la file ; keepalive pour que le dernier lot parte même quand l'onglet se ferme. */
export const flushAnalytics = () => {
  if (timer) clearTimeout(timer);
  timer = null;
  while (queue.length) {
    const events = queue.splice(0, MAX_BATCH);
    fetch(API_ENDPOINTS.EVENTS, {
      method: "POST",
      credentials: "include",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visitor_id: visitorId(), events }),
    }).catch(() => { /* la mesure ne gêne jamais la navigation */ });
  }
};

const listen = () => {
  if (listening || typeof document === "undefined") return;
  listening = true;
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushAnalytics(); });
  window.addEventListener("pagehide", flushAnalytics);
};

/** Compte une utilisation ; `path` vaut par défaut la page courante. */
export const track = (name: AnalyticsEvent, props?: Props, path?: string) => {
  if (!enabled || typeof window === "undefined") return;
  listen();
  queue.push({ name, path: path ?? window.location.pathname, ...(props ? { props } : {}) });
  if (queue.length >= MAX_BATCH) flushAnalytics();
  else if (!timer) timer = setTimeout(flushAnalytics, FLUSH_DELAY);
};
