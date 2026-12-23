"use client";
import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight, ArrowUpRight, CalendarDays, ChartNoAxesCombined, Clock3, Gem, History, Infinity as InfinityIcon,
  ListMusic, ListOrdered, Music2, Sparkles, TrendingUp,
} from "lucide-react";
import { FRONT_ROUTES } from "../../constants/routes";
import { useLanguage } from "../../context/languageContext";
import { useAsyncData } from "../../hooks/useAsyncData";
import type { WeeklyArtist, WeeklyStats } from "../../hooks/apiTypes";
import { formatDuration, formatDurationDelta } from "../../services/duration";
import { dateAtUtc, journalPath, utcPeriodQuery, type Memories, type PlaylistKind } from "../../services/explore";
import { itemDetailPath } from "../../services/url";
import { PILL_ACTION, STRETCHED_LINK } from "../../styles/general";
import SmartPlaylistDialog from "../SmartPlaylistDialog";

export type TodayStats = { streams: number; minutes: number } | null | undefined;

// Toutes les cartes de la grille partagent ce cadre ; les cartes cliquables y ajoutent CLICKABLE
const CARD = "relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.035] p-4 sm:p-5";
const CLICKABLE = "transition-colors hover:bg-white/[0.06]";
const TITLE = "flex items-center gap-2 text-sm font-semibold text-gray-200";
const ICON = { size: 17, className: "shrink-0 text-vert", "aria-hidden": true } as const;
const PLAYLISTS = [
  { kind: "discoveries", Icon: Sparkles },
  { kind: "timeless", Icon: InfinityIcon },
  { kind: "gems", Icon: Gem },
] as const;

/** Bloc de chargement d'une carte ; label : texte lu à la place de la valeur attendue */
const Pulse = ({ className, label }: { className: string; label?: string }) => label
  ? <span className={`inline-block animate-pulse rounded-md bg-white/10 align-middle ${className}`}><span className="sr-only">{label}</span></span>
  : <span aria-hidden="true" className={`block animate-pulse rounded-md bg-white/10 ${className}`} />;

