"use client";

import { useEffect, useId, useRef, useState } from "react";

export interface SortOption {
  value: string;
  label: string;
}

const SORT_SELECT_STYLES = {
  TRIGGER: "flex w-full items-center justify-between gap-3 pl-4 pr-3 py-2 md:py-2.5 rounded-full text-xs md:text-sm font-semibold text1 outline-none cursor-pointer border border-white/10 hover:border-white/20 hover:bg-white/5 focus-visible:border-vert/60 transition-all duration-300 ease-out",
  MENU: "absolute top-full left-0 z-50 mt-1 min-w-full overflow-hidden whitespace-nowrap rounded-xl p-1 bg-bg2 border border-white/10 shadow-2xl",
  OPTION: "flex items-center w-full px-3 py-2.5 rounded-lg text-sm cursor-pointer transition-colors duration-300 ease-out",
};

/**
 * Liste déroulante aux couleurs du site (le <select> natif ouvre une liste dessinée par le système).
 * Modèle ARIA « combobox sans saisie » : le focus reste sur le déclencheur, l'option active est
 * signalée par aria-activedescendant. Flèches, Début/Fin, Entrée/Espace, Échap et clic extérieur.
 */
export default function SortSelect({ label, labelClassName = "sr-only", value, options, onChange }: {
  label: string;
  /** Style du libellé visible (masqué par défaut, mais toujours relié au déclencheur). */
  labelClassName?: string;
  value: string;
  options: SortOption[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const selectedIndex = Math.max(0, options.findIndex((o) => o.value === value));
  const selected = options[selectedIndex];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const openMenu = (index = selectedIndex) => {
    setActive(index);
    setOpen(true);
  };

  const choose = (index: number) => {
    setOpen(false);
    if (options[index].value !== value) onChange(options[index].value);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const last = options.length - 1;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); setActive((i) => Math.min(i + 1, last)); break;
      case "ArrowUp": e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); break;
      case "Home": e.preventDefault(); setActive(0); break;
      case "End": e.preventDefault(); setActive(last); break;
      case "Enter":
      case " ": e.preventDefault(); choose(active); break;
      case "Escape": e.preventDefault(); setOpen(false); break;
      case "Tab": setOpen(false); break;
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <span id={`${id}-label`} className={`${labelClassName} whitespace-nowrap`}>{label}</span>
      <button type="button" role="combobox" aria-labelledby={`${id}-label ${id}-value`}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-listbox`}
        aria-activedescendant={open ? `${id}-option-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())} onKeyDown={onKeyDown}
        className={SORT_SELECT_STYLES.TRIGGER}>
        {/* Largeur fixée par l'option la plus longue : le bouton ne change pas de taille d'un tri à l'autre */}
        <span className="grid text-left">
          {options.map((option) => (
            <span key={option.value} aria-hidden="true" className="invisible col-start-1 row-start-1 whitespace-nowrap">{option.label}</span>
          ))}
          <span id={`${id}-value`} className="col-start-1 row-start-1 whitespace-nowrap">{selected?.label}</span>
        </span>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
          aria-hidden="true" className={`text3 transition-transform duration-300 ${open ? "rotate-180" : ""}`}><path d="m6 9 6 6 6-6"/></svg>
      </button>

      {open && (
        <ul id={`${id}-listbox`} role="listbox" aria-labelledby={`${id}-label`} className={SORT_SELECT_STYLES.MENU}>
          {options.map((option, index) => {
            const isSelected = index === selectedIndex;
            const isActive = index === active;
            return (
              <li key={option.value} id={`${id}-option-${index}`} role="option" aria-selected={isSelected}
                onPointerEnter={() => setActive(index)} onClick={() => choose(index)}
                className={`${SORT_SELECT_STYLES.OPTION} ${isSelected ? "text-vert" : isActive ? "text-white" : "text3"} ${isActive ? "bg-white/[0.05]" : ""}`}>
                {option.label}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
