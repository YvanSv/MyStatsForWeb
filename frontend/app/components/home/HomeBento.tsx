"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowRight, ArrowUpRight, CalendarDays, ChartNoAxesCombined, Clock3, Gem, History, Infinity as InfinityIcon,
  ListMusic, ListOrdered, Music2, Sparkles, TrendingUp, UserPlus,
} from "lucide-react";
import { FRONT_ROUTES } from "../../constants/routes";
import { useLanguage } from "../../context/languageContext";
import { useAsyncData } from "../../hooks/useAsyncData";
import type { WeeklyStats } from "../../hooks/apiTypes";
import { formatDuration } from "../../services/duration";
import { dateAtUtc, journalPath, utcPeriodQuery, type Memories, type PlaylistKind } from "../../services/explore";
import { itemDetailPath } from "../../services/url";
import { PILL_ACTION, STRETCHED_LINK } from "../../styles/general";
import SmartPlaylistDialog from "../SmartPlaylistDialog";
import ArtistImage from "./ArtistImage";
import DailyChart from "./DailyChart";

export type TodayStats = { streams: number; minutes: number } | null | undefined;

// Toutes les cartes de la grille partagent ce cadre ; les cartes cliquables y ajoutent CLICKABLE
const CARD = "relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.035] p-4 sm:p-5";
const CLICKABLE = "transition-colors hover:bg-white/[0.06]";
// Petite étiquette en capitales au-dessus de chaque carte, puis une phrase forte avec le chiffre clé en vert
const LABEL = "flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-gray-400";
const SENTENCE = "text-xl font-bold leading-tight tracking-tight sm:text-2xl";
const DETAIL = "text-sm text-gray-400";
const ICON = { size: 15, className: "shrink-0 text-vert", "aria-hidden": true } as const;
const PLAYLISTS = [
  { kind: "discoveries", Icon: Sparkles },
  { kind: "timeless", Icon: InfinityIcon },
  { kind: "gems", Icon: Gem },
] as const;

/** Chiffre ou nom mis en avant dans une phrase */
const Hi = ({ children }: { children: ReactNode }) => <span className="text-vert tabular-nums">{children}</span>;

/** Bloc de chargement d'une carte ; label : texte lu à la place de la valeur attendue */
const Pulse = ({ className, label }: { className: string; label?: string }) => label
  ? <span className={`inline-block animate-pulse rounded-md bg-white/10 align-middle ${className}`}><span className="sr-only">{label}</span></span>
  : <span aria-hidden="true" className={`block animate-pulse rounded-md bg-white/10 ${className}`} />;

/**
 * Accueil connecté : une grille de cartes de tailles différentes, les plus importantes en grand
 * (semaine, artiste en hausse), les raccourcis en petit. Chaque carte : étiquette, phrase, détail.
 */
