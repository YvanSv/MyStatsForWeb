"use client";

import { useId, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronRight, Loader2, RotateCcw, Search, SlidersHorizontal } from "lucide-react";
import { useLanguage } from "../context/languageContext";
import { isMobileViewport } from "../hooks/useScreenWidth";
import styles from "./StickyFilterBar.module.css";
import rangeStyles from "./DualRange.module.css";

const FILTER_BAR_STYLES = {
  CONTROL: "inline-flex h-9 cursor-pointer items-center justify-center rounded-lg text-sm font-medium motion-safe:transition-colors focus-visible:outline-2 focus-visible:outline-vert",
  // Bouton de repli : taille fixe, calé en haut à droite, identique barre ouverte ou fermée (aucun saut)
  TOGGLE: "inline-flex h-9 self-start cursor-pointer items-center justify-center rounded-lg text-sm font-medium motion-safe:transition-colors focus-visible:outline-2 focus-visible:outline-vert",
  SEARCH_INPUT: "h-9 w-full min-w-0 rounded-lg border border-white/10 bg-bg1/50 pl-9 pr-3 text-sm text-white placeholder:text-gray-500 outline-none transition-colors hover:border-white/20 focus:border-vert/60",
  DATE_INPUT: "h-9 w-32 rounded-lg border border-white/10 bg-bg1/50 px-2 text-sm tabular-nums text-white outline-none [color-scheme:dark] transition-colors hover:border-white/20 focus:border-vert/60",
  FIELD_LABEL: "text-[10px] font-semibold uppercase tracking-wider text-gray-400",
  RANGE_VALUE: "whitespace-nowrap rounded-md bg-vert/10 px-1.5 py-0.5 font-mono text-[10px] text-vert",
  RANGE_VALUE_IDLE: "whitespace-nowrap rounded-md bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-gray-400",
};

type StatKey = 'streams' | 'minutes' | 'engagement' | 'rating';
interface RangeConfig { min: number; max: number }

export interface FilterBarConfig {
  search?: Partial<Record<'track' | 'album' | 'artist', boolean>>;
  stats: Partial<Record<StatKey, RangeConfig>>;
  period?: { min: string; max: string };
}

interface FilterBarProps {
  config: FilterBarConfig;
  loading: boolean;
  /** Barre dépliée (sinon seul son bouton reste visible) */
  isOpen: boolean;
  onToggle: () => void;
  /** Tri, sens du tri et choix de la vue, placés sur la première ligne, à côté des recherches */
  controls?: ReactNode;
}

const STAT_KEYS: StatKey[] = ['streams', 'minutes', 'engagement', 'rating'];
const SEARCH_KEYS = ['track', 'album', 'artist'] as const;

// Seuls ces paramètres d'URL sont gérés par les filtres ; les autres (tri, pagination...) leur sont étrangers
const FILTER_PARAM_KEYS = new Set([
  'track', 'album', 'artist', 'date_min', 'date_max',
  ...STAT_KEYS.flatMap(stat => [`${stat}_min`, `${stat}_max`]),
]);

