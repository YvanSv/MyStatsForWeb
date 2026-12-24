"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { CalendarDays, Clock, Disc, Mic2, Music2, Sparkles, TrendingDown } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useLanguage } from "@/app/context/languageContext";
import { formatDuration, formatDurationDelta } from "@/app/services/duration";
import { dayPeriodQuery, type ComparisonHabits, type ComparisonInsights, type InsightItem, type PeriodPair } from "@/app/services/explore";
import { itemDetailPath } from "@/app/services/url";
import { IconSwitch } from "@/app/components/small_elements/IconSwitch";

export const ITEM_TYPES = ["track", "album", "artist"] as const;
export type ItemType = (typeof ITEM_TYPES)[number];
export type Selection = Record<"start_a" | "end_a" | "start_b" | "end_b", string>;
// Mêmes icônes que le menu du header
export const ITEM_ICONS = { track: <Music2 size={16}/>, album: <Disc size={16}/>, artist: <Mic2 size={16}/> };
const TOP_KEYS = { track: "tracks", album: "albums", artist: "artists" } as const;
const PERIODS = ["a", "b"] as const;
const COLORS = { a: "#93c5fd", b: "#1dd05d" };
const ACCENT = { a: "text-blue-300", b: "text-vert" };
const card = "min-w-0 rounded-2xl border border-white/10 bg-white/[0.03] p-3 sm:p-5";

/** Réponse de /compare/insights exploitable (protège la page d'une réponse partielle) */
export const isInsights = (value: unknown): value is ComparisonInsights => {
  const data = value as ComparisonInsights | null;
  return !!data && typeof data === "object" && !!data.moments?.hourly && !!data.tops?.tracks && !!data.habits?.a && !!data.continuity;
};

const periodQuery = (selection: Selection, period: "a" | "b") => dayPeriodQuery(selection[`start_${period}`], selection[`end_${period}`]);

/** Image (ronde pour un artiste), ou l'icône du type quand il n'y en a pas */
export function Thumb({ item, type }: { item: { image?: string | null }; type: ItemType }) {
  const shape = type === "artist" ? "rounded-full" : "rounded-md";
  return item.image
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={item.image} alt="" loading="lazy" className={`size-10 shrink-0 bg-white/5 object-cover ${shape}`} />
    : <span aria-hidden="true" className={`grid size-10 shrink-0 place-items-center bg-white/5 text-gray-400 ${shape}`}>{ITEM_ICONS[type]}</span>;
}

// Artiste ou album sous un élément : lien vers sa fiche sur la même période (style du profil), texte seul sans identifiant
export function SubLink({ type, id, period, title, children }: { type: "artist" | "album"; id?: number | null; period: string; title: string; children: ReactNode }) {
  if (id == null) return <>{children}</>;
  return (
    <Link href={itemDetailPath(type, id, period)} title={title}
      className="transition-colors underline-offset-2 decoration-1 hover:text-white hover:underline focus-visible:text-white focus-visible:underline focus-visible:outline-none">
      {children}
    </Link>
  );
}

/** Nom (lien vers la fiche) et, dessous, « artiste · album » cliquables comme sur le profil */
function ItemName({ item, type, period }: { item: InsightItem; type: ItemType; period: string }) {
  const { t: { ranking } } = useLanguage();
  const album = type === "track" ? item.album : null;
  return (
    <span className="flex min-w-0 flex-col">
      <Link href={itemDetailPath(type, item.id, period)} className="truncate text-sm hover:text-vert focus-visible:text-vert focus-visible:outline-none">{item.name}</Link>
      {type !== "artist" && (item.artist || album) && (
        <span className="truncate text-xs text-gray-400">
          {item.artist && <SubLink type="artist" id={item.artist_id} period={period} title={ranking.seeArtist}>{item.artist}</SubLink>}
          {album && <span className="italic text-white/50">
            {item.artist ? " · " : ""}
            <SubLink type="album" id={item.album_id} period={period} title={ranking.seeAlbum}>{album}</SubLink>
          </span>}
        </span>
      )}
    </span>
  );
}

function SectionTitle({ id, title, intro, children }: { id: string; title: string; intro?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id={id} className="text-xl font-semibold">{title}</h2>
        {intro && <p className="mt-0.5 text-sm text-gray-400">{intro}</p>}
      </div>
      {children}
    </div>
  );
}

