"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { track } from "../../services/analytics";

/** Compte chaque page affichée (le backend en masque les identifiants) pour le dashboard KPI. */
export default function PageViewTracker() {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname) track("page_view", undefined, pathname);
  }, [pathname]);
  return null;
}