/**
 * Accueil connecté en grille « bento » : une seule grille de cartes de tailles différentes,
 * les plus importantes en grand (temps d'écoute, artiste en hausse), les raccourcis en petit.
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
        <ListeningCard weekly={weekly} />
        <RisingCard weekly={weekly} />
        <TodayCard today={today} weekly={weekly} />
        <DiscoveriesCard weekly={weekly} />
        {(["anniversary", "forgotten"] as const).map((kind) => (
          <MemoryCard key={kind} kind={kind} memories={memories} loading={memoriesLoading}
            onPlaylist={() => setPlaylist(kind === "anniversary" ? "year_ago" : "rediscover")} />
        ))}
        {PLAYLISTS.map(({ kind, Icon }) => (
          <div key={kind} className={`${CARD} gap-3`}>
            <h3 className={TITLE}><Icon {...ICON} />{t.explore.playlists[kind].title}</h3>
            <p className="text-sm text-gray-400">{t.explore.playlists[kind].summary}</p>
            <button type="button" onClick={() => setPlaylist(kind)} className={`${PILL_ACTION} mt-auto`}>
              <ListMusic size={14} aria-hidden="true" />{t.explore.playlistButton}
            </button>
          </div>
        ))}
        <div className={`${CARD} gap-3 border-vert/25 bg-vert/[0.06]`}>
          <h3 className={TITLE}><Sparkles {...ICON} />{t.home.shareTitle}</h3>
          <p className="text-sm text-gray-400">{t.home.shareSub}</p>
          <Link href={FRONT_ROUTES.RESUME} className={`${PILL_ACTION} mt-auto`}>
            <Sparkles size={14} aria-hidden="true" />{t.home.btnShare}
          </Link>
        </div>
      </div>
      {playlist && <SmartPlaylistDialog kind={playlist} onClose={() => setPlaylist(null)} />}
    </section>
  );
}

/** Grande carte : temps d'écoute de la semaine, écart avec la semaine d'avant et minutes jour par jour */
function ListeningCard({ weekly }: { weekly: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const dict = t.home.weekly;
  const locale = t.common.locale;
  const span = "sm:col-span-2 lg:row-span-2";
  if (weekly === undefined) return <div className={`${CARD} ${span} min-h-72 gap-4`} aria-busy="true"><Pulse className="h-5 w-32" /><Pulse className="h-10 w-40" /><Pulse className="mt-auto h-32 w-full" /></div>;
  if (weekly === null) return <p role="status" className={`${CARD} ${span} text-sm text-gray-400`}>{dict.unavailable}</p>;

  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const longDay = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const days = weekly.daily ?? [];
  const max = Math.max(1, ...days.map((day) => day.minutes));
  const rankings = new URLSearchParams({ date_min: weekly.start_date, date_max: weekly.end_date, sort: "total_minutes", direction: "desc" });
  const comparison = new URLSearchParams({ start_b: weekly.start_date, end_b: weekly.end_date });

  return (
    <div className={`${CARD} ${CLICKABLE} ${span} gap-4`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className={TITLE}><Clock3 {...ICON} />{dict.title}</h3>
        <p className="text-xs text-gray-400">
          <time dateTime={weekly.start_date}>{date.format(dateAtUtc(weekly.start_date))}</time>
          {" – "}
          <time dateTime={weekly.end_date}>{date.format(dateAtUtc(weekly.end_date))}</time>
        </p>
      </div>
      <div>
        <div className="flex flex-wrap items-baseline gap-2">
          <p className="text-4xl font-bold tabular-nums sm:text-5xl">{formatDuration(weekly.minutes, locale)}</p>
          <span className="rounded-full bg-white/10 px-2 py-1 text-xs font-semibold tabular-nums text-gray-200">
            {formatDurationDelta(weekly.minutes - weekly.previous_minutes, locale)}
          </span>
        </div>
        <p className="mt-1 text-sm text-gray-400">{formatDuration(weekly.previous_minutes, locale)} · {dict.previousWeek}</p>
      </div>

      {days.length > 0 && (
        <ol aria-label={dict.listeningTime} className="mt-auto grid h-36 grid-cols-7 items-end gap-2">
          {days.map((day, index) => {
            const last = index === days.length - 1;
            const height = day.minutes > 0 ? Math.max(4, (day.minutes / max) * 100) : 0;
            return (
              <li key={day.date} className="flex h-full flex-col items-center justify-end gap-1.5"
                title={`${longDay.format(dateAtUtc(day.date))} : ${formatDuration(day.minutes, locale)}`}>
                <span className="sr-only">{longDay.format(dateAtUtc(day.date))} : {formatDuration(day.minutes, locale)}</span>
                <span aria-hidden="true" className="flex w-full flex-1 items-end rounded-md bg-white/[0.04]">
                  <span className={`block w-full rounded-md ${last ? "bg-vert" : "bg-vert/45"}`} style={{ height: `${height}%` }} />
                </span>
                <span aria-hidden="true" className={`text-[11px] capitalize ${last ? "font-semibold text-gray-200" : "text-gray-400"}`}>
                  {weekday.format(dateAtUtc(day.date)).replace(".", "")}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      <div className={`flex flex-wrap items-center gap-2 ${days.length > 0 ? "" : "mt-auto"}`}>
        <Link href={`${FRONT_ROUTES.MY_TRACKS}?${rankings}`} className={`${PILL_ACTION} ${STRETCHED_LINK}`}>
          <ListOrdered size={14} aria-hidden="true" />{dict.viewTracks}
        </Link>
        <Link href={`${FRONT_ROUTES.MY_COMPARE}?${comparison}`} className={`${PILL_ACTION} relative z-10`}>
          <ChartNoAxesCombined size={14} aria-hidden="true" />{dict.compareWeeks}
        </Link>
      </div>
    </div>
  );
}

/** Image d'artiste ou, à défaut, son initiale */
const ArtistImage = ({ artist, className }: { artist: WeeklyArtist; className: string }) => artist.image
  // eslint-disable-next-line @next/next/no-img-element -- images Spotify externes, comme sur le reste du site
  ? <img src={artist.image} alt="" className={`shrink-0 object-cover ${className}`} />
  : <span aria-hidden="true" className={`grid shrink-0 place-items-center bg-white/10 font-bold text-gray-300 ${className}`}>{artist.name.charAt(0).toUpperCase()}</span>;

/** Artiste en hausse, sur fond de sa photo floutée (même style que les bannières favoris du profil) */
function RisingCard({ weekly }: { weekly: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const dict = t.home.weekly;
  const span = "sm:col-span-2";
  if (weekly === undefined) return <div className={`${CARD} ${span} min-h-36 gap-3`} aria-busy="true"><Pulse className="h-5 w-32" /><Pulse className="h-16 w-60" /></div>;
  const artist = weekly?.rising_artist;
  if (!artist) return (
    <div className={`${CARD} ${span} gap-3`}>
      <h3 className={TITLE}><TrendingUp {...ICON} />{dict.risingArtist}</h3>
      <p className="text-sm text-gray-400">{dict.noRisingArtist}</p>
    </div>
  );

  const extra = new Intl.NumberFormat(t.common.locale).format(artist.extra_streams);
  return (
    <div className={`${CARD} ${span} group isolate min-h-36 justify-center gap-3`}>
      {artist.image && (
        <div aria-hidden="true" className="absolute inset-0 -z-10 scale-125 bg-cover bg-center opacity-60 blur-2xl transition-transform duration-700 group-hover:scale-150"
          style={{ backgroundImage: `url(${JSON.stringify(artist.image)})` }} />
      )}
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-black/75 via-black/50 to-black/20" />
      <h3 className={TITLE}><TrendingUp {...ICON} />{dict.risingArtist}</h3>
      <div className="flex items-center gap-4">
        <ArtistImage artist={artist} className="size-16 rounded-xl text-2xl ring-1 ring-white/10 sm:size-20" />
        <div className="min-w-0">
          <Link href={itemDetailPath("artist", artist.id)}
            className={`${STRETCHED_LINK} inline-flex items-center gap-2 rounded-sm text-2xl font-bold outline-none hover:text-vert focus-visible:ring-2 focus-visible:ring-vert`}>
            <span className="min-w-0 wrap-anywhere">{artist.name}</span><ArrowRight size={18} className="shrink-0" aria-hidden="true" />
          </Link>
          <p className="mt-1 text-sm text-gray-300">
            <span className="font-semibold text-vert">{dict.extraStreams(artist.extra_streams, extra)}</span> {dict.comparedWithPreviousWeek}
          </p>
        </div>
      </div>
    </div>
  );
}

/** Activité du jour, comparée à la moyenne des sept derniers jours */
function TodayCard({ today, weekly }: { today: TodayStats; weekly: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const dict = t.home;
  const locale = t.common.locale;
  const value = (text: string) => <span className="text-3xl font-bold tabular-nums text-white">{text}</span>;

  return (
    <div role="group" aria-labelledby="today-title" aria-busy={today === undefined} className={`${CARD} gap-3`}>
      <h3 id="today-title" className={TITLE}><CalendarDays {...ICON} />{dict.today}</h3>
      <p className="flex items-baseline gap-1.5">
        {today === undefined ? <Pulse className="h-8 w-12" label={dict.loading} /> : value(today ? today.streams.toLocaleString(locale) : "–")}
        <span className="text-sm text-gray-400">{today?.streams === 1 ? dict.todayStream : dict.todayStreams}</span>
      </p>
      <p className="flex items-baseline gap-1.5">
        {today === undefined ? <Pulse className="h-8 w-20" label={dict.loading} /> : value(today ? formatDuration(today.minutes, locale) : "–")}
        <span className="text-sm text-gray-400">{dict.todayTime}</span>
      </p>
      {weekly && <p className="mt-auto text-xs text-gray-400">{dict.todayAverage} {formatDuration(weekly.minutes / 7, locale)} {dict.perDay}</p>}
    </div>
  );
}

/** Artistes écoutés pour la première fois cette semaine */
function DiscoveriesCard({ weekly }: { weekly: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const dict = t.home.weekly;
  return (
    <div className={`${CARD} gap-3`} aria-busy={weekly === undefined}>
      <h3 className={TITLE}><Sparkles {...ICON} />{dict.discoveries}</h3>
      {weekly === undefined ? <><Pulse className="h-8 w-full" /><Pulse className="h-8 w-full" /></>
        : !weekly?.discoveries.length ? <p className="text-sm text-gray-400">{dict.noDiscoveries}</p>
        : (
          <ul className="flex flex-col gap-1">
            {weekly.discoveries.map((artist) => (
              <li key={artist.id}>
                <Link href={itemDetailPath("artist", artist.id)}
                  className="flex items-center gap-3 rounded-lg p-1 text-sm font-semibold outline-none hover:bg-white/[0.06] hover:text-vert focus-visible:ring-2 focus-visible:ring-vert">
                  <ArtistImage artist={artist} className="size-8 rounded-full text-xs" />
                  <span className="min-w-0 truncate">{artist.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}

/** « Il y a un an » ou « À redécouvrir » : trois titres et la playlist correspondante */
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

  return (
    <div className={`${CARD} gap-2 sm:col-span-2`} aria-busy={loading && !memories}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={TITLE}>
          {anniversary ? <History {...ICON} /> : <Music2 {...ICON} />}
          {anniversary ? dict.yearAgo : dict.forgotten}
        </h3>
        <button type="button" onClick={onPlaylist} className={PILL_ACTION}>
          <ListMusic size={14} aria-hidden="true" />{dict.playlistButton}
        </button>
      </div>
      {anniversary && memories && (
        <Link href={journalPath(memories.start, memories.end)} className="w-fit text-xs text-gray-400 hover:text-vert">
          {date.format(dateAtUtc(memories.start))} – {date.format(dateAtUtc(memories.end))}
        </Link>
      )}
      {!memories ? (loading ? <><Pulse className="h-6 w-full" /><Pulse className="h-6 w-full" /><Pulse className="h-6 w-full" /></> : null)
        : tracks.length === 0 ? <p className="text-sm text-gray-400">{anniversary ? dict.noAnniversary : dict.noForgotten}</p>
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
    </div>
  );
}
