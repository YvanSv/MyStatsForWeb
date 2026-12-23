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
import { PILL_ACTION } from "../../styles/general";
import SmartPlaylistDialog from "../SmartPlaylistDialog";
import ArtistImage from "./ArtistImage";
import DailyChart from "./DailyChart";
import type { TodayStats } from "./HomeBento";

const SENTENCE = "text-2xl font-bold leading-tight tracking-tight sm:text-4xl";
const DETAIL = "mt-2 text-base text-gray-400 sm:text-lg";
const ACTIONS = "mt-5 flex flex-wrap items-center gap-2";
const ICON = { size: 15, className: "shrink-0 text-vert", "aria-hidden": true } as const;
const PLAYLISTS = [
  { kind: "discoveries", Icon: Sparkles },
  { kind: "timeless", Icon: InfinityIcon },
  { kind: "gems", Icon: Gem },
] as const;

/** Chiffre mis en avant dans une phrase */
const Hi = ({ children }: { children: ReactNode }) => <span className="text-vert tabular-nums">{children}</span>;

const Pulse = ({ className }: { className: string }) => (
  <span aria-hidden="true" className={`block animate-pulse rounded-md bg-white/10 ${className}`} />
);

/** Un « moment » du fil : une petite étiquette, une phrase forte, puis le détail */
function Story({ id, icon, label, children }: { id: string; icon: ReactNode; label: ReactNode; children: ReactNode }) {
  return (
    <article aria-labelledby={id} className="border-t border-white/10 py-8 first:border-t-0 sm:py-10">
      <p id={id} className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-gray-400">{icon}{label}</p>
      {children}
    </article>
  );
}

/**
 * Accueil connecté en « fil de la semaine » : une lecture verticale, un moment par bloc.
 * Les moments sans contenu (pas d'artiste en hausse, pas de découverte…) ne s'affichent pas.
 */
