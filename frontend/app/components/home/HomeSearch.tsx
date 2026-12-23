"use client";

import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../context/languageContext";
import { INLINE_LIBRARY_SEARCH_ID, LibraryResults, useLibrarySearch } from "../LibrarySearch";

/**
 * Recherche de l'accueil : on écrit directement dans le champ, les résultats s'affichent juste en dessous.
 * Fermée par Échap, un clic à côté ou le choix d'un résultat ; Ctrl K y place le curseur.
 */
export default function HomeSearch() {
  const { t } = useLanguage();
  const dict = t.explore;
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const { term, items } = useLibrarySearch(query);
  const showResults = open && term.length >= 2;

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const clear = () => { setQuery(""); input.current?.focus(); };

  return (
    <div ref={box} className="relative w-full sm:w-96"
      onKeyDown={(event) => { if (event.key === "Escape") { setOpen(false); input.current?.blur(); } }}>
      <label className="flex w-full items-center gap-3 rounded-full border border-white/10 bg-white/[0.035] px-4 py-2.5 text-sm text-gray-400 transition-colors focus-within:border-vert focus-within:text-gray-200 hover:border-vert/50">
        <Search size={16} className="shrink-0" aria-hidden="true" />
        <input ref={input} id={INLINE_LIBRARY_SEARCH_ID} type="search" value={query} maxLength={100} autoComplete="off"
          placeholder={t.home.searchHint} aria-label={t.home.searchHint}
          aria-expanded={showResults} aria-controls="home-search-results" role="combobox" aria-autocomplete="list"
          onChange={(event) => { setQuery(event.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
          className="min-w-0 flex-1 bg-transparent text-white outline-none placeholder:text-gray-400 [&::-webkit-search-cancel-button]:hidden" />
        {query ? (
          <button type="button" onClick={clear} aria-label={dict.close} className="shrink-0 rounded-full p-0.5 hover:bg-white/10 hover:text-white">
            <X size={14} aria-hidden="true" />
          </button>
        ) : (
          <kbd className="hidden rounded border border-white/15 px-1.5 py-0.5 font-sans text-[11px] text-gray-400 sm:inline">Ctrl K</kbd>
        )}
      </label>
      {showResults && (
        <div id="home-search-results" data-testid="home-search-results"
          className="absolute inset-x-0 top-full z-40 mt-2 max-h-[60dvh] overflow-y-auto rounded-2xl border border-white/15 bg-bg2 p-3 shadow-2xl">
          <LibraryResults term={term} items={items} onPick={() => { setOpen(false); setQuery(""); }} />
        </div>
      )}
    </div>
  );
}
