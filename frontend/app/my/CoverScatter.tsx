import type { CSSProperties } from "react";

/** Générateur pseudo-aléatoire à graine (mulberry32) : même disposition pour une même graine (tirée au survol par la page) */
function seededRandom(seed: string) {
  let state = 0;
  for (const char of seed) state = (Math.imul(state ^ char.charCodeAt(0), 2654435761) + 1) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COLUMNS = 3;
const ROWS = 4;

/**
 * Position, taille et inclinaison de chaque image, comme des pochettes jetées en l'air et retombées en vrac :
 * une case par image sur une grille 3 × 4 (pour couvrir toute la surface), décalée au hasard dans sa case.
 * Les plus écoutées sont plus grandes et passent au-dessus.
 */
export function scatterLayout(count: number, seed: string) {
  const random = seededRandom(seed);
  // Cases mélangées : la n° 1 du top ne tombe pas toujours en haut à gauche
  const cells = Array.from({ length: COLUMNS * ROWS }, (_, index) => index);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  return Array.from({ length: Math.min(count, cells.length) }, (_, rank) => {
    const cell = cells[rank];
    const left = ((cell % COLUMNS) + 0.5 + (random() - 0.5) * 0.8) / COLUMNS * 100;
    const top = (Math.floor(cell / COLUMNS) + 0.5 + (random() - 0.5) * 0.8) / ROWS * 100;
    return {
      left, top,
      size: 34 - rank * 1.2 + random() * 8,
      rotate: (random() - 0.5) * 50,
      delay: rank * 45 + random() * 80,
      zIndex: count - rank,
    };
  });
}

/**
 * Fond d'une catégorie de /my : au survol (ou au focus clavier) de la catégorie, les images de son top sont lancées depuis
 * le bas et retombent en vrac, sous un voile de sa couleur (comme les playlists de l'accueil). Invisibles au repos.
 * Décoratif : masqué aux lecteurs d'écran, sans interaction.
 */
export default function CoverScatter({ images, seed, round = false, veil }: { images: string[]; seed: string; round?: boolean; veil: string }) {
  if (images.length === 0) return null;
  const layout = scatterLayout(images.length, seed);
  return (
    <span aria-hidden="true" data-testid="cover-scatter"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden [container-type:size]">
      {layout.map((place, index) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={images[index]} src={images[index]} alt="" decoding="async" data-testid="scattered-cover"
          className={`absolute aspect-square object-cover opacity-0 shadow-2xl shadow-black/60 ring-1 ring-white/10 [transform:var(--from)]
            transition-[transform,opacity] duration-200 ease-in [transition-delay:0ms]
            group-hover:duration-700 group-hover:ease-[cubic-bezier(0.2,0.9,0.25,1.1)] group-hover:[transition-delay:var(--delay)]
            group-focus-visible:duration-700 group-focus-visible:[transition-delay:var(--delay)]
            group-hover:opacity-100 group-hover:[transform:var(--to)] group-focus-visible:opacity-100 group-focus-visible:[transform:var(--to)]
            motion-reduce:[transform:var(--to)] motion-reduce:transition-opacity ${round ? "rounded-full" : "rounded-xl"}`}
          style={{
            left: `${place.left}%`, top: `${place.top}%`, width: `${place.size}cqmin`, zIndex: place.zIndex,
            // Délai échelonné seulement à l'arrivée : au départ du curseur, toutes disparaissent vite et ensemble
            "--delay": `${place.delay}ms`,
            // Au repos : en bas de la colonne, petite et invisible ; au survol : lancée jusqu'à sa place, inclinée
            "--from": `translate(-50%, -50%) translate(${50 - place.left}cqw, ${120 - place.top}cqh) rotate(${-place.rotate}deg) scale(0.4)`,
            "--to": `translate(-50%, -50%) rotate(${place.rotate}deg)`,
          } as CSSProperties} />
      ))}
      {/* Voile de la couleur de la catégorie, posé sur les images */}
      <span className={`absolute inset-0 z-20 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-hover:duration-500 group-focus-visible:opacity-100 ${veil}`} />
    </span>
  );
}
