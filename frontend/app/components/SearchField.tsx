"use client";

import Link from "next/link";
import { ChevronRight, Disc3, Loader2, Mic2, Music2, Search, SearchX, UserRound, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { API_ENDPOINTS, FRONT_ROUTES } from "../constants/routes";
import { useLanguage } from "../context/languageContext";
import { track } from "../services/analytics";
import { apiRequest } from "../services/api";
import type { LibraryResult } from "../services/explore";
import { periodParams, readPeriod } from "../services/period";
import { itemDetailPath, pathSegment } from "../services/url";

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

const GROUP_ICONS: Record<LibraryResult["type"], LucideIcon> = { track: Music2, artist: Mic2, album: Disc3, user: UserRound };
// Photo ronde pour les artistes et les utilisateurs, carrée pour les pochettes
const roundImage = (type: LibraryResult["type"]) => type === "artist" || type === "user";

/** Fiche du titre, de l'album ou de l'artiste sur la période affichée ; profil public pour un utilisateur */
const resultPath = (item: LibraryResult, periodQuery: string) => item.type === "user"
  ? `${FRONT_ROUTES.PROFILE}/${pathSegment(item.slug || item.id)}`
  : itemDetailPath(item.type, item.id, periodQuery);

/** Nom avec la partie recherchée en évidence (insensible à la casse, comme le backend). */
function Highlight({ text, term }: { text: string; term: string }) {
  const index = term ? text.toLowerCase().indexOf(term.toLowerCase()) : -1;
  if (index < 0) return <>{text}</>;
  return <>{text.slice(0, index)}<mark className="bg-transparent text-vert">{text.slice(index, index + term.length)}</mark>{text.slice(index + term.length)}</>;
}

/** Image du résultat (ronde pour un artiste), ou l'icône du type quand il n'y en a pas */
function ResultImage({ item }: { item: LibraryResult }) {
  const Icon = GROUP_ICONS[item.type];
  const shape = roundImage(item.type) ? "rounded-full" : "rounded-md";
  return item.image
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={item.image} alt="" loading="lazy" className={`size-10 shrink-0 object-cover ${shape} bg-white/5`} />
    : <span className={`flex size-10 shrink-0 items-center justify-center bg-white/[0.06] text-gray-400 ${shape}`}><Icon size={18} aria-hidden="true" /></span>;
}

/** États (chargement, erreur, aucun résultat) et résultats groupés par type, chacun vers sa fiche */
export function LibraryResults({ term, items, onPick }: { term: string; items: LibraryResult[] | null | undefined; onPick: (type: LibraryResult["type"]) => void }) {
  const { t } = useLanguage();
  const dict = t.explore;
  // La fiche s'ouvre sur la période affichée dans l'URL, s'il y en a une
  const periodQuery = typeof window === "undefined" ? "" : periodParams(readPeriod(new URLSearchParams(window.location.search))).toString();
  const status = "flex items-center gap-2 px-2 py-3 text-sm text-gray-400";
  return (
    <>
      {term.length >= 2 && items === undefined && <p role="status" className={status}><Loader2 size={16} className="motion-safe:animate-spin" aria-hidden="true" />{dict.loading}</p>}
      {items === null && <p role="status" className={status}>{dict.failed}</p>}
      {items?.length === 0 && <p role="status" className={status}><SearchX size={16} aria-hidden="true" />{dict.noSearch}</p>}
      {items && (Object.keys(dict.searchGroups) as LibraryResult["type"][]).map((type) => {
        const matches = items.filter((item) => item.type === type);
        const Icon = GROUP_ICONS[type];
        return matches.length > 0 && <section key={type} aria-label={dict.searchGroups[type]} className="mt-3 first:mt-0">
          <h3 className="flex items-center gap-2 px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
            <Icon size={13} aria-hidden="true" />{dict.searchGroups[type]}
          </h3>
          <ul className="space-y-0.5">
            {matches.map((item) => <li key={item.id}>
              <Link href={resultPath(item, periodQuery)} onClick={() => onPick(item.type)}
                className="group flex items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-white/[0.07] focus-visible:bg-white/[0.07] focus-visible:outline-2 focus-visible:outline-vert">
                <ResultImage item={item} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-white"><Highlight text={item.name || t.rankingcell.unknown} term={term} /></span>
                  {item.type === "user" ? item.slug && <span className="block truncate text-xs text-gray-400">@{item.slug}</span>
                    : (item.artist || item.plays != null) && <span className="block truncate text-xs text-gray-400">
                    {[item.artist, item.plays != null ? dict.searchPlays(item.plays) : null].filter(Boolean).join(" · ")}
                  </span>}
                </span>
                <ChevronRight size={16} className="shrink-0 text-gray-500 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
              </Link>
            </li>)}
          </ul>
        </section>;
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
          className="absolute inset-x-0 top-full z-50 mt-2 max-h-[min(70dvh,560px)] overflow-y-auto overscroll-contain rounded-2xl border border-white/10 bg-[#141414]/95 p-2 text-white shadow-2xl shadow-black/60 backdrop-blur-xl">
          <LibraryResults term={term} items={items} onPick={(type) => { track("search_result_open", { type }); setQuery(""); close(); }} />
        </div>
      )}
    </div>
  );
}
