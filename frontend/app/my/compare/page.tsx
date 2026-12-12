"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import ProtectedRoute from "@/app/components/auth/ProtectedRoute";
import { API_ENDPOINTS } from "@/app/constants/routes";
import { useLanguage } from "@/app/context/languageContext";
import { useAsyncData } from "@/app/hooks/useAsyncData";
import { apiRequest } from "@/app/services/api";
import { dateAtUtc, journalPath, todayUtc, utcPeriodQuery, type Comparison } from "@/app/services/explore";
import { itemDetailPath } from "@/app/services/url";

const DAY_MS = 86400000;
const KEYS = ["start_a", "end_a", "start_b", "end_b"] as const;
const shiftDate = (date: string, days: number) => new Date(dateAtUtc(date).getTime() + days * DAY_MS).toISOString().slice(0, 10);
const isDate = (value: string | null): value is string => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(dateAtUtc(value).getTime());

export default function ComparePage() {
  const skeleton = <div className="mx-auto my-8 h-64 w-full max-w-6xl rounded-2xl bg-white/5 motion-safe:animate-pulse" />;
  return <ProtectedRoute skeleton={skeleton}><Suspense fallback={skeleton}><CompareContent /></Suspense></ProtectedRoute>;
}

function CompareContent() {
  const params = useSearchParams();
  const { t } = useLanguage();
  const dict = t.explore;
  const initialEnd = params.get("end_b");
  const endB = isDate(initialEnd) ? initialEnd : todayUtc();
  const initialStart = params.get("start_b");
  const startB = isDate(initialStart) ? initialStart : shiftDate(endB, -6);
  const span = Math.max(1, Math.round((dateAtUtc(endB).getTime() - dateAtUtc(startB).getTime()) / DAY_MS) + 1);
  const defaults = { start_a: shiftDate(startB, -span), end_a: shiftDate(startB, -1), start_b: startB, end_b: endB };
  const selection = Object.fromEntries(KEYS.map((key) => {
    const date = params.get(key);
    return [key, isDate(date) ? date : defaults[key]];
  })) as Record<typeof KEYS[number], string>;
  const query = new URLSearchParams(selection).toString();
  const { data, loading, error, retry } = useAsyncData(() => apiRequest<Comparison>(`${API_ENDPOINTS.COMPARISON}?${query}`), [query]);
  const [formError, setFormError] = useState(false);
  const number = new Intl.NumberFormat(t.common.locale, { maximumFractionDigits: 1 });
  const series = data ? Array.from({ length: Math.max(data.a.length, data.b.length) }, (_, index) => ({
    day: index + 1, a: data.a[index] ? data.a[index].ms / 60000 : null, b: data.b[index] ? data.b[index].ms / 60000 : null,
  })) : [];

  return <main className="mx-auto w-full max-w-6xl space-y-5 px-4 py-8 sm:px-6 lg:px-8">
    <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{dict.comparison}</h1>
    <form key={query} className="grid gap-3 rounded-2xl border border-white/10 bg-white/5 p-4 sm:grid-cols-2" onSubmit={(event) => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      const next = Object.fromEntries(KEYS.map((key) => [key, String(values.get(key))])) as typeof selection;
      for (const [start, end] of [[next.start_a, next.end_a], [next.start_b, next.end_b]]) {
        if (start > end || (dateAtUtc(end).getTime() - dateAtUtc(start).getTime()) / DAY_MS >= 3660) {
          setFormError(true);
          return;
        }
      }
      setFormError(false);
      const url = new URL(window.location.href);
      url.search = new URLSearchParams(next).toString();
      window.history.replaceState(null, "", url);
    }}>
      {(["a", "b"] as const).map((period) => <fieldset key={period} className="grid min-w-0 grid-cols-2 gap-2">
        <legend className="pb-2 text-sm font-semibold">{period === "a" ? dict.periodA : dict.periodB}</legend>
        {(["start", "end"] as const).map((boundary) => {
          const key = `${boundary}_${period}` as const;
          return <label key={key} className="grid min-w-0 gap-1 text-xs text-gray-300">{dict[boundary]}
            <input name={key} type="date" required defaultValue={selection[key]} className="min-h-10 w-full min-w-0 rounded-xl border border-white/15 bg-bg1 px-2 text-sm text-white [color-scheme:dark]" />
          </label>;
        })}
      </fieldset>)}
      {formError && <p role="alert" className="text-sm text-amber-300 sm:col-span-2">{dict.periodLimit}</p>}
      <button type="submit" className="w-fit rounded-xl bg-vert px-4 py-2 text-sm font-semibold text-bg1 sm:col-span-2">{dict.apply}</button>
    </form>
    {loading && <p role="status" className="text-sm text-gray-400">{dict.loading}</p>}
    {!loading && error != null && <p role="status" className="text-sm text-amber-300">{dict.failed} <button type="button" className="underline" onClick={retry}>{dict.retry}</button></p>}
    {data && !error && <>
      <section aria-label={dict.comparison} className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <div className="grid grid-cols-2 gap-2">
          {(["a", "b"] as const).map((period) => <Link key={period} className="rounded-xl bg-white/5 p-3 hover:bg-white/10"
            href={journalPath(selection[`start_${period}`], selection[`end_${period}`])}>
            <span className={period === "a" ? "text-blue-300" : "text-vert"}>{period === "a" ? dict.periodA : dict.periodB}</span>
            <p className="text-xl font-semibold tabular-nums">{number.format(data[period].reduce((sum, day) => sum + day.ms, 0) / 60000)} min</p>
            <p className="text-xs text-gray-400">{number.format(data[period].reduce((sum, day) => sum + day.plays, 0))} {dict.plays.toLowerCase()}</p>
          </Link>)}
        </div>
        <div className="h-64 min-w-0" aria-label={`${dict.minutes} · ${dict.day}`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series} margin={{ left: 0, right: 12, top: 8 }}>
              <CartesianGrid stroke="#ffffff14" vertical={false} />
              <XAxis dataKey="day" stroke="#9ca3af" tickFormatter={(value) => `${dict.day} ${value}`} />
              <YAxis stroke="#9ca3af" width={45} />
              <Tooltip labelFormatter={(value) => `${dict.day} ${value}`} formatter={(value) => `${number.format(Number(value))} min`}
                contentStyle={{ background: "#151515", border: "1px solid #444", borderRadius: 12 }} />
              <Legend />
              <Line dataKey="a" name={dict.periodA} stroke="#93c5fd" strokeWidth={2} dot={series.length === 1} isAnimationActive={false} />
              <Line dataKey="b" name={dict.periodB} stroke="#1dd05d" strokeWidth={2} dot={series.length === 1} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>
      <section className="space-y-3" aria-labelledby="artist-changes-title">
        <h2 id="artist-changes-title" className="text-xl font-semibold">{dict.changes}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {(["up", "down"] as const).map((direction) => <div key={direction} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <h3 className="mb-2 font-semibold">{direction === "up" ? dict.rises : dict.falls}</h3>
            {data[direction].length === 0 ? <p className="text-sm text-gray-400">{dict.noChanges}</p> : <ul className="divide-y divide-white/10">
              {data[direction].map((artist) => <li key={artist.id} className="flex justify-between gap-3 py-2 text-sm">
                <Link className="min-w-0 wrap-anywhere hover:text-vert" href={itemDetailPath("artist", artist.id, utcPeriodQuery(selection.start_b, selection.end_b))}>{artist.name}</Link>
                <span className="shrink-0 tabular-nums text-gray-300">{artist.a} → {artist.b} ({artist.delta > 0 ? "+" : ""}{artist.delta})</span>
              </li>)}
            </ul>}
          </div>)}
        </div>
      </section>
    </>}
  </main>;
}
