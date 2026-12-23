"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowRight, ArrowUpRight, CalendarDays, ChartNoAxesCombined, Clock3, Gem, History, Infinity as InfinityIcon,
  ListMusic, ListOrdered, Music2, Sparkles, TrendingUp, UserPlus,
} from "lucide-react";
import { FRONT_ROUTES } from "../../constants/routes";
import { useLanguage } from "../../context/languageContext";
import { useCachedData } from "../../hooks/useCachedData";
import { localDateKey } from "../../services/cache";
import type { WeeklyStats } from "../../hooks/apiTypes";
import { formatDuration } from "../../services/duration";
import { dateAtUtc, journalPath, playlistCacheKey, utcPeriodQuery, type Memory, type PlaylistKind, type SmartPlaylist } from "../../services/explore";
import { itemDetailPath } from "../../services/url";
import { PILL_ACTION } from "../../styles/general";
import SmartPlaylistDialog from "../SmartPlaylistDialog";
import ArtistImage from "./ArtistImage";
import DailyChart from "./DailyChart";

export type TodayStats = { streams: number; minutes: number } | null | undefined;

// Lignes en zigzag : texte | visuel, puis visuel | texte sur la ligne suivante.
// Le texte vient toujours en premier dans la page (et sur mobile) ; sur grand écran, VISUAL_FIRST passe le visuel à gauche
// Très grands écrans (2xl) : conteneur plus large, plus d'écart et des éléments plus grands
const ROW = "grid items-center gap-10 py-12 sm:py-16 lg:grid-cols-2 lg:gap-16 2xl:gap-24 2xl:py-20";
const VISUAL_FIRST = "lg:order-first";
const LABEL = "mb-4 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-vert";
const SUBLABEL = "mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-gray-400";
const BIG = "text-3xl font-bold leading-tight tracking-tight sm:text-5xl 2xl:text-6xl";
const SENTENCE = "text-2xl font-bold leading-tight tracking-tight sm:text-3xl 2xl:text-4xl";
const DETAIL = "text-base text-gray-400";
const ICON = { size: 15, className: "shrink-0 text-vert", "aria-hidden": true } as const;
// Chaque playlist a sa couleur, reprise par sa pochette (couleurs déjà utilisées sur le site : vert, bleu, violet)
// cover et ink : fond et texte sans pochettes de titres ; veil : voile léger posé sur les pochettes
const PLAYLISTS = [
  { kind: "discoveries", Icon: Sparkles, cover: "bg-vert", ink: "text-black", veil: "bg-vert/35", tile: "bg-vert/15 text-vert" },
  { kind: "timeless", Icon: InfinityIcon, cover: "bg-bleu", ink: "text-white", veil: "bg-bleu/35", tile: "bg-bleu/15 text-bleu" },
  { kind: "gems", Icon: Gem, cover: "bg-purple-500", ink: "text-white", veil: "bg-purple-500/35", tile: "bg-purple-500/15 text-purple-400" },
] as const;

/** Chiffre ou nom mis en avant dans une phrase */
const Hi = ({ children }: { children: ReactNode }) => <span className="text-vert tabular-nums">{children}</span>;

/** Bloc de chargement ; label : texte lu à la place de la valeur attendue */
const Pulse = ({ className, label }: { className: string; label?: string }) => label
  ? <span className={`inline-block animate-pulse rounded-md bg-white/10 align-middle ${className}`}><span className="sr-only">{label}</span></span>
  : <span aria-hidden="true" className={`block animate-pulse rounded-md bg-white/10 ${className}`} />;

/**
 * Accueil connecté : quatre lignes de deux colonnes en zigzag (texte et visuel alternent de côté),
 * puis les playlists et le résumé en conclusion.
 */
