"use client";
import { TOAST_ERROR_OPTIONS, TOAST_SUCCESS_OPTIONS } from "@/app/constants/ui";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/app/context/authContext";
import { useProfile } from "@/app/hooks/useProfile";
import { BarChart3 } from "lucide-react";
import { PrimaryButton, SecondaryButton } from "@/app/components/Atomic/Buttons";
import { ErrorState } from "@/app/components/Atomic/Error/Error";
import { UserProfile, UserProfileTops } from "@/app/data/DataInfos";
import { AvatarContainer } from "@/app/components/Atomic/Profile/Profile";
import toast from "react-hot-toast";
import { GENERAL_STYLES } from "@/app/styles/general";
import { FRONT_ROUTES } from "@/app/constants/routes";
import { ApiError } from "../../services/api";
import { errorMessage } from "../../services/errors";
import { ProfileSkeleton } from "./Skeleton";
import { HorizontalTopSection, StatCard, TopStatCard } from "./components";
import Image from 'next/image';
import { profileRankingPath } from "@/app/services/url";
import { track } from "@/app/services/analytics";
import type { ItemType } from "@/app/hooks/apiTypes";
import { useLanguage } from "@/app/context/languageContext";
import { DEFAULT_BANNER_IMAGE, isDefaultBanner } from "@/app/constants/images";

const PROFILE_STYLES = {
  MAIN_WRAPPER: "min-h-screen pb-20 bg-bg1",
  
  // BANNER
  BANNER_WRAPPER: "relative h-[300px] w-full overflow-hidden",
  BANNER_IMG: "w-full h-full object-cover opacity-50 grayscale-[20%]",
  GRADIENT_OVERLAY: "absolute inset-0 bg-gradient-to-t from-bg1 via-bg1/20 to-transparent",

  // CONTAINER & HEADER
  CONTAINER: "max-w-7xl mx-auto px-6 -mt-24 relative z-10",

  // ACTIONS
  ACTION_GROUP: "flex gap-3 mb-4",

  // GRIDS & CARDS
  STATS_WRAPPER: "flex flex-col gap-8 w-full mb-6",
  STATS_ROW: "flex flex-wrap items-start justify-between gap-x-12 gap-y-6",
  FAVORITES_GRID: "grid grid-cols-1 md:grid-cols-2 gap-4",
  RECENT_CONTAINER: "bg-bg2/30 backdrop-blur-xl border border-white/5 rounded-[40px] p-8",
  SECTION_TITLE: `text2 text-2xl mb-8 font-semibold`,

  // TRACK ITEMS
  TRACK_ITEM: "flex items-center gap-4 p-2 rounded-2xl hover:bg-white/[0.03] transition-all group",
  TRACK_IMG: "w-12 h-12 rounded-lg object-cover shadow-lg",
  TRACK_NAME: `text1 ${GENERAL_STYLES.TRANSITION_TEXT_VERT} font-medium`,
  TRACK_ARTIST: `text3 text-sm`,
  TRACK_DATE: `text3 text-xs font-mono`
};

// Date de lecture lisible, « — » si absente ou invalide
const formatPlayedAt = (value: unknown, locale: string) => {
  if (!value) return "—";
  const date = new Date(value as string);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString(locale);
};

