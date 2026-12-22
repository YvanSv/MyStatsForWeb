/** Briques communes des widgets graphiques, visuels, chiffres, mise en page et souvenirs. */
import { useId, type ReactNode } from "react";
import type { AccentSettings, ItemBrief, TopEntity } from "../interfaces";
import { useLanguage } from "../../context/languageContext";
import { COLORS } from "../../constants/ui";
import { ColorSwatchPicker } from "./ColorSwatchPicker";
import { SegmentedPicker } from "./SegmentedPicker";
import { SettingLabel } from "./SettingLabel";
import { EMPTY_VALUE, WIDGET_COLORS, finiteOrNull } from "./common";

export const accentOf = (settings?: { color?: string }) => settings?.color || COLORS.SPOTIFY_GREEN;
/** Plus petit format de la grille : textes et marges réduits. */
export const isCompact = (w: number, h: number) => w === 1 && h === 1;

/** Liste de nombres finis (les valeurs invalides comptent pour 0). */
export const numbers = (values: unknown): number[] => (Array.isArray(values) ? values.map((v) => finiteOrNull(v) ?? 0) : []);

/** Index de la plus grande valeur, ou null si toutes sont nulles. */
export const peakIndex = (values: number[]): number | null => {
  let best: number | null = null;
  values.forEach((v, i) => { if (v > 0 && (best === null || v > values[best])) best = i; });
  return best;
};

/** Heure lisible selon la langue (« 21 h », « 9 PM »). */
export const hourLabel = (hour: number, locale: string) =>
  new Intl.DateTimeFormat(locale, { hour: "numeric", timeZone: "UTC" }).format(Date.UTC(2024, 0, 1, hour));

/** Nom du jour selon la langue, lundi = 0 (le 1er janvier 2024 est un lundi). */
export const weekdayLabel = (index: number, locale: string, width: "long" | "short" | "narrow") =>
  new Intl.DateTimeFormat(locale, { weekday: width, timeZone: "UTC" }).format(Date.UTC(2024, 0, 1 + index));

export const ENTITIES: TopEntity[] = ["tracks", "albums", "artists"];
export const isEntity = (v: unknown): v is TopEntity => ENTITIES.includes(v as TopEntity);
/** Classements par entité, triés par streams. */
export type TopsData = Record<TopEntity, ItemBrief[]>;

/** Cadre d'un widget : titre en petites capitales puis contenu qui remplit la place restante. */
export function Titled({ label, color, compact, children, className = "" }:
  { label?: string; color?: string; compact?: boolean; children: ReactNode; className?: string }) {
  return (
    <div className={`w-full h-full min-w-0 flex flex-col overflow-hidden ${compact ? "p-1.5 gap-1" : "p-2.5 gap-2"} ${className}`}>
      {label && (
        <span className={`${compact ? "text-[6px]" : "text-[8px]"} shrink-0 uppercase font-black tracking-[0.2em] truncate`} style={{ color: color ?? "#9CA3AF" }}>
          {label}
        </span>
      )}
      <div className="flex-1 min-h-0 min-w-0">{children}</div>
    </div>
  );
}

/** Absence de données : un tiret discret, centré. */
export function Empty({ label }: { label?: string }) {
  return (
    <div className="w-full h-full flex flex-col items-center justify-center text-center gap-0.5">
      {label && <span className="text-[7px] uppercase font-bold text-gray-500 tracking-widest">{label}</span>}
      <span className="text-sm font-black text-white/40">{EMPTY_VALUE}</span>
    </div>
  );
}

/** Image carrée ou ronde, avec l'initiale en repli. */
export function Cover({ src, name, round = false, className = "" }: { src?: string | null; name?: string; round?: boolean; className?: string }) {
  const shape = round ? "rounded-full" : "rounded-md";
  if (src) return <img src={src} alt={name ?? ""} className={`${className} ${shape} object-cover`}/>;
  return (
    <div aria-hidden="true" className={`${className} ${shape} bg-white/10 flex items-center justify-center text-gray-500 font-black uppercase`}>
      {name?.trim().charAt(0)}
    </div>
  );
}

/** Réglages communs : couleur d'accent et titre du widget ; `children` ajoute des réglages propres. */
export function AccentSettingsPanel<S extends AccentSettings>({ settings, onChange, defaultLabel, children }:
  { settings?: S; onChange: (s: S) => void; defaultLabel?: string; children?: ReactNode }) {
  const { t } = useLanguage();
  const id = useId();
  return (
    <div className="space-y-6">
      {children}
      <ColorSwatchPicker colors={WIDGET_COLORS} value={settings?.color} onChange={(color) => onChange({ ...settings, color } as S)} label={t.resume.wAccentColor}/>
      {defaultLabel !== undefined && (
        <div className="flex flex-col gap-2">
          <SettingLabel htmlFor={id}>{t.resume.wWidgetTitle}</SettingLabel>
          <input id={id} type="text" value={settings?.label ?? ""} placeholder={defaultLabel} maxLength={40}
            onChange={(e) => onChange({ ...settings, label: e.target.value } as S)}
            className="bg-white/5 border border-white/10 rounded-lg p-2 text-[10px] text-white focus:border-vert outline-none"/>
        </div>
      )}
    </div>
  );
}

/** Choix titres / albums / artistes. */
export function EntityPicker({ value, onChange }: { value: unknown; onChange: (e: TopEntity) => void }) {
  const { t } = useLanguage();
  return (
    <SegmentedPicker label={t.resume.wEntity} value={isEntity(value) ? value : "tracks"} onChange={onChange}
      options={[{ id: "tracks", label: t.resume.labelTracks }, { id: "albums", label: t.resume.labelAlbums }, { id: "artists", label: t.resume.labelArtists }]}/>
  );
}

/** Interrupteur on/off des réglages. */
export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" aria-pressed={value} onClick={() => onChange(!value)}
      className="w-full flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/5 text-[10px] font-bold">
      {label}
      <div className={`w-7 h-4 rounded-full p-0.5 transition-all ${value ? "bg-vert" : "bg-white/20"}`}>
        <div className={`w-3 h-3 bg-white rounded-full transition-all ${value ? "translate-x-3" : "translate-x-0"}`}/>
      </div>
    </button>
  );
}
