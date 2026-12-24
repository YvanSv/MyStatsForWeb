"use client";

import Link from "next/link";
import { Suspense, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDownRight, ArrowLeftRight, ArrowRight, ArrowUpRight, CalendarDays, ChartNoAxesCombined } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import ProtectedRoute from "@/app/components/auth/ProtectedRoute";
import { API_ENDPOINTS } from "@/app/constants/routes";
import { useLanguage } from "@/app/context/languageContext";
import { useCachedData } from "@/app/hooks/useCachedData";
import { formatDuration, formatDurationDelta } from "@/app/services/duration";
import { useCurrentUserId } from "@/app/context/authContext";
import { apiRequest } from "@/app/services/api";
import { track } from "@/app/services/analytics";
import { dateAtUtc, journalPath, todayLocal, dayPeriodQuery, type Comparison, type ComparisonDay, type ComparisonInsights } from "@/app/services/explore";
import { itemDetailPath } from "@/app/services/url";
import { MetricSwitch } from "@/app/profile/dashboard/[id]/MetricSwitch";
import { IconSwitch } from "@/app/components/small_elements/IconSwitch";
import { ContinuitySection, HabitsSection, ITEM_ICONS, ITEM_TYPES, isInsights, MomentsSection, TopsSection } from "./insights";

const DAY_MS = 86400000;
const KEYS = ["start_a", "end_a", "start_b", "end_b"] as const;
type Selection = Record<typeof KEYS[number], string>;

const PERIODS = ["a", "b"] as const;

function listeningTotals(days: ComparisonDay[]) {
  const ms = days.reduce((sum, day) => sum + day.ms, 0);
  const plays = days.reduce((sum, day) => sum + day.plays, 0);
  return { minutes: ms / 60000, plays, activeDays: days.filter(day => day.plays > 0).length };
}
const PERIOD_STYLE = {
  a: { panel: "border-blue-300/25 bg-blue-300/[0.05]", accent: "text-blue-300", icon: "bg-blue-300/10", stroke: "#93c5fd" },
  b: { panel: "border-vert/25 bg-vert/[0.05]", accent: "text-vert", icon: "bg-vert/10", stroke: "#1dd05d" },
};

// Hausse en vert, baisse en orange (comme les hausses et baisses en bas de page), stable en gris
const deltaStyle = (change: number) => change > 0 ? "bg-vert/10 text-vert" : change < 0 ? "bg-orange-300/10 text-orange-300" : "bg-white/5 text-gray-400";

