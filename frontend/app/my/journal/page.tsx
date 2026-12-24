"use client";

import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import ProtectedRoute from "@/app/components/auth/ProtectedRoute";
import { API_ENDPOINTS, FRONT_ROUTES } from "@/app/constants/routes";
import { useLanguage } from "@/app/context/languageContext";
import { useCachedData } from "@/app/hooks/useCachedData";
import { useCurrentUserId } from "@/app/context/authContext";
import { apiRequest } from "@/app/services/api";
import { dateAtUtc, SOURCE_NAMES, todayLocal, dayPeriodQuery, type JournalData } from "@/app/services/explore";
import { itemDetailPath } from "@/app/services/url";

const INPUT = "min-h-10 w-full min-w-0 rounded-xl border border-white/15 bg-bg1 px-2.5 text-sm text-white [color-scheme:dark] focus-visible:outline-2 focus-visible:outline-vert";
const ACTION = "inline-flex min-h-10 items-center justify-center rounded-xl border border-white/15 px-3 text-sm font-medium hover:border-vert/50 focus-visible:outline-2 focus-visible:outline-vert";
const FIELDS = ["track", "artist", "album", "start", "end", "provider"] as const;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (value: string | null) => value && datePattern.test(value) && Number.isFinite(dateAtUtc(value).getTime());

export default function JournalPage() {
  const skeleton = <div className="mx-auto my-8 h-64 w-full max-w-6xl rounded-2xl bg-white/5 motion-safe:animate-pulse" />;
  return <ProtectedRoute skeleton={skeleton}><Suspense fallback={skeleton}><JournalContent /></Suspense></ProtectedRoute>;
}

