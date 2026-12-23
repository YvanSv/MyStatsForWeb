import { useEffect, useState } from "react";
import { useProfile } from "@/app/hooks/useProfile";
import { UserProfile } from "@/app/data/DataInfos";
import { ApiError } from "@/app/services/api";
import { resolveRange, type PeriodSelection } from "@/app/services/period";
import { DashboardStats, formatToInputDate, INITIAL_STATS } from "./utils";
import { useCurrentUserId } from "@/app/context/authContext";
import { cacheKey, readCache, writeCache } from "@/app/services/cache";

interface DashboardQuery extends PeriodSelection {
  id: string | undefined;
}

/**
 * Charge le profil et les stats du dashboard (annulation des réponses périmées, erreurs séparées, relance).
 * Expose aussi les bornes de la période réellement interrogée (au format des inputs date).
 * Le profil et les stats déjà vus s'affichent tout de suite (cache de l'utilisateur connecté), puis s'actualisent.
 */
export function useDashboardData({ id, range, offset, customStart, customEnd, anchor, exactStart, exactEnd }: DashboardQuery) {
  const { getDashboard, getProfile } = useProfile();
  const viewerId = useCurrentUserId();
  const [loadingProfile, setLoadingProfile] = useState(!!id);
  const [loadingStats, setLoadingStats] = useState(!!id);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [extendedStats, setExtendedStats] = useState(INITIAL_STATS as DashboardStats);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileError, setProfileError] = useState<ApiError | null>(null);
  const [statsError, setStatsError] = useState<ApiError | null>(null);
  // Incrémentés par « Réessayer » pour relancer le chargement du profil ou des stats
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [statsAttempt, setStatsAttempt] = useState(0);

  const retry = () => {
    if (profileError) setProfileAttempt(n => n + 1);
    if (statsError) setStatsAttempt(n => n + 1);
  };

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const key = viewerId != null ? cacheKey(viewerId, `dashboard:profile:${id}`) : null;
    const loadData = async () => {
      try {
        const cached = key ? readCache<UserProfile>(key) : null;
        if (cached) setProfile(cached.data);
        setLoadingProfile(!cached);
        setProfileError(null);
        const data = await getProfile(id+'');
        if (key && data) writeCache(key, data);
        if (!cancelled) setProfile(data);
      } catch (err) {if (!cancelled) setProfileError(err as ApiError)}
      finally {if (!cancelled) setLoadingProfile(false)}
    };
    loadData();
    return () => { cancelled = true };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, profileAttempt, viewerId]);

  useEffect(() => {
    if (!id) return;
    // Une réponse arrivée après un changement de période est ignorée
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const fetchStats = async () => {
      setStatsError(null);

      const { start, end } = resolveRange(range, offset, customStart, customEnd, anchor);
      setStartDate(formatToInputDate(start));
      setEndDate(formatToInputDate(end));
      const from = exactStart ?? start;
      const to = exactEnd ?? end;

      // Stats déjà vues pour ce profil et cette période : affichées sans squelette, actualisées à l'arrivée
      const key = viewerId != null ? cacheKey(viewerId, `dashboard:stats:${id}:${from ?? ""}:${to ?? ""}`) : null;
      const cached = key ? readCache<DashboardStats>(key) : null;
      if (cached) setExtendedStats(cached.data);
      setLoadingStats(!cached);

      try {
        const stats = await getDashboard(`${id}`, from, to);
        if (key && stats) writeCache(key, stats);
        if (cancelled) return;
        setExtendedStats(stats);
      } catch (err) {
        if (cancelled) return;
        // Les dernières stats valides sont conservées : l'erreur est affichée dans le bandeau
        setStatsError((err as ApiError | undefined) ?? new ApiError(0, "stats"));
      } finally {
        if (!cancelled) timer = setTimeout(() => setLoadingStats(false), 150);
      }
    };

    fetchStats();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, range, offset, customStart, customEnd, anchor, exactStart, exactEnd, statsAttempt, viewerId]);

  return {
    profile, profileError, statsError, extendedStats, startDate, endDate, retry,
    loading: loadingProfile || loadingStats,
  };
}
