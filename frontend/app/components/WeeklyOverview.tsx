import Link from "next/link";
import { ArrowRight, ChartNoAxesCombined, Clock3, ListOrdered, Sparkles, TrendingUp } from "lucide-react";
import { FRONT_ROUTES } from "../constants/routes";
import { useLanguage } from "../context/languageContext";
import type { WeeklyStats } from "../hooks/apiTypes";
import { itemDetailPath } from "../services/url";

const CARD = "min-w-0 rounded-2xl border border-white/10 bg-white/[0.035] p-4 sm:p-5";
const TITLE = "mb-4 flex items-center gap-2 text-sm font-semibold text-gray-200";
const LINK = "rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-vert";
// Boutons de la carte « Temps d'écoute » : même pastille pour les deux actions
const ACTION = "inline-flex w-fit items-center gap-2 rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-gray-200 outline-none transition-colors hover:border-vert/50 hover:text-vert focus-visible:ring-2 focus-visible:ring-vert";

export default function WeeklyOverview({ stats }: { stats: WeeklyStats | null | undefined }) {
  const { t } = useLanguage();
  const dict = t.home.weekly;
  const locale = t.common.locale;
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const signedNumber = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, signDisplay: "exceptZero" });
  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const dateLabel = (value: string) => date.format(new Date(`${value}T00:00:00Z`));
  const rankings = stats && new URLSearchParams({ date_min: stats.start_date, date_max: stats.end_date, sort: "total_minutes", direction: "desc" });
  // Période B = ces 7 jours ; la page de comparaison prend d'elle-même les 7 jours précédents comme période A
  const comparison = stats && new URLSearchParams({ start_b: stats.start_date, end_b: stats.end_date });

  return (
    <section aria-labelledby="weekly-overview-title" aria-busy={stats === undefined} className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-6 sm:pt-12">
      <header className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="weekly-overview-title" className="text-2xl font-bold tracking-tight sm:text-3xl">{dict.title}</h2>
        {stats && (
          <p className="text-sm text-gray-400">
            <time dateTime={stats.start_date}>{dateLabel(stats.start_date)}</time>
            {" – "}
            <time dateTime={stats.end_date}>{dateLabel(stats.end_date)}</time>
          </p>
        )}
      </header>

      {stats === undefined && (
        <div role="status" aria-label={dict.loading} className="grid gap-3 motion-safe:animate-pulse md:grid-cols-3">
          {Array.from({ length: 3 }, (_, index) => <div key={index} aria-hidden="true" className={`${CARD} h-40`} />)}
        </div>
      )}
      {stats === null && <p role="status" className={`${CARD} text-sm text-gray-400`}>{dict.unavailable}</p>}
      {stats && (
        <div className="grid gap-3 md:grid-cols-3">
          <div className={`${CARD} flex flex-col border-vert/25 bg-vert/[0.06]`}>
            <h3 className={TITLE}><Clock3 size={17} className="text-vert" aria-hidden="true" />{dict.listeningTime}</h3>
            <div className="flex flex-wrap items-baseline gap-2">
              <p className="text-3xl font-bold tabular-nums">{number.format(stats.minutes)} <span className="text-base text-gray-300">min</span></p>
              <span className="rounded-full bg-white/10 px-2 py-1 text-xs font-semibold tabular-nums text-gray-200">
                {signedNumber.format(stats.minutes - stats.previous_minutes)} min
              </span>
            </div>
            <p className="mt-1 text-sm text-gray-400">{number.format(stats.previous_minutes)} min · {dict.previousWeek}</p>
            <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
              <Link href={`${FRONT_ROUTES.MY_TRACKS}?${rankings}`} className={ACTION}>
                <ListOrdered size={14} aria-hidden="true" />{dict.viewTracks}
              </Link>
              <Link href={`${FRONT_ROUTES.MY_COMPARE}?${comparison}`} className={ACTION}>
                <ChartNoAxesCombined size={14} aria-hidden="true" />{dict.compareWeeks}
              </Link>
            </div>
          </div>

          <div className={CARD}>
            <h3 className={TITLE}><TrendingUp size={17} className="text-vert" aria-hidden="true" />{dict.risingArtist}</h3>
            {stats.rising_artist ? (
              <>
                <Link href={itemDetailPath("artist", stats.rising_artist.id)} className={`${LINK} inline-flex items-center gap-2 text-xl font-bold hover:text-vert`}>
                  <span className="min-w-0 wrap-anywhere">{stats.rising_artist.name}</span><ArrowRight size={16} className="shrink-0" aria-hidden="true" />
                </Link>
                <p className="mt-2 text-sm text-gray-400">
                  <span className="font-semibold text-vert">{dict.extraStreams(stats.rising_artist.extra_streams, number.format(stats.rising_artist.extra_streams))}</span>
                  {" "}{dict.comparedWithPreviousWeek}
                </p>
              </>
            ) : <p className="text-sm text-gray-400">{dict.noRisingArtist}</p>}
          </div>

          <div className={CARD}>
            <h3 className={TITLE}><Sparkles size={17} className="text-vert" aria-hidden="true" />{dict.discoveries}</h3>
            {stats.discoveries.length > 0 ? (
              <ul className="divide-y divide-white/10">
                {stats.discoveries.map((artist) => (
                  <li key={artist.id}>
                    <Link href={itemDetailPath("artist", artist.id)} className={`${LINK} flex items-center justify-between gap-2 py-2 text-sm font-semibold hover:text-vert`}>
                      <span className="min-w-0 wrap-anywhere">{artist.name}</span><ArrowRight size={14} className="shrink-0 text-gray-400" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-gray-400">{dict.noDiscoveries}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
