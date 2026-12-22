/** Widgets graphiques : heures, jours de la semaine, courbe, calendrier d'activité, répartition des artistes. */
import type {
  ActivityCalendarWidgetSettings, ActivityCurveWidgetSettings, ArtistShareWidgetSettings, ChartMetric, DailyActivity,
  HoursChartWidgetSettings, ItemBrief, WeekdaysChartWidgetSettings,
} from "../../interfaces";
import { useLanguage } from "../../../context/languageContext";
import { SegmentedPicker } from "../SegmentedPicker";
import { finiteOrNull } from "../common";
import { AccentSettingsPanel, Empty, Titled, accentOf, hourLabel, isCompact, numbers, peakIndex, weekdayLabel } from "../kit";

interface ChartProps<S, D> { w: number; h: number; data: D; settings?: S }

/** Barres verticales ; la plus haute prend la couleur pleine, les autres une version atténuée. */
function Bars({ values, color, labels }: { values: number[]; color: string; labels?: (string | null)[] }) {
  const max = Math.max(...values, 0);
  const peak = peakIndex(values);
  return (
    <div className="w-full h-full flex flex-col gap-1">
      <div className="flex-1 min-h-0 flex items-end gap-[2px]">
        {values.map((v, i) => (
          <div key={i} data-testid="bar" className="flex-1 rounded-t-sm"
            style={{ height: `${max ? Math.max(4, (v / max) * 100) : 4}%`, background: color, opacity: i === peak ? 1 : 0.35 }}/>
        ))}
      </div>
      {labels && (
        <div className="flex gap-[2px]">
          {labels.map((l, i) => <span key={i} className="flex-1 text-center text-[6px] font-bold text-gray-500 leading-none truncate">{l ?? ""}</span>)}
        </div>
      )}
    </div>
  );
}

export function HoursChartWidget({ w, h, data, settings }: ChartProps<HoursChartWidgetSettings, number[]>) {
  const { t } = useLanguage();
  const values = numbers(data);
  const label = settings?.label || t.resume.labelHoursChart;
  if (values.length !== 24 || !values.some(Boolean)) return <Empty label={label}/>;
  const labels = values.map((_, hour) => (hour % 6 === 0 && !isCompact(w, h) ? hourLabel(hour, t.common.locale) : null));
  return <Titled label={label} compact={isCompact(w, h)}><Bars values={values} color={accentOf(settings)} labels={labels}/></Titled>;
}

export function WeekdaysChartWidget({ w, h, data, settings }: ChartProps<WeekdaysChartWidgetSettings, number[]>) {
  const { t } = useLanguage();
  const values = numbers(data);
  const label = settings?.label || t.resume.labelWeekdays;
  if (values.length !== 7 || !values.some(Boolean)) return <Empty label={label}/>;
  const labels = values.map((_, i) => weekdayLabel(i, t.common.locale, w >= 2 ? "short" : "narrow"));
  return <Titled label={label} compact={isCompact(w, h)}><Bars values={values} color={accentOf(settings)} labels={labels}/></Titled>;
}

/** Jours consécutifs du premier au dernier jour écouté, les jours sans écoute valant 0. */
export function fillDays(daily: DailyActivity[], metric: ChartMetric): { date: string; value: number }[] {
  const points = (Array.isArray(daily) ? daily : []).filter((d) => typeof d?.date === "string" && !Number.isNaN(Date.parse(d.date)));
  if (!points.length) return [];
  const byDate = new Map(points.map((d) => [d.date, finiteOrNull(d[metric]) ?? 0]));
  const result: { date: string; value: number }[] = [];
  const end = Date.parse(points[points.length - 1].date);
  // Borne de sécurité : 20 ans de jours au plus
  for (let day = Date.parse(points[0].date), n = 0; day <= end && n < 7400; day += 86_400_000, n++) {
    const date = new Date(day).toISOString().slice(0, 10);
    result.push({ date, value: byDate.get(date) ?? 0 });
  }
  return result;
}

export function ActivityCurveWidget({ w, h, data, settings }: ChartProps<ActivityCurveWidgetSettings, DailyActivity[]>) {
  const { t } = useLanguage();
  const metric: ChartMetric = settings?.metric === "minutes" ? "minutes" : "streams";
  const points = fillDays(data, metric);
  const label = settings?.label || t.resume.labelActivity;
  if (points.length < 2 || !points.some((p) => p.value)) return <Empty label={label}/>;
  const color = accentOf(settings);
  const max = Math.max(...points.map((p) => p.value));
  const last = points.length - 1;
  const line = points.map((p, i) => `${(i / last) * 100},${100 - (p.value / max) * 95}`).join(" L ");
  return (
    <Titled label={label} compact={isCompact(w, h)}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="w-full h-full overflow-visible" role="img" aria-label={label}>
        <path d={`M 0,100 L ${line} L 100,100 Z`} fill={color} opacity={0.18}/>
        <path d={`M ${line}`} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round"/>
      </svg>
    </Titled>
  );
}

/** Semaines affichées par le calendrier selon la largeur du widget. */
export const calendarWeeks = (w: number) => Math.min(53, w * 9);

