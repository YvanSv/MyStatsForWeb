"use client";

import { useLanguage } from "../../context/languageContext";
import { INLINE_LIBRARY_SEARCH_ID } from "../LibrarySearch";
import SearchField from "../SearchField";

/** Recherche de l'accueil : on écrit directement dans le champ ; Ctrl K y place le curseur */
export default function HomeSearch() {
  const { t } = useLanguage();
  return <SearchField id={INLINE_LIBRARY_SEARCH_ID} placeholder={t.home.searchHint} showShortcut className="w-full sm:w-96" />;
}
