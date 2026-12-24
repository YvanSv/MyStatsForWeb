"use client";

import { useEffect, useRef, useState } from "react";
import FilterBar, { type FilterBarConfig } from "../FilterBar";
import { useViewMode } from "../../context/viewModeContext";
import { useShowFilters } from "../../context/showFiltersContext";
import { DataInfo, RankingItem } from "@/app/data/DataInfos";
import GridCell from "./GridCell";
import ListCell from "./ListCell";
import SmallGridCell from "./SmallGridCell";
import { SecondaryButton } from "../Atomic/Buttons";
import { useLanguage } from "@/app/context/languageContext";
import { MenuButton } from "../Atomic/Nav/Navbar";
import SortSelect from "./SortSelect";
import { ArrowDownUp, Grid2X2, Grid3X3, List } from "lucide-react";

interface RankingViewProps {
  title: string;
  type: 'track' | 'album' | 'artist';
  // Les éléments arrivent de l'API (éventuellement partiels) : les cellules tolèrent les valeurs absentes
  items: Partial<RankingItem>[];
  sortConfig: { sort: string; direction: 'asc' | 'desc' };
  onSort: (key: string) => void;
  loading: boolean;
  hasMore: boolean;
  loadMore: () => void;
  filterConfig: FilterBarConfig;
  /** Les cellules deviennent des liens vers la page de détail (classements « /my » uniquement). */
  linkTo?: boolean;
  /** Nom du propriétaire, pour le classement d'un profil (« Tous les titres de Yvan »). */
  owner?: string;
}

const RANKING_VIEW_STYLES = {
  // Layout Principal
  // Large sur les grands écrans (plus d'espace vide sur les côtés), plafonné pour les écrans très larges
  MAIN_CONTAINER: "py-8 px-4 sm:px-8 md:py-8 md:px-10 2xl:px-14 max-w-[2400px] mx-auto",
  CONTENT_SECTION: "space-y-4",
  
  // Sélecteur de Tri (Select)
  SORT_SELECT_WRAPPER: "relative group",
  RIGHT_WRAPPER: "relative",
  VIEW_TRIGGER: "text2 grid size-9 place-items-center rounded-full border border-white/10 hover:border-white/20 hover:bg-white/5 font-semibold transition-all duration-300 ease-out active:scale-95 cursor-pointer",
  VIEW_MENU: "absolute top-full left-1/2 -translate-x-1/2 z-50 overflow-hidden whitespace-nowrap rounded-xl mt-1 p-1 bg-bg2 border border-white/10 shadow-2xl",

  // Titre de la page
  PAGE_TITLE: "text-3xl md:text-5xl tracking-tighter",
  
  // Grilles de contenu (ViewModes)
  LIST_CONTAINER: "space-y-2.5",
  // Colonnes supplémentaires sur les grands écrans, pour que les cellules gardent une taille raisonnable
  SMALL_GRID_CONTAINER: "grid grid-cols-5 md:grid-cols-7 xl:grid-cols-8 2xl:grid-cols-10 min-[1920px]:grid-cols-12 gap-1 md:gap-4",
  GRID_CONTAINER: "grid grid-cols-3 md:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 min-[1920px]:grid-cols-8 gap-2 md:gap-6",
};

