import Pulse from "@/app/components/small_elements/Pulse";

// Reprend la mise en page de la page profil (client.tsx) pour éviter tout saut au chargement
const PROFILE_STYLES = {
  MAIN_WRAPPER: "min-h-screen pb-20 bg-bg1",

  // BANNER
  BANNER_WRAPPER: "relative h-[300px] w-full overflow-hidden",
  GRADIENT_OVERLAY: "absolute inset-0 bg-gradient-to-t from-bg1 via-bg1/20 to-transparent",

  // CONTAINER & HEADER
  CONTAINER: "max-w-7xl mx-auto px-6 -mt-24 relative z-10",
  HEADER: "flex flex-col md:flex-row items-end gap-6 mb-12",

  // STATS
  STATS_WRAPPER: "flex flex-col gap-8 w-full mb-6",
  STATS_ROW: "flex flex-wrap items-start justify-between gap-x-12 gap-y-6",
  FAVORITES_GRID: "grid grid-cols-1 md:grid-cols-2 gap-4",
  FAVORITE_BANNER: "rounded-3xl min-h-[136px] bg-white/[0.03] border border-white/5 flex items-center gap-5 p-5",

  RECENT_CONTAINER: "bg-bg2/30 backdrop-blur-xl border border-white/5 rounded-[40px] p-8",
};

const STATS = 3;
const FAVORITES = 2;
const TOP_SECTIONS = 3;
const TOP_ITEMS = 8;
const RECENT_ROWS = 5;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

export function ProfileSkeleton() {
  return (
    <div className={PROFILE_STYLES.MAIN_WRAPPER}>
      {/* --- BANNIÈRE --- */}
      <div className={PROFILE_STYLES.BANNER_WRAPPER}>
        <div className="w-full h-full bg-white/5 animate-pulse" />
        <div className={PROFILE_STYLES.GRADIENT_OVERLAY} />
      </div>

      <div className={PROFILE_STYLES.CONTAINER}>
        {/* HEADER : avatar, pseudo, actions */}
        <div className={PROFILE_STYLES.HEADER}>
          <div className="w-40 h-40 rounded-[35px] border-4 border-bg1 bg-white/10 animate-pulse shadow-2xl" />
          <div className="flex flex-1 flex-col mb-5 w-full md:w-auto">
            <Pulse className="h-10 w-56 md:w-72" />
          </div>
          <div className="flex gap-3 mb-4">
            <Pulse className="h-12 w-12 rounded-full" />
          </div>
        </div>

        {/* BIO */}
        <div className="mb-12 px-6 space-y-3">
          <Pulse className="h-4 w-full opacity-60" />
          <Pulse className="h-4 w-[70%] opacity-40" />
        </div>

        {/* STATS : ligne de chiffres puis bannières des favoris */}
        <div className={PROFILE_STYLES.STATS_WRAPPER}>
          <div className={PROFILE_STYLES.STATS_ROW}>
            {range(STATS).map((i) => (
              <div key={i} data-testid="skeleton-stat" className="flex flex-col gap-3">
                <Pulse className="h-9 md:h-10 w-40" />
                <Pulse className="h-2.5 w-24 opacity-60" />
              </div>
            ))}
          </div>
          <div className={PROFILE_STYLES.FAVORITES_GRID}>
            {range(FAVORITES).map((i) => (
              <div key={i} data-testid="skeleton-favorite" className={PROFILE_STYLES.FAVORITE_BANNER}>
                <Pulse className="h-24 w-24 shrink-0 rounded-2xl" />
                <div className="flex-1 min-w-0 space-y-2">
                  <Pulse className="h-2.5 w-20 opacity-60" />
                  <Pulse className="h-6 w-3/4" />
                  <Pulse className="h-3 w-1/2 opacity-50" />
                </div>
                <Pulse className="h-8 w-16 shrink-0 self-start" />
              </div>
            ))}
          </div>
        </div>

        {/* SECTIONS TOP 50 */}
        <div className="mt-8 space-y-20">
          {range(TOP_SECTIONS).map((section) => (
            <div key={section} data-testid="skeleton-top-section" className="flex flex-col gap-4 my-12">
              <div className="flex justify-between items-end px-2">
                <Pulse className="h-6 w-48" />
                <Pulse className="h-4 w-16" />
              </div>
              <div className="flex gap-4 overflow-hidden pb-6">
                {range(TOP_ITEMS).map((item) => (
                  <div key={item} data-testid="skeleton-top-item" className="flex-shrink-0 w-[100px] md:w-[120px]">
                    <Pulse className="aspect-square w-full rounded-xl mb-3" />
                    <Pulse className="h-4 w-full mb-2" />
                    <Pulse className="h-3 w-2/3 opacity-50" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* ÉCOUTES RÉCENTES */}
        <div className={PROFILE_STYLES.RECENT_CONTAINER}>
          <Pulse className="h-7 w-48 mb-8" />
          <div className="space-y-2">
            {range(RECENT_ROWS).map((i) => (
              <div key={i} data-testid="skeleton-recent" className="flex items-center gap-4 p-2">
                <Pulse className="h-12 w-12 rounded-lg" />
                <div className="flex-1 space-y-2">
                  <Pulse className="h-4 w-1/3" />
                  <Pulse className="h-3 w-1/4 opacity-50" />
                </div>
                <Pulse className="h-3 w-16" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