export default function HomeBento({ today, weekly, loadMemories }: {
  today: TodayStats;
  weekly: WeeklyStats | null | undefined;
  loadMemories: () => Promise<Memories>;
}) {
  const { t } = useLanguage();
  const [playlist, setPlaylist] = useState<PlaylistKind | null>(null);
  const { data: memories, loading: memoriesLoading } = useAsyncData(loadMemories, [loadMemories]);

  return (
    <section aria-labelledby="bento-title" className="mx-auto w-full max-w-6xl px-4 pt-6 pb-4 sm:px-6">
      <h2 id="bento-title" className="sr-only">{t.home.weekly.title}</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <WeekCard weekly={weekly} />
        <RisingCard weekly={weekly} />
        <TodayCard today={today} weekly={weekly} />
        <DiscoveriesCard weekly={weekly} />
        {(["anniversary", "forgotten"] as const).map((kind) => (
          <MemoryCard key={kind} kind={kind} memories={memories} loading={memoriesLoading}
            onPlaylist={() => setPlaylist(kind === "anniversary" ? "year_ago" : "rediscover")} />
        ))}
        {PLAYLISTS.map(({ kind, Icon }) => (
          <div key={kind} className={`${CARD} gap-3`}>
            <h3 className="flex items-center gap-2 font-semibold"><Icon {...ICON} />{t.explore.playlists[kind].title}</h3>
            <p className={DETAIL}>{t.explore.playlists[kind].summary}</p>
            <button type="button" onClick={() => setPlaylist(kind)} className={`${PILL_ACTION} mt-auto`}>
              <ListMusic size={14} aria-hidden="true" />{t.explore.playlistButton}
            </button>
          </div>
        ))}
        <div className={`${CARD} gap-3 border-vert/25 bg-vert/[0.06]`}>
          <h3 className="flex items-center gap-2 font-semibold"><Sparkles {...ICON} />{t.home.shareTitle}</h3>
          <p className={DETAIL}>{t.home.shareSub}</p>
          <Link href={FRONT_ROUTES.RESUME} className={`${PILL_ACTION} mt-auto`}>
            <Sparkles size={14} aria-hidden="true" />{t.home.btnShare}
          </Link>
        </div>
      </div>
      {playlist && <SmartPlaylistDialog kind={playlist} onClose={() => setPlaylist(null)} />}
    </section>
  );
}

