import Image from "next/image";
import { useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, CalendarDays, ChevronDown, Timer } from "lucide-react";
import Link from "next/link";
import { useLanguage } from "@/app/context/languageContext";
import type { DetailChild, ItemDetail, ItemType } from "@/app/hooks/apiTypes";
import { formatMinutes, formatRating, formatStat, formatStreams, ratingColorClass, withUnit } from "@/app/components/rankings/format";
import { formatDate } from "@/app/services/formatDate";
import { itemDetailPath } from "@/app/services/url";
import { nextSort, sortChildren, type ChildSortKey, type SortDirection } from "./sortItems";

// Largeurs communes aux colonnes de stats : les boutons de tri de l'en-tête restent alignés au-dessus des valeurs
const COL = { streams: "w-20 text-right", minutes: "w-24 text-right hidden sm:block", rating: "w-12 text-right" } as const;
// Même largeur pour les boutons : affichage en flex (à partir de sm pour les minutes) pour que la flèche reste calée à droite, comme la valeur
const BTN_COL = { streams: "w-20 flex", minutes: "w-24 hidden sm:flex", rating: "w-12 flex" } as const;
const SORT_KEYS: ChildSortKey[] = ["streams", "minutes", "rating"];

function ChildList({ title, id, type, items, periodQuery }: { title: string; id: string; type: ItemType; items: DetailChild[]; periodQuery?: string }) {
  const { t } = useLanguage();
  const dict = t.itemDetail;
  const locale = t.common.locale;
  const [sort, setSort] = useState<{ key: ChildSortKey | null; direction: SortDirection }>({ key: "streams", direction: "desc" });
  const shown = sortChildren(items, sort.key, sort.direction);
  // Largeur réelle de la barre de défilement de la liste (0 si absente ou superposée) : l'en-tête garde la même marge droite
  // que les lignes pour que les boutons de tri restent alignés au-dessus des valeurs
  const scrollRef = useRef<HTMLDivElement>(null);
  const [gutter, setGutter] = useState(0);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setGutter(Math.max(0, el.offsetWidth - el.clientWidth));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [shown.length, items.length]);
  const sortLabels: Record<ChildSortKey, string> = { streams: dict.sortByStreams, minutes: dict.sortByMinutes, rating: dict.sortByRating };
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      {/* Marge droite = padding de la zone défilante (4) + celui des lignes (8) + barre de défilement */}
      <div data-testid="sort-header" className="flex items-end justify-between gap-3 pl-2" style={{ paddingRight: 12 + gutter }}>
        <h2 id={id} className="text-lg font-bold">{title}</h2>
        {items.length > 1 && (
          <div role="group" aria-label={dict.sortGroup} className="flex items-center gap-3">
            {SORT_KEYS.map((key) => {
              const active = sort.key === key;
              const state = active ? (sort.direction === "desc" ? dict.sortDescending : dict.sortAscending) : null;
              return (
                // La colonne garde sa largeur (alignement avec les valeurs), mais seul le glyphe est cliquable
                <div key={key} className={`${BTN_COL[key]} items-center justify-end`}>
                  <button type="button" onClick={() => setSort((s) => nextSort(s, key))}
                    aria-label={state ? `${sortLabels[key]} (${state})` : sortLabels[key]}
                    className={`-mr-1 flex items-center justify-center h-6 px-1 text-xs font-bold rounded-md cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-vert ${active ? "text-vert" : "text-gray-500 hover:text-white"}`}>
                    {/* Glyphe de largeur fixe (tiret ou flèche) calé sur le bord droit de la colonne, comme la valeur en dessous */}
                    <span aria-hidden="true" className="flex w-3.5 items-center justify-center">
                      {active
                        ? (sort.direction === "desc" ? <ArrowDown size={14} /> : <ArrowUp size={14} />)
                        : "–"}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {items.length === 0 ? (
        <p role="status" className="text-sm text-gray-500">{dict.emptyList}</p>
      ) : (
        // Liste défilante : hauteur plafonnée à celle de 10 lignes (54 px + 6 px d'écart, plus le padding), tous les éléments restent accessibles
        <div ref={scrollRef} data-testid="child-scroll" className="max-h-[602px] overflow-y-auto p-1 custom-scrollbar">
        <ol className="flex flex-col gap-1.5">
          {shown.map((item, i) => (
            <li key={item.id} className="relative flex items-center gap-3 px-2 py-1.5 rounded-2xl bg-bg2/25 border border-white/5 hover:border-vert/30 transition-all">
              <span className="text3 w-7 text-right font-mono text-sm" aria-hidden="true">#{i + 1}</span>
              <div className={`relative h-10 w-10 flex-shrink-0 overflow-hidden bg-bg2 border border-white/10 ${type === "artist" ? "rounded-full" : "rounded-lg"}`}>
                {item.image ? <Image src={item.image} alt="" fill sizes="40px" className="object-cover" /> : null}
              </div>
              <Link href={itemDetailPath(type, item.id, periodQuery)} className="flex-1 min-w-0 truncate font-bold text-sm after:absolute after:inset-0 after:content-[''] outline-none focus-visible:after:ring-2 focus-visible:after:ring-vert focus-visible:after:rounded-[inherit]">
                {item.name}
              </Link>
              <span className={`text3 text-xs whitespace-nowrap ${COL.streams}`}>{formatStreams(item.streams, locale)} {t.rankingcell.unitStreams}</span>
              <span className={`text3 text-xs whitespace-nowrap ${COL.minutes}`}>{withUnit(formatMinutes(item.minutes, locale), ` ${t.rankingcell.unitMinutes}`)}</span>
              <span className={`text-xs ${COL.rating} ${ratingColorClass(item.rating)}`}>{withUnit(formatRating(item.rating, locale), "★")}</span>
            </li>
          ))}
        </ol>
        </div>
      )}
    </section>
  );
}

const formatDuration = (ms: number) => {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

const PLAY_DATE_OPTIONS: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", year: "numeric" };

function RecentPlays({ plays, showTracks, periodQuery }: {
  plays: ItemDetail["recent_plays"];
  showTracks: boolean;
  periodQuery?: string;
}) {
  const { t } = useLanguage();
  const dict = t.itemDetail;
  const locale = t.common.locale;
  const timeFormatter = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
  const playsByDay = new Map<string, ItemDetail["recent_plays"]>();

  for (const play of plays) {
    const day = formatDate(play.played_at, locale, PLAY_DATE_OPTIONS);
    const group = playsByDay.get(day);
    if (group) group.push(play);
    else playsByDay.set(day, [play]);
  }

  return (
    <section aria-labelledby="item-recent-title" className="space-y-3">
      <h2 id="item-recent-title" className="text-lg font-bold">{dict.recentPlays}</h2>
      {playsByDay.size === 0 ? (
        <p role="status" className="rounded-2xl border border-white/10 bg-white/5 px-4 py-6 text-center text-sm text-gray-400">
          {dict.noRecentPlays}
        </p>
      ) : (
        <div className="space-y-3">
          {Array.from(playsByDay, ([day, dayPlays]) => (
            <details key={day} open className="group overflow-hidden rounded-2xl border border-white/10 bg-white/[0.025]">
              <summary className="flex cursor-pointer list-none items-center gap-2.5 bg-white/5 px-4 py-2.5 text-sm font-semibold hover:bg-white/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-vert sm:px-5 [&::-webkit-details-marker]:hidden">
                <CalendarDays size={16} className="shrink-0 text-vert" aria-hidden="true" />
                <span className="flex-1 first-letter:uppercase">{day}</span>
                <ChevronDown size={16} className="shrink-0 text-gray-400 group-open:rotate-180 motion-safe:transition-transform" aria-hidden="true" />
              </summary>
              <ul role="list" aria-label={day} className="divide-y divide-white/5 border-t border-white/10 px-4 sm:px-5">
                {dayPlays.map((play, index) => {
                  const date = new Date(play.played_at);
                  const time = Number.isNaN(date.getTime()) ? "—" : timeFormatter.format(date);
                  return (
                    <li key={`${play.played_at}-${index}`} className="flex items-center justify-between gap-4 py-2.5 text-sm tabular-nums">
                      <time dateTime={play.played_at} className="shrink-0 font-medium text-gray-200">{time}</time>{" "}
                      {showTracks && play.track && (
                        <Link href={itemDetailPath("track", play.track.id, periodQuery)}
                          className="min-w-0 flex-1 wrap-anywhere rounded-sm font-semibold text-white hover:text-vert focus-visible:outline-2 focus-visible:outline-vert">
                          {play.track.name.trim() || t.rankingcell.unknown}
                        </Link>
                      )}
                      <span className="inline-flex min-w-16 shrink-0 items-center justify-end gap-1.5 rounded-full bg-vert/10 px-2.5 py-1 text-xs font-semibold text-vert">
                        <Timer size={14} aria-hidden="true" />
                        <span className="sr-only">{dict.duration}{" "}</span>
                        {formatDuration(play.ms_played)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </details>
          ))}
        </div>
      )}
    </section>
  );
}

/** Listes de l'élément : enfants (titres / albums selon le type) puis dernières écoutes. */
export default function ItemLists({ detail, periodQuery }: { detail: ItemDetail; periodQuery?: string }) {
  const { t } = useLanguage();
  const dict = t.itemDetail;
  const { type } = detail.entity;
  const { tracks, albums } = detail.children;

  return (
    <div className="flex flex-col gap-6">
      {(tracks || albums) && (
        <div className={`grid gap-6 ${type === "artist" && tracks && albums ? "lg:grid-cols-2" : "grid-cols-1"}`}>
          {tracks && <ChildList id="item-tracks-title" type="track" items={tracks} title={type === "album" ? dict.albumTracks : dict.topTracks} periodQuery={periodQuery} />}
          {albums && <ChildList id="item-albums-title" type="album" items={albums} title={dict.topAlbums} periodQuery={periodQuery} />}
        </div>
      )}

      <RecentPlays plays={detail.recent_plays} showTracks={type !== "track"} periodQuery={periodQuery} />
    </div>
  );
}
