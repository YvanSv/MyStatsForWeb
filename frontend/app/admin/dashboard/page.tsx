"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowLeft, ChartColumn } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { API_ENDPOINTS, FRONT_ROUTES } from "@/app/constants/routes";
import { useLanguage } from "@/app/context/languageContext";
import { useAsyncData } from "@/app/hooks/useAsyncData";
import { apiRequest } from "@/app/services/api";
import ApiCallsSection from "./ApiCalls";

/** Réponse de GET /admin/kpi (voir backend app/admin/kpi.py) : agrégats, et l'email pour seule donnée personnelle. */
export type Kpi = {
  days: number;
  totals: Record<"users" | "signups" | "active_users" | "visitors" | "page_views" | "spotify_linked" | "importers" | "playlist_creators", number>;
  activity: { dau: number; wau: number; mau: number };
  daily: { date: string; active_users: number; visitors: number; page_views: number; signups: number }[];
  features: { name: string; count: number; users: number }[];
  pages: { path: string; views: number; users: number }[];
  funnel: { step: "users" | "spotify_linked" | "imported" | "playlist_created" | "active_7d"; users: number }[];
  users: { email: string; first_seen: string | null; last_seen: string | null; events: number; page_views: number; spotify: boolean; imports: number }[];
};

type Metric = keyof Kpi["daily"][number] & ("active_users" | "visitors" | "page_views" | "signups");

const PERIODS = [7, 30, 90, 365];
const METRICS: Metric[] = ["active_users", "visitors", "page_views", "signups"];
const TOTALS: (keyof Kpi["totals"])[] = ["users", "signups", "active_users", "visitors", "page_views", "spotify_linked", "importers", "playlist_creators"];
const CARD = "rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5";
const GREEN = "#1DD05D";
const segment = (active: boolean) =>
  `min-h-9 rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-vert ${active ? "bg-vert text-black" : "text-gray-300 hover:bg-white/10"}`;