/** Grande carte : « Vous avez écouté 26 h 50 de musique », l'écart avec la semaine d'avant et les 7 jours */
function WeekCard({ weekly }: { weekly: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const dict = t.home.weekly;
  const feed = t.home.feed;
  const locale = t.common.locale;
  const span = "sm:col-span-2 lg:row-span-2";
  if (weekly === undefined) return <div className={`${CARD} ${span} min-h-72 gap-4`} aria-busy="true"><Pulse className="h-4 w-40" /><Pulse className="h-8 w-3/4" /><Pulse className="mt-auto h-32 w-full" /></div>;
  if (weekly === null) return <p role="status" className={`${CARD} ${span} ${DETAIL}`}>{dict.unavailable}</p>;

  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const delta = Math.round(weekly.minutes - weekly.previous_minutes);
  const rankings = new URLSearchParams({ date_min: weekly.start_date, date_max: weekly.end_date, sort: "total_minutes", direction: "desc" });
  const comparison = new URLSearchParams({ start_b: weekly.start_date, end_b: weekly.end_date });

  return (
    <article aria-labelledby="week-label" className={`${CARD} ${CLICKABLE} ${span} gap-4`}>
      <p id="week-label" className={LABEL}>
        <Clock3 {...ICON} />{feed.weekLabel} · {date.format(dateAtUtc(weekly.start_date))} – {date.format(dateAtUtc(weekly.end_date))}
      </p>
      <div>
        <p className="text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
          {feed.weekBefore} <Hi>{formatDuration(weekly.minutes, locale)}</Hi> {feed.weekAfter}
        </p>
        <p className={`mt-2 ${DETAIL}`}>
          {delta === 0 ? feed.same : <><span className="font-semibold text-gray-200">{formatDuration(delta, locale)}</span> {delta > 0 ? feed.more : feed.less}.</>}
        </p>
      </div>
      {weekly.daily && weekly.daily.length > 0 && <DailyChart days={weekly.daily} className="mt-auto h-36" />}
      <div className={`flex flex-wrap items-center gap-2 ${weekly.daily?.length ? "" : "mt-auto"}`}>
        <Link href={`${FRONT_ROUTES.MY_TRACKS}?${rankings}`} className={`${PILL_ACTION} ${STRETCHED_LINK}`}>
          <ListOrdered size={14} aria-hidden="true" />{dict.viewTracks}
        </Link>
        <Link href={`${FRONT_ROUTES.MY_COMPARE}?${comparison}`} className={`${PILL_ACTION} relative z-10`}>
          <ChartNoAxesCombined size={14} aria-hidden="true" />{dict.compareWeeks}
        </Link>
      </div>
    </article>
  );
}

/** « Vous écoutez beaucoup plus … », sur fond de la photo floutée de l'artiste */
function RisingCard({ weekly }: { weekly: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const dict = t.home.weekly;
  const span = "sm:col-span-2";
  if (weekly === undefined) return <div className={`${CARD} ${span} min-h-40 gap-3`} aria-busy="true"><Pulse className="h-4 w-32" /><Pulse className="h-20 w-64" /></div>;
  const artist = weekly?.rising_artist;
  const label = <p id="rising-label" className={LABEL}><TrendingUp {...ICON} />{dict.risingArtist}</p>;
  if (!artist) return (
    <article aria-labelledby="rising-label" className={`${CARD} ${span} gap-3`}>
      {label}
      <p className={DETAIL}>{dict.noRisingArtist}</p>
    </article>
  );

  const extra = new Intl.NumberFormat(t.common.locale).format(artist.extra_streams);
  return (
    <article aria-labelledby="rising-label" className={`${CARD} ${span} group isolate min-h-40 justify-center gap-3`}>
      {artist.image && (
        <div aria-hidden="true" className="absolute inset-0 -z-10 scale-125 bg-cover bg-center opacity-60 blur-2xl transition-transform duration-700 group-hover:scale-150"
          style={{ backgroundImage: `url(${JSON.stringify(artist.image)})` }} />
      )}
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-black/80 via-black/55 to-black/25" />
      {label}
      <div className="flex items-center gap-4">
        <ArtistImage artist={artist} className="size-16 rounded-xl text-2xl shadow-2xl ring-1 ring-white/10 sm:size-20" />
        <div className="min-w-0">
          <Link href={itemDetailPath("artist", artist.id)}
            className={`${STRETCHED_LINK} ${SENTENCE} block rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-vert`}>
            {t.home.feed.risingBefore} <span className="wrap-anywhere text-vert group-hover:underline">{artist.name}</span>
          </Link>
          <p className="mt-1 flex items-center gap-2 text-sm text-gray-300">
            {dict.extraStreams(artist.extra_streams, extra)} {dict.comparedWithPreviousWeek}
            <ArrowRight size={15} className="shrink-0 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </p>
        </div>
      </div>
    </article>
  );
}

/** Activité du jour, comparée à la moyenne des sept derniers jours */
function TodayCard({ today, weekly }: { today: TodayStats; weekly: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const dict = t.home;
  const locale = t.common.locale;
  const average = weekly ? weekly.minutes / 7 : null;
  const value = (text: string) => <span className="text-3xl font-bold tabular-nums text-vert">{text}</span>;

  return (
    <article aria-labelledby="today-label" aria-busy={today === undefined} className={`${CARD} gap-2`}>
      <p id="today-label" className={LABEL}><CalendarDays {...ICON} />{dict.today}</p>
      <p className="mt-1 flex items-baseline gap-1.5">
        {today === undefined ? <Pulse className="h-8 w-12" label={dict.loading} /> : value(today ? today.streams.toLocaleString(locale) : "–")}{" "}
        <span className={DETAIL}>{today?.streams === 1 ? dict.todayStream : dict.todayStreams}</span>
      </p>
      <p className="flex items-baseline gap-1.5">
        {today === undefined ? <Pulse className="h-8 w-20" label={dict.loading} /> : value(today ? formatDuration(today.minutes, locale) : "–")}{" "}
        <span className={DETAIL}>{dict.todayTime}</span>
      </p>
      {today && average !== null && (
        <p className="mt-auto pt-1 text-xs text-gray-400">
          {today.minutes >= average ? dict.feed.aboveAverage : dict.feed.belowAverage} {formatDuration(average, locale)} {dict.perDay}.
        </p>
      )}
    </article>
  );
}

/** « 2 nouveaux artistes », chacun en pastille avec sa photo */
function DiscoveriesCard({ weekly }: { weekly: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const dict = t.home.weekly;
  const discoveries = weekly?.discoveries ?? [];
  return (
    <article aria-labelledby="discoveries-label" aria-busy={weekly === undefined} className={`${CARD} gap-3`}>
      <p id="discoveries-label" className={LABEL}><UserPlus {...ICON} />{dict.discoveries}</p>
      {weekly === undefined ? <><Pulse className="h-6 w-3/4" /><Pulse className="h-9 w-full" /></>
        : discoveries.length === 0 ? <p className={DETAIL}>{dict.noDiscoveries}</p>
        : (
          <>
            <p className={SENTENCE}><Hi>{t.home.feed.discoveries(discoveries.length, new Intl.NumberFormat(t.common.locale).format(discoveries.length))}</Hi></p>
            <ul className="flex flex-wrap gap-2">
              {discoveries.map((artist) => (
                <li key={artist.id} className="min-w-0 max-w-full">
                  <Link href={itemDetailPath("artist", artist.id)}
                    className="flex min-w-0 items-center gap-2 rounded-full border border-white/10 bg-white/[0.035] py-1 pr-3 pl-1 text-sm font-semibold outline-none transition-colors hover:border-vert/50 hover:text-vert focus-visible:ring-2 focus-visible:ring-vert">
                    <ArtistImage artist={artist} className="size-7 rounded-full text-xs" />
                    <span className="min-w-0 truncate">{artist.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
    </article>
  );
}

/** « Il y a un an, vous écoutiez… » ou « Ces titres vous manquent peut-être » : trois titres et leur playlist */
function MemoryCard({ kind, memories, loading, onPlaylist }: {
  kind: "anniversary" | "forgotten";
  memories: Memories | null;
  loading: boolean;
  onPlaylist: () => void;
}) {
  const { t } = useLanguage();
  const dict = t.explore;
  const anniversary = kind === "anniversary";
  const date = new Intl.DateTimeFormat(t.common.locale, { dateStyle: "medium", timeZone: "UTC" });
  const number = new Intl.NumberFormat(t.common.locale);
  const tracks = memories?.[kind].slice(0, 3) ?? [];
  const id = `memory-${kind}`;

  return (
    <article aria-labelledby={id} aria-busy={loading && !memories} className={`${CARD} gap-2 sm:col-span-2`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id={id} className={LABEL}>
          {anniversary ? <History {...ICON} /> : <Music2 {...ICON} />}
          {anniversary ? dict.yearAgo : dict.forgotten}
        </p>
        <button type="button" onClick={onPlaylist} className={PILL_ACTION}>
          <ListMusic size={14} aria-hidden="true" />{dict.playlistButton}
        </button>
      </div>
      <p className={SENTENCE}>{anniversary ? t.home.feed.yearAgo : t.home.feed.forgotten}</p>
      {anniversary && memories && (
        <Link href={journalPath(memories.start, memories.end)} className="w-fit text-xs text-gray-400 hover:text-vert">
          {date.format(dateAtUtc(memories.start))} – {date.format(dateAtUtc(memories.end))}
        </Link>
      )}
      {!memories ? (loading ? <><Pulse className="h-6 w-full" /><Pulse className="h-6 w-full" /><Pulse className="h-6 w-full" /></> : null)
        : tracks.length === 0 ? <p className={DETAIL}>{anniversary ? dict.noAnniversary : dict.noForgotten}</p>
        : (
          <ul className="divide-y divide-white/10">
            {tracks.map((track) => (
              <li key={track.id}>
                <Link href={itemDetailPath("track", track.id, anniversary ? utcPeriodQuery(memories.start, memories.end) : "")}
                  className="flex items-center justify-between gap-2 rounded-md py-2 text-sm hover:text-vert focus-visible:outline-2 focus-visible:outline-vert">
                  <span className="min-w-0 truncate font-medium">{track.name || t.rankingcell.unknown}</span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-gray-400">
                    {anniversary ? `${number.format(track.plays)} ${dict.plays.toLowerCase()}` : date.format(dateAtUtc(track.last_date))}
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
    </article>
  );
}
