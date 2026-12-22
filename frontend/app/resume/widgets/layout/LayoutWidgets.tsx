/** Éléments de mise en page : séparateur, forme, dégradé, emoji, QR code du profil, citation. */
import { useId, useMemo } from "react";
import { create as createQr } from "qrcode";
import type {
  DividerWidgetSettings, EmojiWidgetSettings, GradientDirection, GradientWidgetSettings, LineStyle, QrCodeWidgetSettings,
  QuoteWidgetSettings, ShapeWidgetSettings, TextSize,
} from "../../interfaces";
import { useLanguage } from "../../../context/languageContext";
import { useAuth } from "../../../context/authContext";
import { SITE_URL } from "../../../constants/app";
import { FRONT_ROUTES } from "../../../constants/routes";
import { pathSegment } from "../../../services/url";
import { COLORS } from "../../../constants/ui";
import { ColorSwatchPicker } from "../ColorSwatchPicker";
import { SegmentedPicker } from "../SegmentedPicker";
import { SettingLabel } from "../SettingLabel";
import { WIDGET_COLORS, finiteOrNull } from "../common";
import { isTextSize, sizeOptions } from "../extra/PeriodWidget";
import { Toggle, isCompact } from "../kit";

interface LayoutProps<S> { w: number; h: number; settings?: S }
const clamp = (v: unknown, min: number, max: number, fallback: number) => Math.min(max, Math.max(min, finiteOrNull(v) ?? fallback));

const LINE_STYLES: LineStyle[] = ["solid", "dashed", "dotted"];
export const DIVIDER_THICKNESS = { min: 1, max: 8, default: 2 };

export function DividerWidget({ w, h, settings }: LayoutProps<DividerWidgetSettings>) {
  const style: LineStyle = LINE_STYLES.includes(settings?.lineStyle as LineStyle) ? settings!.lineStyle! : "solid";
  const thickness = clamp(settings?.thickness, DIVIDER_THICKNESS.min, DIVIDER_THICKNESS.max, DIVIDER_THICKNESS.default);
  const color = settings?.color || COLORS.WHITE;
  const vertical = h > w;
  return (
    <div className="w-full h-full flex items-center justify-center p-2">
      <div data-testid="divider-line" className={vertical ? "h-full" : "w-full"}
        style={vertical ? { borderLeft: `${thickness}px ${style} ${color}` } : { borderTop: `${thickness}px ${style} ${color}` }}/>
    </div>
  );
}

export function ShapeWidget({ settings }: LayoutProps<ShapeWidgetSettings>) {
  const opacity = clamp(settings?.opacity, 0.05, 1, 1);
  return <div data-testid="shape" className={`w-full h-full ${settings?.round === false ? "" : "rounded-2xl"}`}
    style={{ background: settings?.color || COLORS.SPOTIFY_GREEN, opacity }}/>;
}

const DIRECTIONS: Record<GradientDirection, string> = { "to-b": "to bottom", "to-r": "to right", "to-br": "to bottom right" };
export function GradientWidget({ settings }: LayoutProps<GradientWidgetSettings>) {
  const direction = DIRECTIONS[settings?.direction as GradientDirection] ?? DIRECTIONS["to-br"];
  const from = settings?.from || COLORS.SPOTIFY_GREEN;
  const to = settings?.to || "transparent";
  return <div data-testid="gradient" className="w-full h-full rounded-2xl" style={{ background: `linear-gradient(${direction}, ${from}, ${to})` }}/>;
}

export const EMOJI_MAX_LENGTH = 8;
const EMOJI_SIZES: Record<TextSize, string> = { sm: "text-2xl", md: "text-4xl", lg: "text-6xl" };
export function EmojiWidget({ w, h, settings }: LayoutProps<EmojiWidgetSettings>) {
  const emoji = (typeof settings?.emoji === "string" && settings.emoji.trim()) ? settings.emoji.slice(0, EMOJI_MAX_LENGTH) : "🎧";
  const size = isTextSize(settings?.size) ? settings.size : "md";
  // Les grands formats agrandissent l'emoji d'un cran
  const scale = Math.min(w, h) >= 2 ? "scale-150" : "";
  return (
    <div className="w-full h-full flex items-center justify-center overflow-hidden">
      <span className={`${EMOJI_SIZES[size]} ${scale} leading-none`} role="img" aria-label={emoji}>{emoji}</span>
    </div>
  );
}