// Valeur d'un curseur : 0 est une valeur valide, seule l'absence (ou une valeur invalide) retombe sur le repli
const toNumber = (value: string | undefined, fallback: number) => {
  if (value === undefined || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

/**
 * Barre de filtres des classements, dans le style de celle du dashboard : collée en haut pendant le défilement,
 * repliable dans son bouton. Première ligne : recherches, tri et vue ; seconde : statistiques, période et application.
 * Les filtres s'appliquent au bouton (ou Entrée dans un champ) ; le tri et la vue, eux, tout de suite.
 */
export default function FilterBar({ config, loading, isOpen, onToggle, controls }: FilterBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const panelId = useId();
  const { t } = useLanguage();
  const dict = t.sidebarFilters;

  // Clé stable construite à partir des seuls paramètres de filtre de l'URL
  const filterKey = useMemo(() => {
    const entries: [string, string][] = [];
    searchParams.forEach((value, key) => { if (FILTER_PARAM_KEYS.has(key)) entries.push([key, value]); });
    return JSON.stringify(entries.sort(([a], [b]) => a.localeCompare(b)));
  }, [searchParams]);
  const [localFilters, setLocalFilters] = useState<Record<string, string>>(() => Object.fromEntries(JSON.parse(filterKey)));

  const statLabels: Record<StatKey, string> = {
    streams: dict.statStreams, minutes: dict.statMinutes, engagement: dict.statEngagement, rating: dict.statRating,
  };
  const placeholders = { track: dict.placeholderTrack, album: dict.placeholderAlbum, artist: dict.placeholderArtist };

  // Resynchronise la saisie locale uniquement quand les filtres de l'URL changent réellement (pendant le rendu, sans effet)
  const [syncedKey, setSyncedKey] = useState(filterKey);
  if (syncedKey !== filterKey) {
    setSyncedKey(filterKey);
    setLocalFilters(Object.fromEntries(JSON.parse(filterKey)));
  }

  const handleLocalChange = (key: string, value: string) => {
    setLocalFilters(prev => ({ ...prev, [key]: value }));
  };

  const applyFilters = () => {
    if (loading) return;
    const params = new URLSearchParams();
    // Les paramètres étrangers aux filtres (tri...) sont repris tels qu'ils sont actuellement dans l'URL
    searchParams.forEach((value, key) => {
      if (!FILTER_PARAM_KEYS.has(key)) params.append(key, value);
    });
    Object.entries(localFilters).forEach(([key, value]) => {
      if (value && value !== "") params.set(key, value);
    });
    const query = params.toString();
    // Pas de « ? » orphelin quand aucun filtre n'est renseigné
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
    // Sur mobile, la barre dépliée couvre une bonne partie de l'écran : on la replie pour voir les résultats
    if (isMobileViewport()) onToggle();
  };

  const resetFilters = () => {
    setLocalFilters({});
    router.push(pathname, { scroll: false });
    if (isMobileViewport()) onToggle();
  };

  const searches = SEARCH_KEYS.filter(key => config.search?.[key]);

  return (
    <form role="search" aria-label={dict.title}
      onSubmit={(event) => { event.preventDefault(); applyFilters(); }}
      className={`sticky top-0 z-30 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-2xl border border-transparent p-2 ${isOpen ? "" : "pointer-events-none"}`}>
      <div aria-hidden="true" data-open={isOpen}
        className={`${styles.backdrop} pointer-events-none absolute inset-0 -z-10 rounded-[inherit] border border-white/10 bg-bg1/95 backdrop-blur-md`} />
      <button type="button" onClick={onToggle} aria-expanded={isOpen} aria-controls={panelId}
        className={`${FILTER_BAR_STYLES.TOGGLE} pointer-events-auto relative z-10 col-start-2 row-start-1 gap-1 border border-white/10 px-2.5 text-gray-200 hover:border-white/25 focus-visible:outline-offset-2 sm:gap-2 sm:px-3 ${isOpen ? "bg-white/5 hover:bg-white/10" : "bg-bg2"}`}>
        <SlidersHorizontal size={16} aria-hidden="true" />
        <span className="sr-only sm:not-sr-only">{t.ranking.filterBtn}</span>
        <ChevronRight size={14} className={`text-gray-400 motion-safe:transition-transform ${isOpen ? "" : "rotate-180"}`} aria-hidden="true" />
      </button>

      <div id={panelId} inert={!isOpen} aria-hidden={!isOpen} className={`${styles.panel} contents`}>
        {/* Deux groupes distincts : tri et affichage (appliqués aussitôt) | filtres (appliqués par « Appliquer ») */}
        <div className="col-start-1 row-start-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2">
          {controls && (
            <>
              <div role="group" aria-label={t.ranking.sortGroup} data-testid="sort-group" className="flex shrink-0 items-center gap-2">
                {controls}
              </div>
              <span aria-hidden="true" data-testid="group-divider" className="hidden h-7 w-px shrink-0 bg-white/15 md:block" />
            </>
          )}
          <div role="group" aria-label={t.ranking.filterBtn} data-testid="filter-group" className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-2">
            {searches.map(key => (
              <label key={key} className="relative w-28 shrink-0">
                <span className="sr-only">{placeholders[key]}</span>
                <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
                <input type="search" placeholder={placeholders[key]} value={localFilters[key] || ""}
                  onChange={(e) => handleLocalChange(key, e.target.value)} className={FILTER_BAR_STYLES.SEARCH_INPUT} />
              </label>
            ))}
            {/* Curseurs de statistiques puis période (conteneur transparent), boutons d'action au bout */}
            <div data-testid="stat-filters" className="contents">
              {STAT_KEYS.map((stat) => {
                const range = config.stats[stat];
                return range && (
                  <RangeFilter key={stat} param={stat} onChange={handleLocalChange}
                    label={statLabels[stat]} unit={stat === 'engagement' ? "%" : ""}
                    min={range.min} max={range.max}
                    valueMin={toNumber(localFilters[`${stat}_min`], range.min)}
                    valueMax={toNumber(localFilters[`${stat}_max`], range.max)} />
                );
              })}
              {/* Période en ligne : « Du [date] au [date] » */}
              <fieldset className="flex min-w-0 items-center gap-1.5">
                <legend className="sr-only">{dict.periodGroup}</legend>
                {([["date_min", dict.dateFrom], ["date_max", dict.dateTo]] as const).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-1.5">
                    <span className={FILTER_BAR_STYLES.FIELD_LABEL}>{label}</span>
                    <input type="date" className={FILTER_BAR_STYLES.DATE_INPUT} value={localFilters[key] || ""}
                      onChange={(e) => handleLocalChange(key, e.target.value)} />
                  </label>
                ))}
              </fieldset>
              <div className="ml-auto flex items-center gap-2">
                <button type="button" onClick={resetFilters} aria-label={dict.reset} title={dict.reset}
                  className={`${FILTER_BAR_STYLES.CONTROL} w-9 border border-white/10 text-gray-300 hover:bg-white/10 hover:text-white`}>
                  <RotateCcw size={15} aria-hidden="true" />
                </button>
                {/* Largeur constante pendant le chargement : le libellé reste (invisible) sous la roue, la barre ne passe pas à la ligne */}
                <button type="submit" disabled={loading} aria-busy={loading} title={dict.apply} aria-label={loading ? dict.loading : dict.apply}
                  className={`${FILTER_BAR_STYLES.CONTROL} relative bg-vert px-4 font-semibold text-black hover:bg-vert/85 disabled:opacity-50`}>
                  <span className={loading ? "invisible" : undefined}>{dict.applyShort}</span>
                  {loading && <Loader2 size={16} aria-hidden="true" data-testid="apply-spinner" className="absolute animate-spin" />}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}

// --- SOUS-COMPOSANTS ---
interface RangeFilterProps {
  label: string;
  param: StatKey;
  min: number;
  max: number;
  valueMin: number;
  valueMax: number;
  unit?: string;
  onChange: (key: string, value: string) => void;
}

function RangeFilter({ label, param, min, max, valueMin, valueMax, unit = "", onChange }: RangeFilterProps) {
  const { t } = useLanguage();
  const fmt = (v: number) => Number(v).toLocaleString(t.common.locale, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  // Le pas dépend du paramètre (et non du libellé, qui change avec la langue)
  const step = param === "rating" ? 0.05 : 1;
  const low = valueMin > valueMax ? valueMax : valueMin;
  const high = valueMax < valueMin ? valueMin : valueMax;
  const percent = (value: number) => max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0;
  // Poignées l'une sur l'autre : celle du min passe au-dessus dans la moitié haute, sinon elle resterait bloquée sous le max
  const minOnTop = low > (min + max) / 2;
  const restricted = low > min || high < max;
  return (
    <div role="group" aria-label={label} className="flex min-w-36 shrink-0 flex-col gap-0.5">
      <div className="flex items-center justify-between gap-2">
        <span className={FILTER_BAR_STYLES.FIELD_LABEL}>{label}</span>
        <span className={restricted ? FILTER_BAR_STYLES.RANGE_VALUE : FILTER_BAR_STYLES.RANGE_VALUE_IDLE}>{fmt(valueMin)}{" ⟷ "}{fmt(valueMax)}{unit}</span>
      </div>
      {/* Une seule piste, deux poignées (min et max) qui ne peuvent pas se croiser */}
      <div className="relative h-3.5">
        {/* Piste et segment stylés par le module CSS (gris sur toute la plage, vert quand elle est restreinte) */}
        <span aria-hidden="true" className={rangeStyles.track}>
          <span data-testid="range-fill" data-restricted={restricted} className={rangeStyles.fill}
            style={{ left: `${percent(low)}%`, right: `${100 - percent(high)}%` }} />
        </span>
        <input type="range" min={min} max={max} step={step} value={low} aria-label={`${label} min`}
          onChange={(e) => onChange(`${param}_min`, Number(e.target.value) > valueMax ? String(valueMax) : e.target.value)}
          className={rangeStyles.input} style={{ zIndex: minOnTop ? 2 : 1 }} />
        <input type="range" min={min} max={max} step={step} value={high} aria-label={`${label} max`}
          onChange={(e) => onChange(`${param}_max`, Number(e.target.value) < valueMin ? String(valueMin) : e.target.value)}
          className={rangeStyles.input} style={{ zIndex: minOnTop ? 1 : 2 }} />
      </div>
    </div>
  );
}
