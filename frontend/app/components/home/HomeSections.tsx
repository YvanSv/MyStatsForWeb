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

// Une section = une idée. Sans trait ni cadre : son nom dans une colonne étroite à gauche, son contenu à droite,
// et beaucoup d'espace entre deux sections
const SECTION = "relative grid gap-4 py-10 sm:py-14 md:grid-cols-[11rem_minmax(0,1fr)] md:gap-10";
const LABEL = "flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-vert md:pt-2";
// Étiquette d'un sous-bloc à l'intérieur d'une section (les deux souvenirs)
const SUBLABEL = "mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-gray-400";
const BIG = "text-3xl font-bold leading-tight tracking-tight sm:text-5xl";
const SENTENCE = "text-2xl font-bold leading-tight tracking-tight sm:text-3xl";
const DETAIL = "text-base text-gray-400";
const ICON = { size: 15, className: "shrink-0 text-vert", "aria-hidden": true } as const;
const PLAYLISTS = [
  { kind: "discoveries", Icon: Sparkles },
  { kind: "timeless", Icon: InfinityIcon },
  { kind: "gems", Icon: Gem },
] as const;

/** Chiffre ou nom mis en avant dans une phrase */
const Hi = ({ children }: { children: ReactNode }) => <span className="text-vert tabular-nums">{children}</span>;

/** Bloc de chargement ; label : texte lu à la place de la valeur attendue */
const Pulse = ({ className, label }: { className: string; label?: string }) => label
  ? <span className={`inline-block animate-pulse rounded-md bg-white/10 align-middle ${className}`}><span className="sr-only">{label}</span></span>
  : <span aria-hidden="true" className={`block animate-pulse rounded-md bg-white/10 ${className}`} />;

/** Section nommée par son étiquette */
function Section({ id, icon, label, busy, className = "", children }: {
  id: string; icon: ReactNode; label: ReactNode; busy?: boolean; className?: string; children: ReactNode;
}) {
  return (
    <article aria-labelledby={id} aria-busy={busy || undefined} className={`${SECTION} ${className}`}>
      <p id={id} className={LABEL}>{icon}<span className="min-w-0">{label}</span></p>
      <div className="min-w-0">{children}</div>
    </article>
  );
}

/**
 * Accueil connecté : une suite de sections en pleine largeur, une idée chacune,
 * pour ne montrer que peu d'informations à la fois.
 */
export default function HomeSections({ today, weekly, loadMemories }: {
  today: TodayStats;
  weekly: WeeklyStats | null | undefined;
  loadMemories: () => Promise<Memories>;
}) {
  const { t } = useLanguage();
  const [playlist, setPlaylist] = useState<PlaylistKind | null>(null);
  const { data: memories, loading: memoriesLoading } = useAsyncData(loadMemories, [loadMemories]);

  return (
    <section aria-labelledby="home-sections-title" className="mx-auto w-full max-w-6xl px-4 pt-6 pb-4 sm:px-6">
      <h2 id="home-sections-title" className="sr-only">{t.home.weekly.title}</h2>
      <WeekSection weekly={weekly} />
      <TodaySection today={today} weekly={weekly} />
      <RisingSection weekly={weekly} />
      <DiscoveriesSection weekly={weekly} />

      {/* Souvenirs : une section, deux colonnes */}
      <Section id="memories-label" icon={<History {...ICON} />} label={t.explore.memories}>
        <div className="grid gap-12 lg:grid-cols-2">
          {(["anniversary", "forgotten"] as const).map((kind) => (
            <MemorySection key={kind} kind={kind} memories={memories} loading={memoriesLoading}
              onPlaylist={() => setPlaylist(kind === "anniversary" ? "year_ago" : "rediscover")} />
          ))}
        </div>
      </Section>

      {/* Pour vous : playlists et résumé, quatre colonnes sans cadre */}
      <Section id="for-you-label" icon={<ListMusic {...ICON} />} label={t.explore.playlistsTitle}>
        <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
          {PLAYLISTS.map(({ kind, Icon }) => (
            <li key={kind} className="flex flex-col gap-2">
              <h3 className="flex items-center gap-2 text-lg font-semibold"><Icon {...ICON} />{t.explore.playlists[kind].title}</h3>
              <p className="text-sm text-gray-400">{t.explore.playlists[kind].summary}</p>
              <button type="button" onClick={() => setPlaylist(kind)} className={`${PILL_ACTION} mt-auto`}>
                <ListMusic size={14} aria-hidden="true" />{t.explore.playlistButton}
              </button>
            </li>
          ))}
          <li className="flex flex-col gap-2">
            <h3 className="flex items-center gap-2 text-lg font-semibold"><Sparkles {...ICON} />{t.home.shareTitle}</h3>
            <p className="text-sm text-gray-400">{t.home.shareSub}</p>
            <Link href={FRONT_ROUTES.RESUME} className={`${PILL_ACTION} mt-auto`}>
              <Sparkles size={14} aria-hidden="true" />{t.home.btnShare}
            </Link>
          </li>
        </ul>
      </Section>
      {playlist && <SmartPlaylistDialog kind={playlist} onClose={() => setPlaylist(null)} />}
    </section>
  );
}