/** Adresse publique du profil de la personne connectée. */
export function useProfileUrl(): string | null {
  const { user } = useAuth();
  if (!user) return null;
  return `${SITE_URL}${FRONT_ROUTES.PROFILE}/${pathSegment(user.slug || user.id)}`;
}

export function QrCodeWidget({ w, h, settings }: LayoutProps<QrCodeWidgetSettings>) {
  const { t } = useLanguage();
  const url = useProfileUrl();
  const modules = useMemo(() => (url ? createQr(url, { errorCorrectionLevel: "M" }).modules : null), [url]);
  if (!modules) return <div className="w-full h-full flex items-center justify-center text-[8px] text-white/40">{t.resume.labelQrCode}</div>;
  const color = settings?.color || "#000000";
  const { size, data } = modules;
  const cells: string[] = [];
  for (let row = 0; row < size; row++)
    for (let col = 0; col < size; col++) if (data[row * size + col]) cells.push(`M${col + 2},${row + 2}h1v1h-1z`);
  return (
    <div className="w-full h-full flex flex-col items-center justify-center gap-1 p-1">
      <svg viewBox={`0 0 ${size + 4} ${size + 4}`} className="h-full max-h-full aspect-square rounded-lg bg-white min-h-0" role="img" aria-label={`${t.resume.labelQrCode} : ${url}`} shapeRendering="crispEdges">
        <path data-testid="qr-modules" d={cells.join("")} fill={color}/>
      </svg>
      {!isCompact(w, h) && <span className="shrink-0 text-[8px] font-bold uppercase tracking-widest text-white/60">{t.resume.labelQrCode}</span>}
    </div>
  );
}

export const QUOTE_MAX_LENGTH = 140;
export function QuoteWidget({ w, h, settings }: LayoutProps<QuoteWidgetSettings>) {
  const { t } = useLanguage();
  const text = typeof settings?.text === "string" ? settings.text.slice(0, QUOTE_MAX_LENGTH).trim() : "";
  const color = settings?.color || COLORS.SPOTIFY_GREEN;
  const compact = isCompact(w, h);
  return (
    <div className={`relative w-full h-full flex items-center overflow-hidden ${compact ? "px-3" : "px-8"}`}>
      <span aria-hidden className={`absolute left-1 top-0 font-serif font-black leading-none ${compact ? "text-3xl" : "text-6xl"}`} style={{ color }}>“</span>
      {text ? (
        <p className={`${compact ? "text-[8px]" : h >= 2 ? "text-xl" : "text-sm"} font-bold italic text-white leading-snug break-words`}>{text}</p>
      ) : (
        <span data-export-ignore="true" className="text-[9px] italic text-white/30">{t.resume.wQuotePlaceholder}</span>
      )}
      <span aria-hidden className={`absolute right-1 bottom-0 font-serif font-black leading-none ${compact ? "text-3xl" : "text-6xl"} translate-y-1/3`} style={{ color }}>”</span>
    </div>
  );
}

// --- Réglages ---

const LAYOUT_COLORS = [COLORS.WHITE, COLORS.SPOTIFY_GREEN, "#FBBF24", "#F87171", "#60A5FA", "#000000"] as const;

export function DividerSettings({ settings, onChange }: { settings?: DividerWidgetSettings; onChange: (s: DividerWidgetSettings) => void }) {
  const { t } = useLanguage();
  const id = useId();
  return (
    <div className="space-y-6">
      <ColorSwatchPicker colors={LAYOUT_COLORS} value={settings?.color} onChange={(color) => onChange({ ...settings, color })} label={t.resume.wColor}/>
      <SegmentedPicker label={t.resume.wLineStyle} value={settings?.lineStyle ?? "solid"} onChange={(lineStyle) => onChange({ ...settings, lineStyle })}
        options={[{ id: "solid", label: t.resume.wSolid }, { id: "dashed", label: t.resume.wDashed }, { id: "dotted", label: t.resume.wDotted }]}/>
      <div className="flex flex-col gap-2">
        <SettingLabel htmlFor={id}>{t.resume.wThickness}</SettingLabel>
        <input id={id} type="range" min={DIVIDER_THICKNESS.min} max={DIVIDER_THICKNESS.max} value={settings?.thickness ?? DIVIDER_THICKNESS.default}
          onChange={(e) => onChange({ ...settings, thickness: Number(e.target.value) })} className="accent-vert"/>
      </div>
    </div>
  );
}

