"use client";

import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useLanguage } from "../context/languageContext";
import SearchField from "./SearchField";

/** Événement qui déplie la recherche du header depuis un autre endroit de la page. */
export const OPEN_LIBRARY_SEARCH = "library-search:open";
export const openLibrarySearch = () => window.dispatchEvent(new Event(OPEN_LIBRARY_SEARCH));
/** Champ de recherche intégré à la page (accueil) : quand il est affiché, Ctrl K y place le curseur */
export const INLINE_LIBRARY_SEARCH_ID = "inline-library-search";

/**
 * Recherche du header : une loupe qui se déplie en barre de recherche, dans laquelle on écrit directement.
 * Elle se replie avec Échap, un clic à côté ou le choix d'un résultat. Ctrl K la déplie
 * (sur l'accueil, il place plutôt le curseur dans la barre de la page).
 * Sur mobile, la barre recouvre toute la largeur du header.
 */
export default function LibrarySearch() {
  const { t } = useLanguage();
  const dict = t.explore;
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const expand = () => setExpanded(true);
    const shortcut = (event: KeyboardEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      const inline = document.getElementById(INLINE_LIBRARY_SEARCH_ID);
      if (inline) inline.focus();
      else expand();
    };
    window.addEventListener("keydown", shortcut);
    window.addEventListener(OPEN_LIBRARY_SEARCH, expand);
    return () => {
      window.removeEventListener("keydown", shortcut);
      window.removeEventListener(OPEN_LIBRARY_SEARCH, expand);
    };
  }, []);

  if (expanded) return (
    <div className="absolute inset-x-0 top-0 z-50 flex h-full items-center bg-bg1 px-4 sm:static sm:z-auto sm:h-auto sm:bg-transparent sm:px-0">
      <SearchField placeholder={dict.searchHint} autoFocus onDismiss={() => setExpanded(false)}
        className="w-full motion-safe:animate-[search-expand_200ms_ease-out] sm:w-72 xl:w-80" />
    </div>
  );

  return (
    <button type="button" title={dict.search} aria-label={dict.search} aria-expanded={false} onClick={() => setExpanded(true)}
      className="grid size-9 shrink-0 place-items-center rounded-full border border-white/10 hover:border-vert/50 focus-visible:outline-2 focus-visible:outline-vert">
      <Search size={17} aria-hidden="true" />
    </button>
  );
}
