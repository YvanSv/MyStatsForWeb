import { FRONT_ROUTES } from "../constants/routes";
import type { ItemType } from "../hooks/apiTypes";

/**
 * Segment d'URL sûr pour un identifiant venu de l'adresse (id ou slug de profil).
 * Évite qu'un « / », « ? » ou « # » change la route appelée, sans ré-encoder une valeur déjà encodée
 * (« caf%C3%A9 » reste « caf%C3%A9 » et non « caf%25C3%25A9 »).
 */
export const pathSegment = (value: string | number): string => {
  const raw = String(value);
  let decoded = raw;
  try { decoded = decodeURIComponent(raw) } catch { /* « % » isolé : on encode la valeur telle quelle */ }
  return encodeURIComponent(decoded);
};

const DETAIL_BASE: Record<ItemType, string> = {
  track: FRONT_ROUTES.MY_TRACKS,
  album: FRONT_ROUTES.MY_ALBUMS,
  artist: FRONT_ROUTES.MY_ARTISTS,
};

/** Page de détail d'un élément de l'utilisateur connecté (« /my/tracks/12 »), identifiant encodé comme les autres liens. */
export const itemDetailPath = (type: ItemType, id: string | number, periodQuery?: string): string =>
  `${DETAIL_BASE[type]}/${pathSegment(id)}${periodQuery ? `?${periodQuery}` : ""}`;

/** Segment d'URL d'un classement selon le type d'élément (« tracks », « albums », « artists »). */
export const RANKING_SEGMENT: Record<ItemType, string> = { track: "tracks", album: "albums", artist: "artists" };

/** Type d'élément d'un segment de classement (« tracks » → « track »), null s'il n'en est pas un. */
export const rankingType = (segment: string): ItemType | null =>
  (Object.keys(RANKING_SEGMENT) as ItemType[]).find((type) => RANKING_SEGMENT[type] === segment) ?? null;

/** Classement complet des éléments d'un profil (« /profile/yvan/tracks »). */
export const profileRankingPath = (profileId: string | number, type: ItemType): string =>
  `${FRONT_ROUTES.PROFILE}/${pathSegment(profileId)}/${RANKING_SEGMENT[type]}`;

/** Page de classement correspondant au type d'élément. */
export const itemRankingPath = (type: ItemType): string => DETAIL_BASE[type];