export function ActivityCalendarWidget({ w, h, data, settings }: ChartProps<ActivityCalendarWidgetSettings, DailyActivity[]>) {
  const { t } = useLanguage();
  const label = settings?.label || t.resume.labelActivity;
  const days = fillDays(data, "streams");
  if (!days.some((d) => d.value)) return <Empty label={label}/>;
  // Grille de semaines (colonnes) x jours (lignes, lundi en haut) qui se termine sur le dernier jour écouté
  const lastDate = new Date(Date.parse(days[days.length - 1].date));
  const weeks = calendarWeeks(w);
  const mondayOffset = (lastDate.getUTCDay() + 6) % 7;
  const start = Date.UTC(lastDate.getUTCFullYear(), lastDate.getUTCMonth(), lastDate.getUTCDate()) - ((weeks - 1) * 7 + mondayOffset) * 86_400_000;
  const values = new Map(days.map((d) => [d.date, d.value]));
  const max = Math.max(...days.map((d) => d.value));
  const color = accentOf(settings);
  const cells = Array.from({ length: weeks * 7 }, (_, i) => {
    const week = Math.floor(i / 7), weekday = i % 7;
    const date = new Date(start + (week * 7 + weekday) * 86_400_000).toISOString().slice(0, 10);
    return { date, value: date > days[days.length - 1].date ? null : values.get(date) ?? 0 };
  });
  return (
    <Titled label={label} compact={isCompact(w, h)}>
      <div className="w-full h-full grid gap-[2px]" style={{ gridTemplateRows: "repeat(7, minmax(0, 1fr))", gridAutoFlow: "column", gridAutoColumns: "minmax(0, 1fr)" }}>
        {cells.map((c) => (
          <div key={c.date} data-testid="calendar-day" title={c.value === null ? undefined : `${c.date} : ${c.value}`} className="rounded-[2px]"
            style={c.value === null ? {} : c.value ? { background: color, opacity: 0.25 + 0.75 * (c.value / max) } : { background: "rgba(255,255,255,0.06)" }}/>
        ))}
      </div>
    </Titled>
  );
}

export interface ArtistShareData { artists: ItemBrief[]; streams: number }
const SHARE_SLICES = 5;

export function ArtistShareWidget({ w, h, data, settings }: ChartProps<ArtistShareWidgetSettings, ArtistShareData>) {
  const { t } = useLanguage();
  const label = settings?.label || t.resume.labelArtistShare;
  const total = finiteOrNull(data?.streams) ?? 0;
  const artists = (data?.artists ?? []).slice(0, SHARE_SLICES).filter((a) => (finiteOrNull(a.streams) ?? 0) > 0);
  if (!total || !artists.length) return <Empty label={label}/>;
  const color = accentOf(settings);
  const others = Math.max(0, total - artists.reduce((s, a) => s + a.streams, 0));
  const slices = [...artists.map((a, i) => ({ name: a.name, value: a.streams, color, opacity: 1 - i * 0.16 })),
    ...(others ? [{ name: t.resume.labelOthers, value: others, color: "#ffffff", opacity: 0.12 }] : [])];
  // Anneau : chaque part est un arc du cercle de rayon 15.9155 (périmètre 100)
  let offset = 25;
  const showLegend = w >= 2;
  return (
    <Titled label={label} compact={isCompact(w, h)}>
      <div className="w-full h-full flex items-center gap-3">
        <svg viewBox="0 0 42 42" className={`${showLegend ? "h-full" : "w-full h-full"} aspect-square shrink-0`} role="img" aria-label={label}>
          {slices.map((s) => {
            const pct = (s.value / total) * 100;
            const el = <circle key={s.name} data-testid="share-slice" cx="21" cy="21" r="15.9155" fill="none" stroke={s.color} strokeOpacity={s.opacity} strokeWidth="6"
              strokeDasharray={`${pct} ${100 - pct}`} strokeDashoffset={offset}/>;
            offset -= pct;
            return el;
          })}
        </svg>
        {showLegend && (
          <ul className="flex-1 min-w-0 flex flex-col justify-center gap-1">
            {slices.map((s) => (
              <li key={s.name} className="flex items-center gap-1.5 min-w-0 text-[8px] font-bold text-white">
                <span className="size-2 shrink-0 rounded-full" style={{ background: s.color, opacity: s.opacity }}/>
                <span className="truncate flex-1">{s.name}</span>
                <span className="text-gray-400 tabular-nums">{Math.round((s.value / total) * 100)}%</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Titled>
  );
}

// --- Réglages ---

export function HoursChartSettings(p: { settings?: HoursChartWidgetSettings; onChange: (s: HoursChartWidgetSettings) => void }) {
  const { t } = useLanguage();
  return <AccentSettingsPanel {...p} defaultLabel={t.resume.labelHoursChart}/>;
}
export function WeekdaysChartSettings(p: { settings?: WeekdaysChartWidgetSettings; onChange: (s: WeekdaysChartWidgetSettings) => void }) {
  const { t } = useLanguage();
  return <AccentSettingsPanel {...p} defaultLabel={t.resume.labelWeekdays}/>;
}
export function ActivityCurveSettings({ settings, onChange }: { settings?: ActivityCurveWidgetSettings; onChange: (s: ActivityCurveWidgetSettings) => void }) {
  const { t } = useLanguage();
  return (
    <AccentSettingsPanel settings={settings} onChange={onChange} defaultLabel={t.resume.labelActivity}>
      <SegmentedPicker label={t.resume.wMetric} value={settings?.metric ?? "streams"} onChange={(metric) => onChange({ ...settings, metric })}
        options={[{ id: "streams", label: t.ranking.sortOptions.play_count }, { id: "minutes", label: t.resume.wListeningTime }]}/>
    </AccentSettingsPanel>
  );
}
export function ActivityCalendarSettings(p: { settings?: ActivityCalendarWidgetSettings; onChange: (s: ActivityCalendarWidgetSettings) => void }) {
  const { t } = useLanguage();
  return <AccentSettingsPanel {...p} defaultLabel={t.resume.labelActivity}/>;
}
export function ArtistShareSettings(p: { settings?: ArtistShareWidgetSettings; onChange: (s: ArtistShareWidgetSettings) => void }) {
  const { t } = useLanguage();
  return <AccentSettingsPanel {...p} defaultLabel={t.resume.labelArtistShare}/>;
}
