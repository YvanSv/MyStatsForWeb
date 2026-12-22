/** Widgets visuels : mosaïque de pochettes, galerie d'artistes, grande pochette du n°1, podium. */
import type {
  ArtistGalleryWidgetSettings, CoverMosaicWidgetSettings, ItemBrief, PodiumWidgetSettings, TopCoverWidgetSettings, TopEntity,
} from "../../interfaces";
import { useLanguage } from "../../../context/languageContext";
import { finiteOrNull } from "../common";
import { formatNumber } from "../stats/utils";
import { AccentSettingsPanel, Cover, Empty, EntityPicker, Titled, Toggle, accentOf, isCompact, isEntity, type TopsData } from "../kit";

interface VisualProps<S, D> { w: number; h: number; data: D; settings?: S }

/** Grille la plus proche du format du widget pour `count` images (colonnes, lignes). */
export function gridFor(count: number, w: number, h: number): { cols: number; rows: number; shown: number } {
  if (count <= 0) return { cols: 0, rows: 0, shown: 0 };
  const cols = Math.max(1, Math.min(count, Math.round(Math.sqrt((count * w) / h))));
  const rows = Math.max(1, Math.floor(count / cols));
  return { cols, rows, shown: cols * rows };
}

function ImageGrid({ items, w, h, round }: { items: ItemBrief[]; w: number; h: number; round: boolean }) {
  const { cols, rows, shown } = gridFor(items.length, w, h);
  return (
    <div className="w-full h-full grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
      {items.slice(0, shown).map((item, i) => (
        <Cover key={`${item.name}-${i}`} src={item.image} name={item.name} round={round} className="w-full h-full min-h-0"/>
      ))}
    </div>
  );
}

const withImage = (items: unknown): ItemBrief[] => (Array.isArray(items) ? items.filter((i): i is ItemBrief => !!i?.image) : []);

export function CoverMosaicWidget({ w, h, data, settings }: VisualProps<CoverMosaicWidgetSettings, ItemBrief[]>) {
  const { t } = useLanguage();
  const items = withImage(data);
  if (!items.length) return <Empty label={t.resume.widgetCoverMosaic}/>;
  return (
    <div className={`w-full h-full overflow-hidden ${settings?.rounded === false ? "" : "rounded-xl"}`}>
      <ImageGrid items={items} w={w} h={h} round={false}/>
    </div>
  );
}

export function ArtistGalleryWidget({ w, h, data, settings }: VisualProps<ArtistGalleryWidgetSettings, ItemBrief[]>) {
  const { t } = useLanguage();
  const items = withImage(data);
  const label = settings?.label || t.resume.labelArtistGallery;
  if (!items.length) return <Empty label={label}/>;
  return (
    <Titled label={label} color={accentOf(settings)} compact={isCompact(w, h)}>
      <ImageGrid items={items} w={w} h={h} round/>
    </Titled>
  );
}

const entityHeading = (r: ReturnType<typeof useLanguage>["t"]["resume"], entity: TopEntity) =>
  ({ tracks: r.topTrack, albums: r.topAlbum, artists: r.topArtist })[entity];

export function TopCoverWidget({ w, h, data, settings }: VisualProps<TopCoverWidgetSettings, TopsData>) {
  const { t } = useLanguage();
  const entity: TopEntity = isEntity(settings?.entity) ? settings.entity : "tracks";
  const heading = settings?.label || entityHeading(t.resume, entity);
  const item = data?.[entity]?.[0];
  if (!item) return <Empty label={heading}/>;
  const color = accentOf(settings);
  const compact = isCompact(w, h);
  const streams = finiteOrNull(item.streams);
  return (
    <div className="relative isolate w-full h-full overflow-hidden rounded-xl">
      {item.image && (
        <div aria-hidden data-testid="top-cover-backdrop" className="absolute inset-0 -z-10 scale-125 bg-cover bg-center opacity-70 blur-xl"
          style={{ backgroundImage: `url(${JSON.stringify(item.image)})` }}/>
      )}
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/40 to-black/10"/>
      <div className={`w-full h-full flex ${w > h ? "flex-row items-center" : "flex-col items-center justify-center text-center"} ${compact ? "gap-1 p-1.5" : "gap-3 p-3"}`}>
        <Cover src={item.image} name={item.name} round={entity === "artists"}
          className={`${w > h ? "h-full max-h-full" : "w-3/5 max-w-full"} aspect-square shrink-0 shadow-2xl ring-1 ring-white/10`}/>
        <div className="min-w-0 max-w-full flex flex-col">
          <span className={`${compact ? "text-[6px]" : "text-[9px]"} uppercase font-black tracking-[0.2em] truncate`} style={{ color }}>{heading}</span>
          <span className={`${compact ? "text-[9px]" : "text-xl"} font-black text-white leading-tight truncate`}>{item.name}</span>
          {streams !== null && !compact && (
            <span className="text-[9px] font-bold uppercase text-white/60">{formatNumber(streams, false, t.common.locale)} {t.common.streams}</span>
          )}
        </div>
      </div>
    </div>
  );
}