export function ShapeSettings({ settings, onChange }: { settings?: ShapeWidgetSettings; onChange: (s: ShapeWidgetSettings) => void }) {
  const { t } = useLanguage();
  const id = useId();
  return (
    <div className="space-y-6">
      <ColorSwatchPicker colors={LAYOUT_COLORS} value={settings?.color} onChange={(color) => onChange({ ...settings, color })} label={t.resume.wColor}/>
      <div className="flex flex-col gap-2">
        <SettingLabel htmlFor={id}>{t.resume.wOpacity}</SettingLabel>
        <input id={id} type="range" min={5} max={100} value={Math.round((settings?.opacity ?? 1) * 100)}
          onChange={(e) => onChange({ ...settings, opacity: Number(e.target.value) / 100 })} className="accent-vert"/>
      </div>
      <Toggle label={t.resume.wRoundedCorners} value={settings?.round !== false} onChange={(round) => onChange({ ...settings, round })}/>
    </div>
  );
}

export function GradientSettings({ settings, onChange }: { settings?: GradientWidgetSettings; onChange: (s: GradientWidgetSettings) => void }) {
  const { t } = useLanguage();
  return (
    <div className="space-y-6">
      <ColorSwatchPicker colors={LAYOUT_COLORS} value={settings?.from} onChange={(from) => onChange({ ...settings, from })} label={t.resume.wGradientFrom}/>
      <ColorSwatchPicker colors={[...LAYOUT_COLORS, "transparent"]} value={settings?.to} onChange={(to) => onChange({ ...settings, to })} label={t.resume.wGradientTo}/>
      <SegmentedPicker label={t.resume.wDirection} value={settings?.direction ?? "to-br"} onChange={(direction) => onChange({ ...settings, direction })}
        options={[{ id: "to-b", label: t.resume.wVertical }, { id: "to-r", label: t.resume.wHorizontal }, { id: "to-br", label: t.resume.wDiagonal }]}/>
    </div>
  );
}

export function EmojiSettings({ settings, onChange }: { settings?: EmojiWidgetSettings; onChange: (s: EmojiWidgetSettings) => void }) {
  const { t } = useLanguage();
  const id = useId();
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2">
        <SettingLabel htmlFor={id}>{t.resume.wEmoji}</SettingLabel>
        <input id={id} type="text" value={settings?.emoji ?? ""} placeholder="🎧" maxLength={EMOJI_MAX_LENGTH}
          onChange={(e) => onChange({ ...settings, emoji: e.target.value.slice(0, EMOJI_MAX_LENGTH) })}
          className="bg-white/5 border border-white/10 rounded-lg p-2 text-lg text-white focus:border-vert outline-none"/>
      </div>
      <SegmentedPicker label={t.resume.wSize} value={settings?.size ?? "md"} options={sizeOptions(t.resume)} onChange={(size) => onChange({ ...settings, size })}/>
    </div>
  );
}

export function QrCodeSettings({ settings, onChange }: { settings?: QrCodeWidgetSettings; onChange: (s: QrCodeWidgetSettings) => void }) {
  const { t } = useLanguage();
  // Modules foncés sur fond blanc : seules des couleurs assez sombres restent lisibles par les téléphones
  return <ColorSwatchPicker colors={["#000000", "#14532D", "#1E3A8A", "#7F1D1D"]} value={settings?.color} onChange={(color) => onChange({ ...settings, color })} label={t.resume.wColor}/>;
}

export function QuoteSettings({ settings, onChange }: { settings?: QuoteWidgetSettings; onChange: (s: QuoteWidgetSettings) => void }) {
  const { t } = useLanguage();
  const id = useId();
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2">
        <SettingLabel htmlFor={id}>{t.resume.wText}</SettingLabel>
        <textarea id={id} rows={3} maxLength={QUOTE_MAX_LENGTH} value={settings?.text ?? ""} placeholder={t.resume.wQuotePlaceholder}
          onChange={(e) => onChange({ ...settings, text: e.target.value.slice(0, QUOTE_MAX_LENGTH) })}
          className="bg-white/5 border border-white/10 rounded-lg p-2 text-[10px] text-white focus:border-vert outline-none resize-none"/>
        <span className="text-[9px] text-gray-500 text-right">{(settings?.text ?? "").length}/{QUOTE_MAX_LENGTH}</span>
      </div>
      <ColorSwatchPicker colors={WIDGET_COLORS} value={settings?.color} onChange={(color) => onChange({ ...settings, color })} label={t.resume.wAccentColor}/>
    </div>
  );
}
