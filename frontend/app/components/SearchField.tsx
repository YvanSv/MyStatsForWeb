"use client";

import Link from "next/link";
import { Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { API_ENDPOINTS } from "../constants/routes";
import { useLanguage } from "../context/languageContext";
import { track } from "../services/analytics";
import { apiRequest } from "../services/api";
import type { LibraryResult } from "../services/explore";
import { periodParams, readPeriod } from "../services/period";
import { itemDetailPath } from "../services/url";

/**
 * Résultats de la recherche dans la bibliothèque pour `query` (2 caractères au moins, 200 ms après la frappe).
 * items : undefined en cours, null en erreur, sinon la liste.
 */
export function useLibrarySearch(query: string, enabled = true) {
  const term = query.trim();
  const [result, setResult] = useState<{ term: string; items: LibraryResult[] | null } | null>(null);
  useEffect(() => {
    if (!enabled || term.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const items = await apiRequest<LibraryResult[]>(`${API_ENDPOINTS.LIBRARY_SEARCH}?${new URLSearchParams({ q: term })}`, { signal: controller.signal });
        if (!controller.signal.aborted) setResult({ term, items });
      } catch {
        if (!controller.signal.aborted) setResult({ term, items: null });
      }
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [enabled, term]);
  return { term, items: term.length >= 2 && result?.term === term ? result.items : undefined };
}

/** États (chargement, erreur, aucun résultat) et résultats groupés par type, chacun vers sa fiche */
export function LibraryResults({ term, items, onPick }: { term: string; items: LibraryResult[] | null | undefined; onPick: (type: LibraryResult["type"]) => void }) {
  const { t } = useLanguage();
  const dict = t.explore;
  // La fiche s'ouvre sur la période affichée dans l'URL, s'il y en a une
  const periodQuery = typeof window === "undefined" ? "" : periodParams(readPeriod(new URLSearchParams(window.location.search))).toString();
  return (
    <>
      {term.length >= 2 && items === undefined && <p role="status" className="mt-3 text-sm text-gray-400">{dict.loading}</p>}
      {items === null && <p role="status" className="mt-3 text-sm text-gray-400">{dict.failed}</p>}
      {items?.length === 0 && <p role="status" className="mt-3 text-sm text-gray-400">{dict.noSearch}</p>}
      {items && (Object.keys(dict.searchGroups) as LibraryResult["type"][]).map((type) => {
        const matches = items.filter((item) => item.type === type);
        return matches.length > 0 && <div key={type} className="mt-4 first:mt-1">
          <h3 className="text-xs font-semibold text-gray-400">{dict.searchGroups[type]}</h3>
          <ul className="mt-1 divide-y divide-white/10">
            {matches.map((item) => <li key={item.id}>
              <Link href={itemDetailPath(item.type, item.id, periodQuery)} onClick={() => onPick(item.type)}
                className="block wrap-anywhere rounded-md px-2 py-2 text-sm hover:bg-white/10 hover:text-vert focus-visible:outline-2 focus-visible:outline-vert">
                {item.name || t.rankingcell.unknown}
              </Link>
            </li>)}
          </ul>
        </div>;
      })}
    </>
  );
}


/**
 * Champ de recherche dans la bibliothèque : on écrit directement dedans, les résultats s'affichent juste en dessous.
 * La liste se ferme avec Échap, un clic à côté ou le choix d'un résultat ; `onDismiss` est alors appelé
 * (le header s'en sert pour replier sa barre).
 */
export default function SearchField({ id, placeholder, autoFocus = false, showShortcut = false, onDismiss, className = "" }: {
  id?: string;
  placeholder: string;
  autoFocus?: boolean;
  /** Affiche « Ctrl K » quand le champ est vide */
  showShortcut?: boolean;
  onDismiss?: () => void;
  className?: string;
}) {
  const { t } = useLanguage();
  const resultsId = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const { term, items } = useLibrarySearch(query);
  const showResults = open && term.length >= 2;
  const dismissRef = useRef(onDismiss);
  useEffect(() => { dismissRef.current = onDismiss; });
  // Mesure d'audience : une recherche par ouverture du champ (jamais le texte tapé)
  const counted = useRef(false);
  useEffect(() => {
    if (!open) counted.current = false;
    else if (items && !counted.current) {
      counted.current = true;
      track("search", { found: items.length > 0 });
    }
  }, [open, items]);

  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (box.current?.contains(event.target as Node)) return;
      setOpen(false);
      dismissRef.current?.();
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);

  const clear = () => { setQuery(""); input.current?.focus(); };
  const close = () => { setOpen(false); input.current?.blur(); onDismiss?.(); };

  return (
    <div ref={box} className={`relative ${className}`} onKeyDown={(event) => { if (event.key === "Escape") close(); }}>
      <label className="flex w-full items-center gap-3 rounded-full border border-white/10 bg-white/[0.035] px-4 py-2.5 text-sm text-gray-400 transition-colors focus-within:border-vert focus-within:text-gray-200 hover:border-vert/50">
        <Search size={16} className="shrink-0" aria-hidden="true" />
        <input ref={input} id={id} type="search" value={query} maxLength={100} autoComplete="off"
          placeholder={placeholder} aria-label={placeholder}
          role="combobox" aria-autocomplete="list" aria-expanded={showResults} aria-controls={resultsId}
          onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
          className="min-w-0 flex-1 bg-transparent text-white outline-none placeholder:text-gray-400 [&::-webkit-search-cancel-button]:hidden" />
        {query ? (
          <button type="button" onClick={clear} aria-label={t.explore.close} className="shrink-0 rounded-full p-0.5 hover:bg-white/10 hover:text-white">
            <X size={14} aria-hidden="true" />
          </button>
        ) : showShortcut && (
          <kbd className="hidden rounded border border-white/15 px-1.5 py-0.5 font-sans text-[11px] text-gray-400 sm:inline">Ctrl K</kbd>
        )}
      </label>
      {showResults && (
        <div id={resultsId} data-testid="search-results"
          className="absolute inset-x-0 top-full z-50 mt-2 max-h-[60dvh] overflow-y-auto rounded-2xl border border-white/15 bg-bg2 p-3 text-white shadow-2xl">
          <LibraryResults term={term} items={items} onPick={(type) => { track("search_result_open", { type }); setQuery(""); close(); }} />
        </div>
      )}
    </div>
  );
}
