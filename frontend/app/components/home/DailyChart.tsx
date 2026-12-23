import { useLanguage } from "../../context/languageContext";
import { formatDuration } from "../../services/duration";
import { dateAtUtc } from "../../services/explore";

/** Barres des minutes de chaque jour ; le dernier jour (aujourd'hui) en vert plein */
export default function DailyChart({ days, className = "h-36" }: { days: { date: string; minutes: number }[]; className?: string }) {
  const { t } = useLanguage();
  const locale = t.common.locale;
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const longDay = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const max = Math.max(1, ...days.map((day) => day.minutes));

  return (
    <ol aria-label={t.home.weekly.listeningTime} className={`grid grid-cols-7 items-end gap-2 ${className}`}>
      {days.map((day, index) => {
        const last = index === days.length - 1;
        const height = day.minutes > 0 ? Math.max(4, (day.minutes / max) * 100) : 0;
        const label = `${longDay.format(dateAtUtc(day.date))} : ${formatDuration(day.minutes, locale)}`;
        return (
          <li key={day.date} className="flex h-full flex-col items-center justify-end gap-1.5" title={label}>
            <span className="sr-only">{label}</span>
            <span aria-hidden="true" className="flex w-full flex-1 items-end rounded-md bg-white/[0.04]">
              <span className={`block w-full rounded-md ${last ? "bg-vert" : "bg-vert/45"}`} style={{ height: `${height}%` }} />
            </span>
            <span aria-hidden="true" className={`text-[11px] capitalize ${last ? "font-semibold text-gray-200" : "text-gray-400"}`}>
              {weekday.format(dateAtUtc(day.date)).replace(".", "")}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