const shiftDate = (date: string, days: number) => new Date(dateAtUtc(date).getTime() + days * DAY_MS).toISOString().slice(0, 10);
const isDate = (value: string | null): value is string => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = dateAtUtc(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
const periodDays = (start: string, end: string) => (dateAtUtc(end).getTime() - dateAtUtc(start).getTime()) / DAY_MS + 1;
const validPeriod = (start: string, end: string) =>
  isDate(start) && isDate(end) && start >= "0001-01-01" && end < "9999-12-31"
  && start <= end && periodDays(start, end) <= 3660;

function previousYear(value: string) {
  const date = dateAtUtc(value);
  const month = date.getUTCMonth();
  date.setUTCFullYear(date.getUTCFullYear() - 1);
  if (date.getUTCMonth() !== month) date.setUTCDate(0);
  return date.toISOString().slice(0, 10);
}

export default function ComparePage() {
  const skeleton = <div className="mx-auto my-8 h-64 w-full max-w-7xl rounded-2xl bg-white/5 motion-safe:animate-pulse" />;
  return <ProtectedRoute skeleton={skeleton}><Suspense fallback={skeleton}><CompareContent /></Suspense></ProtectedRoute>;
}

function CompareContent() {
  const params = useSearchParams();
  const { t: { explore: dict } } = useLanguage();
  const initialEnd = params.get("end_b");
  const endB = isDate(initialEnd) ? initialEnd : todayLocal();
  const initialStart = params.get("start_b");
  const startB = isDate(initialStart) ? initialStart : shiftDate(endB, -6);
  const span = Math.max(1, periodDays(startB, endB));
  const defaults = { start_a: shiftDate(startB, -span), end_a: shiftDate(startB, -1), start_b: startB, end_b: endB };
  const selection = Object.fromEntries(KEYS.map((key) => {
    const date = params.get(key);
    return [key, isDate(date) ? date : defaults[key]];
  })) as Selection;
  const query = new URLSearchParams(selection).toString();
  // ?type=artist : ouvre les hausses et baisses sur ce type (lien « +11 écoutes » de l'artiste en hausse de l'accueil)
  const typeParam = params.get("type");
  const initialType = ITEM_TYPES.find((type) => type === typeParam) ?? "track";

  return <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
    <header>
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{dict.comparison}</h1>
      <p className="mt-1 text-sm text-gray-400">{dict.compareIntro}</p>
    </header>
    <PeriodForm key={`form:${query}`} selection={selection} />
    <ComparisonResults key={`results:${query}`} selection={selection} query={query} initialType={initialType} />
  </main>;
}

const PRESET_DAYS = [7, 30, 90, 365];

function PeriodForm({ selection }: { selection: Selection }) {
  const { t: { explore: dict, common: { locale } } } = useLanguage();
  const [draft, setDraft] = useState(selection);
  const [formError, setFormError] = useState(false);
  const formatDays = new Intl.NumberFormat(locale, { style: "unit", unit: "day", unitDisplay: "long" });
  const dirty = KEYS.some((key) => draft[key] !== selection[key]);

  function apply(next: Selection) {
    if (PERIODS.some(period => !validPeriod(next[`start_${period}`], next[`end_${period}`]))) {
      setFormError(true);
      return;
    }
    setFormError(false);
    setDraft(next);
    track("compare_apply");
    const url = new URL(window.location.href);
    url.search = new URLSearchParams(next).toString();
    window.history.replaceState(null, "", url);
  }

  const validB = validPeriod(draft.start_b, draft.end_b);
  const previousPeriod = (start: string, end: string) => ({ start_a: shiftDate(start, -periodDays(start, end)), end_a: shiftDate(start, -1) });
  const sameLastYear = (start: string, end: string) => ({ start_a: previousYear(start), end_a: previousYear(end) });
  // B = les n derniers jours jusqu'à aujourd'hui, A = les n jours d'avant
  const lastDays = (n: number) => {
    const end = todayLocal();
    const start = shiftDate(end, -(n - 1));
    return { ...previousPeriod(start, end), start_b: start, end_b: end };
  };
  const matches = (target: Partial<Selection>) => Object.entries(target).every(([key, value]) => draft[key as keyof Selection] === value);
  const chip = (active: boolean) => `min-h-9 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-vert disabled:opacity-40 ${
    active ? "border-vert/60 bg-vert/15 text-vert" : "border-white/10 text-gray-300 hover:border-white/25 hover:bg-white/[0.06] hover:text-white"}`;

  const fields = (period: typeof PERIODS[number]) => {
    const label = period === "a" ? dict.periodA : dict.periodB;
    const style = PERIOD_STYLE[period];
    const days = periodDays(draft[`start_${period}`], draft[`end_${period}`]);
    return (
      <fieldset className={`min-w-0 rounded-xl border p-3 sm:p-4 ${style.panel}`}>
        <legend className="sr-only">{label}</legend>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className={`flex items-center gap-2.5 font-semibold ${style.accent}`} aria-hidden="true">
            <span className={`grid size-8 place-items-center rounded-lg ${style.icon}`}><CalendarDays size={16} /></span>
            {label}
          </div>
          {days > 0 && <span className="rounded-full bg-black/25 px-2.5 py-1 text-xs tabular-nums text-gray-300">{formatDays.format(days)}</span>}
        </div>
        <div className="grid gap-2 min-[380px]:grid-cols-2 sm:gap-3">
          {(["start", "end"] as const).map((boundary) => {
            const key = `${boundary}_${period}` as const;
            return (
              <label key={key} className="grid min-w-0 gap-1.5 text-xs font-medium text-gray-300">
                {dict[boundary]}
                <input name={key} type="date" required value={draft[key]}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setDraft((current) => ({ ...current, [key]: value }));
                  }}
                  className="block h-11 w-full min-w-0 appearance-none rounded-lg border border-white/15 bg-bg1 px-2 text-sm tabular-nums text-white transition-colors [color-scheme:dark] hover:border-white/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vert sm:px-3" />
              </label>
            );
          })}
        </div>
      </fieldset>
    );
  };

  return (
    <form className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.025] p-3 sm:p-4" onSubmit={(event) => {
      event.preventDefault();
      apply(draft);
    }}>
      {/* A ⇄ B : sur grand écran, les deux périodes côte à côte avec l'inversion au milieu */}
      <div className="grid items-center gap-2 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:gap-3">
        {fields("a")}
        <div className="flex justify-center">
          <button type="button" aria-label={dict.swapPeriods} title={dict.swapPeriods}
            disabled={!validB || !validPeriod(draft.start_a, draft.end_a)}
            onClick={() => apply({ start_a: draft.start_b, end_a: draft.end_b, start_b: draft.start_a, end_b: draft.end_a })}
            className="grid size-10 place-items-center rounded-full border border-white/15 bg-bg1 text-gray-300 transition-colors hover:border-vert/60 hover:text-vert focus-visible:outline-2 focus-visible:outline-vert disabled:opacity-40">
            <ArrowLeftRight size={17} aria-hidden="true" className="rotate-90 lg:rotate-0" />
          </button>
        </div>
        {fields("b")}
      </div>

      <div className="flex flex-col gap-3 border-t border-white/10 pt-3 lg:flex-row lg:items-center">
        <div role="group" aria-label={dict.recentPresets} className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs font-medium text-gray-400">{dict.recentPresets}</span>
          {PRESET_DAYS.map((n) => {
            const target = lastDays(n);
            return <button key={n} type="button" aria-pressed={matches(target)} className={chip(matches(target))} onClick={() => apply(target)}>
              {dict.lastDays(n)}
            </button>;
          })}
        </div>
        <div role="group" aria-label={dict.compareWith} className="flex flex-wrap items-center gap-1.5 lg:border-l lg:border-white/10 lg:pl-3">
          <span className="mr-1 text-xs font-medium text-gray-400">{dict.compareWith}</span>
          {([[dict.previousComparisonPeriod, previousPeriod], [dict.samePeriodLastYear, sameLastYear]] as const).map(([label, shortcut]) => {
            const target = validB ? shortcut(draft.start_b, draft.end_b) : {};
            const active = validB && matches(target);
            return <button key={label} type="button" disabled={!validB} aria-pressed={active} className={chip(active)}
              onClick={() => apply({ ...draft, ...target })}>{label}</button>;
          })}
        </div>
        <button type="submit" disabled={!dirty}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-vert px-5 text-sm font-semibold text-bg1 transition-colors hover:bg-vert/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vert disabled:cursor-default disabled:bg-white/10 disabled:text-gray-400 lg:ml-auto">
          <ChartNoAxesCombined size={17} aria-hidden="true" />{dict.apply}
        </button>
      </div>
      {formError && <p role="alert" className="text-sm text-amber-300">{dict.periodLimit}</p>}
    </form>
  );
}

