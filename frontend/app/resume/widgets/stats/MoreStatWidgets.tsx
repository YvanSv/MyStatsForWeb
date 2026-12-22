/** Chiffres parlants : heure de pointe, jour favori, engagement, jours d'écoute, part du n°1. */
import type {
  DaysListenedWidgetSettings, EngagementWidgetSettings, FavoriteDayWidgetSettings, PeakHourWidgetSettings, TopEntity, TopShareWidgetSettings,
} from "../../interfaces";
import { useLanguage } from "../../../context/languageContext";
import { finiteOrNull } from "../common";
import { formatNumber } from "./utils";
import { AccentSettingsPanel, Empty, EntityPicker, accentOf, hourLabel, isCompact, isEntity, numbers, peakIndex, weekdayLabel, type TopsData } from "../kit";

interface ValueProps<S, D> { w: number; h: number; data: D; settings?: S }

/** Grande valeur colorée, son titre et une précision facultative ; s'adapte à la taille du widget. */
function BigValue({ w, h, value, label, sub, color }: { w: number; h: number; value: string; label: string; sub?: string | null; color: string }) {
  const compact = isCompact(w, h);
  const wide = w > h;
  return (
    <div className={`w-full h-full min-w-0 flex ${wide ? "flex-row items-center justify-between px-3" : "flex-col items-center justify-center text-center px-1"} gap-1 overflow-hidden`}>
      <div className={`flex flex-col min-w-0 ${wide ? "" : "items-center"}`}>
        <span className={`${compact ? "text-[7px]" : "text-[9px]"} uppercase font-black tracking-[0.2em] text-gray-500 truncate max-w-full`}>{label}</span>
        {sub && !compact && wide && <span className="text-[9px] font-bold text-white/60 truncate">{sub}</span>}
      </div>
      <span className={`${compact ? "text-xl" : h >= 2 ? "text-5xl" : "text-3xl"} font-black italic tracking-tight leading-none tabular-nums truncate max-w-full`} style={{ color }}>
        {value}
      </span>
      {sub && !wide && <span className={`${compact ? "text-[6px]" : "text-[9px]"} font-bold text-white/60 truncate max-w-full`}>{sub}</span>}
    </div>
  );
}

export function PeakHourWidget({ w, h, data, settings }: ValueProps<PeakHourWidgetSettings, number[]>) {
  const { t } = useLanguage();
  const values = numbers(data);
  const label = settings?.label || t.resume.labelPeakHour;
  const peak = values.length === 24 ? peakIndex(values) : null;
  if (peak === null) return <Empty label={label}/>;
  const sub = `${formatNumber(values[peak], false, t.common.locale)} ${t.common.streams}`;
  return <BigValue w={w} h={h} value={hourLabel(peak, t.common.locale)} label={label} sub={sub} color={accentOf(settings)}/>;
}

export function FavoriteDayWidget({ w, h, data, settings }: ValueProps<FavoriteDayWidgetSettings, number[]>) {
  const { t } = useLanguage();
  const values = numbers(data);
  const label = settings?.label || t.resume.labelFavoriteDay;
  const peak = values.length === 7 ? peakIndex(values) : null;
  if (peak === null) return <Empty label={label}/>;
  const name = weekdayLabel(peak, t.common.locale, isCompact(w, h) ? "short" : "long");
  const sub = `${formatNumber(values[peak], false, t.common.locale)} ${t.common.streams}`;
  return <BigValue w={w} h={h} value={name.charAt(0).toUpperCase() + name.slice(1)} label={label} sub={sub} color={accentOf(settings)}/>;
}

export function EngagementWidget({ w, h, data, settings }: ValueProps<EngagementWidgetSettings, number | null>) {
  const { t } = useLanguage();
  const value = finiteOrNull(data);
  const label = settings?.label || t.resume.labelEngagement;
  if (value === null) return <Empty label={label}/>;
  const pct = new Intl.NumberFormat(t.common.locale, { maximumFractionDigits: 0 }).format(Math.min(100, Math.max(0, value)));
  return <BigValue w={w} h={h} value={`${pct} %`} label={label} sub={t.resume.subEngagement} color={accentOf(settings)}/>;
}

export function DaysListenedWidget({ w, h, data, settings }: ValueProps<DaysListenedWidgetSettings, number>) {
  const { t } = useLanguage();
  const minutes = finiteOrNull(data);
  const label = settings?.label || t.resume.labelDaysListened;
  if (!minutes) return <Empty label={label}/>;
  const days = new Intl.NumberFormat(t.common.locale, { maximumFractionDigits: minutes < 14_400 ? 1 : 0 }).format(minutes / 1440);
  const sub = `${formatNumber(minutes, false, t.common.locale)} ${t.resume.unitMinutes}`;
  return <BigValue w={w} h={h} value={`${days} ${t.resume.unitDaysShort}`} label={label} sub={sub} color={accentOf(settings)}/>;
}

export interface TopShareData { tops: TopsData; streams: number }

/** Part des streams de la période faite par le n°1 (null si incalculable). */
export const topShare = (data: TopShareData | undefined, entity: TopEntity) => {
  const total = finiteOrNull(data?.streams);
  const first = data?.tops?.[entity]?.[0];
  const streams = finiteOrNull(first?.streams);
  if (!total || streams === null || !first) return null;
  return { name: first.name, pct: Math.min(100, (streams / total) * 100) };
};

export function TopShareWidget({ w, h, data, settings }: ValueProps<TopShareWidgetSettings, TopShareData>) {
  const { t } = useLanguage();
  const entity: TopEntity = isEntity(settings?.entity) ? settings.entity : "artists";
  const label = settings?.label || t.resume.labelTopShare;
  const share = topShare(data, entity);
  if (!share) return <Empty label={label}/>;
  const pct = new Intl.NumberFormat(t.common.locale, { maximumFractionDigits: 1 }).format(share.pct);
  return <BigValue w={w} h={h} value={`${pct} %`} label={label} sub={share.name} color={accentOf(settings)}/>;
}

// --- Réglages ---

export function PeakHourSettings(p: { settings?: PeakHourWidgetSettings; onChange: (s: PeakHourWidgetSettings) => void }) {
  const { t } = useLanguage();
  return <AccentSettingsPanel {...p} defaultLabel={t.resume.labelPeakHour}/>;
}
export function FavoriteDaySettings(p: { settings?: FavoriteDayWidgetSettings; onChange: (s: FavoriteDayWidgetSettings) => void }) {
  const { t } = useLanguage();
  return <AccentSettingsPanel {...p} defaultLabel={t.resume.labelFavoriteDay}/>;
}
export function EngagementSettings(p: { settings?: EngagementWidgetSettings; onChange: (s: EngagementWidgetSettings) => void }) {
  const { t } = useLanguage();
  return <AccentSettingsPanel {...p} defaultLabel={t.resume.labelEngagement}/>;
}
export function DaysListenedSettings(p: { settings?: DaysListenedWidgetSettings; onChange: (s: DaysListenedWidgetSettings) => void }) {
  const { t } = useLanguage();
  return <AccentSettingsPanel {...p} defaultLabel={t.resume.labelDaysListened}/>;
}
export function TopShareSettings({ settings, onChange }: { settings?: TopShareWidgetSettings; onChange: (s: TopShareWidgetSettings) => void }) {
  const { t } = useLanguage();
  return (
    <AccentSettingsPanel settings={settings} onChange={onChange} defaultLabel={t.resume.labelTopShare}>
      <EntityPicker value={settings?.entity ?? "artists"} onChange={(entity) => onChange({ ...settings, entity })}/>
    </AccentSettingsPanel>
  );
}