/** Top 5 de A et de B côte à côte ; en B, un badge dit si l'élément est nouveau ou a gagné / perdu des places */
export function TopsSection({ tops, selection, type, onTypeChange }:
  { tops: ComparisonInsights["tops"]; selection: Selection; type: ItemType; onTypeChange: (type: ItemType) => void }) {
  const { t: { explore: dict, common: { locale } } } = useLanguage();
  // 2 chiffres significatifs : sur une longue période, même le n° 1 ne pèse souvent que 0,4 % des écoutes
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumSignificantDigits: 2 });
  const lists = tops[TOP_KEYS[type]];
  const maxShare = Math.max(0, ...PERIODS.flatMap(period => lists[period].map(item => item.share ?? 0))) || 1;

  const badge = (item: InsightItem) => {
    if (item.other_rank == null) return <span title={dict.newInTopHint} className="rounded-md bg-vert/15 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-vert">{dict.newInTop}</span>;
    const moved = item.other_rank - (item.rank ?? item.other_rank);
    if (moved === 0) return <span title={dict.rankSame} aria-label={dict.rankSame} className="rounded-md bg-white/5 px-1.5 py-0.5 text-xs font-semibold text-gray-400">=</span>;
    const label = moved > 0 ? dict.rankUp(moved) : dict.rankDown(-moved);
    return <span title={label} aria-label={label} className={`rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums ${moved > 0 ? "bg-vert/10 text-vert" : "bg-orange-300/10 text-orange-300"}`}>
      {moved > 0 ? "↑" : "↓"}{Math.abs(moved)}
    </span>;
  };

  return (
    <section aria-labelledby="comparison-tops-title" className="space-y-3">
      <SectionTitle id="comparison-tops-title" title={dict.topsTitle} intro={dict.topsIntro}>
        <IconSwitch value={type} onChange={onTypeChange}
          options={ITEM_TYPES.map(value => ({ value, label: dict.searchGroups[value], icon: ITEM_ICONS[value] }))}/>
      </SectionTitle>
      <div className="grid gap-3 md:grid-cols-2">
        {PERIODS.map((period) => {
          const query = periodQuery(selection, period);
          return (
            <div key={period} className={card}>
              <h3 className={`mb-2 text-sm font-semibold ${ACCENT[period]}`}>{period === "a" ? dict.periodA : dict.periodB}</h3>
              {lists[period].length === 0 ? <p className="text-sm text-gray-400">{dict.noPlays}</p> : (
                <ol aria-label={period === "a" ? dict.periodA : dict.periodB} className="divide-y divide-white/[0.07]">
                  {lists[period].map((item) => (
                    <li key={item.id} className="flex items-center gap-3 py-2">
                      <span className="w-4 shrink-0 text-right text-sm font-semibold tabular-nums text-gray-500">{item.rank}</span>
                      <Thumb item={item} type={type} />
                      <span className="min-w-0 flex-1"><ItemName item={item} type={type} period={query} /></span>
                      {period === "b" && badge(item)}
                      <span className="w-24 shrink-0 text-right sm:w-28">
                        <span className="relative block text-sm tabular-nums">{percent.format(item.share ?? 0)} <span className="sr-only">{dict.ofPlays}</span></span>
                        <span aria-hidden="true" className="mt-1 ml-auto block h-1 rounded-full bg-white/[0.06]">
                          <span className="block h-1 rounded-full" style={{ width: `${((item.share ?? 0) / maxShare) * 100}%`, background: COLORS[period] }} />
                        </span>
                        <span className="mt-0.5 block text-[11px] tabular-nums text-gray-500">{dict.searchPlays(item.plays)}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Part de B sur des titres déjà écoutés en A, titres abandonnés et nouveaux favoris */
export function ContinuitySection({ continuity, selection }: { continuity: ComparisonInsights["continuity"]; selection: Selection }) {
  const { t: { explore: dict, common: { locale } } } = useLanguage();
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  const lists = [
    { key: "dropped", title: dict.dropped, hint: dict.droppedHint, items: continuity.dropped, period: "a" as const,
      icon: <TrendingDown size={17} className="text-orange-300" aria-hidden="true" /> },
    { key: "new", title: dict.newFavorites, hint: dict.newFavoritesHint, items: continuity.new_favorites, period: "b" as const,
      icon: <Sparkles size={17} className="text-vert" aria-hidden="true" /> },
  ];
  const kept = continuity.kept_share;
  return (
    <section aria-labelledby="comparison-continuity-title" className="space-y-3">
      <SectionTitle id="comparison-continuity-title" title={dict.continuityTitle} />
      <div className="grid gap-3 lg:grid-cols-3">
        <div className={`${card} flex flex-col justify-center`}>
          <p className="text-4xl font-bold tabular-nums text-white">{kept == null ? "—" : percent.format(kept)}</p>
          <p className="mt-1 text-sm text-gray-300">{dict.keptShare}</p>
          {/* A gauche la part déjà connue (bleu, comme A), à droite la part nouvelle */}
          {kept != null && <span aria-hidden="true" className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full">
            <span className="rounded-l-full bg-blue-300" style={{ width: `${kept * 100}%` }} />
            <span className="flex-1 rounded-r-full bg-vert" />
          </span>}
          <p className="mt-3 text-xs text-gray-400">{dict.commonTracks(continuity.common_tracks)}</p>
        </div>
        {lists.map(({ key, title, hint, items, period, icon }) => (
          <div key={key} className={card}>
            <h3 className="flex items-center gap-2 font-semibold">{icon}{title}</h3>
            <p className="mb-2 text-xs text-gray-400">{hint}</p>
            {items.length === 0 ? <p className="text-sm text-gray-400">{dict.nothingHere}</p> : (
              <ul aria-label={title} className="divide-y divide-white/[0.07]">
                {items.map((item) => (
                  <li key={item.id} className="flex items-center gap-3 py-2">
                    <Thumb item={item} type="track" />
                    <span className="min-w-0 flex-1"><ItemName item={item} type="track" period={periodQuery(selection, period)} /></span>
                    <span className={`shrink-0 text-xs tabular-nums ${ACCENT[period]}`}>{dict.searchPlays(item.plays)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

const SLOTS = [["night", 0, 6], ["morning", 6, 12], ["afternoon", 12, 18], ["evening", 18, 24]] as const;
const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const shares = (values: number[]) => {
  const total = values.reduce((sum, value) => sum + value, 0);
  return values.map(value => total ? value / total : 0);
};

/** Où la part des écoutes de B progresse le plus par rapport à A (créneau de 6 h ou jour de la semaine) */
export function momentsHighlight(moments: ComparisonInsights["moments"], view: "hour" | "day") {
  const { a, b } = view === "hour" ? moments.hourly : moments.weekdays;
  if (!a.some(Boolean) || !b.some(Boolean)) return null;
  const [shareA, shareB] = [shares(a), shares(b)];
  const groups = view === "hour"
    ? SLOTS.map(([key, start, end]) => ({ key, a: shareA.slice(start, end).reduce((s, v) => s + v, 0), b: shareB.slice(start, end).reduce((s, v) => s + v, 0) }))
    : WEEKDAYS.map((key, index) => ({ key, a: shareA[index], b: shareB[index] }));
  const best = groups.reduce((top, group) => group.b - group.a > top.b - top.a ? group : top);
  // En dessous de 3 points d'écart, la répartition est considérée comme identique
  return best.b - best.a < 0.03 ? { same: true as const } : { same: false as const, ...best };
}

export function MomentsSection({ moments }: { moments: ComparisonInsights["moments"] }) {
  const { t: { explore: dict, common: { locale } } } = useLanguage();
  const [view, setView] = useState<"hour" | "day">("hour");
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  const hourName = new Intl.DateTimeFormat(locale, { hour: "numeric", timeZone: "UTC" });
  const dayName = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const { a, b } = view === "hour" ? moments.hourly : moments.weekdays;
  const [shareA, shareB] = [shares(a), shares(b)];
  // 1er juin 2026 : un lundi, premier jour de la semaine renvoyée par l'API
  const label = (index: number) => view === "hour" ? hourName.format(Date.UTC(2026, 5, 1, index)) : dayName.format(Date.UTC(2026, 5, 1 + index));
  const data = a.map((_, index) => ({ label: label(index), a: shareA[index], b: shareB[index], countA: a[index], countB: b[index] }));
  const highlight = momentsHighlight(moments, view);
  const when = highlight && !highlight.same
    ? (view === "hour" ? dict.slots[highlight.key as keyof typeof dict.slots] : dict.weekdayWhen[highlight.key as keyof typeof dict.weekdayWhen])
    : null;

  return (
    <section aria-labelledby="comparison-moments-title" className={`${card} space-y-4 lg:col-span-7`}>
      <SectionTitle id="comparison-moments-title" title={dict.momentsTitle} intro={dict.momentsIntro}>
        <IconSwitch value={view} onChange={setView} options={[
          { value: "hour", label: dict.byHour, icon: <Clock size={16}/> },
          { value: "day", label: dict.byWeekday, icon: <CalendarDays size={16}/> },
        ]}/>
      </SectionTitle>
      {highlight && <p className="rounded-xl bg-white/[0.04] px-3 py-2 text-sm text-gray-200">
        {highlight.same ? dict.momentsSame : <>
          {dict.momentsLead} <strong className="font-semibold text-vert">{when}</strong>
          {" — "}{percent.format(highlight.b)} {dict.momentsVersus} {percent.format(highlight.a)} {dict.inA}.
        </>}
      </p>}
      <div className="flex gap-4 text-xs text-gray-300">
        {PERIODS.map(period => <span key={period} className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: COLORS[period] }} />
          {period === "a" ? dict.periodA : dict.periodB}
        </span>)}
      </div>
      <div className="h-56 min-w-0 sm:h-64">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} barGap={2} margin={{ left: 0, right: 8, top: 4 }}>
            <CartesianGrid stroke="#ffffff14" vertical={false} />
            <XAxis dataKey="label" stroke="#9ca3af" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} tickMargin={8}
              interval={view === "hour" ? 2 : 0} />
            <YAxis stroke="#9ca3af" tickLine={false} axisLine={false} tick={{ fontSize: 11 }} width={40}
              tickFormatter={(value: number) => percent.format(value)} />
            <Tooltip cursor={{ fill: "#ffffff0d" }}
              formatter={(value, name, item) => {
                const count = name === "a" ? item.payload.countA : item.payload.countB;
                return [`${percent.format(Number(value))} · ${dict.searchPlays(count)}`, name === "a" ? dict.periodA : dict.periodB];
              }}
              contentStyle={{ background: "#151515", border: "1px solid #ffffff20", borderRadius: 12 }} />
            {PERIODS.map(period => <Bar key={period} dataKey={period} fill={COLORS[period]} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

const deltaStyle = (change: number) => change > 0 ? "bg-vert/10 text-vert" : change < 0 ? "bg-orange-300/10 text-orange-300" : "bg-white/5 text-gray-400";

/** Découvertes, concentration, écoute complète et sessions de A et B, avec l'écart */
export function HabitsSection({ habits }: { habits: PeriodPair<ComparisonHabits> }) {
  const { t: { explore: dict, common: { locale } } } = useLanguage();
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  const number = new Intl.NumberFormat(locale);
  const signed = new Intl.NumberFormat(locale, { signDisplay: "exceptZero", maximumFractionDigits: 0 });
  const shareRow = (label: string, key: "discovery_share" | "top10_share" | "completion") => ({
    label, a: habits.a[key], b: habits.b[key], format: (v: number) => percent.format(v),
    delta: (d: number) => `${signed.format(d * 100)} ${dict.points}`, scale: 1,
  });
  const rows = [
    shareRow(dict.discoveryShare, "discovery_share"),
    shareRow(dict.top10Share, "top10_share"),
    shareRow(dict.completion, "completion"),
    { label: dict.sessions, a: habits.a.sessions, b: habits.b.sessions, format: (v: number) => number.format(v), delta: (d: number) => signed.format(d), scale: 0 },
    { label: dict.avgSession, a: habits.a.avg_session_ms, b: habits.b.avg_session_ms,
      format: (v: number) => formatDuration(v / 60000, locale), delta: (d: number) => formatDurationDelta(d / 60000, locale), scale: 0 },
  ];
  return (
    <section aria-labelledby="comparison-habits-title" className={`${card} space-y-3 lg:col-span-5`}>
      <SectionTitle id="comparison-habits-title" title={dict.habitsTitle} intro={dict.habitsIntro} />
      <table aria-labelledby="comparison-habits-title" className="w-full text-left text-xs sm:text-sm">
        <thead className="text-[11px] uppercase tracking-wider text-gray-400">
          <tr>
            <td />
            <th scope="col" className="px-1.5 pb-2 text-right font-semibold text-blue-300"><abbr title={dict.periodA} className="no-underline">A</abbr></th>
            <th scope="col" className="px-1.5 pb-2 text-right font-semibold text-vert"><abbr title={dict.periodB} className="no-underline">B</abbr></th>
            <th scope="col" className="pb-2 pl-1.5 text-right font-semibold"><abbr title={dict.difference} className="no-underline">Δ</abbr></th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, a, b, format, delta, scale }) => {
            // Parts : barres sur 100 % ; nombres et durées : à l'échelle du plus grand des deux
            const max = scale || Math.max(a ?? 0, b ?? 0) || 1;
            return (
              <tr key={label} className="border-t border-white/[0.07]">
                <th scope="row" className="py-2.5 pr-2 font-normal text-gray-300">
                  {label}
                  <span aria-hidden="true" className="mt-1.5 grid max-w-40 gap-0.5">
                    <span className="h-1 rounded-full bg-blue-300/80" style={{ width: `${((a ?? 0) / max) * 100}%` }} />
                    <span className="h-1 rounded-full bg-vert/80" style={{ width: `${((b ?? 0) / max) * 100}%` }} />
                  </span>
                </th>
                <td className="px-1.5 text-right tabular-nums text-blue-300">{a == null ? "—" : format(a)}</td>
                <td className="px-1.5 text-right tabular-nums text-vert">{b == null ? "—" : format(b)}</td>
                <td className="pl-1.5 text-right">
                  {a != null && b != null && <span className={`inline-block whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums ${deltaStyle(Math.round((b - a) * (scale ? 100 : 1)))}`}>{delta(b - a)}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
