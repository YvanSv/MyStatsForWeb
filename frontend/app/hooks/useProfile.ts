import { useState, useCallback } from "react";
import { API_ENDPOINTS } from "../constants/routes";
import { apiRequest } from "../services/api";
import { pathSegment, RANKING_SEGMENT } from "../services/url";
import { rankingQuery } from "../services/rankingQuery";
import type { EditableProfileData, ItemType, QueryFilters, RankingItem, RankingMetadata } from "./apiTypes";
import type { DashboardStats } from "../profile/dashboard/[id]/utils";
import { EditableProfile, UserProfile, UserProfileTops } from "../data/DataInfos";

export const useProfile = () => {
  const [loading, setLoading] = useState(false);

  const getProfile = useCallback(async (id: string) => {
    setLoading(true);
    try {return await apiRequest<UserProfile>(`${API_ENDPOINTS.PROFILE_DATA}/${pathSegment(id)}`)}
    finally {setLoading(false)}
  }, []);

  const getTopDataProfile = useCallback(async (id: string) => {
    setLoading(true);
    try {return await apiRequest<UserProfileTops>(`${API_ENDPOINTS.PROFILE_DATA_TOPS}/${pathSegment(id)}`)}
    finally {setLoading(false)}
  }, []);

  const getEditableProfile = useCallback(async (id: string) => {
    setLoading(true);
    try {return await apiRequest<EditableProfileData>(`${API_ENDPOINTS.EDITABLE_PROFILE_DATA}/${pathSegment(id)}`)}
    finally {setLoading(false)}
  }, []);

  const patchProfile = useCallback(async (id: string, data: Partial<EditableProfile>) => {
    setLoading(true);
    try {
      return await apiRequest(`${API_ENDPOINTS.EDITABLE_PROFILE_DATA}/${pathSegment(id)}`, {
        method: 'PATCH',
        body: data
      });
    } finally {setLoading(false)}
  }, []);

  const getDashboard = useCallback(async (id: string, start: string | null, end: string | null) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (start) params.append("start_date", start);
      if (end) params.append("end_date", end);
      return await apiRequest<DashboardStats>(`${API_ENDPOINTS.DASHBOARD_DATA}/${pathSegment(id)}${params.toString() && `?${params.toString()}`}`);
    } finally {
      setLoading(false);
    }
  }, []);

  return { getProfile, getTopDataProfile, getEditableProfile, patchProfile, getDashboard, loading };
};

/** Nom affiché d'un profil, sans les calculs du profil complet. */
export const getSimpleProfile = (id: string) =>
  apiRequest<Pick<UserProfile, "display_name">>(`${API_ENDPOINTS.SIMPLE_PROFILE_DATA}/${pathSegment(id)}`);

/** Classement complet d'un profil : mêmes filtres et tri que les classements « /my ». */
export const getProfileRanking = (id: string, type: ItemType, filters?: QueryFilters) =>
  apiRequest<RankingItem[]>(`${API_ENDPOINTS.PROFILE_DATA}/${pathSegment(id)}/rankings/${RANKING_SEGMENT[type]}?${rankingQuery(filters)}`);

export const getProfileRankingMetadata = (id: string, type: ItemType) =>
  apiRequest<RankingMetadata>(`${API_ENDPOINTS.PROFILE_DATA}/${pathSegment(id)}/rankings/${RANKING_SEGMENT[type]}/metadata`);
