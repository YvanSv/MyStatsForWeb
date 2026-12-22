"use client";

import { useCallback, useMemo } from "react";
import { API_ENDPOINTS } from "../constants/routes";
import { useApi } from "./useApi";
import type { ItemDetail, ItemType, QueryFilters, RankingItem, RankingMetadata, TodayStats, WeeklyStats } from "./apiTypes";
import { pathSegment } from "../services/url";
import type { CreatedPlaylist, Memories, PlaylistKind, SmartPlaylist } from "../services/explore";
import type { DataFormat } from "../resume/interfaces";
import { rankingQuery } from "../services/rankingQuery";

export const useApiMyDatas = () => {
  const { loading, request } = useApi();


  // --- CORE ---
  // const uploadJson = useCallback((formData: FormData) =>
  //   request(API_ENDPOINTS.SPOTIFY_IMPORT, { method: 'POST', body: formData }), [request]);

  // --- DATA LISTS ---
  const getTracks = useCallback((filters?: QueryFilters) => 
    request<RankingItem[]>(`${API_ENDPOINTS.TRACKS}?${rankingQuery(filters)}`), [request]);

  const getArtists = useCallback((filters?: QueryFilters) => 
    request<RankingItem[]>(`${API_ENDPOINTS.ARTISTS}?${rankingQuery(filters)}`), [request]);

  const getAlbums = useCallback((filters?: QueryFilters) => 
    request<RankingItem[]>(`${API_ENDPOINTS.ALBUMS}?${rankingQuery(filters)}`), [request]);

  // --- METADATA ---
  const getTracksMetadata = useCallback(() => request<RankingMetadata>(API_ENDPOINTS.TRACKS_METADATA), [request]);
  const getArtistsMetadata = useCallback(() => request<RankingMetadata>(API_ENDPOINTS.ARTISTS_METADATA), [request]);
  const getAlbumsMetadata = useCallback(() => request<RankingMetadata>(API_ENDPOINTS.ALBUMS_METADATA), [request]);

  const refreshUserData = useCallback(() => request(API_ENDPOINTS.REFRESH_USER_DATA), [request]);
  const getTodayStats = useCallback(() => request<TodayStats>(API_ENDPOINTS.TODAY_STATS), [request]);
  const getWeeklyStats = useCallback(() => request<WeeklyStats>(API_ENDPOINTS.WEEKLY_STATS), [request]);
  const getMemories = useCallback(() => request<Memories>(API_ENDPOINTS.MEMORIES), [request]);
  const getSmartPlaylist = useCallback((kind: PlaylistKind) =>
    request<SmartPlaylist>(API_ENDPOINTS.PLAYLIST_PREVIEW.replace("{kind}", kind)), [request]);
  const createPlaylist = useCallback((name: string, description: string, trackIds: number[]) =>
    request<CreatedPlaylist>(API_ENDPOINTS.PLAYLISTS, { method: "POST", body: { name, description, track_ids: trackIds } }), [request]);
  const getResumeStats = useCallback((filters?: QueryFilters) => request<DataFormat>(`${API_ENDPOINTS.SHARE}?${rankingQuery(filters)}`), [request]);

  /** Statistiques détaillées d'un élément de l'utilisateur sur une période (bornes ISO ; absentes = tout l'historique). */
  const getItemDetail = useCallback((type: ItemType, id: string | number, start?: string | null, end?: string | null) => {
    const params = new URLSearchParams();
    if (start) params.set("start_date", start);
    if (end) params.set("end_date", end);
    const query = params.toString();
    const url = API_ENDPOINTS.ITEM_DETAIL.replace("{entity}", `${type}s`).replace("{id}", pathSegment(id));
    return request<ItemDetail>(query ? `${url}?${query}` : url);
  }, [request]);

  return useMemo(() => ({
    loading, getItemDetail, getTracks, getArtists, getAlbums, getResumeStats,
    getTracksMetadata, getArtistsMetadata, getAlbumsMetadata, refreshUserData, getTodayStats, getWeeklyStats, getMemories,
    getSmartPlaylist, createPlaylist
  }), [
    loading, getItemDetail, getTracks, getArtists, getAlbums, getResumeStats,
    getTracksMetadata, getArtistsMetadata, getAlbumsMetadata, refreshUserData, getTodayStats, getWeeklyStats, getMemories,
    getSmartPlaylist, createPlaylist
  ]);
};
