import { useLanguage } from "../../context/languageContext";
import { formatDuration } from "../../services/duration";
import { dateAtUtc } from "../../services/explore";

/** Barres des minutes de chaque jour ; le dernier jour (aujourd'hui) en vert plein */
export default function DailyChart({ days, className = "h-36" }: { days: { date: string; minutes: number }[]; className?: string }) {
  const { t } = useLanguage();
  const locale = t.common.locale;
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" });
  const longDay = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const shortDay = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const max = Math.max(1, ...days.map((day) => day.minutes));

  return (
    <ol aria-label={t.home.weekly.listeningTime} className={`grid grid-cols-7 items-end gap-2 ${className}`}>
      {days.map((day, index) => {
        const last = index === days.length - 1;
        const height = day.minutes > 0 ? Math.max(4, (day.minutes / max) * 100) : 0;
        const label = `${longDay.format(dateAtUtc(day.date))} : ${formatDuration(day.minutes, locale)}`;
        return (
          // Focalisable : l'infobulle s'affiche aussi au clavier
          <li key={day.date} tabIndex={0} className="group flex h-full flex-col items-center justify-end gap-1.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-vert">
            <span className="sr-only">{label}</span>
            <span aria-hidden="true" className="flex w-full flex-1 items-end rounded-md bg-white/[0.04] transition-colors group-hover:bg-white/[0.08]">
              <span className={`relative block w-full rounded-md transition-colors ${last ? "bg-vert" : "bg-vert/45 group-hover:bg-vert/80 group-focus-visible:bg-vert/80"}`} style={{ height: `${height}%` }}>
                {/* Infobulle au-dessus de la barre : jour et durée */}
                <span data-testid="chart-tooltip"
                  className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/10 bg-bg2 px-2.5 py-1.5 text-center opacity-0 shadow-xl transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                  <span className="block text-[11px] capitalize text-gray-400">{shortDay.format(dateAtUtc(day.date))}</span>
                  <span className="block text-sm font-bold tabular-nums text-white">{formatDuration(day.minutes, locale)}</span>
                </span>
              </span>
            </span>
            {/* Jour en toutes lettres ; truncate au cas où la barre serait plus étroite que « mercredi » */}
            <span aria-hidden="true" className={`max-w-full truncate text-[11px] capitalize sm:text-xs ${last ? "font-semibold text-gray-200" : "text-gray-400"}`}>
              {weekday.format(dateAtUtc(day.date))}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
