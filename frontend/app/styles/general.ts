export const BASE_UI = {
  text: { white: "text-white", vert: "text-vert", gray: "text-gray-500", dark: "text-bg1", red: "text-red-400" },
  common: {
    flexCenter: "flex items-center justify-center",
    glass: "bg-white/[0.03] border border-white/10 backdrop-blur-md",
    dropdown: "absolute right-0 mt-2 bg-bg2 shadow-2xl z-50 border border-white/10 rounded-xl p-1 animate-in fade-in zoom-in-95"
  },
  rounded: { card: "rounded-[32px]", badge: "rounded-full", input: "rounded-2xl", item: "rounded-xl", large: "rounded-[40px]", medium: "rounded-[30px]"},
  anim: {
    base: "transition-all duration-300 ease-in-out",
    slow: "transition-all duration-500 ease-out",
    verySlow: "duration-1000",
    click: "active:scale-95 cursor-pointer",
    hoverZoom: "transition-transform hover:scale-105 duration-150",
    hoverLift: "hover:-translate-y-2 hover:border-vert/30"
  },
  typo: { tight: "tracking-tighter font-semibold", wide: "uppercase tracking-[0.25em]", hero: "tracking-tight leading-[0.9] font-bold" },
  layout: {
    flexCenter: "flex items-center justify-center",
    col: "flex flex-col",
  }
};

export const GENERAL_STYLES = {
  TRANSITION_TEXT_VERT: // Classe écrite en entier : Tailwind ne détecte pas `hover:${…}` construit dynamiquement
  "transition-colors duration-300 hover:text-vert",
  TRANSITION_ZOOM: BASE_UI.anim.hoverZoom,
};

/** Pastille d'action des cartes de l'accueil (liens et boutons) : même style partout */
export const PILL_ACTION = "inline-flex w-fit shrink-0 items-center gap-2 rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-gray-200 outline-none transition-colors hover:border-vert/50 hover:text-vert focus-visible:ring-2 focus-visible:ring-vert";

/** Lien qui rend toute sa carte cliquable (la carte doit être `relative`) */
export const STRETCHED_LINK = "after:absolute after:inset-0 after:rounded-2xl after:content-['']";