/** Ordre d'affichage du podium (2e, 1er, 3e) et hauteur des marches. */
const PODIUM = [{ rank: 1, height: "62%" }, { rank: 0, height: "100%" }, { rank: 2, height: "45%" }];

export function PodiumWidget({ w, h, data, settings }: VisualProps<PodiumWidgetSettings, TopsData>) {
  const { t } = useLanguage();
  const entity: TopEntity = isEntity(settings?.entity) ? settings.entity : "tracks";
  const items = data?.[entity] ?? [];
  const label = settings?.label || t.resume.labelPodium;
  if (!items.length) return <Empty label={label}/>;
  const color = accentOf(settings);
  const compact = isCompact(w, h);
  return (
    <Titled label={label} color={color} compact={compact}>
      <div className="w-full h-full flex items-end gap-1.5">
        {PODIUM.map(({ rank, height }) => {
          const item = items[rank];
          return (
            <div key={rank} data-testid="podium-step" className="flex-1 min-w-0 h-full flex flex-col justify-end items-center gap-1">
              {item && <>
                <Cover src={item.image} name={item.name} round={entity === "artists"} className={`${compact ? "w-4 h-4" : "w-3/5 max-w-12"} aspect-square shrink-0`}/>
                {!compact && <span className="w-full text-center text-[8px] font-black text-white truncate">{item.name}</span>}
              </>}
              <div className="w-full rounded-t-md flex items-start justify-center pt-0.5" style={{ height, background: color, opacity: item ? 1 - rank * 0.25 : 0.1 }}>
                <span className={`${compact ? "text-[7px]" : "text-sm"} font-black text-black/70`}>{rank + 1}</span>
              </div>
            </div>
          );
        })}
      </div>
    </Titled>
  );
}

// --- Réglages ---

export function CoverMosaicSettings({ settings, onChange }: { settings?: CoverMosaicWidgetSettings; onChange: (s: CoverMosaicWidgetSettings) => void }) {
  const { t } = useLanguage();
  return <Toggle label={t.resume.wRoundedCorners} value={settings?.rounded !== false} onChange={(rounded) => onChange({ ...settings, rounded })}/>;
}
export function ArtistGallerySettings(p: { settings?: ArtistGalleryWidgetSettings; onChange: (s: ArtistGalleryWidgetSettings) => void }) {
  const { t } = useLanguage();
  return <AccentSettingsPanel {...p} defaultLabel={t.resume.labelArtistGallery}/>;
}
export function TopCoverSettings({ settings, onChange }: { settings?: TopCoverWidgetSettings; onChange: (s: TopCoverWidgetSettings) => void }) {
  return (
    <AccentSettingsPanel settings={settings} onChange={onChange}>
      <EntityPicker value={settings?.entity} onChange={(entity) => onChange({ ...settings, entity })}/>
    </AccentSettingsPanel>
  );
}
export function PodiumSettings({ settings, onChange }: { settings?: PodiumWidgetSettings; onChange: (s: PodiumWidgetSettings) => void }) {
  const { t } = useLanguage();
  return (
    <AccentSettingsPanel settings={settings} onChange={onChange} defaultLabel={t.resume.labelPodium}>
      <EntityPicker value={settings?.entity} onChange={(entity) => onChange({ ...settings, entity })}/>
    </AccentSettingsPanel>
  );
}