// Artiste ou album sous un élément : lien vers sa fiche sur la même période (style du profil), texte seul sans identifiant
function SubLink({ type, id, period, title, children }: { type: "artist" | "album"; id?: number | null; period: string; title: string; children: ReactNode }) {
  if (id == null) return <>{children}</>;
  return (
    <Link href={itemDetailPath(type, id, period)} title={title}
      className="transition-colors underline-offset-2 decoration-1 hover:text-white hover:underline focus-visible:text-white focus-visible:underline focus-visible:outline-none">
      {children}
    </Link>
  );
}

function ComparisonResults({ selection, query, initialType = "track" }: { selection: Selection; query: string; initialType?: (typeof ITEM_TYPES)[number] }) {
  const { t: { explore: dict, common: { locale }, ranking } } = useLanguage();
  const userId = useCurrentUserId();
  const { data, loading, error, retry } = useCachedData(userId, `compare:${query}`, () => apiRequest<Comparison>(`${API_ENDPOINTS.COMPARISON}?${query}`));
  // Aspects complémentaires (moments, tops, habitudes, continuité) : chargés à part pour ne pas retarder le graphe
  const extra = useCachedData(userId, `compare-insights:${query}`, () => apiRequest<ComparisonInsights>(`${API_ENDPOINTS.COMPARISON_INSIGHTS}?${query}`));
  const insights = isInsights(extra.data) ? extra.data : null;
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const signedNumber = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, signDisplay: "exceptZero" });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" });
  const [itemType, setItemType] = useState<(typeof ITEM_TYPES)[number]>(initialType);
  const [chartMetric, setChartMetric] = useState<"minutes" | "streams">("minutes");

  if (loading) return (
    <div role="status" className="h-96 rounded-2xl border border-white/10 bg-white/[0.035] motion-safe:animate-pulse">
      <span className="sr-only">{dict.loading}</span>
    </div>
  );
  if (error != null && !data) return <p role="status" className="rounded-xl border border-amber-300/20 bg-amber-300/5 p-4 text-sm text-amber-300">{dict.failed} <button type="button" className="underline" onClick={retry}>{dict.retry}</button></p>;
  if (!data) return null;

  const chartValue = (point: ComparisonDay | undefined) => {
    if (!point) return null;
    return chartMetric === "minutes" ? point.ms / 60000 : point.plays;
  };
  const series = Array.from({ length: Math.max(data.a.length, data.b.length) }, (_, index) => ({
    day: index + 1,
    a: chartValue(data.a[index]),
    b: chartValue(data.b[index]),
  }));
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });

  const totals = { a: listeningTotals(data.a), b: listeningTotals(data.b) };
  const average = (value: number, period: typeof PERIODS[number]) =>
    value / periodDays(selection[`start_${period}`], selection[`end_${period}`]);
  // Durées en « 2 h 05 » plutôt qu'en centaines de minutes ; les autres mesures restent des nombres
  const metrics: { label: string; a: number; b: number; duration?: boolean }[] = [
    { label: dict.minutesPerDay, a: average(totals.a.minutes, "a"), b: average(totals.b.minutes, "b"), duration: true },
    { label: dict.playsPerDay, a: average(totals.a.plays, "a"), b: average(totals.b.plays, "b") },
    { label: dict.activeDays, a: totals.a.activeDays, b: totals.b.activeDays },
  ];
  if (data.distinct) {
    for (const [key, label] of [
      ["tracks", dict.distinctTracks], ["albums", dict.distinctAlbums], ["artists", dict.distinctArtists],
    ] as const) {
      metrics.push({ label, a: data.distinct.a[key], b: data.distinct.b[key] });
    }
  }
  if (data.discoveries) {
    for (const [key, label] of [
      ["tracks", dict.discoveredTracks], ["albums", dict.discoveredAlbums], ["artists", dict.discoveredArtists],
    ] as const) {
      metrics.push({ label, a: data.discoveries.a[key], b: data.discoveries.b[key] });
    }
  }

  const changes = { artist: data, track: data.track_changes, album: data.album_changes };
  // Type affiché : celui choisi s'il est disponible, sinon les artistes (toujours présents)
  const activeType = changes[itemType] ? itemType : "artist";
  const currentChanges = changes[activeType] ?? data;
  // Emplacement d'une section complémentaire : squelette au chargement, rien en cas d'échec (le reste de la page suffit)
  const extraSlot = (node: (value: ComparisonInsights) => ReactNode, height = "h-72") => insights ? node(insights)
    : extra.loading ? <div aria-hidden="true" className={`${height} rounded-2xl border border-white/10 bg-white/[0.035] motion-safe:animate-pulse`} />
    : null;

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-12">
      <section aria-labelledby="comparison-chart-title" className="min-w-0 space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-3 sm:p-5 lg:col-span-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="comparison-chart-title" className="text-lg font-semibold">
            {chartMetric === "minutes" ? dict.minutesPerDay : dict.playsPerDay}
          </h2>
          {/* Même bascule à icônes que le dashboard et les pages détail */}
          <MetricSwitch value={chartMetric} onChange={setChartMetric}/>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 sm:gap-3">
          {PERIODS.map((period) => {
            const start = selection[`start_${period}`];
            const end = selection[`end_${period}`];
            const style = PERIOD_STYLE[period];
            return (
              <Link key={period} title={dict.journal} href={journalPath(start, end)}
                className={`group relative min-w-0 rounded-xl border p-3 pr-9 transition-colors hover:border-current focus-visible:outline-2 focus-visible:outline-offset-2 sm:p-4 sm:pr-10 ${style.panel} ${style.accent}`}>
                <span className="text-sm font-semibold">{period === "a" ? dict.periodA : dict.periodB}</span>
                <ArrowRight size={16} aria-hidden="true" className="absolute right-3 top-3 transition-transform motion-safe:group-hover:translate-x-0.5 sm:right-4 sm:top-4" />
                <p className="text-xs text-gray-300">{date.formatRange(dateAtUtc(start), dateAtUtc(end))}</p>
                <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <p className="text-2xl font-bold tabular-nums text-white">{formatDuration(totals[period].minutes, locale)}</p>
                  <p className="text-xs tabular-nums text-gray-400">{number.format(totals[period].plays)} {dict.plays.toLowerCase()}</p>
                  {/* B par rapport à A, en part du temps d'écoute total */}
                  {period === "b" && totals.a.minutes > 0 && (() => {
                    const change = (totals.b.minutes - totals.a.minutes) / totals.a.minutes;
                    return <span title={dict.vsA} className={`rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums ${deltaStyle(change)}`}>
                      {percent.format(change)} <span className="sr-only">{dict.vsA}</span>
                    </span>;
                  })()}
                </div>
              </Link>
            );
          })}
        </div>
        <div className="h-64 min-w-0 sm:h-72 lg:h-80">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series} margin={{ left: 0, right: 12, top: 8 }}>
              <CartesianGrid stroke="#ffffff14" vertical={false} />
              <XAxis dataKey="day" stroke="#9ca3af" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} tickMargin={10} tickFormatter={(value) => `${dict.day} ${value}`} />
              <YAxis stroke="#9ca3af" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} tickMargin={8} width={50}
                tickFormatter={(value: number) => chartMetric !== "minutes" ? number.format(value)
                  : value >= 60 ? `${number.format(value / 60)} h` : `${number.format(value)} min`} />
              <Tooltip labelFormatter={(value) => `${dict.day} ${value}`} formatter={(value, _, item) => {
                const period = item.dataKey;
                const point = period === "a" || period === "b" ? data[period][item.payload.day - 1] : undefined;
                return point
                  ? `${formatDuration(point.ms / 60000, locale)} · ${number.format(point.plays)} ${dict.plays.toLowerCase()}`
                  : number.format(Number(value));
              }}
                cursor={{ stroke: "#ffffff26", strokeDasharray: "4 4" }}
                contentStyle={{ background: "#151515", border: "1px solid #ffffff20", borderRadius: 12 }} />
              {PERIODS.map((period) => <Line key={period} dataKey={period} name={period === "a" ? dict.periodA : dict.periodB}
                stroke={PERIOD_STYLE[period].stroke} strokeWidth={2.5} dot={series.length === 1} isAnimationActive={false} />)}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>
      <section aria-labelledby="comparison-summary-title" className="min-w-0 space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3 sm:p-5 lg:col-span-4">
        <h2 id="comparison-summary-title" className="text-lg font-semibold">{dict.comparisonSummary}</h2>
        <table aria-labelledby="comparison-summary-title" className="w-full text-left text-xs sm:text-sm">
          <thead className="text-[11px] uppercase tracking-wider text-gray-400">
            <tr>
              <td />
              <th scope="col" className="px-1.5 pb-2 text-right font-semibold text-blue-300"><abbr title={dict.periodA} className="no-underline">A</abbr></th>
              <th scope="col" className="px-1.5 pb-2 text-right font-semibold text-vert"><abbr title={dict.periodB} className="no-underline">B</abbr></th>
              <th scope="col" className="pb-2 pl-1.5 text-right font-semibold"><abbr title={dict.difference} className="no-underline">Δ</abbr></th>
            </tr>
          </thead>
          <tbody>
            {metrics.map(({ label, a, b, duration }) => {
              const max = Math.max(a, b) || 1;
              return (
                <tr key={label} className="border-t border-white/[0.07]">
                  <th scope="row" className="py-2.5 pr-2 font-normal text-gray-300">
                    {label}
                    {/* Barres A et B à la même échelle : l'écart se voit d'un coup d'œil */}
                    <span aria-hidden="true" className="mt-1.5 grid max-w-40 gap-0.5">
                      <span className="h-1 rounded-full bg-blue-300/80" style={{ width: `${(a / max) * 100}%` }} />
                      <span className="h-1 rounded-full bg-vert/80" style={{ width: `${(b / max) * 100}%` }} />
                    </span>
                  </th>
                  <td className="px-1.5 text-right tabular-nums text-blue-300">{duration ? formatDuration(a, locale) : number.format(a)}</td>
                  <td className="px-1.5 text-right tabular-nums text-vert">{duration ? formatDuration(b, locale) : number.format(b)}</td>
                  <td className="pl-1.5 text-right" title={a ? percent.format((b - a) / a) : undefined}>
                    <span className={`inline-block whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums ${deltaStyle(b - a)}`}>{duration ? formatDurationDelta(b - a, locale) : signedNumber.format(b - a)}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      </div>
      {extraSlot((value) => <TopsSection tops={value.tops} selection={selection} type={itemType} onTypeChange={setItemType} />)}
      <section className="space-y-3" aria-labelledby="comparison-changes-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="comparison-changes-title" className="text-xl font-semibold">{dict.changesByType}</h2>
          <IconSwitch value={activeType} onChange={setItemType}
            options={ITEM_TYPES.filter(type => changes[type]).map(type => ({ value: type, label: dict.searchGroups[type], icon: ITEM_ICONS[type] }))}/>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {(["up", "down"] as const).map((direction) => <div key={direction} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <h3 className="mb-3 flex items-center gap-2 font-semibold">
              {direction === "up" ? <ArrowUpRight size={17} className="text-vert" aria-hidden="true" /> : <ArrowDownRight size={17} className="text-orange-300" aria-hidden="true" />}
              {direction === "up" ? dict.rises : dict.falls}
            </h3>
            {currentChanges[direction].length === 0 ? <p className="text-sm text-gray-400">{dict.noChanges}</p> : <ul className="divide-y divide-white/10">
              {currentChanges[direction].map((item) => {
                // Les fiches s'ouvrent sur la période où l'élément a le plus été écouté
                const period = direction === "up"
                  ? dayPeriodQuery(selection.start_b, selection.end_b)
                  : dayPeriodQuery(selection.start_a, selection.end_a);
                return <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <div className="flex min-w-0 flex-col">
                  <Link className="min-w-0 wrap-anywhere hover:text-vert" href={itemDetailPath(activeType, item.id, period)}>{item.name}</Link>
                  {/* Comme sur le profil : « artiste · album » (album en italique, plus discret), chacun cliquable */}
                  {activeType !== "artist" && (item.artist || (activeType === "track" && item.album)) && (
                    <span className="truncate text-xs text-gray-400">
                      {item.artist && <SubLink type="artist" id={item.artist_id} period={period} title={ranking.seeArtist}>{item.artist}</SubLink>}
                      {activeType === "track" && item.album && (
                        <span className="italic text-white/50">
                          {item.artist ? " · " : ""}
                          <SubLink type="album" id={item.album_id} period={period} title={ranking.seeAlbum}>{item.album}</SubLink>
                        </span>
                      )}
                    </span>
                  )}
                </div>
                <span className="flex shrink-0 items-center gap-2 tabular-nums text-gray-300">
                  <span>{number.format(item.a)} → {number.format(item.b)}</span>
                  <span className={`rounded-md px-1.5 py-0.5 text-xs font-medium ${direction === "up" ? "bg-vert/10 text-vert" : "bg-orange-300/10 text-orange-300"}`}>
                    {item.delta > 0 ? "+" : ""}{number.format(item.delta)}
                  </span>
                </span>
              </li>;
              })}
            </ul>}
          </div>)}
        </div>
      </section>
      {extraSlot((value) => <ContinuitySection continuity={value.continuity} selection={selection} />, "h-56")}
      {extraSlot((value) => <div className="grid gap-6 lg:grid-cols-12">
        <MomentsSection moments={value.moments} />
        <HabitsSection habits={value.habits} />
      </div>, "h-80")}
    </>
  );
}
