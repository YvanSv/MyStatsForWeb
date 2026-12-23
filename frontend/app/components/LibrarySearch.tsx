"use client";

import Link from "next/link";
import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { API_ENDPOINTS } from "../constants/routes";
import { useLanguage } from "../context/languageContext";
import { apiRequest } from "../services/api";
import type { LibraryResult } from "../services/explore";
import { periodParams, readPeriod } from "../services/period";
import { itemDetailPath } from "../services/url";

/** Événement qui ouvre la recherche depuis un autre endroit de la page (ex. : l'accueil). */
export const OPEN_LIBRARY_SEARCH = "library-search:open";
export const openLibrarySearch = () => window.dispatchEvent(new Event(OPEN_LIBRARY_SEARCH));

export default function LibrarySearch() {
  const { t } = useLanguage();
  const dict = t.explore;
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const term = query.trim();
  const [result, setResult] = useState<{ term: string; items: LibraryResult[] | null } | null>(null);

  const openDialog = () => {
    if (!dialog.current?.open) dialog.current?.showModal();
    setOpen(true);
    input.current?.focus();
  };

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      openDialog();
    };
    window.addEventListener("keydown", shortcut);
    window.addEventListener(OPEN_LIBRARY_SEARCH, openDialog);
    return () => {
      window.removeEventListener("keydown", shortcut);
      window.removeEventListener(OPEN_LIBRARY_SEARCH, openDialog);
    };
  }, []);

  useEffect(() => {
    if (!open || term.length < 2) return;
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
  }, [open, term]);

  const items = term.length >= 2 && result?.term === term ? result.items : undefined;
  const periodQuery = open ? periodParams(readPeriod(new URLSearchParams(window.location.search))).toString() : "";

  return (
    <>
      <button type="button" title={dict.search} aria-label={dict.search} onClick={openDialog}
        className="grid size-9 shrink-0 place-items-center rounded-full border border-white/10 hover:border-vert/50 focus-visible:outline-2 focus-visible:outline-vert">
        <Search size={17} aria-hidden="true" />
      </button>
      <dialog ref={dialog} onClose={() => setOpen(false)} aria-labelledby="library-search-title"
        // Clic sur le fond (hors du cadre de la fenêtre) : fermeture, comme la croix
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const box = event.currentTarget.getBoundingClientRect();
          const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
          if (!inside) event.currentTarget.close();
        }}
        className="fixed inset-x-0 top-[12dvh] mx-auto max-h-[76dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-2xl border border-white/15 bg-bg2 p-4 text-white shadow-2xl backdrop:bg-black/65 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="library-search-title" className="text-base font-semibold">{dict.search}</h2>
          <button type="button" className="rounded-md p-1.5 hover:bg-white/10" aria-label={dict.close} onClick={() => dialog.current?.close()}><X size={18} aria-hidden="true" /></button>
        </div>
        <input ref={input} type="search" value={query} onChange={(event) => setQuery(event.target.value)} maxLength={100}
          placeholder={dict.searchHint} aria-label={dict.searchHint} className="w-full rounded-xl border border-white/15 bg-bg1 px-3 py-2.5 text-sm focus-visible:outline-2 focus-visible:outline-vert" />
        {term.length >= 2 && items === undefined && <p role="status" className="mt-3 text-sm text-gray-400">{dict.loading}</p>}
        {items === null && <p role="status" className="mt-3 text-sm text-gray-400">{dict.failed}</p>}
        {items?.length === 0 && <p role="status" className="mt-3 text-sm text-gray-400">{dict.noSearch}</p>}
        {items && (Object.keys(dict.searchGroups) as LibraryResult["type"][]).map((type) => {
          const matches = items.filter((item) => item.type === type);
          return matches.length > 0 && <div key={type} className="mt-4">
            <h3 className="text-xs font-semibold text-gray-400">{dict.searchGroups[type]}</h3>
            <ul className="mt-1 divide-y divide-white/10">
              {matches.map((item) => <li key={item.id}>
                <Link href={itemDetailPath(item.type, item.id, periodQuery)} onClick={() => dialog.current?.close()}
                  className="block wrap-anywhere rounded-md px-2 py-2 text-sm hover:bg-white/10 hover:text-vert focus-visible:outline-2 focus-visible:outline-vert">
                  {item.name || t.rankingcell.unknown}
                </Link>
              </li>)}
            </ul>
          </div>;
        })}
      </dialog>
    </>
  );
}
