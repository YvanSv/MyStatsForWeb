"use client";

import { useCallback, useMemo } from "react";
import { API_ENDPOINTS } from "../constants/routes";
import { useApi } from "./useApi";
import type { HomeData, QueryFilters, RankingItem, RankingMetadata } from "./apiTypes";
import { rankingQuery } from "../services/rankingQuery";

export const useApiAllDatas = () => {
  const { loading, request } = useApi();
  
  const getTracks = useCallback(async (filters?: QueryFilters) => {
    const query = rankingQuery(filters);
    return request<RankingItem[]>(`${API_ENDPOINTS.ALL_TRACKS}?${query}`);
  }, [request]);

  const getArtists = useCallback(async (filters?: QueryFilters) => {
    const query = rankingQuery(filters);
    return request<RankingItem[]>(`${API_ENDPOINTS.ALL_ARTISTS}?${query}`);
  }, [request]);

  const getAlbums = useCallback(async (filters?: QueryFilters) => {
    const query = rankingQuery(filters);
    return request<RankingItem[]>(`${API_ENDPOINTS.ALL_ALBUMS}?${query}`);
  }, [request]);

  const getTracksMetadata = useCallback(() => request<RankingMetadata>(API_ENDPOINTS.ALL_TRACKS_METADATA), [request]);
  const getArtistsMetadata = useCallback(() => request<RankingMetadata>(API_ENDPOINTS.ALL_ARTISTS_METADATA), [request]);
  const getAlbumsMetadata = useCallback(() => request<RankingMetadata>(API_ENDPOINTS.ALL_ALBUMS_METADATA), [request]);
  const getHomeData = useCallback(() => request<HomeData>(API_ENDPOINTS.HOME_DATA), [request]);

  return useMemo(() => ({
    loading,
    getTracks,
    getArtists,
    getAlbums,
    getTracksMetadata,
    getArtistsMetadata,
    getAlbumsMetadata,
    getHomeData
  }), [
    loading, 
    getTracks, 
    getArtists, 
    getAlbums, 
    getTracksMetadata, 
    getArtistsMetadata, 
    getAlbumsMetadata,
    getHomeData
  ]);
};