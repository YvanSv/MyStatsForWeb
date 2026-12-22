import type { ReactNode } from "react";

export interface IconSwitchOption<T extends string> { value: T; label: string; icon: ReactNode }

/** Bascule à icônes (style du dashboard) : chaque bouton porte une icône, son libellé sert de nom accessible et d'info-bulle. */
export function IconSwitch<T extends string>({ value, onChange, options }:
  { value: T; onChange: (value: T) => void; options: IconSwitchOption<T>[] }) {
  return (
    <div className="inline-flex p-1 bg-white/5 rounded-xl border border-white/10 backdrop-blur-sm">
      {options.map((option) => (
        <button key={option.value} type="button" aria-label={option.label} title={option.label} aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all duration-200 ${
            value === option.value ? "bg-vert text-black shadow-lg shadow-vert/20" : "text-gray-400 hover:text-white"
          }`}
        >{option.icon}</button>
      ))}
    </div>
  );
}