export default function HomeSections({ userId, today, weekly, loadPlaylist }: {
  userId?: number;
  /** Aperçu d'une playlist : ses 4 premiers titres habillent sa pochette */
  loadPlaylist?: (kind: PlaylistKind) => Promise<SmartPlaylist>;
  today: TodayStats;
  weekly: WeeklyStats | null | undefined;
}) {
  const { t } = useLanguage();
  const [playlist, setPlaylist] = useState<PlaylistKind | null>(null);
  // « Il y a un an » et « À redécouvrir » : les 3 premiers titres des playlists du même nom (même cache que leur fenêtre)
  const yearAgo = usePlaylistPreview(userId, "year_ago", loadPlaylist);
  const rediscover = usePlaylistPreview(userId, "rediscover", loadPlaylist);
  // year_ago : cutoff = 1er du mois visé, l'an dernier
  const yearAgoRange = yearAgo.playlist?.cutoff ? monthRange(yearAgo.playlist.cutoff) : null;

  return (
    <section aria-labelledby="home-sections-title" className="mx-auto w-full max-w-6xl px-4 pb-8 sm:px-6 2xl:max-w-[88rem]">
      <h2 id="home-sections-title" className="sr-only">{t.home.weekly.title}</h2>
      <WeekRow today={today} weekly={weekly} />
      <ArtistsRow weekly={weekly} />
      <MemoryRow kind="anniversary" tracks={yearAgo.tracks} range={yearAgoRange} loading={yearAgo.loading}
        onPlaylist={() => setPlaylist("year_ago")} />
      <MemoryRow kind="forgotten" tracks={rediscover.tracks} loading={rediscover.loading} onPlaylist={() => setPlaylist("rediscover")} />

      <PlaylistsRow userId={userId} loadPlaylist={loadPlaylist} onOpen={setPlaylist} />
      <ShareRow weekly={weekly} />
      {playlist && <SmartPlaylistDialog kind={playlist} onClose={() => setPlaylist(null)} />}
    </section>
  );
}

/** Aperçu d'une playlist pour une ligne de l'accueil, au format des souvenirs ; partage le cache de la fenêtre */
function usePlaylistPreview(userId: number | undefined, kind: PlaylistKind, load?: (kind: PlaylistKind) => Promise<SmartPlaylist>) {
  const { data, loading } = useCachedData(load ? userId : null, playlistCacheKey(kind, localDateKey()), () => load!(kind), [load, kind]);
  const tracks: Memory[] | null = data ? data.tracks.map((track) => ({
    id: track.id, name: track.name, plays: track.plays, last_date: track.last_date ?? "", artist: track.artist, image: track.cover,
  })) : null;
  return { playlist: data, tracks, loading };
}

/** Premier et dernier jour du mois d'une date AAAA-MM-JJ */
function monthRange(day: string) {
  const first = dateAtUtc(`${day.slice(0, 7)}-01`);
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
  return { start: first.toISOString().slice(0, 10), end: last.toISOString().slice(0, 10) };
}

