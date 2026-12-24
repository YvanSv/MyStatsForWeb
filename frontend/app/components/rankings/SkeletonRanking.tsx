"use client";

import { useViewMode } from "@/app/context/viewModeContext";

export default function SkeletonRanking({ viewMode: viewModeProp }: { viewMode?: 'list' | 'grid' | 'grid_sm' }) {
  // La prop est prioritaire ; sinon le squelette reprend le mode de vue courant
  const { viewMode: currentViewMode } = useViewMode();
  const viewMode = viewModeProp ?? currentViewMode;

  return (
    // Même largeur et même disposition que RankingView : titre, barre de filtres, puis les éléments
    <div className="min-h-screen bg-bg1">
      <section className="mx-auto max-w-[2400px] space-y-4 px-4 py-8 sm:px-8 md:px-10 2xl:px-14">
        {/* 1. TITRE */}
        <div className="h-12 w-64 rounded-2xl bg-white/10 animate-pulse" />

        {/* 2. BARRE DE FILTRES (recherches, tri, vue, bouton) */}
        <div data-testid="filter-bar-skeleton" className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 p-3">
          {[1, 2, 3].map((i) => <div key={i} className="h-10 min-w-36 flex-1 rounded-lg bg-white/5 animate-pulse" />)}
          <div className="h-10 w-44 rounded-full bg-white/5 animate-pulse" />
          <div className="size-10 rounded-full bg-white/5 animate-pulse" />
          <div className="size-10 rounded-full bg-white/5 animate-pulse" />
          <div className="h-10 w-28 rounded-lg bg-white/10 animate-pulse" />
        </div>

        {/* 3. ITEMS CONTAINER SKELETON */}
        <div className={`
          ${viewMode === 'list' ? 'space-y-3' : 
            viewMode === 'grid_sm' ? 'grid grid-cols-5 md:grid-cols-7 xl:grid-cols-8 2xl:grid-cols-10 min-[1920px]:grid-cols-12 gap-1 md:gap-4' :
            'grid grid-cols-3 md:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 min-[1920px]:grid-cols-8 gap-2 md:gap-6'}
        `}>
          {[...Array(20)].map((_, i) => (
            <div key={i} className={`
              ${viewMode === 'list' 
                ? 'flex items-center gap-4 p-3 bg-white/[0.02] rounded-2xl h-20' 
                : 'flex flex-col gap-3'}
            `}>
              {/* Image / Cover */}
              <div className={`
                ${viewMode === 'list' ? 'w-14 h-14' : 'aspect-square w-full'}
                bg-white/10 rounded-2xl animate-pulse
              `} />
              
              {/* Textes (Nom & Stats) */}
              <div className={`flex-1 space-y-2 ${viewMode !== 'list' ? 'mt-1' : ''}`}>
                <div className={`h-4 bg-white/10 rounded-lg animate-pulse ${viewMode === 'list' ? 'w-1/3' : 'w-full'}`} />
                <div className={`h-3 bg-white/5 rounded-lg animate-pulse ${viewMode === 'list' ? 'w-1/4' : 'w-2/3'}`} />
              </div>

              {/* Badges de droite (uniquement en liste) */}
              {viewMode === 'list' && (
                <div className="flex gap-2">
                  <div className="h-8 w-16 bg-white/5 rounded-xl animate-pulse" />
                  <div className="h-8 w-8 bg-white/5 rounded-full animate-pulse" />
                </div>
              )}
            </div>
          ))}
        </div>

        {/* 4. LOAD MORE SKELETON */}
        <div className="flex justify-center pt-10">
          <div className="h-14 w-40 bg-white/5 rounded-2xl animate-pulse" />
        </div>
      </section>
    </div>
  );
}