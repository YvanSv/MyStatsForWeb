import type { ItemRef, ItemType } from "../hooks/apiTypes";
import { FRONT_ROUTES } from "../constants/routes";
import { localDateKey } from "./cache";
import { periodParams } from "./period";

export const SOURCE_NAMES: Record<string, string> = { SPOTIFY: "Spotify", APPLE_MUSIC: "Apple Music", MUSICBRAINZ: "MusicBrainz", ISRC: "ISRC" };

export interface JournalPlay {
  id: number;
  played_at: string;
  ms_played: number;
  provider: string;
  track: ItemRef;
  artist: ItemRef | null;
  album: ItemRef | null;
}
export interface JournalData { calendar: Record<string, number>; plays: JournalPlay[]; next_cursor: number | null }
/** Résultat de recherche : image (pochette ou photo), artiste principal (titres, albums) et écoutes de l'utilisateur */
// type « user » : autre utilisateur au profil public (slug : identifiant public de son profil)
export type LibraryResult = ItemRef & { type: ItemType | "user"; image?: string | null; artist?: string | null; plays?: number; slug?: string | null };
export interface ComparisonDay { date: string; ms: number; plays: number }
// artist : artiste principal, renvoyé pour les titres et les albums ; album : renvoyé pour les titres
export type ListeningChange = ItemRef & {
  a: number; b: number; delta: number; image?: string | null;
  artist?: string | null; artist_id?: number | null; album?: string | null; album_id?: number | null;
};
export interface ListeningChanges { up: ListeningChange[]; down: ListeningChange[] }
export type DistinctCounts = { tracks: number; albums: number; artists: number };
export interface Comparison extends ListeningChanges {
  a: ComparisonDay[];
  b: ComparisonDay[];
  distinct?: Record<"a" | "b", DistinctCounts>;
  discoveries?: Record<"a" | "b", DistinctCounts>;
  track_changes?: ListeningChanges;
  album_changes?: ListeningChanges;
}
/** /compare/insights : moments d'écoute, tops face à face, habitudes, titres gardés, abandonnés et nouveaux */
export type PeriodPair<T> = Record<"a" | "b", T>;
// share : part des écoutes de la période ; rank et other_rank : rang dans la période et dans l'autre (null : absent)
export type InsightItem = ItemRef & {
  image: string | null; artist: string | null; plays: number;
  artist_id?: number | null; album?: string | null; album_id?: number | null;
  share?: number | null; rank?: number; other_rank?: number | null;
};
export interface ComparisonHabits {
  discovery_share: number | null; top10_share: number | null; completion: number | null;
  sessions: number; avg_session_ms: number | null;
}
export interface ComparisonInsights {
  moments: { hourly: PeriodPair<number[]>; weekdays: PeriodPair<number[]> };
  tops: Record<"tracks" | "albums" | "artists", PeriodPair<InsightItem[]>>;
  habits: PeriodPair<ComparisonHabits>;
  continuity: { kept_share: number | null; common_tracks: number; dropped: InsightItem[]; new_favorites: InsightItem[] };
}
// artist et image (pochette de l'album) : affichés sur l'accueil
export type Memory = ItemRef & { plays: number; last_date: string; artist?: string | null; image?: string | null };
export const PLAYLIST_KINDS = ["rediscover", "discoveries", "timeless", "year_ago", "gems"] as const;
export type PlaylistKind = typeof PLAYLIST_KINDS[number];
export type PlaylistTrack = ItemRef & { artist: string | null; cover: string | null; plays: number; months: number; rating: number; last_date?: string | null };
// cutoff : date qui borne le filtre, null pour les playlists qui ne dépendent pas d’une date (gems)
export interface SmartPlaylist { kind: PlaylistKind; size: number; cutoff: string | null; tracks: PlaylistTrack[] }
export interface CreatedPlaylist { url: string; added: number }
export interface ImportBatch { id: number; provider: string; created_at: string; undone_at: string | null; added: number; duplicates: number; skipped: number }
export interface ImportBatches { batches: ImportBatch[]; next_cursor: number | null }

/** Clé de cache de l'aperçu d'une playlist : partagée par l'accueil (pochettes) et la fenêtre, renouvelée chaque jour */
export const playlistCacheKey = (kind: PlaylistKind, day: string) => `playlist:${kind}:${day}`;

/** Aujourd'hui (AAAA-MM-JJ) dans le fuseau du navigateur */
export const todayLocal = () => localDateKey();
export const dateAtUtc = (value: string) => new Date(`${value}T00:00:00Z`);

export function journalPath(start: string, end = start) {
  const params = new URLSearchParams();
  if (start) params.set("start", start);
  if (end) params.set("end", end);
  return params.size ? `${FRONT_ROUTES.MY_JOURNAL}?${params}` : FRONT_ROUTES.MY_JOURNAL;
}

/** Paramètres de période couvrant les jours locaux [start, end] (de minuit à 23:59:59 dans le fuseau du navigateur). */
export function dayPeriodQuery(start: string, end = start) {
  if (!start || !end) return "";
  return periodParams({ range: "custom", offset: 0, customStart: start, customEnd: end, anchor: start }).toString();
}