/** Ligne 1 — texte : la semaine en une phrase et aujourd'hui ; visuel : les barres des 7 jours */
function WeekRow({ today, weekly }: { today: TodayStats; weekly: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const dict = t.home.weekly;
  const feed = t.home.feed;
  const locale = t.common.locale;
  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const delta = weekly ? Math.round(weekly.minutes - weekly.previous_minutes) : 0;

  return (
    <div className={ROW}>
      <div>
        <article aria-labelledby="week-label" aria-busy={weekly === undefined || undefined}>
          <p id="week-label" className={LABEL}>
            <Clock3 {...ICON} />{feed.weekLabel}
            {weekly && <> · {date.format(dateAtUtc(weekly.start_date))} – {date.format(dateAtUtc(weekly.end_date))}</>}
          </p>
          {weekly === undefined ? <div className="flex flex-col gap-4"><Pulse className="h-12 w-3/4" /><Pulse className="h-5 w-1/2" /></div>
            : weekly === null ? <p role="status" className={DETAIL}>{dict.unavailable}</p>
            : (
              <>
                <p className={BIG}>{feed.weekBefore} <Hi>{formatDuration(weekly.minutes, locale)}</Hi> {feed.weekAfter}</p>
                <p className={`mt-3 ${DETAIL}`}>
                  {delta === 0 ? feed.same : <><span className="font-semibold text-gray-200">{formatDuration(delta, locale)}</span> {delta > 0 ? feed.more : feed.less}.</>}
                </p>
                <div className="mt-6 flex flex-wrap items-center gap-2">
                  <Link href={`${FRONT_ROUTES.MY_TRACKS}?${new URLSearchParams({ date_min: weekly.start_date, date_max: weekly.end_date, sort: "total_minutes", direction: "desc" })}`} className={PILL_ACTION}>
                    <ListOrdered size={14} aria-hidden="true" />{dict.viewTracks}
                  </Link>
                  <Link href={`${FRONT_ROUTES.MY_COMPARE}?${new URLSearchParams({ start_b: weekly.start_date, end_b: weekly.end_date })}`} className={PILL_ACTION}>
                    <ChartNoAxesCombined size={14} aria-hidden="true" />{dict.compareWeeks}
                  </Link>
                </div>
              </>
            )}
        </article>
        <TodayBlock today={today} weekly={weekly} />
      </div>
      <div>
        {weekly === undefined ? <Pulse className="h-56 w-full" />
          : weekly?.daily && weekly.daily.length > 0 ? <DailyChart days={weekly.daily} className="h-56 sm:h-64 2xl:h-80" /> : null}
      </div>
    </div>
  );
}

/** Aujourd'hui : deux chiffres et la comparaison avec la moyenne, sous la phrase de la semaine */
function TodayBlock({ today, weekly }: { today: TodayStats; weekly: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const dict = t.home;
  const locale = t.common.locale;
  const average = weekly ? weekly.minutes / 7 : null;
  const stat = (value: string | null, label: string) => (
    <p className="flex items-baseline gap-1.5">
      {value === null ? <Pulse className="h-8 w-16" label={dict.loading} /> : <span className="text-3xl font-bold tabular-nums text-vert">{value}</span>}{" "}
      <span className="text-sm text-gray-400">{label}</span>
    </p>
  );

  return (
    <article aria-labelledby="today-label" aria-busy={today === undefined} className="mt-10">
      <p id="today-label" className={SUBLABEL}><CalendarDays size={15} aria-hidden="true" />{dict.today}</p>
      <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
        {stat(today === undefined ? null : today ? today.streams.toLocaleString(locale) : "–", today?.streams === 1 ? dict.todayStream : dict.todayStreams)}
        {stat(today === undefined ? null : today ? formatDuration(today.minutes, locale) : "–", dict.todayTime)}
      </div>
      {today && average !== null && (
        <p className="mt-2 text-sm text-gray-400">
          {today.minutes >= average ? dict.feed.aboveAverage : dict.feed.belowAverage} {formatDuration(average, locale)} {dict.perDay}.
        </p>
      )}
    </article>
  );
}

/** Ligne 2 — visuel : la photo de l'artiste en hausse (ou les découvertes) ; texte : artiste en hausse et découvertes */
function ArtistsRow({ weekly }: { weekly: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const dict = t.home.weekly;
  const feed = t.home.feed;
  const number = new Intl.NumberFormat(t.common.locale);
  if (weekly === undefined) return <div className={ROW} aria-hidden="true"><Pulse className="h-24 w-full" /><Pulse className={`mx-auto aspect-[4/3] w-full max-w-md lg:max-w-none ${VISUAL_FIRST}`} /></div>;
  const artist = weekly?.rising_artist;
  const discoveries = weekly?.discoveries ?? [];
  // Rien à raconter : la ligne ne s'affiche pas
  if (!artist && discoveries.length === 0) return null;

  return (
    <div className={ROW}>
      <div className="flex flex-col gap-12">
        {artist && (
          <article aria-labelledby="rising-label">
            <p id="rising-label" className={LABEL}><TrendingUp {...ICON} />{dict.risingArtist}</p>
            <Link href={itemDetailPath("artist", artist.id)}
              className={`${BIG} group block rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-vert`}>
              {feed.risingBefore} <span className="wrap-anywhere text-vert group-hover:underline">{artist.name}</span>
            </Link>
            {/* Vers la comparaison de cette semaine avec la précédente, ouverte sur les artistes */}
            <Link href={`${FRONT_ROUTES.MY_COMPARE}?${new URLSearchParams({ start_b: weekly.start_date, end_b: weekly.end_date, type: "artist" })}`}
              className="group mt-3 inline-flex items-center gap-2 rounded-sm text-base text-gray-300 outline-none transition-colors hover:text-vert focus-visible:ring-2 focus-visible:ring-vert">
              {dict.extraStreams(artist.extra_streams, number.format(artist.extra_streams))} {dict.comparedWithPreviousWeek}
              <ArrowRight size={16} className="shrink-0 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
          </article>
        )}
        {discoveries.length > 0 && (
          <article aria-labelledby="discoveries-label">
            <p id="discoveries-label" className={artist ? SUBLABEL : LABEL}>
              <UserPlus size={15} aria-hidden="true" className={artist ? "" : "text-vert"} />{dict.discoveries}
            </p>
            <p className={SENTENCE}><Hi>{feed.discoveries(discoveries.length, number.format(discoveries.length))}</Hi> {feed.discoveriesAfter}</p>
            <ul className="mt-5 flex flex-wrap gap-3">
              {discoveries.map((discovered) => (
                <li key={discovered.id} className="min-w-0 max-w-full">
                  <Link href={itemDetailPath("artist", discovered.id)}
                    className="flex min-w-0 items-center gap-3 rounded-full border border-white/10 py-1.5 pr-4 pl-1.5 font-semibold outline-none transition-colors hover:border-vert/50 hover:text-vert focus-visible:ring-2 focus-visible:ring-vert">
                    <ArtistImage artist={discovered} className="size-9 rounded-full text-sm" />
                    <span className="min-w-0 truncate">{discovered.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </article>
        )}
      </div>

      <div className={VISUAL_FIRST}>
        {artist ? (
          // Doublon visuel du lien de la phrase : retiré de la tabulation et des lecteurs d'écran
          <Link href={itemDetailPath("artist", artist.id)} tabIndex={-1} aria-hidden="true"
            className="group relative isolate mx-auto grid aspect-[4/3] w-full max-w-md place-items-center overflow-hidden rounded-3xl lg:max-w-none">
            {artist.image && (
              <span data-testid="rising-backdrop" className="absolute inset-0 -z-10 scale-125 bg-cover bg-center opacity-60 blur-2xl transition-transform duration-700 group-hover:scale-150"
                style={{ backgroundImage: `url(${JSON.stringify(artist.image)})` }} />
            )}
            <span className="absolute inset-0 -z-10 bg-black/40" />
            <ArtistImage artist={artist} className="size-40 rounded-3xl text-6xl shadow-2xl ring-1 ring-white/10 transition-transform duration-300 group-hover:scale-105 sm:size-48 lg:size-56 2xl:size-72" />
          </Link>
        ) : (
          <div aria-hidden="true" className="flex justify-center -space-x-8">
            {discoveries.map((discovered) => (
              <ArtistImage key={discovered.id} artist={discovered} className="size-28 rounded-full text-4xl shadow-2xl ring-4 ring-bg1 sm:size-36 2xl:size-44" />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Pochettes des titres en éventail ; un carré neutre quand la pochette manque */
function CoverStack({ tracks }: { tracks: Memory[] }) {
  const placement = [
    { left: "0%", top: "14%", rotate: "-8deg" },
    { left: "24%", top: "0%", rotate: "3deg" },
    { left: "48%", top: "18%", rotate: "10deg" },
  ];
  return (
    <div aria-hidden="true" className="relative mx-auto aspect-[4/3] w-full max-w-md 2xl:max-w-xl">
      {placement.map((place, index) => {
        const track = tracks[index];
        return (
          <span key={index} data-testid="cover"
            className="absolute grid aspect-square w-[52%] place-items-center overflow-hidden rounded-2xl bg-bg2 shadow-2xl ring-1 ring-white/10"
            style={{ left: place.left, top: place.top, transform: `rotate(${place.rotate})`, zIndex: index }}>
            {track?.image
              // eslint-disable-next-line @next/next/no-img-element -- pochettes Spotify externes, comme sur le reste du site
              ? <img src={track.image} alt="" className="size-full object-cover" />
              : <Music2 size={40} className="text-gray-600" />}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Ligne 3 — « Il y a un an, vous écoutiez… » (texte | pochettes) ;
 * ligne 4 — « Ces titres vous manquent peut-être » (pochettes | texte)
 */
function MemoryRow({ kind, tracks: all, range, loading, onPlaylist }: {
  kind: "anniversary" | "forgotten";
  /** null : pas encore chargés (ou indisponibles) */
  tracks: Memory[] | null;
  /** Mois visé, pour « Il y a un an » */
  range?: { start: string; end: string } | null;
  loading: boolean;
  onPlaylist: () => void;
}) {
  const { t } = useLanguage();
  const dict = t.explore;
  const anniversary = kind === "anniversary";
  const date = new Intl.DateTimeFormat(t.common.locale, { dateStyle: "medium", timeZone: "UTC" });
  // Comme la fenêtre de la playlist : « décembre 2025 »
  const month = new Intl.DateTimeFormat(t.common.locale, { month: "long", year: "numeric", timeZone: "UTC" });
  const number = new Intl.NumberFormat(t.common.locale);
  const tracks = all?.slice(0, 3) ?? [];
  const id = `memory-${kind}`;

  return (
    <div className={ROW}>
      <article aria-labelledby={id} aria-busy={(loading && !all) || undefined}>
        <p id={id} className={LABEL}>
          {anniversary ? <History {...ICON} /> : <Music2 {...ICON} />}
          {anniversary ? dict.yearAgo : dict.forgotten}
        </p>
        <p className={SENTENCE}>{anniversary ? t.home.feed.yearAgo : t.home.feed.forgotten}</p>
        {anniversary && range && (
          <Link href={journalPath(range.start, range.end)} className="mt-2 inline-block text-sm text-gray-400 hover:text-vert">
            {month.format(dateAtUtc(range.start))}
          </Link>
        )}
        {!all ? (loading ? <div className="mt-5 flex flex-col gap-3"><Pulse className="h-10 w-full" /><Pulse className="h-10 w-full" /><Pulse className="h-10 w-full" /></div> : null)
          : tracks.length === 0 ? <p className={`mt-5 ${DETAIL}`}>{anniversary ? dict.noAnniversary : dict.noForgotten}</p>
          : (
            <ol className="mt-5 flex flex-col gap-1">
              {tracks.map((track, index) => (
                <li key={track.id}>
                  <Link href={itemDetailPath("track", track.id, anniversary && range ? utcPeriodQuery(range.start, range.end) : "")}
                    className="group flex items-center gap-4 rounded-lg py-2 outline-none focus-visible:ring-2 focus-visible:ring-vert">
                    <span className="w-5 shrink-0 text-sm font-semibold tabular-nums text-gray-500">{index + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold group-hover:text-vert">{track.name || t.rankingcell.unknown}</span>
                      {track.artist && <span className="block truncate text-sm text-gray-400">{track.artist}</span>}
                    </span>
                    <span className="flex shrink-0 items-center gap-2 text-xs text-gray-400">
                      {anniversary ? `${number.format(track.plays)} ${dict.plays.toLowerCase()}` : track.last_date && date.format(dateAtUtc(track.last_date))}
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
        <button type="button" onClick={onPlaylist} className={`${PILL_ACTION} mt-6`}>
          <ListMusic size={14} aria-hidden="true" />{dict.playlistButton}
        </button>
      </article>
      <div className={anniversary ? "" : VISUAL_FIRST}>
        {loading && !all ? <Pulse className="aspect-[4/3] w-full" /> : <CoverStack tracks={tracks} />}
      </div>
    </div>
  );
}

/** Ligne 5 — texte : les trois playlists ; visuel : leurs pochettes en éventail */
function PlaylistsRow({ userId, loadPlaylist, onOpen }: {
  userId?: number;
  loadPlaylist?: (kind: PlaylistKind) => Promise<SmartPlaylist>;
  onOpen: (kind: PlaylistKind) => void;
}) {
  const { t } = useLanguage();
  const placement = [
    { left: "0%", top: "16%", rotate: "-9deg" },
    { left: "24%", top: "0%", rotate: "2deg" },
    { left: "48%", top: "14%", rotate: "11deg" },
  ];

  return (
    <div className={ROW}>
      <article aria-labelledby="for-you-label">
        <p id="for-you-label" className={LABEL}><ListMusic {...ICON} />{t.explore.playlistsTitle}</p>
        <p className={SENTENCE}>{t.home.feed.playlists}</p>
        <p className={`mt-3 ${DETAIL}`}>{t.home.feed.playlistsSub}</p>
        <ul className="mt-6 flex flex-col gap-1">
          {PLAYLISTS.map(({ kind, Icon, tile }) => (
            <li key={kind}>
              <button type="button" onClick={() => onOpen(kind)}
                className="group flex w-full items-center gap-4 rounded-xl py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-vert">
                <span aria-hidden="true" className={`grid size-12 shrink-0 place-items-center rounded-xl ${tile}`}><Icon size={20} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold group-hover:text-vert">{t.explore.playlists[kind].title}</span>
                  <span className="block text-sm text-gray-400">{t.explore.playlists[kind].summary}</span>
                </span>
                <ArrowRight size={16} className="shrink-0 text-gray-500 transition-transform group-hover:translate-x-1 group-hover:text-vert" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </article>
      {/* Pochettes : la couleur, l'icône et le nom de chaque playlist */}
      <div aria-hidden="true" className="relative mx-auto aspect-[4/3] w-full max-w-md 2xl:max-w-xl">
        {PLAYLISTS.map((playlist, index) => (
          <PlaylistCover key={playlist.kind} playlist={playlist} userId={userId} load={loadPlaylist}
            title={t.explore.playlists[playlist.kind].title}
            style={{ left: placement[index].left, top: placement[index].top, transform: `rotate(${placement[index].rotate})`, zIndex: index }} />
        ))}
      </div>
    </div>
  );
}

/**
 * Pochette d'une playlist : les pochettes de ses 4 premiers titres en grille 2×2, sous un voile léger de sa couleur,
 * l'icône en haut et le nom en bas. Sans titres (chargement, playlist vide), la couleur pleine.
 */
function PlaylistCover({ playlist, userId, load, title, style }: {
  playlist: (typeof PLAYLISTS)[number];
  userId?: number;
  load?: (kind: PlaylistKind) => Promise<SmartPlaylist>;
  title: string;
  style: React.CSSProperties;
}) {
  const { kind, Icon, cover, ink, veil } = playlist;
  const { data } = useCachedData(load ? userId : null, playlistCacheKey(kind, localDateKey()), () => load!(kind), [load, kind]);
  const covers = (data?.tracks ?? []).slice(0, 4).map((track) => track.cover);
  const hasCovers = covers.some(Boolean);

  return (
    <span data-testid="playlist-cover" style={style}
      className={`absolute isolate flex aspect-square w-[52%] flex-col justify-between overflow-hidden rounded-2xl p-5 shadow-2xl ring-1 ring-white/10 ${cover} ${hasCovers ? "text-white" : ink}`}>
      {hasCovers && <>
        <span className="absolute inset-0 -z-10 grid grid-cols-2 grid-rows-2">
          {[0, 1, 2, 3].map((i) => covers[i]
            // eslint-disable-next-line @next/next/no-img-element
            ? <img key={i} data-testid="playlist-track-cover" src={covers[i]!} alt="" className="size-full object-cover" />
            : <span key={i} className="bg-black/30" />)}
        </span>
        {/* Voile de la couleur de la playlist, et un dégradé en bas pour garder le nom lisible */}
        <span className={`absolute inset-0 -z-10 ${veil}`} />
        <span className="absolute inset-x-0 bottom-0 -z-10 h-1/2 bg-gradient-to-t from-black/70 to-transparent" />
      </>}
      <Icon size={36} strokeWidth={2.2} className="drop-shadow" />
      <span className="text-lg font-bold leading-tight drop-shadow sm:text-xl">{title}</span>
    </span>
  );
}

/** Ligne 6 — visuel : aperçu du résumé avec les vraies données de la semaine ; texte : le partage */
function ShareRow({ weekly }: { weekly: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const locale = t.common.locale;
  const artist = weekly?.rising_artist;

  return (
    <div className={ROW}>
      <article aria-labelledby="share-label">
        <p id="share-label" className={LABEL}><Sparkles {...ICON} />{t.home.shareTitle}</p>
        <p className={BIG}>{t.home.feed.shareSentence}</p>
        <p className={`mt-3 ${DETAIL}`}>{t.home.shareSub}</p>
        <Link href={FRONT_ROUTES.RESUME} className={`${PILL_ACTION} mt-6 border-vert/50 px-4 py-2 text-sm text-vert`}>
          <Sparkles size={15} aria-hidden="true" />{t.home.btnShare}
        </Link>
      </article>
      {/* Aperçu d'un résumé au format story, légèrement incliné */}
      <div className={VISUAL_FIRST}>
        <div aria-hidden="true" data-testid="share-preview"
          className="relative isolate mx-auto flex aspect-[9/14] w-full max-w-[17rem] -rotate-3 flex-col justify-between overflow-hidden rounded-[2rem] p-6 shadow-2xl ring-1 ring-white/15 2xl:max-w-xs">
          {artist?.image && (
            <span className="absolute inset-0 -z-10 scale-125 bg-cover bg-center opacity-50 blur-2xl"
              style={{ backgroundImage: `url(${JSON.stringify(artist.image)})` }} />
          )}
          <span className="absolute inset-0 -z-10 bg-bg2/70" />
          <span className="text-xs font-semibold uppercase tracking-[0.2em] text-vert">MyStats · {t.home.feed.weekLabel}</span>
          <span>
            <span className="block text-5xl font-bold tabular-nums text-vert">{weekly ? formatDuration(weekly.minutes, locale) : "–"}</span>
            <span className="mt-1 block text-sm text-gray-300">{t.home.feed.weekAfter}</span>
          </span>
          {artist ? (
            <span className="flex items-center gap-3">
              <ArtistImage artist={artist} className="size-12 rounded-xl text-lg ring-1 ring-white/10" />
              <span className="min-w-0">
                <span className="block text-xs text-gray-400">{t.home.weekly.risingArtist}</span>
                <span className="block truncate font-semibold">{artist.name}</span>
              </span>
            </span>
          ) : <span />}
          <span className="flex -space-x-2">
            {(weekly?.discoveries ?? []).slice(0, 4).map((discovered) => (
              <ArtistImage key={discovered.id} artist={discovered} className="size-9 rounded-full text-xs ring-2 ring-bg2" />
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}
