"use client";
import { useCallback, useMemo } from "react";
import { useApi } from "../hooks/useApi";
import { API_ENDPOINTS } from "../constants/routes";
import type { CreateRequest, MergeRequest as BaseMergeRequest } from "../data/admin-interfaces";
import type { Album, Artist, Track } from "../data/interfaces";

export interface TrackInfo {
  id: number;
  duration_ms: number;
  title: string;
  album_name: string;
  artist_name: string;
  history: TrackHistoryInfo[];
}

interface TrackHistoryInfo {
  id: number;
  ms_played: number;
}

export enum MusicProvider {
  SPOTIFY = "SPOTIFY",
  APPLE_MUSIC = "APPLE_MUSIC",
  ISRC = "ISRC",
  MUSICBRAINZ = "MUSICBRAINZ",
}

export enum MergeEntityType {
  ARTIST = "ARTIST",
  ALBUM = "ALBUM",
  TRACK = "TRACK",
}

export enum MergeStatus {
  PENDING = "PENDING",
  COMPLETED = "COMPLETED",
  REJECTED = "REJECTED",
}

export type MergePriority = "low" | "medium" | "high";

// Champs communs définis dans data/admin-interfaces ; ici, types énumérés et champs supplémentaires du backend
export interface MergeRequest extends Omit<BaseMergeRequest, "entity_type" | "status" | "priority" | "reason"> {
  entity_type: MergeEntityType;
  status: MergeStatus;
  priority: MergePriority;

  duplicate_name: string;
  target_name: string;

  // Métadonnées
  resolved_at?: string | null;
  created_by_id?: number | null;
  reason?: string | null;
}

/**
 * Interface étendue pour l'affichage (Frontend uniquement)
 * Utile pour stocker les objets complets après un second fetch
 */
export type MergeEntity = Artist | Album | Track;

export interface MergeRequestWithDetails extends MergeRequest {
  duplicate_data?: MergeEntity;
  target_data?: MergeEntity;
}

export const useApiAdmin = () => {
  const { loading, request } = useApi();

  const getTracksError = useCallback(() => request<TrackInfo[]>(`${API_ENDPOINTS.ERRORS}`), [request]);
  /** Ramène à la durée du titre les écoutes qui la dépassent de peu (arrondis de l'export Spotify). */
  const normalizeTracks = useCallback(() =>
    request<{ history_updated: number; tolerance_ms: number }>(API_ENDPOINTS.ERRORS_NORMALIZE, { method: "POST" }), [request]);
  const updateTrack = useCallback((data:TrackInfo) => {
    return request(API_ENDPOINTS.ERRORS, {
      method: "POST",
      body: data,
    });
  }, [request]);

  const getMergeRequests = useCallback(() => request<MergeRequest[]>(`${API_ENDPOINTS.MERGE_REQUESTS}`), [request]);
  const resolveMergeRequest = useCallback((id: number, approve: boolean) => {
    return request(`${API_ENDPOINTS.MERGE_REQUESTS}/${id}/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: { approve },
    });
  }, [request]);

  const getCreateRequests = useCallback(() => request<CreateRequest[]>(`${API_ENDPOINTS.CREATE_REQUESTS}`), [request]);
  const resolveCreateRequest = useCallback((
    id: number, 
    approve: boolean, 
    masterIndex: number, 
    isrcs: string[]
  ) => {
    return request(`${API_ENDPOINTS.CREATE_REQUESTS}/${id}/resolve`, {
      method: "POST",
      body: {
        approve, 
        master_index: masterIndex, 
        selected_isrcs: isrcs
      },
    });
  }, [request]);

  const getCreateRequestById = useCallback((id: number) => request<CreateRequest | null>(`${API_ENDPOINTS.CREATE_REQUESTS}/${id}`), [request]);

  return useMemo(() => ({loading, getTracksError, normalizeTracks, updateTrack, getMergeRequests, resolveMergeRequest, getCreateRequests, getCreateRequestById, resolveCreateRequest}),
  [loading, getTracksError, normalizeTracks, updateTrack, getMergeRequests, resolveMergeRequest, getCreateRequests, getCreateRequestById, resolveCreateRequest]);
};