function JournalContent() {
  const params = useSearchParams();
  const { t } = useLanguage();
  const dict = t.explore;
  const locale = t.common.locale;
  const start = params.get("start") || "";
  const end = params.get("end") || "";
  const monthParam = params.get("month");
  const monthStart = validDay(monthParam) ? monthParam! : validDay(start) ? start : todayLocal();
  const month = `${monthStart.slice(0, 7)}-01`;
  const monthDate = dateAtUtc(month);
  const offset = (monthDate.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth() + 1, 0)).getUTCDate();
  const query = new URLSearchParams({ month });
  for (const key of [...FIELDS, "before"]) {
    const value = params.get(key);
    if (value) query.set(key, value);
  }
  const queryString = query.toString();
  // Le dernier journal vu pour ces filtres s'affiche tout de suite, la réponse fraîche le remplace
  const { data, loading, error, retry } = useCachedData(useCurrentUserId(), `journal:${queryString}`, () => apiRequest<JournalData>(`${API_ENDPOINTS.JOURNAL}?${queryString}`));
  const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  // Instant UTC renvoyé par le backend, affiché dans le fuseau du navigateur
  const timestamp = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" });
  const number = new Intl.NumberFormat(locale);
  const periodQuery = validDay(start) && validDay(end) && start <= end ? dayPeriodQuery(start, end) : "";

  const setQuery = (changes: Record<string, string>, push = false) => {
    const url = new URL(window.location.href);
    if (!push) url.searchParams.delete("before");
    for (const [key, value] of Object.entries(changes)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    if (push) window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  };

  const moveMonth = (delta: number) => {
    const date = new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth() + delta, 1));
    setQuery({ month: date.toISOString().slice(0, 10) });
  };

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{dict.journal}</h1>
      <form key={FIELDS.map((key) => params.get(key)).join("|")} className="grid grid-cols-2 gap-3 rounded-2xl border border-white/10 bg-white/5 p-4 md:grid-cols-3 2xl:grid-cols-6" onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        const next = Object.fromEntries(FIELDS.map((key) => [key, String(values.get(key) || "").trim()]));
        setQuery({ ...next, month: next.start ? `${next.start.slice(0, 7)}-01` : month });
      }}>
        {(["track", "artist", "album", "start", "end"] as const).map((field) => (
          <label key={field} className="grid min-w-0 gap-1 text-xs text-gray-300">
            {field === "track" ? dict.title : dict[field]}
            <input name={field} type={field === "start" || field === "end" ? "date" : "text"} maxLength={100}
              defaultValue={params.get(field) ?? ""} className={INPUT} />
          </label>
        ))}
        <label className="grid min-w-0 gap-1 text-xs text-gray-300">{dict.source}
          <select name="provider" defaultValue={params.get("provider") ?? ""} className={INPUT}>
            <option value="">{dict.allSources}</option>
            {Object.entries(SOURCE_NAMES).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
          </select>
        </label>
        <div className="col-span-full flex flex-wrap gap-2">
          <button type="submit" className={`${ACTION} bg-vert text-bg1`}>{dict.apply}</button>
          <Link className={ACTION} href={FRONT_ROUTES.MY_JOURNAL}>{dict.clear}</Link>
        </div>
      </form>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(16rem,20rem)_minmax(0,1fr)]">
        <section aria-labelledby="journal-calendar" className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 sm:p-4">
          <h2 id="journal-calendar" className="text-base font-semibold">{dict.calendar}</h2>
          <div className="my-3 flex items-center justify-between gap-2">
            <button type="button" className={ACTION} aria-label={dict.previous} onClick={() => moveMonth(-1)}><ChevronLeft size={16} aria-hidden="true" /></button>
            <p className="text-center text-sm font-semibold first-letter:uppercase">{monthLabel.format(monthDate)}</p>
            <button type="button" className={ACTION} aria-label={dict.next} onClick={() => moveMonth(1)}><ChevronRight size={16} aria-hidden="true" /></button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {Array.from({ length: 7 }, (_, index) => <span className="pb-1 text-[10px] text-gray-400" key={index}>{weekday.format(new Date(Date.UTC(2024, 0, index + 1)))}</span>)}
            {Array.from({ length: offset }, (_, index) => <span key={`gap-${index}`} />)}
            {Array.from({ length: days }, (_, index) => {
              const date = `${month.slice(0, 8)}${String(index + 1).padStart(2, "0")}`;
              const count = data?.calendar[date] ?? 0;
              const selected = date === start && date === end;
              return <button type="button" key={date} aria-pressed={selected} title={`${date} · ${number.format(count)} ${dict.plays.toLowerCase()}`}
                className={`flex min-h-10 min-w-0 flex-col items-center justify-center rounded-lg border text-xs tabular-nums hover:border-vert/50 focus-visible:outline-2 focus-visible:outline-vert ${selected ? "border-vert bg-vert/25 text-vert" : count ? "border-vert/15 bg-vert/10" : "border-white/10 text-gray-400"}`}
                onClick={() => setQuery({ start: date, end: date, month })}>
                <span>{index + 1}</span>{count > 0 && <span className="max-w-full truncate text-[9px] text-vert">{number.format(count)}</span>}
              </button>;
            })}
          </div>
        </section>

        <section aria-labelledby="journal-plays" aria-busy={loading} className="min-w-0 space-y-3">
          <h2 id="journal-plays" className="text-lg font-semibold">{dict.plays}</h2>
          {loading && <p role="status" className="text-sm text-gray-400">{dict.loading}</p>}
          {!loading && error != null && !data && <p role="status" className="text-sm text-amber-300">{dict.failed} <button type="button" className="ml-1 underline" onClick={retry}>{dict.retry}</button></p>}
          {!loading && data?.plays.length === 0 && <p className="text-sm text-gray-400">{dict.empty}</p>}
          {data && data.plays.length > 0 && <ul className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-white/[0.03] px-3 sm:px-4">
            {data.plays.map((play) => {
              const seconds = Math.round(play.ms_played / 1000);
              return <li key={play.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-3">
                <div className="min-w-0">
                  <Link href={itemDetailPath("track", play.track.id, periodQuery)} className="wrap-anywhere font-semibold hover:text-vert">{play.track.name || t.rankingcell.unknown}</Link>
                  <p className="flex flex-wrap gap-x-2 text-xs text-gray-400">
                    {play.artist && <Link href={itemDetailPath("artist", play.artist.id, periodQuery)} className="hover:text-white">{play.artist.name}</Link>}
                    {play.album && <Link href={itemDetailPath("album", play.album.id, periodQuery)} className="hover:text-white">{play.album.name}</Link>}
                  </p>
                </div>
                <span className="rounded-full bg-vert/10 px-2 py-1 text-xs tabular-nums text-vert">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
                <time dateTime={play.played_at} className="text-xs tabular-nums text-gray-400">{timestamp.format(new Date(play.played_at))}</time>
                <span className="text-right text-xs text-gray-400">{SOURCE_NAMES[play.provider] ?? play.provider}</span>
              </li>;
            })}
          </ul>}
          <div className="flex flex-wrap gap-2">
            {params.has("before") && <button type="button" className={ACTION} onClick={() => window.history.back()}>{dict.previous}</button>}
            {!loading && data?.next_cursor && <button type="button" className={ACTION} onClick={() => setQuery({ before: String(data.next_cursor) }, true)}>{dict.loadMore}</button>}
          </div>
        </section>
      </div>
    </main>
  );
}