export default function HomeFeed({ today, weekly, loadMemories }: {
  today: TodayStats;
  weekly: WeeklyStats | null | undefined;
  loadMemories: () => Promise<Memories>;
}) {
  const { t } = useLanguage();
  const dict = t.home.feed;
  const weekDict = t.home.weekly;
  const locale = t.common.locale;
  const [playlist, setPlaylist] = useState<PlaylistKind | null>(null);
  const { data: memories } = useAsyncData(loadMemories, [loadMemories]);
  const number = new Intl.NumberFormat(locale);
  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const longDate = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });

  return (
    <section aria-labelledby="feed-title" className="mx-auto w-full max-w-4xl px-4 pt-4 pb-8 sm:px-6">
      <h2 id="feed-title" className="sr-only">{weekDict.title}</h2>

      {/* Cette semaine */}
      <Story id="feed-week" icon={<Clock3 {...ICON} />} label={weekly
        ? <>{dict.weekLabel} · {date.format(dateAtUtc(weekly.start_date))} – {date.format(dateAtUtc(weekly.end_date))}</>
        : dict.weekLabel}>
        {weekly === undefined ? <div aria-busy="true" className="flex flex-col gap-3"><Pulse className="h-10 w-3/4" /><Pulse className="h-5 w-1/2" /></div>
          : weekly === null ? <p role="status" className="text-gray-400">{weekDict.unavailable}</p>
          : <WeekStory weekly={weekly} />}
      </Story>

      {/* Aujourd'hui */}
      <Story id="feed-today" icon={<CalendarDays {...ICON} />} label={t.home.today}>
        {today === undefined ? <div aria-busy="true"><Pulse className="h-10 w-2/3" /></div> : (
          <>
            <p className={SENTENCE}>
              {dict.todayBefore} <Hi>{today ? `${number.format(today.streams)} ${today.streams === 1 ? t.home.todayStream : t.home.todayStreams}` : "–"}</Hi>
              {today && <> · <Hi>{formatDuration(today.minutes, locale)}</Hi></>}
            </p>
            {today && weekly && (
              <p className={DETAIL}>
                {today.minutes >= weekly.minutes / 7 ? dict.aboveAverage : dict.belowAverage} {formatDuration(weekly.minutes / 7, locale)} {t.home.perDay}.
              </p>
            )}
          </>
        )}
      </Story>

      {/* Artiste en hausse : bannière sur fond de sa photo floutée */}
      {weekly?.rising_artist && (() => {
        const artist = weekly.rising_artist;
        return (
          <Story id="feed-rising" icon={<TrendingUp {...ICON} />} label={weekDict.risingArtist}>
            <Link href={itemDetailPath("artist", artist.id)}
              className="group relative isolate flex items-center gap-5 overflow-hidden rounded-3xl border border-white/10 p-5 outline-none focus-visible:ring-2 focus-visible:ring-vert sm:gap-8 sm:p-8">
              {artist.image && (
                <span aria-hidden="true" className="absolute inset-0 -z-10 scale-125 bg-cover bg-center opacity-60 blur-2xl transition-transform duration-700 group-hover:scale-150"
                  style={{ backgroundImage: `url(${JSON.stringify(artist.image)})` }} />
              )}
              <span aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-black/80 via-black/55 to-black/25" />
              <ArtistImage artist={artist} className="size-24 rounded-2xl text-4xl shadow-2xl ring-1 ring-white/10 sm:size-36" />
              <span className="min-w-0">
                <span className={`${SENTENCE} block`}>
                  {dict.risingBefore} <span className="wrap-anywhere text-vert group-hover:underline">{artist.name}</span>
                </span>
                <span className={`${DETAIL} flex items-center gap-2 text-gray-300`}>
                  {weekDict.extraStreams(artist.extra_streams, number.format(artist.extra_streams))} {weekDict.comparedWithPreviousWeek}
                  <ArrowRight size={16} className="shrink-0 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </span>
              </span>
            </Link>
          </Story>
        );
      })()}

      {/* Découvertes */}
      {weekly && weekly.discoveries.length > 0 && (
        <Story id="feed-discoveries" icon={<UserPlus {...ICON} />} label={weekDict.discoveries}>
          <p className={SENTENCE}>
            <Hi>{dict.discoveries(weekly.discoveries.length, number.format(weekly.discoveries.length))}</Hi> {dict.discoveriesAfter}
          </p>
          <ul className="mt-5 flex flex-wrap gap-2">
            {weekly.discoveries.map((artist) => (
              <li key={artist.id}>
                <Link href={itemDetailPath("artist", artist.id)}
                  className="flex items-center gap-3 rounded-full border border-white/10 bg-white/[0.035] py-1.5 pr-4 pl-1.5 text-sm font-semibold outline-none transition-colors hover:border-vert/50 hover:text-vert focus-visible:ring-2 focus-visible:ring-vert">
                  <ArtistImage artist={artist} className="size-9 rounded-full text-sm" />
                  <span className="min-w-0 truncate">{artist.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Story>
      )}

      {/* Souvenirs : seulement s'il y a des titres à montrer */}
      {memories && (["anniversary", "forgotten"] as const).filter((kind) => memories[kind].length > 0).map((kind) => {
        const anniversary = kind === "anniversary";
        return (
          <Story key={kind} id={`feed-${kind}`} icon={anniversary ? <History {...ICON} /> : <Music2 {...ICON} />}
            label={anniversary ? t.explore.yearAgo : t.explore.forgotten}>
            <p className={SENTENCE}>{anniversary ? dict.yearAgo : dict.forgotten}</p>
            {anniversary && (
              <Link href={journalPath(memories.start, memories.end)} className={`${DETAIL} inline-block hover:text-vert`}>
                {longDate.format(dateAtUtc(memories.start))} – {longDate.format(dateAtUtc(memories.end))}
              </Link>
            )}
            <ol className="mt-5 grid gap-2 sm:grid-cols-3">
              {memories[kind].slice(0, 3).map((track, index) => (
                <li key={track.id}>
                  <Link href={itemDetailPath("track", track.id, anniversary ? utcPeriodQuery(memories.start, memories.end) : "")}
                    className="flex h-full flex-col gap-1 rounded-2xl border border-white/10 bg-white/[0.035] p-4 outline-none transition-colors hover:border-vert/50 hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:ring-vert">
                    <span className="text-xs font-semibold text-gray-400 tabular-nums">#{index + 1}</span>
                    <span className="wrap-anywhere font-semibold">{track.name || t.rankingcell.unknown}</span>
                    <span className="mt-auto flex items-center gap-1.5 pt-2 text-xs text-gray-400">
                      {anniversary ? `${number.format(track.plays)} ${t.explore.plays.toLowerCase()}` : longDate.format(dateAtUtc(track.last_date))}
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
            <div className={ACTIONS}>
              <button type="button" className={PILL_ACTION} onClick={() => setPlaylist(anniversary ? "year_ago" : "rediscover")}>
                <ListMusic size={14} aria-hidden="true" />{t.explore.playlistButton}
              </button>
            </div>
          </Story>
        );
      })}

      {/* Playlists */}
      <Story id="feed-playlists" icon={<ListMusic {...ICON} />} label={t.explore.playlistsTitle}>
        <p className={SENTENCE}>{dict.playlists}</p>
        <ul className="mt-5 grid gap-2 sm:grid-cols-3">
          {PLAYLISTS.map(({ kind, Icon }) => (
            <li key={kind} className="flex flex-col gap-2 rounded-2xl border border-white/10 bg-white/[0.035] p-4">
              <h3 className="flex items-center gap-2 font-semibold"><Icon {...ICON} />{t.explore.playlists[kind].title}</h3>
              <p className="text-sm text-gray-400">{t.explore.playlists[kind].summary}</p>
              <button type="button" className={`${PILL_ACTION} mt-auto`} onClick={() => setPlaylist(kind)}>
                <ListMusic size={14} aria-hidden="true" />{t.explore.playlistButton}
              </button>
            </li>
          ))}
        </ul>
      </Story>

      {/* Résumé */}
      <Story id="feed-share" icon={<Sparkles {...ICON} />} label={t.home.shareTitle}>
        <p className={SENTENCE}>{t.home.shareSub}</p>
        <div className={ACTIONS}>
          <Link href={FRONT_ROUTES.RESUME} className={PILL_ACTION}><Sparkles size={14} aria-hidden="true" />{t.home.btnShare}</Link>
        </div>
      </Story>

      {playlist && <SmartPlaylistDialog kind={playlist} onClose={() => setPlaylist(null)} />}
    </section>
  );
}

/** « Vous avez écouté 3 h 30 de musique », l'écart avec la semaine d'avant et les minutes jour par jour */
function WeekStory({ weekly }: { weekly: WeeklyStats }) {
  const { t } = useLanguage();
  const dict = t.home.feed;
  const locale = t.common.locale;
  const delta = Math.round(weekly.minutes - weekly.previous_minutes);
  const rankings = new URLSearchParams({ date_min: weekly.start_date, date_max: weekly.end_date, sort: "total_minutes", direction: "desc" });
  const comparison = new URLSearchParams({ start_b: weekly.start_date, end_b: weekly.end_date });

  return (
    <div className="grid items-end gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
      <div>
        <p className={SENTENCE}>{dict.weekBefore} <Hi>{formatDuration(weekly.minutes, locale)}</Hi> {dict.weekAfter}</p>
        <p className={DETAIL}>
          {delta === 0 ? dict.same : <><span className={delta > 0 ? "font-semibold text-gray-200" : ""}>{formatDuration(delta, locale)}</span> {delta > 0 ? dict.more : dict.less}.</>}
        </p>
        <div className={ACTIONS}>
          <Link href={`${FRONT_ROUTES.MY_TRACKS}?${rankings}`} className={PILL_ACTION}>
            <ListOrdered size={14} aria-hidden="true" />{t.home.weekly.viewTracks}
          </Link>
          <Link href={`${FRONT_ROUTES.MY_COMPARE}?${comparison}`} className={PILL_ACTION}>
            <ChartNoAxesCombined size={14} aria-hidden="true" />{t.home.weekly.compareWeeks}
          </Link>
        </div>
      </div>
      {weekly.daily && weekly.daily.length > 0 && <DailyChart days={weekly.daily} className="h-28" />}
    </div>
  );
}
