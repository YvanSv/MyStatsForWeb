"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { BASE_UI } from "./styles/general";
import { useApiAllDatas } from "./hooks/useApiAllDatas";
import { PrimaryButton, SecondaryButton } from "./components/Atomic/Buttons";
import HomeSections, { type TodayStats } from "./components/home/HomeSections";
import { useAuth } from "./context/authContext";
import { useApiMyDatas } from "./hooks/useApiMyDatas";
import type { WeeklyStats } from "./hooks/apiTypes";
import { Search } from "lucide-react";
import { useLanguage } from "./context/languageContext";
import { FRONT_ROUTES } from "./constants/routes";
import { TECHNOS } from "./constants/technos";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { errorMessage } from "./services/errors";
import { TOAST_ERROR_OPTIONS } from "./constants/ui";
import { openLibrarySearch } from "./components/LibrarySearch";
import { useCachedData } from "./hooks/useCachedData";
import { localDateKey } from "./services/cache";

const INITIALS_STATS = {
  users: 0,
  streams: 0,
  tracks: 0,
  albums: 0,
  artists: 0
};

export default function HomePage() {
  const router = useRouter();
  const { user } = useAuth();
  const { t } = useLanguage();
  const formatter = useMemo(() => new Intl.NumberFormat(t.common.locale, {maximumFractionDigits: 0}), [t.common.locale]);
  const { refreshUserData, getTodayStats, getWeeklyStats, getMemories, getSmartPlaylist } = useApiMyDatas();
  // null : stats globales en cours de chargement (indépendant des stats du jour)
  const [globalStats, setGlobalStats] = useState<typeof INITIALS_STATS | null>(null);
  const stats = globalStats ?? INITIALS_STATS;
  const loadingGlobal = globalStats === null;
  const { getHomeData } = useApiAllDatas();
  // Primitifs : l'effet ne se relance pas à chaque rafraîchissement du même utilisateur
  const isLoggedIn = !!user?.is_logged_in;
  const userId = user?.id;
  const hasSpotifyAccount = user?.providers?.SPOTIFY?.has === true;
  // Les messages d'erreur utilisent la langue courante sans relancer les chargements quand elle change
  const tRef = useRef(t);
  useEffect(() => { tRef.current = t }, [t]);

  // Stats globales : affichées seulement aux visiteurs
  useEffect(() => {
    if (isLoggedIn) return;
    let cancelled = false;
    const loadData = async () => {
      try {
        const data = await getHomeData();
        if (!cancelled) setGlobalStats({ ...INITIALS_STATS, ...data });
      } catch (e) {
        console.error("Erreur lors du chargement des stats globales", e);
        if (!cancelled) {
          setGlobalStats(INITIALS_STATS);
          toast.error(errorMessage(e, tRef.current), TOAST_ERROR_OPTIONS);
        }
      }
    };
    loadData();
    return () => { cancelled = true; };
  }, [getHomeData, isLoggedIn]);

  // Synchronisation Spotify : une seule par visite de la page, attendue par les stats du jour et de la semaine
  const syncRef = useRef<{ userId: number | undefined; promise: Promise<unknown> } | null>(null);
  const ensureSync = useCallback(() => {
    if (!hasSpotifyAccount) return Promise.resolve();
    if (syncRef.current?.userId !== userId) syncRef.current = { userId, promise: refreshUserData() };
    return syncRef.current!.promise;
  }, [hasSpotifyAccount, userId, refreshUserData]);

  const loadToday = useCallback(async (): Promise<NonNullable<Today>> => {
    await ensureSync();
    const today = await getTodayStats();
    return { streams: today?.nb_streams ?? 0, minutes: today?.nb_minutes ?? 0 };
  }, [ensureSync, getTodayStats]);
  const loadWeekly = useCallback(async () => {
    // L'aperçu reste disponible sur l'historique déjà enregistré si Spotify échoue.
    await ensureSync().catch(() => undefined);
    return getWeeklyStats();
  }, [ensureSync, getWeeklyStats]);

  // Les dernières stats gardées s'affichent tout de suite, les fraîches les remplacent à leur arrivée.
  // La clé du jour porte la date : les chiffres d'hier ne sont jamais montrés comme ceux d'aujourd'hui.
  const cacheUser = isLoggedIn ? userId : null;
  const todayQuery = useCachedData(cacheUser, `home:today:${localDateKey()}`, loadToday, [loadToday]);
  const weeklyQuery = useCachedData<WeeklyStats | null>(cacheUser, "home:weekly", loadWeekly, [loadWeekly]);
  useEffect(() => {
    if (todayQuery.error) toast.error(errorMessage(todayQuery.error, tRef.current), TOAST_ERROR_OPTIONS);
  }, [todayQuery.error]);

  // undefined : en chargement ; null : indisponible
  const today: Today = todayQuery.data ?? (todayQuery.loading ? undefined : null);
  const weekly = weeklyQuery.data ?? (weeklyQuery.loading ? undefined : null);

  return (
    <main className={ACCUEIL_STYLES.MAIN}>
      {user?.is_logged_in ? (
        <>
          <HomeHeader name={user.user_name} />
          <HomeSections key={user.id} userId={user.id} today={today} weekly={weekly} loadMemories={getMemories} loadPlaylist={getSmartPlaylist} />
        </>
      ) : (
        <>
          <section className={ACCUEIL_STYLES.HERO_SECTION}>
            {/* TEXTES DU HERO */}
            <h1 className={ACCUEIL_STYLES.HERO_H1}>
              {t.home.hero1},<br/>
              <span className="text2">{t.home.hero2}.</span>
            </h1>
            <p className={ACCUEIL_STYLES.HERO_P}>
              {t.home.herop1}<br/>{t.home.herop2}
            </p>

            {/* BOUTONS D'ACTION */}
            <div className={ACCUEIL_STYLES.HERO_BUTTON_GROUP}>
              <PrimaryButton additional="px-10 py-5 text-lg" onClick={() => router.push(FRONT_ROUTES.AUTH)}>{t.home.btn1}</PrimaryButton>
              <SecondaryButton additional="group px-8 py-5 text-lg" onClick={() => router.push(FRONT_ROUTES.HELP)}>
                {t.home.learnMore} <span className="group-hover:translate-x-1 transition-transform">→</span>
              </SecondaryButton>
            </div>
          </section>

          {/* SECTION STATISTIQUES GÉNÉRALES */}
          <section aria-busy={loadingGlobal} className={ACCUEIL_STYLES.STATS_SECTION}>
            <div className={ACCUEIL_STYLES.STATS_GRID}>
              <StatCard value={loadingGlobal ? null : formatter.format(stats.streams)} label={t.home.stats1}/>
              <StatCard value={loadingGlobal ? null : formatter.format(stats.users)} label={t.home.stats2}/>
            </div>
            <div className={ACCUEIL_STYLES.STATS_GRID}>
              <StatCard value={loadingGlobal ? null : formatter.format(stats.tracks)} label={t.home.stats3}/>
              <StatCard value={loadingGlobal ? null : formatter.format(stats.albums)} label={t.home.stats4}/>
              <StatCard value={loadingGlobal ? null : formatter.format(stats.artists)} label={t.home.stats5}/>
            </div>
          </section>

          {/* SECTION TECHNIQUE */}
          <section className={ACCUEIL_STYLES.STATS_SECTION}>
            <h2 className={ACCUEIL_STYLES.TECH_H2}>{t.home.techtitre}</h2>
            <div className={ACCUEIL_STYLES.TECH_GRID}>
              {TECHNOS.map(tech => (
                <div key={tech} className={ACCUEIL_STYLES.TECH_BADGE}>
                  {tech}
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </main>
  );
}

/** Bloc de chargement : remplace « ... » le temps que la valeur arrive */
const Skeleton = ({ className }: { className: string }) => {
  const { t } = useLanguage();
  return <span className={`inline-block animate-pulse rounded-md bg-white/10 align-middle ${className}`}>
    <span className="sr-only">{t.home.loading}</span>
  </span>;
};

const subscribeNothing = () => () => {};

type Today = TodayStats;

/** En-tête de l'accueil connecté : salutation et recherche dans la bibliothèque */
function HomeHeader({ name }: { name: string }) {
  const { t } = useLanguage();
  const dict = t.home;
  // Heure du navigateur ; null au rendu serveur, qui ne connaît pas le fuseau du visiteur
  const hour = useSyncExternalStore(subscribeNothing, () => new Date().getHours(), () => null);
  const greeting = hour === null ? null : hour < 5 || hour >= 18 ? dict.greetingEvening : hour < 12 ? dict.greetingMorning : dict.greetingDay;

  return (
    <section aria-labelledby="home-title" className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 sm:pt-12 2xl:max-w-[88rem]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 id="home-title" className="min-w-0 wrap-anywhere text-3xl font-bold tracking-tight sm:text-4xl">
          {greeting ? `${greeting}, ${name}` : name}
        </h1>
        <button type="button" onClick={openLibrarySearch}
          className="flex w-full items-center gap-3 rounded-full border border-white/10 bg-white/[0.035] px-4 py-2.5 text-left text-sm text-gray-400 transition-colors hover:border-vert/50 hover:text-gray-200 focus-visible:outline-2 focus-visible:outline-vert sm:w-96">
          <Search size={16} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{dict.searchHint}</span>
          <kbd className="hidden rounded border border-white/15 px-1.5 py-0.5 font-sans text-[11px] text-gray-400 sm:inline">Ctrl K</kbd>
        </button>
      </div>
    </section>
  );
}

const StatCard = ({ value, label }: { value: string | null, label: string }) => (
  <div className={ACCUEIL_STYLES.STAT_ITEM}>
    <span className={`${ACCUEIL_STYLES.STAT_NUMBER}`}>
      {value ?? <Skeleton className="h-10 w-24" />}
    </span>
    <span className={ACCUEIL_STYLES.STAT_LABEL}>
      {label}
    </span>
  </div>
);

export const ACCUEIL_STYLES = {
  MAIN: `text1 flex-1 flex flex-col min-h-screen overflow-x-hidden`,
  
  // Structure & Layouts
  HERO_SECTION: "flex flex-col relative text-center px-6 mt-18 z-10",
  HERO_BUTTON_GROUP: "flex flex-col sm:flex-row gap-4 justify-center items-stretch sm:items-center px-6 sm:px-0",
  
  // Reste du bloc
  HERO_H1: `text1 text-5xl md:text-8xl ${BASE_UI.typo.hero} mb-8`,
  HERO_P: `text3 text-lg md:text-xl max-w-xl mb-12 leading-relaxed mx-auto font-light`,
  TECH_H2: `text3 text-sm ${BASE_UI.typo.wide} text-center mb-8`,
  TECH_BADGE: `px-6 py-3 border border-white/5 ${BASE_UI.rounded.badge} bg-white/5 font-mono text-sm hover:border-vert/30 transition-colors`,

  STATS_SECTION: "mt-24 w-full max-w-6xl mx-auto px-6 pt-8 border-t border-white/5",
  STATS_GRID: "flex justify-center gap-12 md:gap-24 pt-12",
  STAT_ITEM: "flex flex-col items-center md:items-start space-y-2",
  STAT_NUMBER: "text-2xl md:text-4xl md:text-5xl font-black tracking-tighter text-white",
  STAT_LABEL: "text-[10px] md:text-xs uppercase tracking-[0.3em] text-gray-500 font-bold",

  TECH_GRID: "grid grid-cols-2 md:grid-cols-4 gap-4 max-w-4xl mx-auto justify-items-center my-12",
};