export default function RankingView({ title, type, items, sortConfig, onSort, loading, hasMore, loadMore, filterConfig, linkTo = false, owner }: RankingViewProps) {
  const { showFilters, toggleShowFilters } = useShowFilters();
  const { viewMode, toggleViewMode } = useViewMode();
  const { t } = useLanguage();
  const dict = t.ranking;

  // Les cellules tolèrent les statistiques absentes des éléments partiels
  const normalizedItems = items.map(item => ({ ...item, type })) as DataInfo[];

  const views = [
    { id: 'grid_sm', label: dict.viewGridSm, icon: <Grid3X3 size={18}/>, hideMobile: true },
    { id: 'grid', label: dict.viewGrid, icon: <Grid2X2 size={18}/>, hideMobile: false },
    { id: 'list', label: dict.viewList, icon: <List size={18}/>, hideMobile: false },
  ] as const;

  const activeView = views.find(v => v.id === viewMode) || views[1];

  // Menu de changement de vue : ouvert au clic / Entrée / Espace (pas d'ouverture au survol : elle contredirait l'état au clic), fermé au choix, à Échap et au clic extérieur
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [menuOpen]);

  const closeOnEscape = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && menuOpen) {
      setMenuOpen(false);
      menuRef.current?.querySelector<HTMLButtonElement>("button[aria-haspopup]")?.focus();
    }
  };

  // Tri, sens du tri et vue : dans la barre de filtres, à côté des recherches
  const controls = <>
    <div className={RANKING_VIEW_STYLES.SORT_SELECT_WRAPPER}>
      <SortSelect label={dict.sortBy}
        value={sortConfig.sort} onChange={onSort} options={[
          { value: type === 'track' ? 'title' : 'name', label: dict.sortOptions.name },
          { value: "play_count", label: dict.sortOptions.play_count },
          { value: "total_minutes", label: dict.sortOptions.total_minutes },
          { value: "engagement", label: dict.sortOptions.engagement },
          { value: "rating", label: dict.sortOptions.rating },
        ]} />
    </div>

    {/* Sens du tri */}
    <button type="button" onClick={() => onSort(sortConfig.sort)} aria-label={dict.sortDirection} title={dict.sortDirection}
      aria-pressed={sortConfig.direction === 'asc'}
      className="grid size-9 shrink-0 place-items-center rounded-full border border-white/10 text-gray-200 transition-colors hover:border-white/20 hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-vert">
      <ArrowDownUp size={17} aria-hidden="true" className={`transition-transform duration-300 ${sortConfig.direction === 'asc' ? 'rotate-180' : ''}`} />
    </button>

    {/* View Mode Selector */}
    <div ref={menuRef} className={RANKING_VIEW_STYLES.RIGHT_WRAPPER} onKeyDown={closeOnEscape}>
      {/* Bouton natif : SecondaryButton n'expose pas aria-haspopup / aria-expanded */}
      <button type="button" aria-label={activeView.label} aria-haspopup="true" aria-expanded={menuOpen}
        onClick={() => setMenuOpen(o => !o)} className={RANKING_VIEW_STYLES.VIEW_TRIGGER}>
        <div className="flex items-center justify-center">{activeView.icon}</div>
      </button>

      {menuOpen && (
        <div className={RANKING_VIEW_STYLES.VIEW_MENU}>
          {views.map(v => (
            <MenuButton key={v.id} label={v.label} onClick={() => { toggleViewMode(v.id); setMenuOpen(false); }} additional={`duration-300 ease-out
                ${viewMode === v.id ? `text2 bg-white/5` : `text3 hover:text-white hover:bg-white/5`}
                ${v.hideMobile ? 'hidden lg:flex' : 'flex'}
              `}
            >{v.icon}</MenuButton>
          ))}
        </div>
      )}
    </div>
  </>;

  return (
    // Sans overflow-hidden : il empêcherait la barre de filtres de rester collée en haut au défilement
    <main className="text1 min-h-screen relative">
      <div className={RANKING_VIEW_STYLES.MAIN_CONTAINER}>
        <section className={RANKING_VIEW_STYLES.CONTENT_SECTION}>
          {/* Titre de la page */}
          <h1 className={RANKING_VIEW_STYLES.PAGE_TITLE}>
            {title} <span className="text2">{dict.types[type]}</span>{owner && <> {dict.ofOwner(owner)}</>}
          </h1>

          {/* Barre de filtres collée en haut au défilement, repliable (comme celle du dashboard) */}
          <FilterBar config={filterConfig} loading={loading} isOpen={showFilters} onToggle={toggleShowFilters} controls={controls} />

          {/* ITEMS CONTAINER */}
          <div className={
            viewMode === 'list' ? RANKING_VIEW_STYLES.LIST_CONTAINER :
            viewMode === 'grid_sm' ? RANKING_VIEW_STYLES.SMALL_GRID_CONTAINER :
            RANKING_VIEW_STYLES.GRID_CONTAINER
          }>
            {normalizedItems.map((item, i) => {
              const commonProps = { element: item, index: i, sort: sortConfig.sort, linkTo };
              // id interne renvoyé par l'API (le spotify_id n'existe plus depuis le passage aux identifiants entiers)
              const itemKey = item.id;
              if (viewMode === 'list') return <ListCell key={itemKey} {...commonProps} />;
              if (viewMode === 'grid_sm') return <SmallGridCell key={itemKey} {...commonProps} />;
              return <GridCell key={itemKey} {...commonProps} />;
            })}
          </div>

          {/* LOAD MORE */}
          {hasMore && (
            <div className="flex justify-center">
              <SecondaryButton onClick={loadMore} disabled={loading} additional="px-8 py-4 disabled:opacity-50">
                {loading ? dict.loading : dict.loadMore}
              </SecondaryButton>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