export default function ProfilePage({ id }: { id: string }) {
  const router = useRouter();
  const { t } = useLanguage();
  const dict = t.profilePage;
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [topData, setTopData] = useState<UserProfileTops | null>(null);
  // Chargement et échec des tops, indépendants du profil
  const [topsLoading, setTopsLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const { getProfile, getTopDataProfile } = useProfile();
  const { user: currentUser } = useAuth();

  const isOwner = useMemo(() => {
    if (!currentUser || !id) return false;
    const profileIdOrSlug = id.toString().toLowerCase();
    const currentUserId = currentUser.id?.toString().toLowerCase();
    const currentUserSlug = currentUser.slug?.toLowerCase();
    return currentUserId === profileIdOrSlug || currentUserSlug === profileIdOrSlug;
  }, [currentUser, id]);

  // Liens vers les pages de détail (/my/..., connexion requise) : pour le propriétaire,
  // et pour les visiteurs connectés quand la permission de la section est accordée
  const canOpenDetails = (perm: "stats" | "favorites") => isOwner || (!!currentUser && !!profile?.perms?.[perm]);

  useEffect(() => {
    if (!id || id === 'undefined') return;
    
    // Si l'id change pendant un chargement, la réponse de l'ancien profil est ignorée
    let cancelled = false;

    // Le top de l'ancien profil ne doit pas rester affiché
    setTopData(null);
    setTopsLoading(true);

    const loadData = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await getProfile(id);
        if (cancelled) return;
        setProfile(data);
        loadTops(id);
      }
      catch (err: unknown) {
        if (!cancelled) setError(err instanceof ApiError ? err : new ApiError((err as { status?: number })?.status ?? 500, dict.unknownError));
      }
      finally {if (!cancelled) setLoading(false)}
    };

    const loadTops = async (profileId: string) => {
      try {
        const tops = await getTopDataProfile(profileId);
        if (!cancelled) setTopData(tops);
      }
      catch (err) {
        console.error("Erreur lors du chargement des tops", err);
        if (!cancelled) toast.error(errorMessage(err, t), TOAST_ERROR_OPTIONS);
      }
      finally {if (!cancelled) setTopsLoading(false)}
    };

    loadData();
    return () => { cancelled = true };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // « Voir plus » : le classement complet, trié par note comme les 50 meilleurs
  const rankingHref = (type: ItemType) => `${profileRankingPath(id, type)}?sort=rating&direction=desc`;

  const totalDays = profile ? Math.floor((profile.total_minutes ?? 0) / 1440) : 0;

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      track("profile_share");
      toast.success(dict.copySuccess, TOAST_SUCCESS_OPTIONS);
    } catch (err) {toast.error(dict.copyError)}
  };

  if (error) {
    return error.status === 404
      ? <ErrorState title={dict.notFound} status={error.status}/>
      : <ErrorState status={error.status} message={errorMessage(error, t)}/>;
  }
  if (loading || !profile) return <ProfileSkeleton/>;
  // Profil non public : seul le propriétaire le voit
  if (!profile.perms?.profile && !isOwner) return <ErrorState status={403}/>;
  return (
    <div className={PROFILE_STYLES.MAIN_WRAPPER}>
      {/* --- BANNIÈRE --- */}
      <div className={PROFILE_STYLES.BANNER_WRAPPER}>
        {isDefaultBanner(profile.banner)
          ? <Image src={DEFAULT_BANNER_IMAGE} alt={t.a11y.banner} className={PROFILE_STYLES.BANNER_IMG} width={1100} height={390}/>
          : <img src={profile.banner!} className={PROFILE_STYLES.BANNER_IMG} alt={t.a11y.banner}/>
        }
        <div className={PROFILE_STYLES.GRADIENT_OVERLAY}/>
      </div>

      <div className={PROFILE_STYLES.CONTAINER}>
        {/* HEADER PROFIL */}
        <AvatarContainer url={profile.avatar} username={profile.display_name} special={!!profile.is_special} additional="mb-12">
          {/* --- ACTIONS --- */}
          <div className={PROFILE_STYLES.ACTION_GROUP}>
            {isOwner && (
              <PrimaryButton onClick={() => router.push(`${FRONT_ROUTES.PROFILE_EDIT}`)} additional="px-8 py-3 gap-2">
                <EditIcon size={18}/>
                {dict.editBtn}
              </PrimaryButton>
            )}
            <SecondaryButton additional="p-3" onClick={handleShare} ariaLabel={dict.shareBtn}>
              <ShareIcon size={20} />
            </SecondaryButton>
          </div>
        </AvatarContainer>

        <div className="mb-12 px-6">
          <p className="text3 text-lg leading-relaxed opacity-80 italic">
            {profile.bio}
          </p>
        </div>

        {/* STATS */}
        {profile.perms.stats && (
          <div className={PROFILE_STYLES.STATS_WRAPPER}>
            <div className={PROFILE_STYLES.STATS_ROW}>
              <StatCard title={dict.statTime} sub={dict.statTimeSub} color="text2"
                value={<>{(profile.total_minutes ?? 0).toLocaleString(t.common.locale)} <span className="text-sm opacity-50">{dict.unitMin}</span><span className="ml-2 text-base font-semibold opacity-50">({dict.unitDays(totalDays)})</span></>}
              />
              <StatCard title={dict.statStreams} value={(profile.total_streams ?? 0).toLocaleString(t.common.locale)} sub={dict.statStreamsSub} color="text-blue-400"/>
              <StatCard title={dict.statPeak} value={profile.peak_hour ?? "—"} sub={dict.statPeakSub} color="text-purple-400"/>
            </div>
            <div className={PROFILE_STYLES.FAVORITES_GRID}>
              <TopStatCard title={dict.statTopTrack} color="text-orange-400" loading={topsLoading} item={topData?.top_track ?? null} showDetailLinks={canOpenDetails("stats")}/>
              <TopStatCard title={dict.statTopArtist} color="text-yellow-300" loading={topsLoading} item={topData?.top_artist ?? null} showDetailLinks={canOpenDetails("stats")}/>
            </div>
          </div>
        )}

        {profile.perms.dashboard && (
          <div className="flex justify-end mb-8">
            <button
              type="button"
              onClick={() => router.push(`${FRONT_ROUTES.DASHBOARD}/${id}`)}
              className={`text3 ${GENERAL_STYLES.TRANSITION_TEXT_VERT} ${GENERAL_STYLES.TRANSITION_ZOOM} flex gap-2 px-2 text-sm font-medium cursor-pointer`}
            ><BarChart3 size={18}/> {dict.detailedStats}</button>
          </div>
        )}

        {/* SECTIONS TOP 50 HORIZONTALES */}
        {(profile.perms.favorites && (profile.top_50_tracks.length > 0 || profile.top_50_albums.length > 0 || profile.top_50_artists.length > 0)) && (
          <div className="mt-8 space-y-20">
            {profile.top_50_tracks.length > 0 && <HorizontalTopSection title={dict.topTracks} items={profile.top_50_tracks} type="track" showDetailLinks={canOpenDetails("favorites")} moreHref={rankingHref("track")}/>}
            {profile.top_50_albums.length > 0 && <HorizontalTopSection title={dict.topAlbums} items={profile.top_50_albums} type="album" showDetailLinks={canOpenDetails("favorites")} moreHref={rankingHref("album")}/>}
            {profile.top_50_artists.length > 0 && <HorizontalTopSection title={dict.topArtists} items={profile.top_50_artists} type="artist" showDetailLinks={canOpenDetails("favorites")} moreHref={rankingHref("artist")}/>}
          </div>
        )}
        
        {/* ÉCOUTES RÉCENTES */}
        {profile.perms.history && (
          <div className={PROFILE_STYLES.RECENT_CONTAINER}>
            <h2 className={PROFILE_STYLES.SECTION_TITLE}>{dict.recentHistory}</h2>
            <div className="md:max-h-[500px] md:overflow-y-auto md:pr-2 md:custom-scrollbar">
              <div className="space-y-2">
                {profile.recent_tracks.length === 0 ? (
                  <div className={PROFILE_STYLES.TRACK_ITEM}>
                    <p className={PROFILE_STYLES.TRACK_NAME}>{dict.noHistory}</p>
                  </div>
                ) : (
                  profile.recent_tracks.map((track) => (
                    <div key={track.id} className={PROFILE_STYLES.TRACK_ITEM}>
                      {track.image_url
                        ? <img src={track.image_url} className={PROFILE_STYLES.TRACK_IMG} alt={track.title} />
                        : <div data-testid="track-image-fallback" className={`${PROFILE_STYLES.TRACK_IMG} bg-white/5 shrink-0`}/>}
                      <div className="flex-1">
                        <p className={PROFILE_STYLES.TRACK_NAME}>{track.title}</p>
                        <p className={PROFILE_STYLES.TRACK_ARTIST}>{track.artist}</p>
                      </div>
                      <div className={PROFILE_STYLES.TRACK_DATE}>
                        {formatPlayedAt(track.played_at, t.common.locale)}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* --- SOUS-COMPOSANTS --- */

const EditIcon = ({ size = 24 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
const ShareIcon = ({ size = 24 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>