/** « Vous avez écouté 26 h 50 de musique », l'écart avec la semaine d'avant et, à droite, les 7 jours */
function WeekSection({ weekly }: { weekly: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const dict = t.home.weekly;
  const feed = t.home.feed;
  const locale = t.common.locale;
  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const label = weekly
    ? <>{feed.weekLabel} · {date.format(dateAtUtc(weekly.start_date))} – {date.format(dateAtUtc(weekly.end_date))}</>
    : feed.weekLabel;
  const section = (children: ReactNode) => (
    <Section id="week-label" icon={<Clock3 {...ICON} />} label={label} busy={weekly === undefined}>{children}</Section>
  );
  if (weekly === undefined) return section(<div className="flex flex-col gap-4"><Pulse className="h-12 w-3/4" /><Pulse className="h-5 w-1/2" /></div>);
  if (weekly === null) return section(<p role="status" className={DETAIL}>{dict.unavailable}</p>);

  const delta = Math.round(weekly.minutes - weekly.previous_minutes);
  const rankings = new URLSearchParams({ date_min: weekly.start_date, date_max: weekly.end_date, sort: "total_minutes", direction: "desc" });
  const comparison = new URLSearchParams({ start_b: weekly.start_date, end_b: weekly.end_date });

  return section(
    <div className="grid items-end gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <div>
        <p className={BIG}>{feed.weekBefore} <Hi>{formatDuration(weekly.minutes, locale)}</Hi> {feed.weekAfter}</p>
        <p className={`mt-3 ${DETAIL}`}>
          {delta === 0 ? feed.same : <><span className="font-semibold text-gray-200">{formatDuration(delta, locale)}</span> {delta > 0 ? feed.more : feed.less}.</>}
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-2">
          <Link href={`${FRONT_ROUTES.MY_TRACKS}?${rankings}`} className={PILL_ACTION}>
            <ListOrdered size={14} aria-hidden="true" />{dict.viewTracks}
          </Link>
          <Link href={`${FRONT_ROUTES.MY_COMPARE}?${comparison}`} className={PILL_ACTION}>
            <ChartNoAxesCombined size={14} aria-hidden="true" />{dict.compareWeeks}
          </Link>
        </div>
      </div>
      {weekly.daily && weekly.daily.length > 0 && <DailyChart days={weekly.daily} className="h-44" />}
    </div>
  );
}

/** Aujourd'hui : deux grands chiffres, puis la comparaison avec la moyenne */
function TodaySection({ today, weekly }: { today: TodayStats; weekly: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const dict = t.home;
  const locale = t.common.locale;
  const average = weekly ? weekly.minutes / 7 : null;
  const stat = (value: string | null, label: string) => (
    <p className="flex flex-col gap-1">
      {value === null ? <Pulse className="h-12 w-24" label={dict.loading} /> : <span className="text-5xl font-bold tabular-nums text-vert">{value}</span>}{" "}
      <span className="text-sm text-gray-400">{label}</span>
    </p>
  );

  return (
    <Section id="today-label" icon={<CalendarDays {...ICON} />} label={dict.today} busy={today === undefined}>
      <div className="grid items-end gap-8 sm:grid-cols-3">
        {stat(today === undefined ? null : today ? today.streams.toLocaleString(locale) : "–", today?.streams === 1 ? dict.todayStream : dict.todayStreams)}
        {stat(today === undefined ? null : today ? formatDuration(today.minutes, locale) : "–", dict.todayTime)}
        {today && average !== null && (
          <p className={DETAIL}>
            {today.minutes >= average ? dict.feed.aboveAverage : dict.feed.belowAverage} {formatDuration(average, locale)} {dict.perDay}.
          </p>
        )}
      </div>
    </Section>
  );
}

/** « Vous écoutez beaucoup plus … » : grande bannière sur fond de la photo floutée de l'artiste */
function RisingSection({ weekly }: { weekly: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const dict = t.home.weekly;
  const artist = weekly?.rising_artist;
  // Rien à raconter : la section ne s'affiche pas
  if (weekly === null || (weekly && !artist)) return null;

  return (
    <Section id="rising-label" icon={<TrendingUp {...ICON} />} label={dict.risingArtist} busy={weekly === undefined}>
      {!artist ? <Pulse className="h-40 w-full" /> : (
        <div className="group relative isolate flex items-center gap-6 overflow-hidden rounded-3xl p-6 sm:gap-10 sm:p-10">
          {artist.image && (
            <div aria-hidden="true" className="absolute inset-0 -z-10 scale-125 bg-cover bg-center opacity-60 blur-2xl transition-transform duration-700 group-hover:scale-150"
              style={{ backgroundImage: `url(${JSON.stringify(artist.image)})` }} />
          )}
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-r from-black/80 via-black/55 to-black/25" />
          <ArtistImage artist={artist} className="size-24 rounded-2xl text-4xl shadow-2xl ring-1 ring-white/10 sm:size-40" />
          <div className="min-w-0">
            <Link href={itemDetailPath("artist", artist.id)}
              className={`${STRETCHED_LINK} ${BIG} block rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-vert`}>
              {t.home.feed.risingBefore} <span className="wrap-anywhere text-vert group-hover:underline">{artist.name}</span>
            </Link>
            <p className="mt-3 flex items-center gap-2 text-base text-gray-300">
              {dict.extraStreams(artist.extra_streams, new Intl.NumberFormat(t.common.locale).format(artist.extra_streams))} {dict.comparedWithPreviousWeek}
              <ArrowRight size={16} className="shrink-0 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </p>
          </div>
        </div>
      )}
    </Section>
  );
}

/** « 2 nouveaux artistes dans vos écoutes », chacun en pastille avec sa photo */
function DiscoveriesSection({ weekly }: { weekly: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const discoveries = weekly?.discoveries ?? [];
  if (!weekly || discoveries.length === 0) return null;

  return (
    <Section id="discoveries-label" icon={<UserPlus {...ICON} />} label={t.home.weekly.discoveries}>
      <p className={SENTENCE}>
        <Hi>{t.home.feed.discoveries(discoveries.length, new Intl.NumberFormat(t.common.locale).format(discoveries.length))}</Hi> {t.home.feed.discoveriesAfter}
      </p>
      <ul className="mt-6 flex flex-wrap gap-3">
        {discoveries.map((artist) => (
          <li key={artist.id} className="min-w-0 max-w-full">
            <Link href={itemDetailPath("artist", artist.id)}
              className="flex min-w-0 items-center gap-3 rounded-full border border-white/10 py-1.5 pr-4 pl-1.5 font-semibold outline-none transition-colors hover:border-vert/50 hover:text-vert focus-visible:ring-2 focus-visible:ring-vert">
              <ArtistImage artist={artist} className="size-9 rounded-full text-sm" />
              <span className="min-w-0 truncate">{artist.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** « Il y a un an, vous écoutiez… » ou « Ces titres vous manquent peut-être » : trois titres et leur playlist */
function MemorySection({ kind, memories, loading, onPlaylist }: {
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
    <article aria-labelledby={`memory-${kind}`} aria-busy={(loading && !memories) || undefined} className="flex min-w-0 flex-col">
      <p id={`memory-${kind}`} className={SUBLABEL}>
        {anniversary ? <History size={15} aria-hidden="true" /> : <Music2 size={15} aria-hidden="true" />}
        {anniversary ? dict.yearAgo : dict.forgotten}
      </p>
      <p className={SENTENCE}>{anniversary ? t.home.feed.yearAgo : t.home.feed.forgotten}</p>
      {anniversary && memories && (
        <Link href={journalPath(memories.start, memories.end)} className="mt-2 inline-block text-sm text-gray-400 hover:text-vert">
          {date.format(dateAtUtc(memories.start))} – {date.format(dateAtUtc(memories.end))}
        </Link>
      )}
      {!memories ? (loading ? <div className="mt-4 flex flex-col gap-2"><Pulse className="h-6 w-full" /><Pulse className="h-6 w-full" /><Pulse className="h-6 w-full" /></div> : null)
        : tracks.length === 0 ? <p className={`mt-4 ${DETAIL}`}>{anniversary ? dict.noAnniversary : dict.noForgotten}</p>
        : (
          <ul className="mt-4 divide-y divide-white/10">
            {tracks.map((track) => (
              <li key={track.id}>
                <Link href={itemDetailPath("track", track.id, anniversary ? utcPeriodQuery(memories.start, memories.end) : "")}
                  className="flex items-center justify-between gap-2 rounded-md py-2.5 hover:text-vert focus-visible:outline-2 focus-visible:outline-vert">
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
      <button type="button" onClick={onPlaylist} className={`${PILL_ACTION} mt-5 w-fit`}>
        <ListMusic size={14} aria-hidden="true" />{dict.playlistButton}
      </button>
    </article>
  );
}
