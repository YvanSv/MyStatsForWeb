/** Souvenirs : n°1 il y a un an, premier titre de la période, titre le plus écouté d'affilée. */
import type { FirstPlayWidgetSettings, ItemBrief, LongestRepeatWidgetSettings, PlayMemory, YearAgoWidgetSettings } from "../../interfaces";
import { useLanguage } from "../../../context/languageContext";
import { finiteOrNull } from "../common";
import { formatNumber } from "../stats/utils";
import { AccentSettingsPanel, Cover, Empty, accentOf, isCompact } from "../kit";

interface MemoryProps<S, D> { w: number; h: number; data: D; settings?: S }

/** Carte souvenir : pochette, titre en couleur, nom, artiste et une précision. */
function MemoryCard({ w, h, label, color, name, artist, image, detail }:
  { w: number; h: number; label: string; color: string; name: string; artist?: string | null; image?: string | null; detail?: string | null }) {
  const compact = isCompact(w, h);
  const vertical = h > w || (h >= 2 && w >= 2);
  return (
    <div className={`w-full h-full min-w-0 flex ${vertical ? "flex-col items-center justify-center text-center" : "items-center"} ${compact ? "gap-1 p-1.5" : "gap-3 p-2.5"} overflow-hidden`}>
      <Cover src={image} name={name} className={`${compact ? "w-8 h-8" : vertical ? "w-1/2 max-w-28 aspect-square" : "h-full max-h-20 aspect-square"} shrink-0 shadow-lg`}/>
      <div className="min-w-0 max-w-full flex flex-col">
        <span className={`${compact ? "text-[6px]" : "text-[8px]"} uppercase font-black tracking-[0.2em] truncate`} style={{ color }}>{label}</span>
        <span className={`${compact ? "text-[8px]" : "text-base"} font-black text-white leading-tight truncate`}>{name}</span>
        {artist && !compact && <span className="text-[10px] font-semibold text-white/60 truncate">{artist}</span>}
        {detail && <span className={`${compact ? "text-[6px]" : "text-[9px]"} font-bold uppercase text-gray-400 truncate`}>{detail}</span>}
      </div>
    </div>
  );
}

export function YearAgoWidget({ w, h, data, settings }: MemoryProps<YearAgoWidgetSettings, ItemBrief | null>) {
  const { t } = useLanguage();
  const label = settings?.label || t.resume.labelYearAgo;
  if (!data?.name) return <Empty label={label}/>;
  const streams = finiteOrNull(data.streams);
  const detail = streams === null ? null : `${formatNumber(streams, false, t.common.locale)} ${t.common.streams}`;
  return <MemoryCard w={w} h={h} label={label} color={accentOf(settings)} name={data.name} image={data.image} detail={detail}/>;
}

export function FirstPlayWidget({ w, h, data, settings }: MemoryProps<FirstPlayWidgetSettings, PlayMemory | null>) {
  const { t } = useLanguage();
  const label = settings?.label || t.resume.labelFirstPlay;
  if (!data?.name) return <Empty label={label}/>;
  const when = data.played_at && !Number.isNaN(Date.parse(data.played_at))
    ? new Intl.DateTimeFormat(t.common.locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(data.played_at))
    : null;
  return <MemoryCard w={w} h={h} label={label} color={accentOf(settings)} name={data.name} artist={data.artist} image={data.image} detail={when}/>;
}

export function LongestRepeatWidget({ w, h, data, settings }: MemoryProps<LongestRepeatWidgetSettings, PlayMemory | null>) {
  const { t } = useLanguage();
  const label = settings?.label || t.resume.labelLongestRepeat;
  const count = finiteOrNull(data?.count);
  if (!data?.name || !count) return <Empty label={label}/>;
  const detail = `${formatNumber(count, false, t.common.locale)} ${t.resume.unitInARow}`;
  return <MemoryCard w={w} h={h} label={label} color={accentOf(settings)} name={data.name} artist={data.artist} image={data.image} detail={detail}/>;
}

// --- Réglages ---

export function YearAgoSettings(p: { settings?: YearAgoWidgetSettings; onChange: (s: YearAgoWidgetSettings) => void }) {
  const { t } = useLanguage();
  return <AccentSettingsPanel {...p} defaultLabel={t.resume.labelYearAgo}/>;
}
export function FirstPlaySettings(p: { settings?: FirstPlayWidgetSettings; onChange: (s: FirstPlayWidgetSettings) => void }) {
  const { t } = useLanguage();
  return <AccentSettingsPanel {...p} defaultLabel={t.resume.labelFirstPlay}/>;
}
export function LongestRepeatSettings(p: { settings?: LongestRepeatWidgetSettings; onChange: (s: LongestRepeatWidgetSettings) => void }) {
  const { t } = useLanguage();
  return <AccentSettingsPanel {...p} defaultLabel={t.resume.labelLongestRepeat}/>;
}