// Les dates du backend sont en UTC sans fuseau
const asUtc = (value: string) => new Date(/[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`);

export default function AdminDashboardPage() {
  const { t } = useLanguage();
  const dict = t.admin.kpi;
  const [days, setDays] = useState(30);
  const { data, loading, error, retry } = useAsyncData(() => apiRequest<Kpi>(`${API_ENDPOINTS.KPI}?days=${days}`), [days]);

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href={FRONT_ROUTES.ADMIN} className="mb-2 inline-flex items-center gap-1 text-sm text-gray-400 hover:text-vert">
            <ArrowLeft size={16} aria-hidden="true" />{dict.back}
          </Link>
          <h1 className="flex items-center gap-3 text-3xl font-bold"><ChartColumn className="size-8 text-vert" aria-hidden="true" />{dict.title}</h1>
          <p className="mt-1 text-sm text-gray-400">{dict.subtitle}</p>
        </div>
        <div role="group" aria-label={dict.period} className="flex gap-1 rounded-xl border border-white/10 p-1">
          {PERIODS.map((n) => <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)} className={segment(days === n)}>
            {dict.days(n)}
          </button>)}
        </div>
      </header>

      {error != null && !loading ? (
        <div role="alert" className={`${CARD} text-center`}>
          <p className="text-gray-300">{dict.failed}</p>
          <button type="button" onClick={retry} className="mt-3 rounded-lg border border-white/15 px-4 py-2 text-sm hover:bg-white/10">{dict.retry}</button>
        </div>
      ) : !data ? (
        <p role="status" className="text-gray-400">{dict.loading}</p>
      ) : (
        <Dashboard data={data} />
      )}

      <ApiCallsSection />
    </main>
  );
}

function Dashboard({ data }: { data: Kpi }) {
  const { t } = useLanguage();
  const dict = t.admin.kpi;
  const locale = t.common.locale;
  const number = useMemo(() => new Intl.NumberFormat(locale), [locale]);

  return (
    <>
      <section aria-label={dict.title} className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {TOTALS.map((key) => <div key={key} className={CARD}>
          <p className="text-xs uppercase tracking-wide text-gray-400">{dict.totals[key]}</p>
          <p className="mt-1 text-3xl font-black tabular-nums text-white">{number.format(data.totals[key])}</p>
          <p className="text-xs text-gray-500">{dict.totalsHint[key]}</p>
        </div>)}
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <section aria-labelledby="kpi-activity" className={CARD}>
          <h2 id="kpi-activity" className="mb-3 font-semibold">{dict.activity}</h2>
          <dl className="grid grid-cols-3 gap-2 text-center">
            {(["dau", "wau", "mau"] as const).map((key) => <div key={key} className="flex flex-col-reverse rounded-xl bg-white/[0.04] p-3">
              <dt className="text-xs text-gray-400">{dict[key]}</dt>
              <dd className="text-2xl font-black tabular-nums text-white">{number.format(data.activity[key])}</dd>
            </div>)}
          </dl>
        </section>
        <Funnel data={data} />
      </div>

      <DailyChart daily={data.daily} />

      <div className="grid gap-6 lg:grid-cols-2">
        <BarList title={dict.features} id="kpi-features" empty={dict.empty}
          rows={data.features.map((f) => ({ key: f.name, label: dict.featureNames[f.name] ?? f.name, value: f.count,
            detail: `${dict.uses(f.count)} · ${dict.usersCount(f.users)}` }))} />
        <BarList title={dict.pages} id="kpi-pages" empty={dict.empty} mono
          rows={data.pages.map((p) => ({ key: p.path, label: p.path, value: p.views,
            detail: `${number.format(p.views)} ${dict.views} · ${dict.usersCount(p.users)}` }))} />
      </div>

      <UsersTable users={data.users} />
    </>
  );
}

/** Une seule mesure à la fois (jamais deux échelles sur un axe) : on choisit laquelle au-dessus du graphe. */
function DailyChart({ daily }: { daily: Kpi["daily"] }) {
  const { t } = useLanguage();
  const dict = t.admin.kpi;
  const locale = t.common.locale;
  const [metric, setMetric] = useState<Metric>("active_users");
  const number = new Intl.NumberFormat(locale);
  const dayLabel = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const longLabel = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const total = daily.reduce((sum, day) => sum + day[metric], 0);

  return (
    <section aria-labelledby="kpi-daily" className={CARD}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id="kpi-daily" className="font-semibold">{dict.daily}</h2>
        <div role="group" aria-label={dict.daily} className="flex flex-wrap gap-1 rounded-xl border border-white/10 p-1">
          {METRICS.map((key) => <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)} className={segment(metric === key)}>
            {dict.metrics[key]}
          </button>)}
        </div>
      </div>
      {total === 0 ? <p className="py-16 text-center text-sm text-gray-400">{dict.empty}</p> : (
        <div className="h-64" data-testid="kpi-daily-chart">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={daily} margin={{ left: 0, right: 12, top: 8 }}>
              <defs>
                <linearGradient id="kpi-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={GREEN} stopOpacity={0.25} />
                  <stop offset="100%" stopColor={GREEN} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="#ffffff14" vertical={false} />
              <XAxis dataKey="date" stroke="#9ca3af" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} tickMargin={10} minTickGap={24}
                tickFormatter={(value: string) => dayLabel.format(asUtc(value))} />
              <YAxis stroke="#9ca3af" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} tickMargin={8} width={40} allowDecimals={false}
                tickFormatter={(value: number) => number.format(value)} />
              <Tooltip labelFormatter={(value) => longLabel.format(asUtc(String(value)))}
                formatter={(value) => [number.format(Number(value)), dict.metrics[metric]]}
                cursor={{ stroke: "#ffffff26", strokeDasharray: "4 4" }}
                contentStyle={{ background: "#151515", border: "1px solid #ffffff20", borderRadius: 12 }} labelStyle={{ color: "#e5e7eb" }} itemStyle={{ color: "#e5e7eb" }} />
              <Area type="monotone" dataKey={metric} stroke={GREEN} strokeWidth={2} fill="url(#kpi-fill)" isAnimationActive={false}
                dot={daily.length === 1} activeDot={{ r: 4, stroke: "#080808", strokeWidth: 2 }} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

/** Étapes de l'activation, chacune en part des comptes (la barre pleine = tous les utilisateurs). */
function Funnel({ data }: { data: Kpi }) {
  const { t } = useLanguage();
  const dict = t.admin.kpi;
  const percent = new Intl.NumberFormat(t.common.locale, { style: "percent", maximumFractionDigits: 0 });
  const base = data.funnel[0]?.users || 0;
  return (
    <section aria-labelledby="kpi-funnel" className={`${CARD} lg:col-span-2`}>
      <h2 id="kpi-funnel" className="mb-3 font-semibold">{dict.funnel}</h2>
      <ol className="space-y-2.5">
        {data.funnel.map((step) => {
          const share = base ? step.users / base : 0;
          return <li key={step.step}>
            <div className="mb-1 flex justify-between gap-3 text-sm">
              <span className="text-gray-300">{dict.funnelSteps[step.step]}</span>
              <span className="tabular-nums text-white">{step.users} <span className="text-gray-400">· {percent.format(share)}</span></span>
            </div>
            <div className="h-2 rounded bg-white/[0.06]">
              <div className="h-2 rounded bg-vert" style={{ width: `${share * 100}%` }} />
            </div>
          </li>;
        })}
      </ol>
    </section>
  );
}

function BarList({ title, id, rows, empty, mono = false }: {
  title: string; id: string; empty: string; mono?: boolean;
  rows: { key: string; label: string; value: number; detail: string }[];
}) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <section aria-labelledby={id} className={CARD}>
      <h2 id={id} className="mb-3 font-semibold">{title}</h2>
      {rows.length === 0 ? <p className="text-sm text-gray-400">{empty}</p> : (
        <ul className="space-y-2.5">
          {rows.map((row) => <li key={row.key} title={row.detail}>
            <div className="mb-1 flex justify-between gap-3 text-sm">
              <span className={`truncate text-gray-300 ${mono ? "font-mono text-xs leading-5" : ""}`}>{row.label}</span>
              <span className="shrink-0 text-xs text-gray-400">{row.detail}</span>
            </div>
            <div className="h-2 rounded bg-white/[0.06]">
              <div className="h-2 rounded bg-vert" style={{ width: `${(row.value / max) * 100}%` }} />
            </div>
          </li>)}
        </ul>
      )}
    </section>
  );
}

function UsersTable({ users }: { users: Kpi["users"] }) {
  const { t } = useLanguage();
  const dict = t.admin.kpi;
  const [filter, setFilter] = useState("");
  const date = new Intl.DateTimeFormat(t.common.locale, { dateStyle: "medium", timeStyle: "short" });
  const shown = users.filter((user) => user.email.toLowerCase().includes(filter.trim().toLowerCase()));
  const when = (value: string | null) => value ? date.format(asUtc(value)) : dict.never;
  return (
    <section aria-labelledby="kpi-users" className={CARD}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="kpi-users" className="font-semibold">{dict.users} <span className="text-sm font-normal text-gray-400">({users.length})</span></h2>
        <input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={dict.searchEmail} aria-label={dict.searchEmail}
          className="w-full rounded-full border border-white/10 bg-white/[0.035] px-4 py-2 text-sm text-white outline-none placeholder:text-gray-400 focus:border-vert sm:w-64" />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-gray-400">
            <tr>{(Object.keys(dict.columns) as (keyof typeof dict.columns)[]).map((key) =>
              <th key={key} scope="col" className={`px-2 py-2 font-medium ${key === "email" || key.endsWith("seen") ? "" : "text-right"}`}>{dict.columns[key]}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {shown.map((user) => <tr key={user.email} className="hover:bg-white/[0.03]">
              <td className="px-2 py-2 text-white">{user.email}</td>
              <td className="px-2 py-2 text-gray-300">{when(user.first_seen)}</td>
              <td className="px-2 py-2 text-gray-300">{when(user.last_seen)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{user.events}</td>
              <td className="px-2 py-2 text-right tabular-nums">{user.page_views}</td>
              <td className="px-2 py-2 text-right">{user.spotify ? dict.yes : dict.no}</td>
              <td className="px-2 py-2 text-right tabular-nums">{user.imports}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>
  );
}
