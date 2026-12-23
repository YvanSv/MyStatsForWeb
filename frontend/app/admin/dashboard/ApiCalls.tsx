"use client";

import { useEffect, useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { API_ENDPOINTS } from "@/app/constants/routes";
import { useLanguage } from "@/app/context/languageContext";
import { useAsyncData } from "@/app/hooks/useAsyncData";
import { apiRequest } from "@/app/services/api";

/** Réponse de GET /admin/kpi/api-calls (backend app/admin/kpi.py). */
export type ApiCalls = {
  hours: number;
  providers: string[];
  series: ({ minute: string; wait_ms: number | null; max_wait_ms: number | null } & Record<string, number | string | null>)[];
  totals: { provider: string; calls: number; errors: number; rate_limited: number; peak: number }[];
  endpoints: { provider: string; endpoint: string; calls: number; errors: number; rate_limited: number }[];
  users: { user: string; email: string | null; calls: number; errors: number; rate_limited: number; by_provider: Record<string, number>; tasks: number; avg_wait_ms: number | null }[];
  queue: { tasks: number; avg_wait_ms: number | null; max_wait_ms: number | null; avg_run_ms: number | null;
    by_task: { task: string; tasks: number; avg_wait_ms: number; max_wait_ms: number; avg_run_ms: number }[] };
};

/** Réponse de GET /admin/kpi/api-queue : files en direct. */
export type ApiQueue = {
  queues: { queue: string; waiting_count: number; oldest_wait_s: number | null;
    running: { task: string; email: string | null; seconds: number } | null;
    waiting: { task: string; email: string | null; seconds: number }[] }[];
};

const WINDOWS = [1, 6, 24];
const LIVE_INTERVAL = 2000;
const STATS_INTERVAL = 60000;
const LIVE_HISTORY = 60; // 60 relevés de 2 s : les 2 dernières minutes
// Ordre fixe, une couleur par API quelle que soit la sélection (validé : scripts/validate_palette.js, mode sombre)
const PROVIDER_COLORS: Record<string, string> = { spotify: "#17A84B", musicbrainz: "#2596BE", coverartarchive: "#a855f7", soundcharts: "#D08408" };
const OTHER_COLOR = "#9ca3af";
const PROVIDER_NAMES: Record<string, string> = { spotify: "Spotify", musicbrainz: "MusicBrainz", coverartarchive: "Cover Art Archive", soundcharts: "Soundcharts" };
const providerName = (provider: string) => PROVIDER_NAMES[provider] ?? provider;
const providerColor = (provider: string) => PROVIDER_COLORS[provider] ?? OTHER_COLOR;

const CARD = "rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5";
const TOOLTIP = { contentStyle: { background: "#151515", border: "1px solid #ffffff20", borderRadius: 12 }, labelStyle: { color: "#e5e7eb" }, itemStyle: { color: "#e5e7eb" } };
const segment = (active: boolean) =>
  `min-h-9 rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-vert ${active ? "bg-vert text-black" : "text-gray-300 hover:bg-white/10"}`;
const asUtc = (value: string) => new Date(/[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`);

function useDurations() {
  const { t } = useLanguage();
  const locale = t.common.locale;
  return useMemo(() => {
    const ms = new Intl.NumberFormat(locale, { style: "unit", unit: "millisecond", maximumFractionDigits: 0 });
    const s = new Intl.NumberFormat(locale, { style: "unit", unit: "second", maximumFractionDigits: 1 });
    return (value: number | null | undefined) => value == null ? "—" : value < 1000 ? ms.format(value) : s.format(value / 1000);
  }, [locale]);
}

export default function ApiCallsSection() {
  const { t } = useLanguage();
  const dict = t.admin.kpi.api;
  const [hours, setHours] = useState(1);
  const [user, setUser] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), STATS_INTERVAL);
    return () => clearInterval(timer);
  }, []);
  const query = new URLSearchParams({ hours: String(hours), ...(user ? { user } : {}) });
  const { data } = useAsyncData(() => apiRequest<ApiCalls>(`${API_ENDPOINTS.KPI_API_CALLS}?${query}`), [hours, user, tick]);
  // La liste des utilisateurs reste celle de la vue « Tous » pour pouvoir revenir en arrière
  const [knownUsers, setKnownUsers] = useState<ApiCalls["users"]>([]);
  if (data && !user && data.users !== knownUsers) setKnownUsers(data.users);

  return (
    <section aria-labelledby="kpi-api" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-t border-white/10 pt-6">
        <div>
          <h2 id="kpi-api" className="text-2xl font-bold">{dict.title}</h2>
          <p className="mt-1 text-sm text-gray-400">{dict.subtitle} · {dict.refreshed}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs text-gray-400">
            {dict.user}
            <select value={user} onChange={(event) => setUser(event.target.value)}
              className="max-w-56 rounded-lg border border-white/10 bg-bg2 px-2 py-2 text-sm text-white focus-visible:outline-2 focus-visible:outline-vert">
              <option value="">{dict.allUsers}</option>
              <option value="system">{dict.system}</option>
              {knownUsers.filter((row) => row.email).map((row) => <option key={row.user} value={row.user}>{row.email}</option>)}
            </select>
          </label>
          <div role="group" aria-label={dict.window} className="flex gap-1 rounded-xl border border-white/10 p-1">
            {WINDOWS.map((n) => <button key={n} type="button" aria-pressed={hours === n} onClick={() => setHours(n)} className={segment(hours === n)}>
              {dict.hours(n)}
            </button>)}
          </div>
        </div>
      </div>

      <LiveQueues />

      {data && <>
        <CallsChart data={data} />
        <ProviderTotals data={data} />
        <WaitChart data={data} />
        <div className="grid gap-6 lg:grid-cols-2">
          <Endpoints data={data} />
          <Tasks data={data} />
        </div>
        <Users data={data} />
      </>}
    </section>
  );
}

function CallsChart({ data }: { data: ApiCalls }) {
  const { t } = useLanguage();
  const dict = t.admin.kpi.api;
  const time = new Intl.DateTimeFormat(t.common.locale, { hour: "2-digit", minute: "2-digit" });
  const number = new Intl.NumberFormat(t.common.locale);
  const total = data.totals.reduce((sum, row) => sum + row.calls, 0);
  return (
    <section aria-labelledby="kpi-api-minute" className={CARD}>
      <h3 id="kpi-api-minute" className="mb-4 font-semibold">{dict.perMinute}</h3>
      {total === 0 ? <p className="py-16 text-center text-sm text-gray-400">{dict.noCalls}</p> : (
        <div className="h-72" data-testid="kpi-api-chart">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data.series} margin={{ left: 0, right: 12, top: 8 }}>
              <CartesianGrid stroke="#ffffff14" vertical={false} />
              <XAxis dataKey="minute" stroke="#9ca3af" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} tickMargin={10} minTickGap={40}
                tickFormatter={(value: string) => time.format(asUtc(value))} />
              <YAxis stroke="#9ca3af" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} tickMargin={8} width={40} allowDecimals={false} />
              <Tooltip {...TOOLTIP} cursor={{ stroke: "#ffffff26", strokeDasharray: "4 4" }}
                labelFormatter={(value) => time.format(asUtc(String(value)))}
                formatter={(value, name) => [number.format(Number(value)), providerName(String(name))]} />
              <Legend formatter={(value) => <span className="text-xs text-gray-300">{providerName(String(value))}</span>} iconType="circle" iconSize={8} />
              {data.providers.map((provider) => <Area key={provider} dataKey={provider} name={provider} stackId="calls" type="stepAfter"
                stroke={providerColor(provider)} strokeWidth={2} fill={providerColor(provider)} fillOpacity={0.25} isAnimationActive={false} />)}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

function ProviderTotals({ data }: { data: ApiCalls }) {
  const { t } = useLanguage();
  const dict = t.admin.kpi.api;
  const number = new Intl.NumberFormat(t.common.locale);
  if (!data.totals.length) return null;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {data.totals.map((row) => <div key={row.provider} className={CARD}>
        <p className="flex items-center gap-2 text-xs uppercase tracking-wide text-gray-400">
          <span className="size-2 rounded-full" style={{ background: providerColor(row.provider) }} aria-hidden="true" />{providerName(row.provider)}
        </p>
        <p className="mt-1 text-3xl font-black tabular-nums text-white">{number.format(row.calls)}</p>
        <dl className="mt-2 grid grid-cols-3 gap-1 text-xs">
          <div><dt className="text-gray-500">{dict.peak}</dt><dd className="tabular-nums text-gray-200">{number.format(row.peak)}</dd></div>
          <div><dt className="text-gray-500">{dict.errors}</dt><dd className="tabular-nums text-gray-200">{number.format(row.errors)}</dd></div>
          <div><dt className="text-gray-500">429</dt><dd className="tabular-nums text-gray-200">{number.format(row.rate_limited)}</dd></div>
        </dl>
      </div>)}
    </div>
  );
}

/** Une seule mesure (attente moyenne, en secondes) : l'attente max et la durée moyenne sont des chiffres à côté. */
function WaitChart({ data }: { data: ApiCalls }) {
  const { t } = useLanguage();
  const dict = t.admin.kpi.api;
  const duration = useDurations();
  const time = new Intl.DateTimeFormat(t.common.locale, { hour: "2-digit", minute: "2-digit" });
  const q = data.queue;
  return (
    <section aria-labelledby="kpi-api-wait" className={CARD}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 id="kpi-api-wait" className="font-semibold">{dict.wait}</h3>
          <p className="mt-1 max-w-xl text-xs text-gray-400">{dict.waitHint}</p>
        </div>
        <dl className="grid grid-cols-3 gap-4 text-right">
          {([[dict.avgWait, duration(q.avg_wait_ms)], [dict.maxWait, duration(q.max_wait_ms)], [dict.avgRun, duration(q.avg_run_ms)]] as const).map(([label, value]) =>
            <div key={label} className="flex flex-col-reverse"><dt className="text-xs text-gray-400">{label}</dt><dd className="text-xl font-black tabular-nums text-white">{value}</dd></div>)}
        </dl>
      </div>
      {!q.tasks ? <p className="py-10 text-center text-sm text-gray-400">{dict.noCalls}</p> : (
        <div className="h-56" data-testid="kpi-wait-chart">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data.series} margin={{ left: 0, right: 12, top: 8 }}>
              <CartesianGrid stroke="#ffffff14" vertical={false} />
              <XAxis dataKey="minute" stroke="#9ca3af" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} tickMargin={10} minTickGap={40}
                tickFormatter={(value: string) => time.format(asUtc(value))} />
              <YAxis stroke="#9ca3af" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} tickMargin={8} width={48}
                tickFormatter={(value: number) => duration(value)} />
              <Tooltip {...TOOLTIP} cursor={{ stroke: "#ffffff26", strokeDasharray: "4 4" }}
                labelFormatter={(value) => time.format(asUtc(String(value)))}
                formatter={(value, _name, item) => [`${duration(Number(value))} · ${dict.maxWait.toLowerCase()} ${duration(item.payload.max_wait_ms)}`, dict.waitSeries]} />
              <Line dataKey="wait_ms" stroke={PROVIDER_COLORS.spotify} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false}
                activeDot={{ r: 4, stroke: "#080808", strokeWidth: 2 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

/** Relevé toutes les 2 s : appel en cours, appels en attente (tâche, demandeur, ancienneté) et courbe des 2 dernières minutes. */
function LiveQueues() {
  const { t } = useLanguage();
  const dict = t.admin.kpi.api;
  const duration = useDurations();
  const [snapshot, setSnapshot] = useState<ApiQueue | null>(null);
  const [history, setHistory] = useState<Record<string, number>[]>([]);
  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const next = await apiRequest<ApiQueue>(API_ENDPOINTS.KPI_API_QUEUE);
        if (cancelled) return;
        setSnapshot(next);
        setHistory((prev) => [...prev, Object.fromEntries(next.queues.map((q) => [q.queue, q.waiting_count]))].slice(-LIVE_HISTORY));
      } catch { /* relevé suivant */ }
    };
    poll();
    const timer = setInterval(poll, LIVE_INTERVAL);
    return () => { cancelled = true; clearInterval(timer); };
  }, []);

  return (
    <section aria-labelledby="kpi-api-live" className={CARD}>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="kpi-api-live" className="flex items-center gap-2 font-semibold">
          <span className="size-2 animate-pulse rounded-full bg-vert" aria-hidden="true" />{dict.live}
        </h3>
        <p className="text-xs text-gray-400">{dict.liveHint}</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {(snapshot?.queues ?? []).map((q) => <div key={q.queue} className="rounded-xl bg-white/[0.04] p-4" data-testid={`queue-${q.queue}`}>
          <div className="flex items-baseline justify-between gap-3">
            <p className="flex items-center gap-2 font-semibold">
              <span className="size-2 rounded-full" style={{ background: providerColor(q.queue) }} aria-hidden="true" />{providerName(q.queue)}
            </p>
            <p className="text-sm text-gray-300"><span className="text-2xl font-black tabular-nums text-white">{q.waiting_count}</span> {dict.waiting.toLowerCase()}</p>
          </div>
          <p className="mt-2 text-xs text-gray-400">
            {q.running ? <>{dict.running} : <span className="font-mono text-gray-200">{q.running.task}</span> · {q.running.email ?? dict.nobody} · {duration(q.running.seconds * 1000)}</> : dict.idle}
          </p>
          {q.oldest_wait_s != null && <p className="text-xs text-gray-400">{dict.oldest} : {duration(q.oldest_wait_s * 1000)}</p>}
          <div className="mt-3 h-12" aria-label={dict.history}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={history} margin={{ top: 2, bottom: 0, left: 0, right: 0 }}>
                <YAxis hide allowDecimals={false} domain={[0, (max: number) => Math.max(1, max)]} />
                <Area dataKey={q.queue} type="stepAfter" stroke={providerColor(q.queue)} strokeWidth={2} fill={providerColor(q.queue)} fillOpacity={0.2} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          {q.waiting.length > 0 && <ol className="mt-3 max-h-40 space-y-1 overflow-y-auto text-xs">
            {q.waiting.map((item, index) => <li key={index} className="flex justify-between gap-3 text-gray-300">
              <span className="truncate"><span className="font-mono text-gray-200">{item.task}</span> · {item.email ?? dict.nobody}</span>
              <span className="shrink-0 tabular-nums text-gray-400">{duration(item.seconds * 1000)}</span>
            </li>)}
          </ol>}
        </div>)}
      </div>
    </section>
  );
}

function Endpoints({ data }: { data: ApiCalls }) {
  const { t } = useLanguage();
  const dict = t.admin.kpi.api;
  const number = new Intl.NumberFormat(t.common.locale);
  return (
    <section aria-labelledby="kpi-api-endpoints" className={CARD}>
      <h3 id="kpi-api-endpoints" className="mb-3 font-semibold">{dict.endpoints}</h3>
      {!data.endpoints.length ? <p className="text-sm text-gray-400">{dict.noCalls}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-gray-400">
              <tr><th scope="col" className="px-2 py-2 font-medium">{dict.endpoint}</th><th scope="col" className="px-2 py-2 text-right font-medium">{dict.calls}</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">{dict.errors}</th><th scope="col" className="px-2 py-2 text-right font-medium">429</th></tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {data.endpoints.map((row) => <tr key={`${row.provider}${row.endpoint}`}>
                <td className="px-2 py-1.5"><span className="mr-2 inline-block size-2 rounded-full" style={{ background: providerColor(row.provider) }} aria-label={providerName(row.provider)} />
                  <span className="font-mono text-xs text-gray-200">{row.endpoint}</span></td>
                <td className="px-2 py-1.5 text-right tabular-nums">{number.format(row.calls)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{number.format(row.errors)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{number.format(row.rate_limited)}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Tasks({ data }: { data: ApiCalls }) {
  const { t } = useLanguage();
  const dict = t.admin.kpi.api;
  const duration = useDurations();
  const number = new Intl.NumberFormat(t.common.locale);
  return (
    <section aria-labelledby="kpi-api-tasks" className={CARD}>
      <h3 id="kpi-api-tasks" className="mb-3 font-semibold">{dict.byTask}</h3>
      {!data.queue.by_task.length ? <p className="text-sm text-gray-400">{dict.noCalls}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-gray-400">
              <tr><th scope="col" className="px-2 py-2 font-medium">{dict.task}</th><th scope="col" className="px-2 py-2 text-right font-medium">{dict.tasks}</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">{dict.avgWait}</th><th scope="col" className="px-2 py-2 text-right font-medium">{dict.maxWait}</th>
                <th scope="col" className="px-2 py-2 text-right font-medium">{dict.avgRun}</th></tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {data.queue.by_task.map((row) => <tr key={row.task}>
                <td className="px-2 py-1.5 font-mono text-xs text-gray-200">{row.task}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{number.format(row.tasks)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{duration(row.avg_wait_ms)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{duration(row.max_wait_ms)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{duration(row.avg_run_ms)}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Users({ data }: { data: ApiCalls }) {
  const { t } = useLanguage();
  const dict = t.admin.kpi.api;
  const duration = useDurations();
  const number = new Intl.NumberFormat(t.common.locale);
  if (!data.users.length) return null;
  return (
    <section aria-labelledby="kpi-api-users" className={CARD}>
      <h3 id="kpi-api-users" className="mb-3 font-semibold">{dict.byUser}</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-gray-400">
            <tr>
              <th scope="col" className="px-2 py-2 font-medium">{t.admin.kpi.columns.email}</th>
              {data.providers.map((provider) => <th key={provider} scope="col" className="px-2 py-2 text-right font-medium">{providerName(provider)}</th>)}
              <th scope="col" className="px-2 py-2 text-right font-medium">{dict.errors}</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">429</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">{dict.spotifyTasks}</th>
              <th scope="col" className="px-2 py-2 text-right font-medium">{dict.avgWait}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {data.users.map((row) => <tr key={row.user} className="hover:bg-white/[0.03]">
              <td className="px-2 py-1.5 text-white">{row.email ?? <span className="text-gray-400">{dict.system}</span>}</td>
              {data.providers.map((provider) => <td key={provider} className="px-2 py-1.5 text-right tabular-nums">{number.format(row.by_provider[provider] ?? 0)}</td>)}
              <td className="px-2 py-1.5 text-right tabular-nums">{number.format(row.errors)}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{number.format(row.rate_limited)}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{number.format(row.tasks)}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{duration(row.avg_wait_ms)}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </section>
  );
}
